import { KEY_PATTERN } from '@shared/keys'
import type { NodeId, Workflow, WorkflowNode } from '@shared/types'

/** Shallow-merge fields onto one node (label, key, description, disabled...). */
export function patchNode(
  wf: Workflow,
  nodeId: NodeId,
  patch: Partial<Omit<WorkflowNode, 'id' | 'kind' | 'config'>>
): Workflow {
  return {
    ...wf,
    nodes: wf.nodes.map((n) => (n.id === nodeId ? ({ ...n, ...patch } as WorkflowNode) : n))
  }
}

/** Shallow-merge fields onto one node's config. */
export function patchConfig(
  wf: Workflow,
  nodeId: NodeId,
  patch: Record<string, unknown>
): Workflow {
  return {
    ...wf,
    nodes: wf.nodes.map((n) =>
      n.id === nodeId ? ({ ...n, config: { ...n.config, ...patch } } as WorkflowNode) : n
    )
  }
}

/** Replace one node's whole config (used when the shape changes, e.g. trigger type). */
export function replaceConfig(wf: Workflow, nodeId: NodeId, config: unknown): Workflow {
  return {
    ...wf,
    nodes: wf.nodes.map((n) => (n.id === nodeId ? ({ ...n, config } as WorkflowNode) : n))
  }
}

/** Plain-words problem with a proposed key, or null when it's fine. */
export function keyError(wf: Workflow, nodeId: NodeId, key: string): string | null {
  if (!key) return 'The key can’t be empty.'
  if (!KEY_PATTERN.test(key))
    return 'Use lowercase letters, numbers and underscores, starting with a letter.'
  const clash = wf.nodes.find((n) => n.id !== nodeId && n.kind !== 'note' && n.key === key)
  if (clash) return `“${clash.label}” already uses this key.`
  return null
}

/** Point every {{steps.<oldKey>...}} reference in a template at newKey. */
export function rewriteRefs(text: string, oldKey: string, newKey: string): string {
  const esc = oldKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return text.replace(
    new RegExp(`\\{\\{(\\s*)steps\\.${esc}(?=[.\\s}])`, 'g'),
    `{{$1steps.${newKey}`
  )
}

function rewriteDeep(value: unknown, oldKey: string, newKey: string): unknown {
  if (typeof value === 'string') return rewriteRefs(value, oldKey, newKey)
  if (Array.isArray(value)) return value.map((v) => rewriteDeep(v, oldKey, newKey))
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, rewriteDeep(v, oldKey, newKey)])
    )
  return value
}

/**
 * Change a step's key and update every template in the workflow that refers to it,
 * so renaming never silently breaks a later step. Notes are left alone.
 */
export function renameStepKey(wf: Workflow, nodeId: NodeId, newKey: string): Workflow {
  const node = wf.nodes.find((n) => n.id === nodeId)
  if (!node || node.key === newKey) return wf
  const oldKey = node.key
  return {
    ...wf,
    nodes: wf.nodes.map((n) => {
      const renamed = n.id === nodeId ? { ...n, key: newKey } : n
      if (n.kind === 'note') return renamed
      return {
        ...renamed,
        config: rewriteDeep(renamed.config, oldKey, newKey)
      } as WorkflowNode
    })
  }
}

/** How many templates outside this step refer to it (shown before a rename). */
export function countRefsTo(wf: Workflow, key: string): number {
  const re = new RegExp(`\\{\\{\\s*steps\\.${key}(?=[.\\s}])`, 'g')
  let count = 0
  for (const n of wf.nodes) {
    if (n.kind === 'note') continue
    count += (JSON.stringify(n.config).match(re) ?? []).length
  }
  return count
}
