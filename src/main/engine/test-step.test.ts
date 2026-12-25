import { afterEach, describe, expect, it } from 'vitest'
import { createEdge, createNode, createWorkflow } from '@shared/factory'
import type { Workflow } from '@shared/types'
import { DagRunEngine } from './engine'
import { makeHarness, type Harness } from './testing'

let h: Harness
let engine: DagRunEngine
afterEach(async () => {
  await engine?.dispose()
  await h?.cleanup()
})

async function setup(): Promise<void> {
  h = await makeHarness({
    script: async function* (req) {
      yield { type: 'done', text: `v: ${req.prompt}` }
    }
  })
  engine = new DagRunEngine(h.deps, { saveThrottleMs: 5 })
}

/** start -> A -> B -> C, where B reads A and a start input. */
function abc(): { wf: Workflow; ids: Record<'a' | 'b' | 'c', string> } {
  const wf = createWorkflow('T')
  const start = wf.nodes[0]!
  const keys = [start.key]
  const mk = (label: string, tpl: string, x: number) => {
    const n = createNode('agent', {
      label,
      takenKeys: keys,
      position: { x, y: 0 },
      config: { instructions: 'x', inputTemplate: tpl, model: { provider: 'anthropic' } }
    })
    keys.push(n.key)
    wf.nodes.push(n)
    return n
  }
  const a = mk('A', 'first', 100)
  const b = mk('B', '{{steps.a.text}} + {{trigger.topic}}', 200)
  const c = mk('C', '{{steps.b.text}}', 300)
  wf.edges.push(createEdge(start.id, a.id), createEdge(a.id, b.id), createEdge(b.id, c.id))
  return { wf, ids: { a: a.id, b: b.id, c: c.id } }
}

describe('testing one step (testNodeId)', () => {
  it('runs only that step, with sample input for the steps before it', async () => {
    await setup()
    const { wf, ids } = abc()
    const run = (await engine.whenSettled(
      await engine.start(wf, {
        testNodeId: ids.b,
        sampleOutputs: { a: { text: 'SAMPLE', artifacts: [] } },
        triggerInputs: { topic: 'cats' }
      })
    ))!
    expect(run.status).toBe('succeeded')
    expect(run.testNodeId).toBe(ids.b)
    expect(h.scripted.requests).toHaveLength(1)
    expect(run.nodes[ids.b]!.output!.text).toBe('v: SAMPLE + cats')
    expect(run.nodes[ids.a]!.logs.at(-1)!.message).toBe('Sample input for a test.')
    expect(run.nodes[ids.c]!.status).toBe('skipped')
    expect(run.nodes[ids.c]!.logs.at(-1)!.message).toBe('Not part of this test.')
  })

  it('falls back to an earlier run’s output, then to empty', async () => {
    await setup()
    const { wf, ids } = abc()
    const first = (await engine.whenSettled(
      await engine.start(wf, { triggerInputs: { topic: 'dogs' } })
    ))!
    expect(h.scripted.requests).toHaveLength(3)

    const reused = (await engine.whenSettled(
      await engine.start(wf, { testNodeId: ids.b, reuseRunId: first.id })
    ))!
    expect(h.scripted.requests).toHaveLength(4)
    expect(reused.nodes[ids.b]!.output!.text).toBe('v: v: first + dogs')

    const empty = (await engine.whenSettled(await engine.start(wf, { testNodeId: ids.c })))!
    expect(h.scripted.requests).toHaveLength(5)
    expect(empty.nodes[ids.b]!.logs.at(-1)!.message).toBe(
      'No sample given, so this was left empty.'
    )
    expect(empty.nodes[ids.c]!.output!.text).toBe('v: ')
  })

  it('makes no AI call when tested as a dry run', async () => {
    await setup()
    const { wf, ids } = abc()
    const run = (await engine.whenSettled(
      await engine.start(wf, { testNodeId: ids.b, dryRun: true })
    ))!
    expect(run.status).toBe('succeeded')
    expect(h.scripted.requests).toHaveLength(0)
    expect(run.nodes[ids.a]!.status).toBe('succeeded')
  })

  it('runs the tested step even when the connection into it has a condition', async () => {
    await setup()
    const { wf, ids } = abc()
    wf.edges.find((e) => e.target === ids.b)!.condition = '{{output.json.ok}}'
    const run = (await engine.whenSettled(
      await engine.start(wf, {
        testNodeId: ids.b,
        sampleOutputs: { a: { text: 'SAMPLE', artifacts: [] } }
      })
    ))!
    expect(run.nodes[ids.b]!.status).toBe('succeeded')
    expect(h.scripted.requests).toHaveLength(1)
  })

  it('gives the step after Start the start inputs', async () => {
    await setup()
    const { wf, ids } = abc()
    const start = wf.nodes[0]!
    if (start.kind === 'trigger')
      start.config = { type: 'manual', inputs: [{ key: 'topic', label: 'Topic', type: 'text' }] }
    const a = wf.nodes.find((n) => n.id === ids.a)!
    if (a.kind === 'agent') a.config.inputTemplate = '{{input}}'
    const run = (await engine.whenSettled(
      await engine.start(wf, { testNodeId: ids.a, triggerInputs: { topic: 'cats' } })
    ))!
    expect(run.nodes[ids.a]!.resolvedInput!.prompt).toBe('## Start\n\nTopic: cats')
    expect(run.nodes[start.id]!.logs.at(-1)!.message).toBe('Start inputs for a test.')
  })

  it('retries only the tested step', async () => {
    await setup()
    const { wf, ids } = abc()
    const id = await engine.start(wf, { testNodeId: ids.b })
    await engine.whenSettled(id)
    await engine.retryNode(id, ids.b)
    const run = (await engine.whenSettled(id))!
    expect(h.scripted.requests).toHaveLength(2) // B twice, never C
    expect(run.nodes[ids.b]!.attempt).toBe(2)
    expect(run.nodes[ids.c]!.status).toBe('skipped')
  })

  it("fails instead of running everything when the step to test isn't there", async () => {
    await setup()
    const { wf } = abc()
    wf.nodes.push(createNode('note', { label: 'Note', config: { text: 'hi' } }))
    for (const testNodeId of ['gone', wf.nodes.at(-1)!.id]) {
      const run = (await engine.whenSettled(await engine.start(wf, { testNodeId })))!
      expect(run.status).toBe('failed')
      expect(run.error).toContain("The step to test isn't in this workflow.")
    }
    expect(h.scripted.requests).toHaveLength(0)
  })
})
