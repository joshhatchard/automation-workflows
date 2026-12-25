import type { NodeId, Workflow, WorkflowEdge, WorkflowNode } from './types'

/**
 * Edits the AI builder proposes. Ops (not a whole document) so the AI can say
 * "add a step after Hook finder" without rewriting the rest. The UI shows the
 * patch as a diff the user applies or discards.
 */
export type WorkflowOp =
  | { op: 'addNode'; node: WorkflowNode; after?: NodeId }
  | { op: 'updateNode'; id: NodeId; changes: Partial<Omit<WorkflowNode, 'id' | 'kind'>> }
  | { op: 'removeNode'; id: NodeId }
  | { op: 'addEdge'; edge: WorkflowEdge }
  | { op: 'removeEdge'; id: string }
  | { op: 'setMeta'; name?: string; description?: string; icon?: string }

export interface WorkflowPatch {
  summary: string
  ops: WorkflowOp[]
}

/** Pure apply. Unknown ids are ignored; removing a node removes its edges. */
export function applyPatch(wf: Workflow, patch: WorkflowPatch): Workflow {
  let nodes = [...wf.nodes]
  let edges = [...wf.edges]
  let meta: Partial<Workflow> = {}
  for (const op of patch.ops) {
    switch (op.op) {
      case 'addNode':
        if (!nodes.some((n) => n.id === op.node.id)) nodes.push(op.node)
        break
      case 'updateNode':
        nodes = nodes.map((n) => {
          if (n.id !== op.id) return n
          const changes = op.changes as Partial<WorkflowNode>
          return {
            ...n,
            ...changes,
            config: changes.config ? { ...n.config, ...changes.config } : n.config
          } as WorkflowNode
        })
        break
      case 'removeNode':
        nodes = nodes.filter((n) => n.id !== op.id)
        edges = edges.filter((e) => e.source !== op.id && e.target !== op.id)
        break
      case 'addEdge':
        if (
          !edges.some(
            (e) =>
              e.id === op.edge.id || (e.source === op.edge.source && e.target === op.edge.target)
          )
        )
          edges.push(op.edge)
        break
      case 'removeEdge':
        edges = edges.filter((e) => e.id !== op.id)
        break
      case 'setMeta': {
        const { op: _op, ...rest } = op
        meta = {
          ...meta,
          ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined))
        }
        break
      }
    }
  }
  return { ...wf, ...meta, nodes, edges, lastEditedBy: 'ai' }
}
