import { describe, expect, it } from 'vitest'
import { createEdge, createNode, createWorkflow } from '@shared/factory'
import { GAP_X, layoutNewNodes } from './layout'

describe('layoutNewNodes', () => {
  it('fans new siblings out below each other and leaves existing steps alone', () => {
    const wf = createWorkflow()
    const start = wf.nodes[0]!
    start.position = { x: 100, y: 50 }
    const a = createNode('agent', { label: 'A' })
    const b = createNode('agent', { label: 'B' })
    const join = createNode('output', { label: 'Join' })
    wf.nodes.push(a, b, join)
    wf.edges.push(
      createEdge(start.id, a.id),
      createEdge(start.id, b.id),
      createEdge(a.id, join.id),
      createEdge(b.id, join.id)
    )
    const out = layoutNewNodes(wf, [a.id, b.id, join.id])
    const pos = (id: string) => out.nodes.find((n) => n.id === id)!.position
    expect(pos(start.id)).toEqual({ x: 100, y: 50 })
    expect(pos(a.id).x).toBe(100 + GAP_X)
    expect(pos(b.id).x).toBe(100 + GAP_X)
    expect(pos(a.id).y).not.toBe(pos(b.id).y)
    expect(pos(join.id).x).toBe(100 + 2 * GAP_X)
  })

  it('puts new notes above the flow', () => {
    const wf = createWorkflow()
    const note = createNode('note', { label: 'Read me' })
    wf.nodes.push(note)
    const out = layoutNewNodes(wf, [note.id])
    expect(out.nodes.find((n) => n.id === note.id)!.position.y).toBeLessThan(0)
  })

  it('returns the same workflow when nothing was added', () => {
    const wf = createWorkflow()
    expect(layoutNewNodes(wf, [])).toBe(wf)
  })
})
