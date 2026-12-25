import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { getTemplate } from '@shared/templates'
import { createApiHandlers } from './api-handlers'
import { createServices } from './create-services'
import type { DagRunEngine } from './engine'

/**
 * Wiring test: real stores, real tool registry, real engine, offline AI.
 * Runs the reels template as a dry run through the same handlers IPC uses.
 */
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'flowboard-int-'))
  dirs.push(root)
  let key: string | null = null
  const services = createServices(root, { get: async () => key, set: async (v) => void (key = v) })
  const api = createApiHandlers(services, {
    version: () => 'test',
    openPath: async () => {},
    showItemInFolder: () => {},
    openExternal: async () => {},
    fileUrl: (p) => `file://${p}`
  })
  return { services, api, engine: services.engine as DagRunEngine }
}

describe('app wiring', () => {
  it('runs the reels template as a dry run, pauses for both human steps, and saves the content pack', async () => {
    const { api, engine } = setup()
    const wf = getTemplate('reels-pipeline')!.build()
    // Tool steps touch the network/ffmpeg; turn them off so the test is offline. Their dependants still run.
    for (const n of wf.nodes) if (n.kind === 'tool') n.disabled = true
    await api.workflows.save(wf)

    const runId = await api.runs.start(wf.id, {
      dryRun: true,
      triggerInputs: {
        references: 'https://example.com/reel/1',
        niche: 'design students',
        account: '@josh'
      }
    })

    let run = await engine.whenSettled(runId)
    expect(run?.status).toBe('waiting')
    const pick = wf.nodes.find((n) => n.key === 'pick_the_best_reels')!
    const req = run!.nodes[pick.id]!.humanRequest!
    const options = req.fields.find((f) => f.key === 'picked')!.options!
    expect(options.length).toBeGreaterThan(0)
    await api.runs.submitHumanInput(runId, pick.id, { picked: [options[0]] })

    run = await engine.whenSettled(runId)
    expect(run?.status).toBe('waiting')
    const choose = wf.nodes.find((n) => n.key === 'choose_hooks_to_film')!
    await api.runs.submitHumanInput(runId, choose.id, { hooks: 'Hook one\nHook two' })

    run = await engine.whenSettled(runId)
    expect(run?.status).toBe('succeeded')

    const files = await api.artifacts.list({ runId })
    const names = files.map((f) => f.name).sort()
    expect(names).toEqual(
      expect.arrayContaining(['content-pack.md', 'hooks.md', 'scripts.md', 'hook-breakdown.md'])
    )
    const pack = files.find((f) => f.name === 'content-pack.md')!
    expect((await api.artifacts.read(pack.id)).text).toContain('# Scripts')

    const history = await api.runs.list(wf.id)
    expect(history[0]?.status).toBe('succeeded')
  })

  it('lists the built-in tools with availability', async () => {
    const { api } = setup()
    const tools = await api.tools.list()
    expect(tools.map((t) => t.id)).toEqual(
      expect.arrayContaining(['web_search', 'web_fetch', 'video_frames', 'text_to_speech'])
    )
  })
})
