import { describe, expect, it } from 'vitest'
import { createEdge, createNode, createWorkflow } from '@shared/factory'
import { diffWorkflows } from './diff'
import { previewElements } from './PreviewFlow'

describe('previewElements', () => {
  it('marks new steps and keeps removed ones as faded ghosts', () => {
    const base = createWorkflow()
    const old = createNode('agent', { label: 'Old', position: { x: 300, y: 0 } })
    base.nodes.push(old)
    base.edges.push(createEdge(base.nodes[0]!.id, old.id))
    const fresh = createNode('agent', { label: 'Fresh', position: { x: 300, y: 0 } })
    const next = {
      ...base,
      nodes: [base.nodes[0]!, fresh],
      edges: [createEdge(base.nodes[0]!.id, fresh.id)]
    }
    const p = {
      workflowId: base.id,
      base,
      workflow: next,
      notes: '',
      prompt: '',
      newSkills: [],
      newTools: [],
      diff: diffWorkflows(base, next)
    }
    const { nodes, edges } = previewElements(p)
    expect(nodes.find((n) => n.id === fresh.id)?.className).toBe('preview-added')
    expect(nodes.find((n) => n.id === `removed:${old.id}`)?.className).toBe('preview-removed')
    expect(edges.find((e) => e.target === fresh.id)?.animated).toBe(true)
    expect(edges.find((e) => e.target === `removed:${old.id}`)).toBeTruthy()
  })
})
