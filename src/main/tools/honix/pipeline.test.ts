import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { honixReelsTemplate } from '@shared/templates/honix'
import type { AiRequest, Run, Workflow } from '@shared/types'
import { DagRunEngine } from '../../engine/engine'
import { makeHarness, type Harness, type ScriptFn } from '../../engine/testing'
import { DefaultToolRegistry } from '../registry'
import { isTopicUsed } from './bank'
import { createHonixHandlers } from './index'
import { fakeDeps, fakeEngine, fakeRun, url } from './test-fakes'

let harness: Harness | null = null
afterEach(async () => harness?.cleanup())

/** The template's Start values, pointed at the fakes and a temp output folder. */
function startValues(wf: Workflow, folder: string): Record<string, unknown> {
  const start = wf.nodes[0]!
  if (start.kind !== 'trigger' || start.config.type !== 'manual') throw new Error('no start')
  const values = Object.fromEntries((start.config.inputs ?? []).map((f) => [f.key, f.defaultValue]))
  return { ...values, accounts: 'one', address: 'https://engine.test', folder }
}

const answers: Record<string, (req: AiRequest) => unknown> = {
  'For each video': () => ({ hooks: [{ url: url('one', 3), pattern: 'disbelief' }] }),
  'You plan reels': () => ({ topic: 'Sock tracker', angle: '41 socks', hook: 'Words.' }),
  'List every claim': () => ({ claims: [] }),
  'Open every frame': () => ({ framesSeen: 4, bad: [], cover: 'f1' }),
  'Write the post caption': () => 'A caption. honix.app',
  'You write narrated': () => 'You build a sock tracker.\nNobody asked.'
}

const script: ScriptFn = async function* (req) {
  const answer = Object.entries(answers).find(([start]) => req.system?.startsWith(start))![1](req)
  const text = typeof answer === 'string' ? answer : JSON.stringify(answer)
  yield { type: 'done', text }
}

async function run(
  wf: Workflow,
  dryRun: boolean
): Promise<{ run: Run; dataDir: string; folder: string }> {
  const engineApi = fakeEngine()
  const deps = await fakeDeps({
    fetch: engineApi.fetch,
    run: fakeRun({ accounts: { one: [1, 1, 1, 50, 1] } }).run
  })
  harness = await makeHarness({ script })
  // The real registry, so required inputs are checked as they are in the app.
  harness.deps.tools = new DefaultToolRegistry({
    handlers: createHonixHandlers(deps),
    locate: async () => null
  })
  const folder = join(harness.root, 'out')
  const engine = new DagRunEngine(harness.deps)
  // The scripted provider is registered as "anthropic".
  if (!dryRun)
    for (const n of wf.nodes) if (n.kind === 'agent') n.config.model = { provider: 'anthropic' }
  const id = await engine.start(wf, { triggerInputs: startValues(wf, folder), dryRun })
  const done = (await engine.whenSettled(id))!
  if (dryRun) expect(engineApi.calls).toHaveLength(0)
  return { run: done, dataDir: deps.dataDir, folder }
}

const failures = (r: Run) =>
  Object.values(r.nodes)
    .filter((n) => n.status !== 'succeeded')
    .map((n) => `${n.nodeId}: ${n.status} ${n.error ?? ''}`)

describe('Honix reels template', () => {
  it('has no "Your turn" steps and keeps the models cheap', () => {
    const wf = honixReelsTemplate.build()
    expect(wf.nodes.filter((n) => n.kind === 'human')).toEqual([])
    for (const n of wf.nodes)
      if (n.kind === 'agent') {
        expect(['haiku', 'sonnet']).toContain(n.config.model.model)
        expect(n.config.tools).toEqual(n.key === 'check_the_frames' ? ['file_read'] : [])
        expect(n.config.maxTurns).toBeTruthy()
      }
  })

  it('passes a dry run without touching TikTok, Reel Engine or the content map', async () => {
    const { run: done, dataDir } = await run(honixReelsTemplate.build(), true)
    expect(failures(done)).toEqual([])
    expect(done.status).toBe('succeeded')
    expect(await isTopicUsed(dataDir, 'example')).toBe(false)
  })

  it('runs from Start to a saved reel', async () => {
    const { run: done, dataDir, folder } = await run(honixReelsTemplate.build(), false)
    expect(failures(done)).toEqual([])
    expect(await isTopicUsed(dataDir, 'Sock tracker')).toBe(true)
    const saved = done.nodes[done.workflow.nodes.at(-1)!.id]!.output!.json as { folder: string }
    expect(saved.folder.startsWith(folder)).toBe(true)
    expect(await readFile(join(saved.folder, 'caption.txt'), 'utf8')).toBe('A caption. honix.app\n')
    expect(await readFile(join(saved.folder, 'cover.png'), 'utf8')).toBe('png f1')
  })
})
