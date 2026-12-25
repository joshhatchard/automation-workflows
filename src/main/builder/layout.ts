import { topoSort } from '@shared/graph'
import type { NodeId, Workflow, XY } from '@shared/types'

/** Space between columns and rows, and the footprint we keep clear around a node. */
export const GAP_X = 320
export const GAP_Y = 160
const CLEAR_X = 260
const CLEAR_Y = 130

/**
 * Place AI-added steps left to right after the steps they follow, without
 * touching anything the user already placed. Small and dependency-free on
 * purpose (the canvas's "Tidy up" does a full re-layout when wanted).
 */
export function layoutNewNodes(wf: Workflow, addedIds: NodeId[]): Workflow {
  if (addedIds.length === 0) return wf
  const added = new Set(addedIds)
  const placed = new Map<NodeId, XY>()
  for (const n of wf.nodes) if (!added.has(n.id)) placed.set(n.id, n.position)

  const order = topoSort(wf) ?? wf.nodes.map((n) => n.id)
  const executableAdded = order.filter((id) => added.has(id))
  const notes = addedIds.filter((id) => !executableAdded.includes(id))

  const isFree = (p: XY): boolean =>
    [...placed.values()].every(
      (q) => Math.abs(q.x - p.x) >= CLEAR_X || Math.abs(q.y - p.y) >= CLEAR_Y
    )
  const freeSpot = (p: XY): XY => {
    const out = { ...p }
    while (!isFree(out)) out.y += GAP_Y
    return out
  }

  for (const id of executableAdded) {
    const parents = wf.edges
      .filter((e) => e.target === id)
      .map((e) => placed.get(e.source))
      .filter((p): p is XY => !!p)
    const children = wf.edges
      .filter((e) => e.source === id)
      .map((e) => placed.get(e.target))
      .filter((p): p is XY => !!p)
    let spot: XY
    if (parents.length) {
      spot = { x: Math.max(...parents.map((p) => p.x)) + GAP_X, y: avg(parents.map((p) => p.y)) }
    } else if (children.length) {
      spot = { x: Math.min(...children.map((p) => p.x)) - GAP_X, y: avg(children.map((p) => p.y)) }
    } else if (placed.size) {
      const all = [...placed.values()]
      spot = { x: Math.max(...all.map((p) => p.x)) + GAP_X, y: Math.min(...all.map((p) => p.y)) }
    } else {
      spot = { x: 0, y: 0 }
    }
    placed.set(id, freeSpot(round(spot)))
  }

  for (const id of notes) {
    const all = [...placed.values()]
    const spot = all.length
      ? { x: Math.min(...all.map((p) => p.x)), y: Math.min(...all.map((p) => p.y)) - GAP_Y * 1.5 }
      : { x: 0, y: -GAP_Y }
    placed.set(id, freeSpot(round(spot)))
  }

  return {
    ...wf,
    nodes: wf.nodes.map((n) => (added.has(n.id) ? { ...n, position: placed.get(n.id)! } : n))
  }
}

function avg(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length
}

function round(p: XY): XY {
  return { x: Math.round(p.x), y: Math.round(p.y) }
}
