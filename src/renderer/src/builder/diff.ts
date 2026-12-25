import type { EdgeId, NodeId, Workflow, WorkflowEdge, WorkflowNode } from '@shared/types'

export type ChangeKind = 'added' | 'changed' | 'removed'

export interface ChangeItem {
  kind: ChangeKind
  nodeId: NodeId
  label: string
  nodeKind: WorkflowNode['kind']
  /** For changed steps: which parts changed, in plain words. */
  fields?: string[]
}

export interface WorkflowDiff {
  added: NodeId[]
  changed: NodeId[]
  /** Removed steps are gone from the new workflow, so keep them for the preview. */
  removed: WorkflowNode[]
  addedEdges: EdgeId[]
  removedEdges: WorkflowEdge[]
  /** Name, description or icon changed. */
  meta: { name?: string; description?: string; icon?: string } | null
  items: ChangeItem[]
  /** True when the AI's answer changes nothing. */
  empty: boolean
}

const sameEdge = (a: WorkflowEdge, b: WorkflowEdge): boolean =>
  a.source === b.source && a.target === b.target

const FIELD_NAMES: Record<string, string> = {
  label: 'name',
  description: 'description',
  disabled: 'on/off',
  key: 'key',
  color: 'colour',
  instructions: 'instructions',
  inputTemplate: 'input',
  model: 'model',
  skills: 'skills',
  tools: 'tools',
  outputFormat: 'output format',
  jsonSchema: 'output shape',
  maxTurns: 'turns',
  saveAs: 'file name',
  fields: 'form fields',
  showUpstream: 'context',
  toolId: 'tool',
  params: 'settings',
  template: 'template',
  format: 'format',
  fileName: 'file name',
  text: 'text',
  inputs: 'start inputs',
  type: 'type'
}

/** What a proposed workflow changes compared with the current one, by node id. */
export function diffWorkflows(base: Workflow, next: Workflow): WorkflowDiff {
  const baseNodes = new Map(base.nodes.map((n) => [n.id, n]))
  const nextNodes = new Map(next.nodes.map((n) => [n.id, n]))
  const items: ChangeItem[] = []
  const added: NodeId[] = []
  const changed: NodeId[] = []
  const removed: WorkflowNode[] = []

  for (const n of next.nodes) {
    const before = baseNodes.get(n.id)
    if (!before) {
      added.push(n.id)
      items.push({ kind: 'added', nodeId: n.id, label: n.label, nodeKind: n.kind })
      continue
    }
    const fields = changedFields(before, n)
    if (fields.length) {
      changed.push(n.id)
      items.push({ kind: 'changed', nodeId: n.id, label: n.label, nodeKind: n.kind, fields })
    }
  }
  for (const n of base.nodes) {
    if (!nextNodes.has(n.id)) {
      removed.push(n)
      items.push({ kind: 'removed', nodeId: n.id, label: n.label, nodeKind: n.kind })
    }
  }

  const addedEdges = next.edges
    .filter((e) => !base.edges.some((b) => sameEdge(b, e)))
    .map((e) => e.id)
  const removedEdges = base.edges.filter((b) => !next.edges.some((e) => sameEdge(b, e)))

  const meta: NonNullable<WorkflowDiff['meta']> = {}
  if (next.name !== base.name) meta.name = next.name
  if ((next.description ?? '') !== (base.description ?? '')) meta.description = next.description
  if ((next.icon ?? '') !== (base.icon ?? '')) meta.icon = next.icon
  const hasMeta = Object.keys(meta).length > 0

  return {
    added,
    changed,
    removed,
    addedEdges,
    removedEdges,
    meta: hasMeta ? meta : null,
    items,
    empty: items.length === 0 && addedEdges.length === 0 && removedEdges.length === 0 && !hasMeta
  }
}

/** Plain-word names of what changed on a step. Position alone doesn't count. */
function changedFields(a: WorkflowNode, b: WorkflowNode): string[] {
  const out: string[] = []
  const top = ['label', 'description', 'disabled', 'key', 'color'] as const
  for (const k of top) if (!equal(a[k], b[k])) out.push(FIELD_NAMES[k] ?? k)
  const ca = a.config as unknown as Record<string, unknown>
  const cb = b.config as unknown as Record<string, unknown>
  for (const k of new Set([...Object.keys(ca), ...Object.keys(cb)])) {
    if (!equal(ca[k], cb[k])) {
      const name = FIELD_NAMES[k] ?? k
      if (!out.includes(name)) out.push(name)
    }
  }
  return out
}

function equal(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

/** Has the workflow been edited since `base` was taken? (Ignores save timestamps.) */
export function changedSince(base: Workflow, current: Workflow): boolean {
  const pick = (w: Workflow) =>
    JSON.stringify([w.id, w.name, w.description ?? '', w.icon ?? '', w.nodes, w.edges])
  return pick(base) !== pick(current)
}
