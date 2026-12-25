import { describe, expect, it } from 'vitest'
import { createEdge, createNode, createWorkflow } from '@shared/factory'
import { buildReelsWorkflow } from '@shared/templates/reels'
import { tidyPositions } from './layout'
import { NODE_WIDTH } from './kinds'

describe('tidyPositions', () => {
  it('lays a chain out left to right', () => {
    const wf = createWorkflow()
    const start = wf.nodes[0]!
    const a = createNode('agent', { position: { x: 0, y: 500 }, takenKeys: ['start'] })
    const b = createNode('output', { position: { x: -300, y: 900 }, takenKeys: ['start', 'agent'] })
    wf.nodes.push(a, b)
    wf.edges.push(createEdge(start.id, a.id), createEdge(a.id, b.id))
    const pos = tidyPositions(wf)
    expect(pos[start.id]!.x).toBeLessThan(pos[a.id]!.x)
    expect(pos[a.id]!.x).toBeLessThan(pos[b.id]!.x)
    expect(pos[a.id]!.x - pos[start.id]!.x).toBeGreaterThanOrEqual(NODE_WIDTH)
    // a straight chain sits on one row
    expect(pos[start.id]!.y).toBe(pos[a.id]!.y)
    expect(pos[a.id]!.y).toBe(pos[b.id]!.y)
  })

  it('keeps the top-left corner of the drawing in place', () => {
    const wf = createWorkflow()
    wf.nodes[0]!.position = { x: 100, y: 200 }
    const a = createNode('agent', { position: { x: 900, y: 900 }, takenKeys: ['start'] })
    wf.nodes.push(a)
    wf.edges.push(createEdge(wf.nodes[0]!.id, a.id))
    const pos = tidyPositions(wf)
    const minX = Math.min(...Object.values(pos).map((p) => p.x))
    const minY = Math.min(...Object.values(pos).map((p) => p.y))
    expect(minX).toBe(100)
    expect(minY).toBe(200)
  })

  it('leaves notes alone and gives every step a position', () => {
    const wf = buildReelsWorkflow()
    wf.nodes.push(createNode('note', { position: { x: 5, y: 5 } }))
    const pos = tidyPositions(wf)
    const steps = wf.nodes.filter((n) => n.kind !== 'note')
    expect(Object.keys(pos).sort()).toEqual(steps.map((n) => n.id).sort())
  })

  it('does not overlap siblings', () => {
    const wf = createWorkflow()
    const start = wf.nodes[0]!
    const kids = [1, 2, 3].map((i) =>
      createNode('agent', { position: { x: 0, y: 0 }, takenKeys: [`k${i}`], label: `Kid ${i}` })
    )
    wf.nodes.push(...kids)
    for (const k of kids) wf.edges.push(createEdge(start.id, k.id))
    const pos = tidyPositions(wf, {
      sizes: Object.fromEntries(kids.map((k) => [k.id, { width: 260, height: 100 }]))
    })
    const ys = kids.map((k) => pos[k.id]!.y).sort((a, b) => a - b)
    expect(ys[1]! - ys[0]!).toBeGreaterThanOrEqual(100)
    expect(ys[2]! - ys[1]!).toBeGreaterThanOrEqual(100)
  })
})
