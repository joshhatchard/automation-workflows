import { createWorkflow, reId } from '@shared/factory'
import { TEMPLATES, getTemplate } from '@shared/templates'
import type { AppApi, Run, RunEvent, TriggerSettings, Workflow } from '@shared/types'

/**
 * In-memory AppApi for renderer unit tests and component work without Electron.
 *   vi.mock('@/lib/api', () => ({ api: createMockApi() }))
 * `emit` pushes a RunEvent to every onEvent listener.
 */
export function createMockApi(
  seed: { workflows?: Workflow[]; runs?: Run[] } = {}
): AppApi & { emit(e: RunEvent): void } {
  const workflows = new Map((seed.workflows ?? []).map((w) => [w.id, w]))
  const runs = new Map((seed.runs ?? []).map((r) => [r.id, r]))
  const listeners = new Set<(e: RunEvent) => void>()
  let triggerSettings: TriggerSettings = {
    enabled: true,
    keepRunningInBackground: true,
    webhookHost: '127.0.0.1',
    webhookPort: 47474
  }
  const nope = async (): Promise<never> => {
    throw new Error('Not available in the mock api')
  }
  return {
    emit: (e) => listeners.forEach((l) => l(e)),
    workflows: {
      list: async () =>
        [...workflows.values()].map((w) => ({
          id: w.id,
          name: w.name,
          icon: w.icon,
          description: w.description,
          nodeCount: w.nodes.length,
          updatedAt: w.updatedAt
        })),
      get: async (id) => workflows.get(id) ?? null,
      save: async (w) => (workflows.set(w.id, w), w),
      create: async ({ name, templateId }) => {
        const w = templateId
          ? (getTemplate(templateId)?.build() ?? createWorkflow())
          : createWorkflow()
        if (name) w.name = name
        workflows.set(w.id, w)
        return w
      },
      duplicate: async (id) => {
        const w = reId(workflows.get(id)!)
        workflows.set(w.id, w)
        return w
      },
      delete: async (id) => void workflows.delete(id),
      exportJson: async (id) => JSON.stringify(workflows.get(id)),
      importJson: async (json) => {
        const w = JSON.parse(json) as Workflow
        workflows.set(w.id, w)
        return w
      },
      templates: async () =>
        TEMPLATES.map(({ id, name, description, icon, category }) => ({
          id,
          name,
          description,
          icon,
          category
        }))
    },
    runs: {
      start: nope,
      cancel: async () => {},
      submitHumanInput: async () => {},
      retryNode: async () => {},
      get: async (id) => runs.get(id) ?? null,
      list: async (wid) =>
        [...runs.values()]
          .filter((r) => r.workflowId === wid)
          .map((r) => ({
            id: r.id,
            workflowId: r.workflowId,
            status: r.status,
            startedAt: r.startedAt,
            finishedAt: r.finishedAt,
            artifactCount: 0
          })),
      delete: async (id) => void runs.delete(id),
      onEvent: (l) => (listeners.add(l), () => listeners.delete(l))
    },
    artifacts: {
      list: async () => [],
      read: async () => ({ text: '' }),
      open: async () => {},
      reveal: async () => {},
      pin: async () => {},
      delete: async () => {}
    },
    tools: {
      list: async () => [],
      saveCustom: nope,
      getCustom: async () => null,
      deleteCustom: async () => {},
      test: nope,
      rescan: async () => [],
      mcpServers: async () => [],
      saveMcpServer: nope,
      deleteMcpServer: async () => {}
    },
    skills: {
      list: async () => [],
      save: async (s) => s,
      delete: async () => {},
      importClaudeSkills: async () => []
    },
    ai: {
      providers: async () => [{ id: 'mock', label: 'Dry run (no AI)', available: true }],
      getSettings: async () => ({ defaultProvider: 'mock', anthropicKeySet: false }),
      setSettings: async (p) => ({ defaultProvider: 'mock', anthropicKeySet: false, ...p }),
      setAnthropicKey: async () => ({ defaultProvider: 'mock', anthropicKeySet: false }),
      buildWorkflow: nope,
      testProvider: async () => ({ ok: true, message: 'Mock' }),
      models: async () => [{ id: '', label: 'Default' }]
    },
    reelEngine: { hasKey: async () => false, setKey: async (k) => !!k },
    triggers: {
      status: async () => ({
        enabled: true,
        schedules: [],
        webhooks: [],
        problems: [],
        server: { listening: false, url: null }
      }),
      getSettings: async () => triggerSettings,
      setSettings: async (p) => (triggerSettings = { ...triggerSettings, ...p })
    },
    versions: {
      list: async () => [],
      get: async () => null,
      save: nope,
      restore: nope
    },
    app: {
      version: async () => '0.0.0-test',
      dataDir: async () => '/tmp/flowboard',
      openExternal: async () => {},
      setBadge: async () => {}
    }
  }
}
