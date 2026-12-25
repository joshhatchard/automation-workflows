import type { NodeId, Workflow, WorkflowEdge, WorkflowNode } from './types'
import { KEY_PATTERN } from './keys'

/** Nodes that take part in execution (notes are canvas-only). */
export function executableNodes(wf: Workflow): WorkflowNode[] {
  return wf.nodes.filter((n) => n.kind !== 'note')
}

export function incoming(wf: Pick<Workflow, 'edges'>, nodeId: NodeId): WorkflowEdge[] {
  return wf.edges.filter((e) => e.target === nodeId)
}

export function outgoing(wf: Pick<Workflow, 'edges'>, nodeId: NodeId): WorkflowEdge[] {
  return wf.edges.filter((e) => e.source === nodeId)
}

export function upstreamIds(wf: Pick<Workflow, 'edges'>, nodeId: NodeId): NodeId[] {
  return incoming(wf, nodeId).map((e) => e.source)
}

/** All ancestors of a node (transitive), nearest first, no duplicates. */
export function ancestors(wf: Pick<Workflow, 'edges'>, nodeId: NodeId): NodeId[] {
  const seen = new Set<NodeId>()
  const queue = [...upstreamIds(wf, nodeId)]
  const out: NodeId[] = []
  while (queue.length) {
    const id = queue.shift()!
    if (seen.has(id)) continue
    seen.add(id)
    out.push(id)
    queue.push(...upstreamIds(wf, id))
  }
  return out
}

/** All descendants of a node (transitive). */
export function descendants(wf: Pick<Workflow, 'edges'>, nodeId: NodeId): NodeId[] {
  const seen = new Set<NodeId>()
  const queue = wf.edges.filter((e) => e.source === nodeId).map((e) => e.target)
  while (queue.length) {
    const id = queue.shift()!
    if (seen.has(id)) continue
    seen.add(id)
    queue.push(...wf.edges.filter((e) => e.source === id).map((e) => e.target))
  }
  return [...seen]
}

/**
 * Kahn topological sort over executable nodes.
 * Returns null when the graph has a cycle.
 */
export function topoSort(wf: Workflow): NodeId[] | null {
  const nodes = executableNodes(wf)
  const ids = new Set(nodes.map((n) => n.id))
  const edges = wf.edges.filter((e) => ids.has(e.source) && ids.has(e.target))
  const indeg = new Map<NodeId, number>(nodes.map((n) => [n.id, 0]))
  for (const e of edges) indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1)
  // stable order: by canvas position (left-to-right, top-to-bottom)
  const byPos = (a: NodeId, b: NodeId): number => {
    const na = nodes.find((n) => n.id === a)!
    const nb = nodes.find((n) => n.id === b)!
    return na.position.x - nb.position.x || na.position.y - nb.position.y
  }
  const ready = nodes
    .filter((n) => indeg.get(n.id) === 0)
    .map((n) => n.id)
    .sort(byPos)
  const order: NodeId[] = []
  while (ready.length) {
    const id = ready.shift()!
    order.push(id)
    for (const e of edges.filter((x) => x.source === id)) {
      const d = (indeg.get(e.target) ?? 0) - 1
      indeg.set(e.target, d)
      if (d === 0) {
        ready.push(e.target)
        ready.sort(byPos)
      }
    }
  }
  return order.length === nodes.length ? order : null
}

/** Would adding source -> target create a cycle? */
export function wouldCreateCycle(
  wf: Pick<Workflow, 'edges'>,
  source: NodeId,
  target: NodeId
): boolean {
  if (source === target) return true
  return descendants(wf, target).includes(source)
}

export interface ValidationIssue {
  level: 'error' | 'warning'
  message: string
  nodeId?: NodeId
}

/** Structural checks shown in the UI before a run and applied to AI-built workflows. */
export function validateWorkflow(wf: Workflow): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const ids = new Set(wf.nodes.map((n) => n.id))
  const keys = new Map<string, NodeId>()

  for (const n of wf.nodes) {
    if (n.kind === 'note') continue
    if (!KEY_PATTERN.test(n.key)) {
      issues.push({
        level: 'error',
        nodeId: n.id,
        message: `"${n.label}" has an invalid key "${n.key}".`
      })
    }
    const dup = keys.get(n.key)
    if (dup)
      issues.push({ level: 'error', nodeId: n.id, message: `Two steps share the key "${n.key}".` })
    keys.set(n.key, n.id)

    if (n.kind === 'agent' && !n.config.instructions.trim()) {
      issues.push({
        level: 'warning',
        nodeId: n.id,
        message: `"${n.label}" has no instructions yet.`
      })
    }
    if (n.kind === 'tool' && !n.config.toolId) {
      issues.push({ level: 'error', nodeId: n.id, message: `"${n.label}" has no tool picked.` })
    }
    if (n.kind === 'human' && n.config.fields.length === 0) {
      issues.push({ level: 'warning', nodeId: n.id, message: `"${n.label}" asks for nothing.` })
    }
  }

  for (const e of wf.edges) {
    if (!ids.has(e.source) || !ids.has(e.target)) {
      issues.push({
        level: 'error',
        message: `A connection points at a step that no longer exists.`
      })
    }
  }

  const triggers = wf.nodes.filter((n) => n.kind === 'trigger')
  if (triggers.length === 0)
    issues.push({ level: 'error', message: 'The workflow needs a start step.' })
  if (triggers.length > 1)
    issues.push({ level: 'error', message: 'Only one start step is allowed.' })

  if (topoSort(wf) === null)
    issues.push({ level: 'error', message: 'The steps loop back on themselves.' })

  for (const n of executableNodes(wf)) {
    if (n.kind === 'trigger') continue
    if (incoming(wf, n.id).length === 0) {
      issues.push({
        level: 'warning',
        nodeId: n.id,
        message: `"${n.label}" isn't connected to anything before it.`
      })
    }
  }
  return issues
}
