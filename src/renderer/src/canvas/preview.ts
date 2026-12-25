import type { EdgeId, NodeId, Workflow } from '@shared/types'
import type { Proposal } from '@/builder'

export type PreviewMark = 'added' | 'changed' | 'removed'

export interface PreviewDisplay {
  /** The proposed workflow with removed steps and connections put back, so they can show faded. */
  workflow: Workflow
  nodeMarks: Map<NodeId, PreviewMark>
  edgeMarks: Map<EdgeId, 'added' | 'removed'>
}

/** What the main canvas draws while an AI change waits for Apply or Discard. */
export function previewDisplay(p: Proposal): PreviewDisplay {
  const nodeMarks = new Map<NodeId, PreviewMark>()
  const edgeMarks = new Map<EdgeId, 'added' | 'removed'>()
  for (const id of p.diff.added) nodeMarks.set(id, 'added')
  for (const id of p.diff.changed) nodeMarks.set(id, 'changed')
  for (const n of p.diff.removed) nodeMarks.set(n.id, 'removed')
  for (const id of p.diff.addedEdges) edgeMarks.set(id, 'added')
  const present = new Set(p.workflow.nodes.map((n) => n.id))
  const removedNodes = p.diff.removed.filter((n) => !present.has(n.id))
  const edgeIds = new Set(p.workflow.edges.map((e) => e.id))
  const removedEdges = p.diff.removedEdges.filter((e) => !edgeIds.has(e.id))
  for (const e of removedEdges) edgeMarks.set(e.id, 'removed')
  return {
    workflow: {
      ...p.workflow,
      nodes: [...p.workflow.nodes, ...removedNodes],
      edges: [...p.workflow.edges, ...removedEdges]
    },
    nodeMarks,
    edgeMarks
  }
}

/** Counts for the banner, in plain words. */
export function previewSummary(p: Proposal): string {
  const parts: string[] = []
  if (p.diff.added.length) parts.push(`${p.diff.added.length} new`)
  if (p.diff.changed.length) parts.push(`${p.diff.changed.length} changed`)
  if (p.diff.removed.length) parts.push(`${p.diff.removed.length} removed`)
  return parts.length ? parts.join(', ') : 'no step changes'
}
