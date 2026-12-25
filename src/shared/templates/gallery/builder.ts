import { createEdge, createNode, createWorkflow } from '../../factory'
import type { HumanField, NodeKind, NodeOfKind, Workflow, WorkflowNode } from '../../types'

/** Column width between steps, matching the reels template. */
export const COL = 340

/**
 * Small helper for writing templates: add steps by column and row, link them,
 * and refer to earlier steps by their real keys (no hand-typed key strings).
 */
export function templateBuilder(opts: {
  name: string
  icon: string
  description: string
  tags: string[]
  inputs: HumanField[]
}) {
  const wf: Workflow = createWorkflow(opts.name)
  wf.icon = opts.icon
  wf.description = opts.description
  wf.tags = opts.tags
  const start = wf.nodes[0]!
  if (start.kind === 'trigger') {
    start.label = 'Start'
    start.config = { type: 'manual', inputs: opts.inputs }
  }

  const step = <K extends Exclude<NodeKind, 'trigger'>>(
    kind: K,
    label: string,
    col: number,
    row: number,
    config: Partial<NodeOfKind<K>['config']>
  ): NodeOfKind<K> => {
    const n = createNode(kind, {
      label,
      takenKeys: wf.nodes.map((x) => x.key),
      position: { x: col * COL, y: row * 180 },
      config
    })
    wf.nodes.push(n as WorkflowNode)
    return n
  }

  const link = (from: WorkflowNode, ...to: WorkflowNode[]): void => {
    for (const t of to) wf.edges.push(createEdge(from.id, t.id))
  }

  /** "{{steps.<key>.text}}" or "{{steps.<key>.json.<path>}}" */
  const ref = (n: WorkflowNode, path = 'text'): string => `{{steps.${n.key}.${path}}}`

  return { wf, start, step, link, ref }
}
