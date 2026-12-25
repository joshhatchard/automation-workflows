import { stringifyValue, listRefs } from '@shared/template'
import { upstreamIds } from '@shared/graph'
import type { NodeId, NodeOutput, Run, Workflow, WorkflowNode, HumanField } from '@shared/types'
import { availableSteps, jsonFieldsOf, triggerFields } from './variables'

/** Does this step take {{input}}, written out or by default? */
export function usesInput(node: WorkflowNode): boolean {
  if (node.kind === 'agent' && !node.config.inputTemplate?.trim()) return true
  if (node.kind === 'output' && !node.config.template?.trim()) return true
  return listRefs(JSON.stringify(node.config)).includes('input')
}

/**
 * The earlier steps a test needs samples for: the ones this step refers to,
 * plus its direct parents when it takes {{input}}. The start step is left out
 * (its values come from the start inputs).
 */
export function stepsUsedBy(wf: Workflow, nodeId: NodeId): WorkflowNode[] {
  const node = wf.nodes.find((n) => n.id === nodeId)
  if (!node) return []
  const keys = new Set(
    listRefs(JSON.stringify(node.config))
      .filter((r) => r.startsWith('steps.'))
      .map((r) => r.split('.')[1])
  )
  const parents = usesInput(node) ? new Set(upstreamIds(wf, nodeId)) : new Set<string>()
  return availableSteps(wf, nodeId).filter(
    (s) => s.kind !== 'trigger' && (keys.has(s.key) || parents.has(s.id))
  )
}

/** Start inputs a test should ask for: those the step uses, or all if it takes {{input}} from the start step. */
export function triggerFieldsUsedBy(wf: Workflow, nodeId: NodeId): HumanField[] {
  const node = wf.nodes.find((n) => n.id === nodeId)
  if (!node) return []
  const fields = triggerFields(wf)
  const trigger = wf.nodes.find((n) => n.kind === 'trigger')
  if (trigger && usesInput(node) && upstreamIds(wf, nodeId).includes(trigger.id)) return fields
  const used = new Set(
    listRefs(JSON.stringify(node.config))
      .filter((r) => r.startsWith('trigger.'))
      .map((r) => r.split('.')[1])
  )
  return fields.filter((f) => used.has(f.key))
}

/** What the user edits for one earlier step. */
export interface SampleDraft {
  text: string
  /** Pretty JSON text, only for steps that produce data. */
  json?: string
}

/** Prefill samples from a run's outputs (empty when there's no run). */
export function samplesFromRun(
  wf: Workflow,
  nodeId: NodeId,
  run?: Run
): Record<string, SampleDraft> {
  const out: Record<string, SampleDraft> = {}
  for (const s of stepsUsedBy(wf, nodeId)) {
    const o = run?.nodes[s.id]?.output
    out[s.key] = {
      text: o?.text ?? '',
      ...(jsonFieldsOf(s)
        ? { json: o?.json === undefined ? '' : JSON.stringify(o.json, null, 2) }
        : {})
    }
  }
  return out
}

export function triggerValuesFromRun(fields: HumanField[], run?: Run): Record<string, string> {
  return Object.fromEntries(fields.map((f) => [f.key, stringifyValue(run?.triggerInputs?.[f.key])]))
}

/** Turn drafts into the engine's sampleOutputs. Returns the first JSON problem, if any. */
export function buildSamples(drafts: Record<string, SampleDraft>): {
  samples: Record<string, NodeOutput>
  error?: { key: string; message: string }
} {
  const samples: Record<string, NodeOutput> = {}
  for (const [key, d] of Object.entries(drafts)) {
    const out: NodeOutput = { text: d.text, artifacts: [] }
    if (d.json?.trim()) {
      try {
        out.json = JSON.parse(d.json)
      } catch (e) {
        return { samples, error: { key, message: (e as Error).message } }
      }
    }
    samples[key] = out
  }
  return { samples }
}

/** The start step's own output for a test, as the engine renders it ("label: value" lines). */
export function triggerSample(fields: HumanField[], values: Record<string, unknown>): NodeOutput {
  const text = fields
    .filter((f) => values[f.key] !== undefined && values[f.key] !== '')
    .map((f) => `${f.label}: ${stringifyValue(values[f.key])}`)
    .join('\n')
  return { text, json: values, artifacts: [] }
}
