import { createNode } from '@shared/factory'
import type { NodeId, Workflow, WorkflowNode, XY } from '@shared/types'
import { SECTION_HEADER, SECTION_PAD, SECTION_SIZE } from './kinds'
import { isSection, nodeSize } from './ops'

type Sizes = Record<NodeId, { width: number; height: number } | undefined>

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

const rectOf = (n: WorkflowNode, sizes?: Sizes): Rect => ({
  ...n.position,
  ...(sizes?.[n.id] ?? nodeSize(n))
})

const contains = (outer: Rect, inner: Rect): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height

function boundsAround(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x)) - SECTION_PAD
  const y = Math.min(...rects.map((r) => r.y)) - SECTION_PAD - SECTION_HEADER
  const right = Math.max(...rects.map((r) => r.x + r.width)) + SECTION_PAD
  const bottom = Math.max(...rects.map((r) => r.y + r.height)) + SECTION_PAD
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(right - x),
    height: Math.round(bottom - y)
  }
}

/**
 * Put a labelled section around the given nodes (Figma's "frame selection").
 * With no nodes, an empty section goes at `at` (its top-left corner).
 */
export function frameNodes(
  wf: Workflow,
  nodeIds: Iterable<NodeId>,
  opts: { sizes?: Sizes; at?: XY; label?: string } = {}
): { workflow: Workflow; nodeId: NodeId } {
  const ids = new Set(nodeIds)
  const members = wf.nodes.filter((n) => ids.has(n.id))
  const box = members.length
    ? boundsAround(members.map((n) => rectOf(n, opts.sizes)))
    : { ...(opts.at ?? { x: 0, y: 0 }), ...SECTION_SIZE }
  const section = createNode('note', {
    label: opts.label ?? 'Section',
    position: { x: box.x, y: box.y },
    takenKeys: wf.nodes.map((n) => n.key),
    config: { text: opts.label ?? 'Section', style: 'section' }
  })
  section.size = { width: box.width, height: box.height }
  // sections go first so they draw behind everything else
  return { workflow: { ...wf, nodes: [section, ...wf.nodes] }, nodeId: section.id }
}

/** Nodes that sit fully inside a section (these move with it). */
export function sectionMembers(wf: Workflow, sectionId: NodeId, sizes?: Sizes): NodeId[] {
  const section = wf.nodes.find((n) => n.id === sectionId)
  if (!section || !isSection(section)) return []
  const box = rectOf(section, sizes)
  return wf.nodes
    .filter((n) => n.id !== sectionId && contains(box, rectOf(n, sizes)))
    .filter((n) => !isSection(n) || rectOf(n, sizes).width < box.width)
    .map((n) => n.id)
}

/** Members of every section, keyed by section id. */
export function allSectionMembers(wf: Workflow, sizes?: Sizes): Record<NodeId, NodeId[]> {
  const out: Record<NodeId, NodeId[]> = {}
  for (const n of wf.nodes) if (isSection(n)) out[n.id] = sectionMembers(wf, n.id, sizes)
  return out
}

/**
 * Resize sections to fit the nodes they held before (used after tidy up,
 * which moves steps around). Empty sections stay as they are.
 */
export function refitSections(
  wf: Workflow,
  members: Record<NodeId, NodeId[]>,
  sizes?: Sizes
): Workflow {
  let changed = false
  const nodes = wf.nodes.map((n) => {
    const ids = members[n.id]
    if (!isSection(n) || !ids?.length) return n
    const inside = wf.nodes.filter((m) => ids.includes(m.id))
    if (!inside.length) return n
    const box = boundsAround(inside.map((m) => rectOf(m, sizes)))
    changed = true
    return {
      ...n,
      position: { x: box.x, y: box.y },
      size: { width: box.width, height: box.height }
    }
  })
  return changed ? { ...wf, nodes } : wf
}
