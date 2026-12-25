import { parseWorkflow } from '@shared/schema'
import { createWorkflow, reId } from '@shared/factory'
import { nowIso } from '@shared/ids'
import { TEMPLATES, getTemplate } from '@shared/templates'
import type { AppApi, TriggerSettings } from '@shared/types'
import type { Services } from './services'

/** Everything in AppApi except the event subscription, which preload handles. */
export type ApiHandlers = {
  [G in keyof AppApi]: Omit<AppApi[G], 'onEvent'>
}

export interface ShellHooks {
  version(): string
  openPath(path: string): Promise<void>
  showItemInFolder(path: string): void
  openExternal(url: string): Promise<void>
  fileUrl(path: string): string
  /** Dock / taskbar badge; optional so headless callers (tests) can leave it out. */
  setBadge?(count: number): void
}

export function createApiHandlers(s: Services, shell: ShellHooks): ApiHandlers {
  return {
    workflows: {
      list: () => s.workflows.list(),
      get: (id) => s.workflows.get(id),
      save: (wf) => s.workflows.save(wf),
      create: async ({ name, templateId }) => {
        const tpl = templateId ? getTemplate(templateId) : undefined
        const wf = tpl ? tpl.build() : createWorkflow()
        if (name) wf.name = name
        return s.workflows.save(wf)
      },
      duplicate: async (id) => {
        const wf = await s.workflows.get(id)
        if (!wf) throw new Error('Workflow not found')
        return s.workflows.save({ ...reId(wf), name: `${wf.name} copy` })
      },
      delete: (id) => s.workflows.delete(id),
      exportJson: async (id) => {
        const wf = await s.workflows.get(id)
        if (!wf) throw new Error('Workflow not found')
        return JSON.stringify(wf, null, 2)
      },
      importJson: async (json) => {
        const parsed = parseWorkflow(JSON.parse(json))
        if (!parsed.ok) throw new Error(`That file isn't a valid workflow: ${parsed.error}`)
        const existing = await s.workflows.get(parsed.workflow.id).catch(() => null)
        const wf = existing ? reId(parsed.workflow) : { ...parsed.workflow, updatedAt: nowIso() }
        return s.workflows.save(wf)
      },
      templates: async () =>
        TEMPLATES.map(({ id, name, description, icon }) => ({ id, name, description, icon }))
    },
    runs: {
      start: async (workflowId, opts) => {
        const wf = await s.workflows.get(workflowId)
        if (!wf) throw new Error('Workflow not found')
        return s.engine.start(wf, opts)
      },
      cancel: (runId) => s.engine.cancel(runId),
      submitHumanInput: (runId, nodeId, values) => s.engine.submitHumanInput(runId, nodeId, values),
      retryNode: (runId, nodeId) => s.engine.retryNode(runId, nodeId),
      get: (runId) => s.engine.get(runId),
      list: (workflowId) => s.runs.list(workflowId),
      delete: async (runId) => {
        await s.artifacts.deleteForRun(runId)
        await s.runs.delete(runId)
      }
    },
    artifacts: {
      list: (q) => s.artifacts.list(q),
      read: async (id) => {
        const a = await s.artifacts.get(id)
        if (!a) throw new Error('File not found')
        if (a.kind === 'link') return { url: a.url }
        if (a.kind === 'text' || a.kind === 'markdown' || a.kind === 'json')
          return { text: (await s.artifacts.readText(id)) ?? '' }
        const p = s.artifacts.absPath(a)
        return { url: p ? shell.fileUrl(p) : undefined }
      },
      open: async (id) => {
        const a = await s.artifacts.get(id)
        if (!a) return
        if (a.url) return shell.openExternal(a.url)
        const p = s.artifacts.absPath(a)
        if (p) await shell.openPath(p)
      },
      reveal: async (id) => {
        const a = await s.artifacts.get(id)
        const p = a && s.artifacts.absPath(a)
        if (p) shell.showItemInFolder(p)
      },
      pin: (id, pinned) => s.artifacts.pin(id, pinned),
      delete: (id) => s.artifacts.delete(id)
    },
    tools: {
      list: () => s.tools.list(),
      saveCustom: (spec) => s.tools.saveCustom(spec),
      deleteCustom: (id) => s.tools.deleteCustom(id),
      mcpServers: () => s.tools.mcpServers(),
      saveMcpServer: (c) => s.tools.saveMcpServer(c),
      deleteMcpServer: (id) => s.tools.deleteMcpServer(id)
    },
    skills: {
      list: () => s.skills.list(),
      save: (sk) => s.skills.save(sk),
      delete: (id) => s.skills.delete(id),
      importClaudeSkills: () => s.skills.importClaudeSkills()
    },
    ai: {
      providers: () => s.providers.statuses(),
      getSettings: () => s.providers.settings.get(),
      setSettings: (patch) => s.providers.settings.set(patch),
      setAnthropicKey: async (key) => {
        await s.providers.setAnthropicKey(key)
        return s.providers.settings.get()
      },
      buildWorkflow: async (req) => {
        const base = req.baseWorkflowId
          ? ((await s.workflows.get(req.baseWorkflowId)) ?? undefined)
          : undefined
        return s.builder.build(req, base)
      },
      testProvider: async (id) => {
        if (s.providers.test) return s.providers.test(id)
        const st = await s.providers.get(id).detect()
        return {
          ok: st.available,
          message: st.available ? (st.detail ?? 'Connected') : (st.reason ?? 'Not available')
        }
      },
      models: async (id) =>
        s.providers.models ? s.providers.models(id) : [{ id: '', label: 'Default' }]
    },
    triggers: {
      status: async () => s.triggers.status(),
      getSettings: () => s.triggers.getSettings(),
      setSettings: async (patch) => {
        const clean: Partial<TriggerSettings> = {}
        if (typeof patch.enabled === 'boolean') clean.enabled = patch.enabled
        if (typeof patch.keepRunningInBackground === 'boolean')
          clean.keepRunningInBackground = patch.keepRunningInBackground
        if (patch.webhookHost === '127.0.0.1' || patch.webhookHost === '0.0.0.0')
          clean.webhookHost = patch.webhookHost
        if (
          Number.isInteger(patch.webhookPort) &&
          patch.webhookPort! >= 1 &&
          patch.webhookPort! <= 65535
        )
          clean.webhookPort = patch.webhookPort
        return s.triggers.updateSettings(clean)
      }
    },
    app: {
      version: async () => shell.version(),
      dataDir: async () => s.dataDir,
      openExternal: async (url) => {
        if (!/^https?:\/\//.test(url)) throw new Error('Only web links can be opened')
        await shell.openExternal(url)
      },
      setBadge: async (count) => {
        shell.setBadge?.(Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0)
      }
    }
  }
}
