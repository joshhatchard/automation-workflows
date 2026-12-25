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
})
