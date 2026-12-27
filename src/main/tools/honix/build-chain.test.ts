import { afterEach, describe, expect, it } from 'vitest'
import { createEdge, createNode, createWorkflow } from '@shared/factory'
import type { ToolHandler, ToolContext, Workflow } from '@shared/types'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServices } from '../../create-services'
import { DagRunEngine } from '../../engine'
import type { WorkflowStore } from '../../services'
import { FakeToolRegistry, fakeTool, makeHarness, sleep, type Harness } from '../../engine/testing'
import { loadHonixScripts, markHonixScript, nextHonixScriptTool, saveHonixChoices } from './bank'
import { HonixBuildChain } from './build-chain'
import type { HonixDeps } from './deps'

let harness: Harness | undefined
let engine: DagRunEngine | undefined
let chain: HonixBuildChain | undefined

afterEach(async () => {
  chain?.dispose()
  await engine?.dispose()
  await harness?.cleanup()
  chain = undefined
  engine = undefined
  harness = undefined
})

function buildWorkflow(): Workflow {
  const wf = createWorkflow('Honix build')
  const next = createNode('tool', { label: 'Next script', config: { toolId: 'honix_next_script' } })
  const build = createNode('tool', { label: 'Build', config: { toolId: 'build_script' } })
  wf.nodes.push(next, build)
  wf.edges.push(createEdge(wf.nodes[0]!.id, next.id), createEdge(next.id, build.id))
  return wf
}

async function waitFor(check: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await sleep(5)
  }
  throw new Error('Timed out waiting for build chain')
}

async function setup(wf: Workflow, build: ToolHandler['execute']): Promise<void> {
  harness = await makeHarness()
  harness.deps.tools = new FakeToolRegistry([
    nextHonixScriptTool({ dataDir: harness.root } as HonixDeps),
    fakeTool('build_script', build)
  ])
  engine = new DagRunEngine(harness.deps, { saveThrottleMs: 1 })
  const workflows: WorkflowStore = {
    get: async () => wf,
    list: async () => [],
    save: async (workflow) => workflow,
    delete: async () => {}
  }
  chain = new HonixBuildChain({ dataDir: harness.root, workflows, engine })
}

async function finishClaim(_input: unknown, ctx: Parameters<ToolHandler['execute']>[1]) {
  const script = (await loadHonixScripts(harness!.root)).find((entry) => entry.runId === ctx.runId)!
  await markHonixScript(harness!.root, script.id, 'built', { folder: script.topic })
  return { ok: true, text: 'built' }
}

