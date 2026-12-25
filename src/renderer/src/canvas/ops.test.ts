import { describe, expect, it } from 'vitest'
import { createEdge, createNode, createWorkflow } from '@shared/factory'
import { buildReelsWorkflow } from '@shared/templates/reels'
import type { Workflow } from '@shared/types'
import {
  addStep,
  connect,
  connectionProblem,
  copyElements,
  duplicateElements,
  moveNodes,
  pasteElements,
  positionAfter,
  removeElements,
  STEP_GAP_X
} from './ops'
import { NODE_WIDTH } from './kinds'

function chain(): { wf: Workflow; a: string; b: string; start: string } {
  const wf = createWorkflow('t')
  const start = wf.nodes[0]!
  const a = createNode('agent', { position: { x: 340, y: 0 }, takenKeys: ['start'] })
  const b = createNode('output', { position: { x: 680, y: 0 }, takenKeys: ['start', a.key] })
  wf.nodes.push(a, b)
  wf.edges.push(createEdge(start.id, a.id), createEdge(a.id, b.id))
  return { wf, a: a.id, b: b.id, start: start.id }
}

describe('connect', () => {
  it('adds an edge between two steps', () => {
    const { wf, start, b } = chain()
    const next = connect(wf, start, b)
    expect(next.edges).toHaveLength(3)
  })

  it('blocks cycles, self links, duplicates, notes and edges into the start step', () => {
    const { wf, start, a, b } = chain()
    const note = createNode('note')
    wf.nodes.push(note)
    expect(connectionProblem(wf, b, a)).toMatch(/loop/)
    expect(connectionProblem(wf, a, a)).toMatch(/itself/)
    expect(connectionProblem(wf, start, a)).toMatch(/already/)
    expect(connectionProblem(wf, a, note.id)).toMatch(/Notes/)
    expect(connectionProblem(wf, a, start)).toMatch(/start/)
    expect(connect(wf, b, a)).toBe(wf)
  })
})

describe('addStep', () => {
  it('adds the next step to the right of the source and connects it', () => {
    const { wf, b } = chain()
    const src = wf.nodes.find((n) => n.id === b)!
    const { workflow, nodeId } = addStep(wf, 'agent', { afterId: b })
    const added = workflow.nodes.find((n) => n.id === nodeId)!
    expect(added.kind).toBe('agent')
    expect(added.position).toEqual({ x: src.position.x + NODE_WIDTH + STEP_GAP_X, y: 0 })
    expect(workflow.edges.some((e) => e.source === b && e.target === nodeId)).toBe(true)
  })

  it('stacks a second child below the first', () => {
    const { wf, start } = chain()
    const p = positionAfter(wf, start)
    expect(p.y).toBeGreaterThan(0)
  })

  it('gives the new step a unique key', () => {
    const { wf, a } = chain()
    const r1 = addStep(wf, 'agent', { afterId: a })
    const r2 = addStep(r1.workflow, 'agent', { afterId: a })
    const keys = r2.workflow.nodes.map((n) => n.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('never connects notes', () => {
    const { wf, a } = chain()
    const { workflow } = addStep(wf, 'note', { afterId: a, position: { x: 5, y: 5 } })
    expect(workflow.edges).toHaveLength(wf.edges.length)
  })
})

describe('removeElements', () => {
  it('removes nodes with their edges and keeps the start step', () => {
    const { wf, start, a } = chain()
    const next = removeElements(wf, [a, start])
    expect(next.nodes.map((n) => n.id)).toContain(start)
    expect(next.nodes.map((n) => n.id)).not.toContain(a)
    expect(next.edges).toHaveLength(0)
  })

  it('removes edges by id', () => {
    const { wf } = chain()
    const next = removeElements(wf, [], [wf.edges[0]!.id])
    expect(next.edges).toHaveLength(1)
  })

  it('returns the same workflow when nothing goes', () => {
    const { wf, start } = chain()
    expect(removeElements(wf, [start])).toBe(wf)
  })
})

describe('moveNodes', () => {
  it('moves only changed nodes', () => {
    const { wf, a } = chain()
    const next = moveNodes(wf, { [a]: { x: 1, y: 2 } })
    expect(next.nodes.find((n) => n.id === a)!.position).toEqual({ x: 1, y: 2 })
    expect(moveNodes(next, { [a]: { x: 1, y: 2 } })).toBe(next)
  })
})

describe('copy, paste, duplicate', () => {
  it('copies steps and the edges between them, but not the start step', () => {
    const { wf, start, a, b } = chain()
    const clip = copyElements(wf, [start, a, b])!
    expect(clip.nodes.map((n) => n.kind)).toEqual(['agent', 'output'])
    expect(clip.edges).toHaveLength(1)
  })

  it('pastes with fresh ids, unique keys and an offset', () => {
    const { wf, a, b } = chain()
    const clip = copyElements(wf, [a, b])!
    const { workflow, nodeIds } = pasteElements(wf, clip)
    expect(nodeIds).toHaveLength(2)
    const pasted = workflow.nodes.filter((n) => nodeIds.includes(n.id))
    expect(pasted.every((n) => !wf.nodes.some((o) => o.id === n.id))).toBe(true)
    const keys = workflow.nodes.map((n) => n.key)
    expect(new Set(keys).size).toBe(keys.length)
    expect(pasted[0]!.position.x).toBe(340 + 40)
    const newEdge = workflow.edges.at(-1)!
    expect(nodeIds).toContain(newEdge.source)
    expect(nodeIds).toContain(newEdge.target)
  })

  it('pastes at a point', () => {
    const { wf, a } = chain()
    const { workflow, nodeIds } = pasteElements(wf, copyElements(wf, [a])!, { at: { x: 7, y: 9 } })
    expect(workflow.nodes.find((n) => n.id === nodeIds[0])!.position).toEqual({ x: 7, y: 9 })
  })

  it('does not share config objects with the original', () => {
    const { wf, a } = chain()
    const { workflow, nodeIds } = duplicateElements(wf, [a])
    const copy = workflow.nodes.find((n) => n.id === nodeIds[0])!
    const orig = workflow.nodes.find((n) => n.id === a)!
    expect(copy.config).not.toBe(orig.config)
    expect(copy.config).toEqual(orig.config)
  })

  it('duplicates the reels template without breaking keys', () => {
    const wf = buildReelsWorkflow()
    const { workflow } = duplicateElements(
      wf,
      wf.nodes.map((n) => n.id)
    )
    const keys = workflow.nodes.filter((n) => n.kind !== 'note').map((n) => n.key)
    expect(new Set(keys).size).toBe(keys.length)
    expect(workflow.nodes.filter((n) => n.kind === 'trigger')).toHaveLength(1)
  })
})
