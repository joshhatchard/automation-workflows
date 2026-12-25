import { describe, expect, it } from 'vitest'
import { createEdge, createNode, createWorkflow } from './factory'
import { ancestors, topoSort, validateWorkflow, wouldCreateCycle } from './graph'

function chain() {
  const wf = createWorkflow()
  const a = createNode('agent', {
    label: 'A',
    position: { x: 100, y: 0 },
    config: { instructions: 'x' }
  })
  const b = createNode('agent', {
    label: 'B',
    position: { x: 200, y: 0 },
    config: { instructions: 'x' }
  })
  const note = createNode('note', { position: { x: 0, y: 500 } })
  wf.nodes.push(a, b, note)
  wf.edges.push(createEdge(wf.nodes[0]!.id, a.id), createEdge(a.id, b.id))
  return { wf, a, b }
}

describe('graph', () => {
  it('sorts topologically and ignores notes', () => {
    const { wf, a, b } = chain()
    expect(topoSort(wf)).toEqual([wf.nodes[0]!.id, a.id, b.id])
  })
  it('detects cycles', () => {
    const { wf, a, b } = chain()
    expect(wouldCreateCycle(wf, b.id, a.id)).toBe(true)
    expect(wouldCreateCycle(wf, a.id, b.id)).toBe(false)
    wf.edges.push(createEdge(b.id, a.id))
    expect(topoSort(wf)).toBeNull()
    expect(validateWorkflow(wf).some((i) => i.message.includes('loop'))).toBe(true)
  })
  it('finds ancestors', () => {
    const { wf, a, b } = chain()
    expect(ancestors(wf, b.id)).toEqual([a.id, wf.nodes[0]!.id])
  })
  it('a fresh chain has no errors', () => {
    expect(validateWorkflow(chain().wf).filter((i) => i.level === 'error')).toEqual([])
  })
  it('flags duplicate keys', () => {
    const { wf, a, b } = chain()
    b.key = a.key
    expect(validateWorkflow(wf).some((i) => i.message.includes('share the key'))).toBe(true)
  })
})