describe('HonixBuildChain', () => {
  it('fails the first approved script then builds the second', async () => {
    const wf = buildWorkflow()
    let calls = 0
    await setup(wf, async (input, ctx) => {
      if (calls++ === 0) throw new Error('render failed')
      return finishClaim(input, ctx)
    })
    await saveHonixChoices(harness!.root, [
      { id: 'one', topic: 'One', script: 'one', status: 'approved' },
      { id: 'two', topic: 'Two', script: 'two', status: 'approved' }
    ])

    await engine!.start(wf, { triggerInputs: { facts: 'facts' } })
    await waitFor(async () =>
      (await loadHonixScripts(harness!.root)).some((s) => s.id === 'two' && s.status === 'built')
    )
    expect(await loadHonixScripts(harness!.root)).toMatchObject([
      { id: 'one', status: 'failed', reason: expect.stringContaining('Build') },
      { id: 'two', status: 'built' }
    ])
  })

  it('builds approved scripts in order without overlapping claims', async () => {
    const wf = buildWorkflow()
    let simultaneous = 0
    let max = 0
    const built: string[] = []
    await setup(wf, async (input, ctx) => {
      simultaneous++
      max = Math.max(max, simultaneous)
      const script = (await loadHonixScripts(harness!.root)).find((s) => s.runId === ctx.runId)!
      built.push(script.id)
      await sleep(10)
      simultaneous--
      return finishClaim(input, ctx)
    })
    await saveHonixChoices(harness!.root, [
      { id: 'one', topic: 'One', script: 'one', status: 'approved' },
      { id: 'two', topic: 'Two', script: 'two', status: 'approved' },
      { id: 'three', topic: 'Three', script: 'three', status: 'approved' }
    ])

    await engine!.start(wf)
    await waitFor(async () =>
      (await loadHonixScripts(harness!.root)).every((s) => s.status === 'built')
    )
    expect(built).toEqual(['one', 'two', 'three'])
    expect(max).toBe(1)
  })

  it('releases a manually cancelled script without starting another run', async () => {
    const wf = buildWorkflow()
    await setup(wf, async () => new Promise(() => {}))
    await saveHonixChoices(harness!.root, [
      { id: 'one', topic: 'One', script: 'one', status: 'approved' },
      { id: 'two', topic: 'Two', script: 'two', status: 'approved' }
    ])

    const id = await engine!.start(wf)
    await waitFor(async () => (await loadHonixScripts(harness!.root))[0]?.status === 'building')
    await engine!.cancel(id)
    await waitFor(async () => (await loadHonixScripts(harness!.root))[0]?.status === 'approved')
    expect((await harness!.runs.list(wf.id)).length).toBe(1)
  })

  it('restores the same failed claim when its failed step is retried', async () => {
    const wf = buildWorkflow()
    let fail = true
    await setup(wf, async (input, ctx) => {
      if (fail) throw new Error('render failed')
      return finishClaim(input, ctx)
    })
    await saveHonixChoices(harness!.root, [
      { id: 'one', topic: 'One', script: 'one', status: 'approved' }
    ])

    const id = await engine!.start(wf)
    await waitFor(async () => (await loadHonixScripts(harness!.root))[0]?.status === 'failed')
    const build = wf.nodes.find(
      (node) => node.kind === 'tool' && node.config.toolId === 'build_script'
    )!
    fail = false
    await engine!.retryNode(id, build.id)
    await waitFor(async () => (await loadHonixScripts(harness!.root))[0]?.status === 'built')
    expect((await loadHonixScripts(harness!.root))[0]).toMatchObject({ id: 'one', runId: id })
  })

  it('recovers a script left building after restart without starting work', async () => {
    const wf = buildWorkflow()
    await setup(wf, finishClaim)
    await saveHonixChoices(harness!.root, [
      { id: 'one', topic: 'One', script: 'one', status: 'approved' }
    ])
    await nextHonixScriptTool({ dataDir: harness!.root } as HonixDeps).execute({}, {
      runId: 'interrupted',
      dryRun: false
    } as ToolContext)
    await chain!.recover()
    expect((await loadHonixScripts(harness!.root))[0]).toMatchObject({ status: 'failed' })
    expect((await harness!.runs.list(wf.id)).length).toBe(0)
  })

  it('does not chain after a successful empty list', async () => {
    const wf = buildWorkflow()
    await setup(wf, finishClaim)
    await engine!.start(wf)
    await sleep(20)
    expect((await harness!.runs.list(wf.id)).length).toBe(1)
  })

  it('reads the same list the app’s own tools write', async () => {
    const root = await mkdtemp(join(tmpdir(), 'honix-chain-'))
    const services = createServices(root, { get: async () => null, set: async () => {} })
    try {
      const ctx = {
        runId: 'interrupted',
        dryRun: false,
        signal: new AbortController().signal,
        log: () => {}
      } as unknown as ToolContext
      const call = async (id: string, input: unknown) =>
        (await services.tools.get(id))!.execute(input, ctx)
      await call('honix_save_choices', {
        choices: [{ id: 'one', status: 'approved' }],
        scripts: [{ id: 'one', topic: 'One', script: 'one' }]
      })
      expect(await call('honix_next_script', {})).toMatchObject({ json: { id: 'one' } })
      await services.honixBuildChain.recover()
      const saved = await loadHonixScripts(join(root, 'tools', 'reels'))
      expect(saved).toMatchObject([{ id: 'one', status: 'failed' }])
    } finally {
      services.honixBuildChain.dispose()
      await services.engine.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })
})
