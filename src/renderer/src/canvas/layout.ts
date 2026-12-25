import dagre from '@dagrejs/dagre'
import type { NodeId, Workflow, XY } from '@shared/types'
import { nodeSize } from './ops'

export interface TidyOptions {
  /** Real rendered sizes, when known (React Flow measures them). */
  sizes?: Record<NodeId, { width: number; height: number } | undefined>
  /** Gap between columns. */
  rankSep?: number
  /** Gap between steps in the same column. */
  nodeSep?: number
}

/**
 * "Tidy up": lay steps out left to right with dagre. Notes stay where they
 * are. The result keeps the top-left corner of the tidied steps where it was,
 * so the drawing doesn't jump across the canvas.
 * Returns new top-left positions keyed by node id.
 */
export function tidyPositions(wf: Workflow, opts: TidyOptions = {}): Record<NodeId, XY> {
  const steps = wf.nodes.filter((n) => n.kind !== 'note')
  if (steps.length === 0) return {}
  const size = (id: NodeId): { width: number; height: number } => {
    const n = steps.find((s) => s.id === id)!
    return opts.sizes?.[id] ?? nodeSize(n)
  }

  const g = new dagre.graphlib.Graph()
  g.setGraph({ rankdir: 'LR', ranksep: opts.rankSep ?? 80, nodesep: opts.nodeSep ?? 40 })
  g.setDefaultEdgeLabel(() => ({}))
  // stable input order: top-to-bottom, then left-to-right, so siblings keep their order
  const ordered = [...steps].sort(
    (a, b) => a.position.y - b.position.y || a.position.x - b.position.x
  )
  for (const n of ordered) g.setNode(n.id, { ...size(n.id) })
  const ids = new Set(steps.map((n) => n.id))
  for (const e of wf.edges)
    if (ids.has(e.source) && ids.has(e.target)) g.setEdge(e.source, e.target)
  dagre.layout(g)

  const raw: Record<NodeId, XY> = {}
  for (const n of steps) {
    const p = g.node(n.id) as { x: number; y: number }
    const s = size(n.id)
    raw[n.id] = { x: p.x - s.width / 2, y: p.y - s.height / 2 }
  }
  const oldX = Math.min(...steps.map((n) => n.position.x))
  const oldY = Math.min(...steps.map((n) => n.position.y))
  const newX = Math.min(...Object.values(raw).map((p) => p.x))
  const newY = Math.min(...Object.values(raw).map((p) => p.y))
  const out: Record<NodeId, XY> = {}
  for (const [id, p] of Object.entries(raw)) {
    out[id] = { x: Math.round(p.x - newX + oldX), y: Math.round(p.y - newY + oldY) }
  }
  return out
}
