import { createEdge, createNode } from '@shared/factory'
import { outgoing, wouldCreateCycle } from '@shared/graph'
import { newId } from '@shared/ids'
import { uniqueKey } from '@shared/keys'
import type { NodeId, NodeKind, Workflow, WorkflowEdge, WorkflowNode, XY } from '@shared/types'
import { NODE_HEIGHT, NODE_WIDTH, NOTE_SIZE, SECTION_SIZE } from './kinds'

/**
 * Pure edits on a workflow. Every function returns a new workflow (or the
 * same one when nothing changed) so the canvas can hand them straight to
 * `useWorkflowStore.update`.
 */

/** Horizontal gap between a step and the step added after it. */
export const STEP_GAP_X = 80
/** Vertical gap between siblings. */
export const STEP_GAP_Y = 40
/** Offset for pasted and duplicated steps. */
export const PASTE_OFFSET = 40

export function nodeSize(n: WorkflowNode): { width: number; height: number } {
  if (n.size) return n.size
  if (n.kind === 'note') return isSection(n) ? SECTION_SIZE : NOTE_SIZE
  return { width: NODE_WIDTH, height: NODE_HEIGHT }
}

/** A note drawn as a labelled frame around a group of steps. */
export function isSection(n: WorkflowNode): boolean {
  return n.kind === 'note' && n.config.style === 'section'
}

const takenKeys = (wf: Workflow): string[] => wf.nodes.map((n) => n.key)

/** Can a connection go from `source` to `target`? Returns a plain-words reason when it can't. */
export function connectionProblem(
  wf: Pick<Workflow, 'nodes' | 'edges'>,
  source: NodeId,
  target: NodeId
): string | null {
  const s = wf.nodes.find((n) => n.id === source)
  const t = wf.nodes.find((n) => n.id === target)
  if (!s || !t) return 'That step no longer exists.'
  if (source === target) return "A step can't feed itself."
  if (s.kind === 'note' || t.kind === 'note') return "Notes don't connect to steps."
  if (t.kind === 'trigger') return 'Nothing can come before the start step.'
  if (wf.edges.some((e) => e.source === source && e.target === target))
    return 'These steps are already connected.'
  if (wouldCreateCycle(wf, source, target)) return 'That would make the steps loop.'
  return null
}

export function connect(wf: Workflow, source: NodeId, target: NodeId): Workflow {
  if (connectionProblem(wf, source, target)) return wf
  return { ...wf, edges: [...wf.edges, createEdge(source, target)] }
}

/** Where a new step after `source` should go: to its right, below any existing children. */
export function positionAfter(wf: Workflow, sourceId: NodeId): XY {
  const source = wf.nodes.find((n) => n.id === sourceId)
  if (!source) return { x: 0, y: 0 }
  const x = source.position.x + nodeSize(source).width + STEP_GAP_X
  const children = outgoing(wf, sourceId)
    .map((e) => wf.nodes.find((n) => n.id === e.target))
    .filter((n): n is WorkflowNode => !!n)
  if (children.length === 0) return { x, y: source.position.y }
  const lowest = Math.max(...children.map((c) => c.position.y + nodeSize(c).height))
  return { x, y: lowest + STEP_GAP_Y }
}

export interface AddResult {
  workflow: Workflow
  nodeId: NodeId
}

/** Add a new step of `kind` at `position`, optionally connected after `afterId`. */
export function addStep(
  wf: Workflow,
  kind: NodeKind,
  opts: { position?: XY; afterId?: NodeId | null } = {}
): AddResult {
  const after = opts.afterId ? wf.nodes.find((n) => n.id === opts.afterId) : undefined
  const canChain = after && after.kind !== 'note' && kind !== 'note' && kind !== 'trigger'
  const position = opts.position ?? (after ? positionAfter(wf, after.id) : { x: 0, y: 0 })
  const node = createNode(kind, { position, takenKeys: takenKeys(wf) })
  const edges = canChain ? [...wf.edges, createEdge(after.id, node.id)] : wf.edges
  return { workflow: { ...wf, nodes: [...wf.nodes, node], edges }, nodeId: node.id }
}

