import { describe, expect, it } from 'vitest'
import { createEdge, createNode, createWorkflow } from './factory'
import { applyPatch } from './patch'

describe('applyPatch', () => {
  it('adds, updates and removes', () => {
    const wf = createWorkflow()
    const start = wf.nodes[0]!
    const a = createNode('agent', { label: 'Writer' })
    const e = createEdge(start.id, a.id)
    const next = applyPatch(wf, {
      summary: 's',
      ops: [
        { op: 'addNode', node: a },
        { op: 'addEdge', edge: e },
        { op: 'updateNode', id: a.id, changes: { label: 'Scriptwriter' } },
        { op: 'setMeta', name: 'Reels' }
      ]
    })
    expect(next.nodes.find((n) => n.id === a.id)?.label).toBe('Scriptwriter')
    expect(next.edges).toHaveLength(1)
    expect(next.name).toBe('Reels')
    const removed = applyPatch(next, { summary: 's', ops: [{ op: 'removeNode', id: a.id }] })
    expect(removed.edges).toHaveLength(0)
    expect(wf.nodes).toHaveLength(1) // original untouched
  })
})
