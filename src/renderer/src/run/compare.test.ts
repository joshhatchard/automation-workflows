// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { createNode } from '@shared/factory'
import type { Run } from '@shared/types'

vi.mock('@/lib/api', () => ({ api: {} }))
const { compareRuns, orderPair, outputText } = await import('./compare')
const { makeRun, makeWorkflow, stepId } = await import('./test-fixtures')

function finished(
  run: Run,
  outputs: Record<string, string>,
  files: Record<string, string[]> = {}
): Run {
  const nodes = { ...run.nodes }
  for (const n of run.workflow.nodes) {
    if (n.kind === 'note') continue
    nodes[n.id] = {
      nodeId: n.id,
      status: 'succeeded',
      toolCalls: [],
      logs: [],
      attempt: 1,
      startedAt: '2026-12-25T10:00:00Z',
      finishedAt: '2026-12-25T10:00:02Z',
      output: {
        text: outputs[n.label] ?? '',
        artifacts: (files[n.label] ?? []).map((name, i) => ({
          id: `${name}${i}`,
          name,
          kind: 'markdown' as const
        }))
      }
    }
  }
  return { ...run, status: 'succeeded', finishedAt: '2026-12-25T10:00:09Z', nodes }
}

describe('compareRuns', () => {
  it('lines steps up by key and diffs their output', () => {
    const wf = makeWorkflow()
    const a = finished(makeRun(wf, { id: 'a' }), { 'Find ideas': 'Desk setup\nCoffee hack' })
    const b = finished(makeRun(wf, { id: 'b', startedAt: '2026-12-25T11:00:00Z' }), {
      'Find ideas': 'Desk setup\nMorning routine'
    })
    const rows = compareRuns(a, b)
    expect(rows.map((r) => r.label)).toEqual(['Start', 'Find ideas', 'Pick ideas', 'Save'])
    const ideas = rows[1]!
    expect(ideas).toMatchObject({ added: 1, removed: 1, same: false })
    expect(rows.filter((r) => r.same).map((r) => r.label)).toEqual(['Start', 'Pick ideas', 'Save'])
  })

  it('notices a status change or different files even when the text matches', () => {
    const wf = makeWorkflow()
    const a = finished(makeRun(wf, { id: 'a' }), {}, { Save: ['scripts.md'] })
    const b = finished(makeRun(wf, { id: 'b' }), {}, { Save: ['scripts.md', 'hooks.md'] })
    b.nodes[stepId(wf, 'Pick ideas')]!.status = 'skipped'
    const changed = compareRuns(a, b)
      .filter((r) => !r.same)
      .map((r) => r.label)
    expect(changed).toEqual(['Pick ideas', 'Save'])
  })

  it('keeps steps only one run had, in a sensible place', () => {
    const wf = makeWorkflow()
    const a = finished(makeRun(wf, { id: 'a' }), {})
    const extra = createNode('agent', { label: 'Polish', position: { x: 500, y: 0 } })
    const save = wf.nodes.find((n) => n.label === 'Save')!
    const pick = wf.nodes.find((n) => n.label === 'Pick ideas')!
    const wf2 = {
      ...wf,
      nodes: [...wf.nodes, extra],
      edges: [
        ...wf.edges.filter((e) => e.target !== save.id),
        { id: 'e1', source: pick.id, target: extra.id },
        { id: 'e2', source: extra.id, target: save.id }
      ]
    }
    const b = finished(makeRun(wf2, { id: 'b' }), { Polish: 'Shiny' })
    const rows = compareRuns(a, b)
    expect(rows.map((r) => r.label)).toEqual([
      'Start',
      'Find ideas',
      'Pick ideas',
      'Polish',
      'Save'
    ])
    const polish = rows[3]!
    expect(polish.a.node).toBeUndefined()
    expect(polish.same).toBe(false)
    expect(compareRuns(b, a).map((r) => r.label)).toContain('Polish')
  })
})

describe('helpers', () => {
  it('compares JSON when a step has no text', () => {
    expect(outputText({ text: '', json: { a: 1 }, artifacts: [] })).toBe('{\n  "a": 1\n}')
    expect(outputText(undefined)).toBe('')
  })
  it('puts the older run first', () => {
    const wf = makeWorkflow()
    const x = makeRun(wf, { id: 'x', startedAt: '2026-12-25T12:00:00Z' })
    const y = makeRun(wf, { id: 'y', startedAt: '2026-12-25T09:00:00Z' })
    expect(orderPair(x, y).map((r) => r.id)).toEqual(['y', 'x'])
  })
})
