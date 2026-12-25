import { createEdge, defaultConfig } from '@shared/factory'
import { validateWorkflow, wouldCreateCycle } from '@shared/graph'
import { newId } from '@shared/ids'
import { KEY_PATTERN, slugifyKey, uniqueKey } from '@shared/keys'
import { applyPatch, type WorkflowOp, type WorkflowPatch } from '@shared/patch'
import { workflowNodeSchema } from '@shared/schema'
import type { ModelRef, NodeId, Skill, ToolDefinition, Workflow, WorkflowNode } from '@shared/types'
import type { DraftOp, DraftPatch } from './draft'
import { layoutNewNodes } from './layout'

export interface ConvertContext {
  tools: Pick<ToolDefinition, 'id' | 'name'>[]
  skills: Pick<Skill, 'id' | 'name'>[]
  /** Model for new agent steps when the AI doesn't pick one. */
  defaultModel: ModelRef
}

export interface ConvertResult {
  patch: WorkflowPatch
  workflow: Workflow
  /** Problems that make the change unusable. The builder retries once with these. */
  errors: string[]
  /** Things we fixed up on the way (renamed keys, unknown tools dropped). */
  notes: string[]
  addedNodeIds: NodeId[]
}

const PROVIDERS = new Set(['claude-code', 'codex', 'anthropic', 'mock'])

/**
 * Turn the AI's key-based draft into a real WorkflowPatch against `base`.
 * Ops are applied one at a time to a working copy so later ops can refer to
 * steps added earlier in the same draft.
 */
export function draftToPatch(
  base: Workflow,
  draft: DraftPatch,
  ctx: ConvertContext
): ConvertResult {
  let working = base
  const ops: WorkflowOp[] = []
  const errors: string[] = []
  const notes: string[] = []
  const added: NodeId[] = []
  /** Key the AI used -> node id. Starts with the existing steps. */
  const byKey = new Map<string, NodeId>(base.nodes.map((n) => [n.key, n.id]))

  const push = (op: WorkflowOp): void => {
    ops.push(op)
    working = applyPatch(working, { summary: '', ops: [op] })
  }
  const resolve = (key: string, where: string): WorkflowNode | undefined => {
    const id = byKey.get(key) ?? byKey.get(slugifyKey(key))
    const node = id ? working.nodes.find((n) => n.id === id) : undefined
    if (!node) errors.push(`${where}: there's no step with the key "${key}".`)
    return node
  }

  draft.ops.forEach((op, i) => {
    const where = `ops[${i}] ${op.op}`
    switch (op.op) {
      case 'addNode': {
        if (op.kind === 'trigger' && working.nodes.some((n) => n.kind === 'trigger')) {
          errors.push(
            `${where}: the workflow already has a start step. Update it with updateNode instead of adding another.`
          )
          return
        }
        const taken = working.nodes.map((n) => n.key)
        const wanted = op.key && KEY_PATTERN.test(op.key) ? op.key : slugifyKey(op.key || op.label)
        const key = uniqueKey(wanted, taken)
        if (op.key && key !== op.key) notes.push(`Named the new step "${op.label}" ${key}.`)
        const defaults: Record<string, unknown> = { ...defaultConfig(op.kind) }
        if (op.kind === 'agent') defaults.model = ctx.defaultModel
        const config = fixConfig(
          op.kind,
          { ...defaults, ...(op.config ?? {}) },
          ctx.defaultModel,
          ctx,
          notes
        )
        const candidate = {
          id: newId(),
          kind: op.kind,
          label: op.label,
          key,
          ...(op.description ? { description: op.description } : {}),
          position: { x: 0, y: 0 },
          config
        }
        const parsed = workflowNodeSchema.safeParse(candidate)
        if (!parsed.success) {
          errors.push(`${where} "${op.label}": ${issues(parsed.error.issues)}`)
          return
        }
        const node = parsed.data as WorkflowNode
        if (node.kind === 'tool' && !ctx.tools.some((t) => t.id === node.config.toolId)) {
          errors.push(
            `${where} "${op.label}": "${node.config.toolId}" isn't one of the available tools.`
          )
          return
        }
        // Resolve "after" before the new key can shadow an existing step's key.
        const from = op.after ? resolve(op.after, where) : undefined
        if (op.after && !from) return
        push({ op: 'addNode', node })
        added.push(node.id)
        if (op.key) byKey.set(op.key, node.id)
        byKey.set(key, node.id)
        if (from) connect(from.id, node.id, where)
        return
      }
      case 'updateNode': {
        const node = resolve(op.key, where)
        if (!node) return
        const changes: Partial<WorkflowNode> = {}
        if (op.label !== undefined) changes.label = op.label
        if (op.description !== undefined) changes.description = op.description
        if (op.disabled !== undefined) changes.disabled = op.disabled
        if (op.config) {
          // A bare model name ("sonnet") keeps the step's current provider.
          const current = node.kind === 'agent' ? node.config.model : ctx.defaultModel
          const merged = fixConfig(
            node.kind,
            { ...node.config, ...op.config },
            { provider: current.provider },
            ctx,
            notes
          )
          changes.config = merged as WorkflowNode['config']
        }
        const parsed = workflowNodeSchema.safeParse({ ...node, ...changes })
        if (!parsed.success) {
          errors.push(`${where} "${node.label}": ${issues(parsed.error.issues)}`)
          return
        }
        push({ op: 'updateNode', id: node.id, changes })
        return
      }
      case 'removeNode': {
        const node = resolve(op.key, where)
        if (node) push({ op: 'removeNode', id: node.id })
        return
      }
      case 'connect': {
        const from = resolve(op.from, where)
        const to = resolve(op.to, where)
        if (from && to) connect(from.id, to.id, where)
        return
      }
      case 'disconnect': {
        const from = resolve(op.from, where)
        const to = resolve(op.to, where)
        if (!from || !to) return
        const edges = working.edges.filter((e) => e.source === from.id && e.target === to.id)
        for (const e of edges) push({ op: 'removeEdge', id: e.id })
        return
      }
      case 'setMeta': {
        const meta = metaOp(op)
        if (meta) push(meta)
        return
      }
    }
  })

  function connect(source: NodeId, target: NodeId, where: string): void {
    if (working.edges.some((e) => e.source === source && e.target === target)) return
    if (wouldCreateCycle(working, source, target)) {
      errors.push(`${where}: that connection would make the steps loop back on themselves.`)
      return
    }
    push({ op: 'addEdge', edge: createEdge(source, target) })
  }

  // Place the new steps, then write their positions into the patch so the
  // patch and the returned workflow agree.
  const laidOut = layoutNewNodes(working, added)
  for (const op of ops) {
    if (op.op === 'addNode') {
      const placed = laidOut.nodes.find((n) => n.id === op.node.id)
      if (placed) op.node = { ...op.node, position: placed.position }
    }
  }
  working = laidOut

  for (const issue of validateWorkflow(working)) {
    if (issue.level === 'error') errors.push(issue.message)
  }

  return {
    patch: { summary: draft.summary.trim(), ops },
    workflow: working,
    errors,
    notes,
    addedNodeIds: added
  }
}