/** The start step can't be deleted; everything else can. */
export function deletable(n: WorkflowNode): boolean {
  return n.kind !== 'trigger'
}

/** Delete nodes (and their edges) and edges by id. The start step is kept. */
export function removeElements(
  wf: Workflow,
  nodeIds: Iterable<NodeId>,
  edgeIds: Iterable<string> = []
): Workflow {
  const kill = new Set(
    [...nodeIds].filter((id) => {
      const n = wf.nodes.find((x) => x.id === id)
      return n && deletable(n)
    })
  )
  const killEdges = new Set(edgeIds)
  if (kill.size === 0 && killEdges.size === 0) return wf
  return {
    ...wf,
    nodes: wf.nodes.filter((n) => !kill.has(n.id)),
    edges: wf.edges.filter(
      (e) => !killEdges.has(e.id) && !kill.has(e.source) && !kill.has(e.target)
    )
  }
}

/** Move nodes. `positions` maps node id to its new top-left corner. */
export function moveNodes(wf: Workflow, positions: Record<NodeId, XY>): Workflow {
  let changed = false
  const nodes = wf.nodes.map((n) => {
    const p = positions[n.id]
    if (!p || (p.x === n.position.x && p.y === n.position.y)) return n
    changed = true
    return { ...n, position: { x: p.x, y: p.y } }
  })
  return changed ? { ...wf, nodes } : wf
}

/** What goes on the canvas clipboard: some nodes and the edges between them. */
export interface ClipboardPayload {
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
}

/** Copy the selected steps. The start step is left out (a workflow has exactly one). */
export function copyElements(wf: Workflow, nodeIds: Iterable<NodeId>): ClipboardPayload | null {
  const ids = new Set(nodeIds)
  const nodes = wf.nodes.filter((n) => ids.has(n.id) && n.kind !== 'trigger')
  if (nodes.length === 0) return null
  const kept = new Set(nodes.map((n) => n.id))
  const edges = wf.edges.filter((e) => kept.has(e.source) && kept.has(e.target))
  return structuredClone({ nodes, edges })
}

/**
 * Paste a clipboard payload: fresh ids, unique keys, offset by `offset`
 * (or placed with its top-left corner at `at`). Returns the new node ids.
 */
export function pasteElements(
  wf: Workflow,
  payload: ClipboardPayload,
  opts: { offset?: XY; at?: XY } = {}
): { workflow: Workflow; nodeIds: NodeId[] } {
  const src = structuredClone(payload)
  const minX = Math.min(...src.nodes.map((n) => n.position.x))
  const minY = Math.min(...src.nodes.map((n) => n.position.y))
  const dx = opts.at ? opts.at.x - minX : (opts.offset?.x ?? PASTE_OFFSET)
  const dy = opts.at ? opts.at.y - minY : (opts.offset?.y ?? PASTE_OFFSET)
  const keys = takenKeys(wf)
  const idMap = new Map<string, string>()
  const nodes = src.nodes.map((n) => {
    const id = newId()
    idMap.set(n.id, id)
    const key = n.kind === 'note' ? n.key : uniqueKey(n.key, keys)
    keys.push(key)
    return { ...n, id, key, position: { x: n.position.x + dx, y: n.position.y + dy } }
  })
  const edges = src.edges
    .filter((e) => idMap.has(e.source) && idMap.has(e.target))
    .map((e) => ({ ...e, id: newId(), source: idMap.get(e.source)!, target: idMap.get(e.target)! }))
  return {
    workflow: { ...wf, nodes: [...wf.nodes, ...nodes], edges: [...wf.edges, ...edges] },
    nodeIds: nodes.map((n) => n.id)
  }
}

/** Duplicate in place = copy then paste with the usual offset. */
export function duplicateElements(
  wf: Workflow,
  nodeIds: Iterable<NodeId>
): { workflow: Workflow; nodeIds: NodeId[] } {
  const payload = copyElements(wf, nodeIds)
  if (!payload) return { workflow: wf, nodeIds: [] }
  return pasteElements(wf, payload)
}
