import { describe, expect, it } from 'vitest'
import { createNode } from '@shared/factory'
import { buildReelsWorkflow } from '@shared/templates/reels'
import { edgeRunClass, toFlowEdges, toFlowNodes, type StepFlowNode } from './to-flow'

describe('toFlowNodes', () => {
  it('maps kinds to node types and marks selection', () => {
    const wf = buildReelsWorkflow()
    wf.nodes.push(createNode('note'))
    const first = wf.nodes[0]!.id
    const nodes = toFlowNodes({ workflow: wf, selected: new Set([first]) })
    expect(nodes).toHaveLength(wf.nodes.length)
    expect(nodes.find((n) => n.id === first)!.selected).toBe(true)
    expect(nodes.at(-1)!.type).toBe('note')
    expect(nodes[0]!.type).toBe('step')
  })

  it('keeps unchanged node objects between calls', () => {
    const wf = buildReelsWorkflow()
    const cache = new Map<string, StepFlowNode>()
    const a = toFlowNodes({ workflow: wf, selected: new Set() }, cache)
    const moved = wf.nodes[1]!.id
    const b = toFlowNodes(
      { workflow: wf, selected: new Set(), dragging: { [moved]: { x: 1, y: 1 } } },
      cache
    )
    expect(b[0]).toBe(a[0])
    expect(b[1]).not.toBe(a[1])
    expect(b[1]!.position).toEqual({ x: 1, y: 1 })
  })

  it('forgets deleted nodes', () => {
    const wf = buildReelsWorkflow()
    const cache = new Map<string, StepFlowNode>()
    toFlowNodes({ workflow: wf, selected: new Set() }, cache)
    toFlowNodes({ workflow: { ...wf, nodes: wf.nodes.slice(0, 2) }, selected: new Set() }, cache)
    expect(cache.size).toBe(2)
  })
})

describe('edges', () => {
  it('animates edges into running or waiting steps', () => {
    expect(edgeRunClass('succeeded', 'running').animated).toBe(true)
    expect(edgeRunClass('succeeded', 'waiting_input').animated).toBe(true)
    expect(edgeRunClass('succeeded', 'succeeded').className).toBe('fb-edge-done')
    expect(edgeRunClass(undefined, undefined)).toEqual({ animated: false })
  })

  it('maps workflow edges with selection', () => {
    const wf = buildReelsWorkflow()
    const id = wf.edges[0]!.id
    const edges = toFlowEdges(wf.edges, new Set([id]))
    expect(edges[0]!.selected).toBe(true)
    expect(edges[1]!.selected).toBe(false)
  })
})