function metaOp(op: Extract<DraftOp, { op: 'setMeta' }>): WorkflowOp | null {
  const out: WorkflowOp = { op: 'setMeta' }
  if (op.name?.trim()) out.name = op.name.trim()
  if (op.description !== undefined) out.description = op.description
  if (op.icon !== undefined) out.icon = op.icon
  return Object.keys(out).length > 1 ? out : null
}

/** Fill gaps and drop references to tools/skills the user doesn't have. */
function fixConfig(
  kind: WorkflowNode['kind'],
  config: Record<string, unknown>,
  fallback: ModelRef,
  ctx: ConvertContext,
  notes: string[]
): Record<string, unknown> {
  if (kind !== 'agent') return config
  const out = { ...config }
  const model = out.model as Partial<ModelRef> | string | undefined
  if (typeof model === 'string') {
    out.model = model.trim() ? { provider: fallback.provider, model: model.trim() } : fallback
  } else if (!model || !model.provider || !PROVIDERS.has(model.provider)) {
    out.model = model?.model ? { provider: fallback.provider, model: model.model } : fallback
  }
  out.tools = pickKnown(out.tools, ctx.tools, 'tool', notes)
  out.skills = pickKnown(out.skills, ctx.skills, 'skill', notes)
  return out
}

function pickKnown(
  value: unknown,
  known: { id: string; name: string }[],
  what: string,
  notes: string[]
): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const v of value) {
    if (typeof v !== 'string') continue
    const hit =
      known.find((k) => k.id === v) ?? known.find((k) => k.name.toLowerCase() === v.toLowerCase())
    if (hit) {
      if (!out.includes(hit.id)) out.push(hit.id)
    } else notes.push(`Left out the ${what} "${v}" because it isn't set up.`)
  }
  return out
}

function issues(list: { path: PropertyKey[]; message: string }[]): string {
  return list
    .slice(0, 5)
    .map((i) => `${i.path.map(String).join('.') || '(root)'}: ${i.message}`)
    .join('; ')
}
