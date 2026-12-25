import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { GALLERY_TEMPLATES } from '@shared/templates/gallery'
import type { HumanField } from '@shared/types'
import { createApiHandlers } from './api-handlers'
import { createServices } from './create-services'
import type { DagRunEngine } from './engine'

/**
 * Every gallery template runs end to end as a dry run (offline AI, tool steps
 * turned off), answering each "Your turn" step with the first option or sample text.
 */
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function answer(f: HumanField): unknown {
  switch (f.type) {
    case 'choice':
      return f.options?.[0] ?? 'Option'
    case 'multichoice':
      return f.options?.slice(0, 2) ?? []
    case 'number':
      return 1
    case 'confirm':
      return true
    case 'url':
      return 'https://example.com'
    default:
      return 'Sample answer'
  }
}

describe('gallery templates run as a dry run', () => {
  for (const t of GALLERY_TEMPLATES) {
    it(`${t.id} finishes and saves its files`, async () => {
      const root = mkdtempSync(join(tmpdir(), 'flowboard-tpl-'))
      dirs.push(root)
      const services = createServices(root, { get: async () => null, set: async () => {} })
      const api = createApiHandlers(services, {
        version: () => 'test',
        openPath: async () => {},
        showItemInFolder: () => {},
        openExternal: async () => {},
        fileUrl: (p) => `file://${p}`
      })
      const engine = services.engine as DagRunEngine

      const wf = t.build()
      for (const n of wf.nodes) if (n.kind === 'tool') n.disabled = true
      await api.workflows.save(wf)
      const start = wf.nodes.find((n) => n.kind === 'trigger')!
      const inputs: Record<string, unknown> = {}
      if (start.kind === 'trigger' && start.config.type === 'manual')
        for (const f of start.config.inputs ?? []) inputs[f.key] = answer(f)

      const runId = await api.runs.start(wf.id, { dryRun: true, triggerInputs: inputs })
      let run = await engine.whenSettled(runId)
      for (let i = 0; run?.status === 'waiting' && i < 10; i++) {
        const [nodeId, state] = Object.entries(run.nodes).find(
          ([, s]) => s.status === 'waiting_input'
        )!
        const values: Record<string, unknown> = {}
        for (const f of state.humanRequest!.fields) values[f.key] = answer(f)
        await api.runs.submitHumanInput(runId, nodeId, values)
        run = await engine.whenSettled(runId)
      }
      expect(run?.status, run?.error).toBe('succeeded')

      const saved = (await api.artifacts.list({ runId })).map((a) => a.name)
      for (const n of wf.nodes) if (n.kind === 'output') expect(saved).toContain(n.config.fileName)
    })
  }
})
