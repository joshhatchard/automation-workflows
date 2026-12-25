import type { Edge, Node } from '@xyflow/react'
import type { NodeId, NodeRunStatus, Workflow, WorkflowEdge, WorkflowNode, XY } from '@shared/types'
import { NOTE_SIZE, SECTION_SIZE } from './kinds'
import { isSection } from './ops'

/** Data carried by every canvas node. Run status is read by the node itself from the run store. */
export type StepNodeData = {
  node: WorkflowNode
  /** Validation problems for this step (from validateWorkflow). */
  issues?: { level: 'error' | 'warning'; message: string }[]
}

export type StepFlowNode = Node<StepNodeData, 'step' | 'note' | 'section'>

interface ToFlowInput {
  workflow: Workflow
  selected: ReadonlySet<NodeId>
  /** Live positions while a drag is in progress. */
  dragging?: Record<NodeId, XY>
  /** Sizes React Flow measured, so nodes don't re-measure on every change. */
  measured?: Record<NodeId, { width: number; height: number }>
  /** Live sizes while a note is being resized. */
  resizing?: Record<NodeId, { width: number; height: number }>
  issues?: Map<NodeId, NonNullable<StepNodeData['issues']>>
  /** AI preview marks: adds a class per node (fb-preview-added / changed / removed). */
  marks?: Map<NodeId, string>
}

/**
 * Workflow nodes -> React Flow nodes. `cache` keeps the previous objects so
 * unchanged nodes keep their identity (React Flow skips them).
 */
export function toFlowNodes(
  input: ToFlowInput,
  cache: Map<NodeId, StepFlowNode> = new Map()
): StepFlowNode[] {
  const out: StepFlowNode[] = []
  const seen = new Set<NodeId>()
  for (const n of input.workflow.nodes) {
    seen.add(n.id)
    const position = input.dragging?.[n.id] ?? n.position
    const selected = input.selected.has(n.id)
    const measured = input.measured?.[n.id]
    const issues = input.issues?.get(n.id)
    const section = isSection(n)
    const size =
      input.resizing?.[n.id] ??
      (n.kind === 'note' ? (n.size ?? (section ? SECTION_SIZE : NOTE_SIZE)) : undefined)
    const mark = input.marks?.get(n.id)
    const className =
      [section && 'fb-section-node', mark && `fb-preview-${mark}`].filter(Boolean).join(' ') ||
      undefined
    const prev = cache.get(n.id)
    if (
      prev &&
      prev.data.node === n &&
      prev.selected === selected &&
      prev.position.x === position.x &&
      prev.position.y === position.y &&
      prev.measured?.width === measured?.width &&
      prev.measured?.height === measured?.height &&
      prev.className === className &&
      prev.width === size?.width &&
      prev.height === size?.height &&
      sameIssues(prev.data.issues, issues)
    ) {
      out.push(prev)
      continue
    }
    const next: StepFlowNode = {
      id: n.id,
      type: section ? 'section' : n.kind === 'note' ? 'note' : 'step',
      position: { x: position.x, y: position.y },
      data: { node: n, issues },
      selected,
      ...(className ? { className } : {}),
      ...(measured ? { measured } : {}),
      ...(size ? { width: size.width, height: size.height } : {}),
      ...(n.kind === 'note' ? { zIndex: section ? -2 : -1 } : {}),
      // a section is dragged by its label only, so the canvas inside it stays free for selecting
      ...(section ? { dragHandle: '.fb-section-handle' } : {})
    }
    cache.set(n.id, next)
    out.push(next)
  }
  for (const id of [...cache.keys()]) if (!seen.has(id)) cache.delete(id)
  return out
}

function sameIssues(a: StepNodeData['issues'], b: StepNodeData['issues']): boolean {
  if (a === b) return true
  if (!a || !b || a.length !== b.length) return false
  return a.every((x, i) => x.level === b[i]!.level && x.message === b[i]!.message)
}

/** Edge look for the active run: animated while data flows into a running step. */
export function edgeRunClass(
  sourceStatus: NodeRunStatus | undefined,
  targetStatus: NodeRunStatus | undefined
): { animated: boolean; className?: string } {
  if (targetStatus === 'running' || targetStatus === 'waiting_input')
    return { animated: true, className: 'fb-edge-active' }
  if (sourceStatus === 'succeeded' && targetStatus === 'succeeded')
    return { animated: false, className: 'fb-edge-done' }
  if (targetStatus === 'skipped' || targetStatus === 'cancelled')
    return { animated: false, className: 'fb-edge-muted' }
  return { animated: false }
}

export function toFlowEdges(
  edges: WorkflowEdge[],
  selected: ReadonlySet<string>,
  statuses?: Record<NodeId, NodeRunStatus | undefined>,
  marks?: Map<string, 'added' | 'removed'>
): Edge[] {
  return edges.map((e) => {
    const mark = marks?.get(e.id)
    return {
      id: e.id,
      source: e.source,
      target: e.target,
      selected: selected.has(e.id),
      label: e.label,
      ...(mark
        ? { animated: mark === 'added', className: `fb-preview-edge-${mark}` }
        : edgeRunClass(statuses?.[e.source], statuses?.[e.target]))
    }
  })
}
