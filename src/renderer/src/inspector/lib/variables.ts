import { ancestors } from '@shared/graph'
import { listRefs } from '@shared/template'
import type { HumanField, NodeId, Workflow, WorkflowNode } from '@shared/types'

/** One entry in the "Insert variable" picker. */
export interface TemplateVar {
  /** The reference without braces, e.g. "steps.find_reels.json.reels". */
  ref: string
  /** Short plain label, e.g. "text" or "reels". */
  label: string
  /** Picker section: "This step’s input", "Start", or a step's label. */
  group: string
  hint?: string
}

export interface RefIssue {
  ref: string
  message: string
}

export function triggerFields(wf: Workflow): HumanField[] {
  const t = wf.nodes.find((n) => n.kind === 'trigger')
  if (t?.kind === 'trigger' && t.config.type === 'manual') return t.config.inputs ?? []
  return []
}

/** Names of the top-level JSON fields a step is known to produce, if any. */
export function jsonFieldsOf(node: WorkflowNode): string[] | null {
  switch (node.kind) {
    case 'agent': {
      if (node.config.outputFormat !== 'json') return null
      const props = (node.config.jsonSchema as { properties?: Record<string, unknown> } | undefined)
        ?.properties
      return props ? Object.keys(props) : []
    }
    case 'human':
      return node.config.fields.map((f) => f.key)
    case 'trigger':
      return triggerFields({ nodes: [node] } as Workflow).map((f) => f.key)
    case 'tool':
      return []
    case 'output':
      return node.config.format === 'json' ? [] : null
    default:
      return null
  }
}

function makesFiles(node: WorkflowNode): boolean {
  return (
    node.kind === 'output' ||
    node.kind === 'tool' ||
    (node.kind === 'agent' && (!!node.config.saveAs || node.config.tools.length > 0))
  )
}

/** Steps whose output this step can use: its ancestors, excluding notes. */
export function availableSteps(wf: Workflow, nodeId: NodeId): WorkflowNode[] {
  const ids = ancestors(wf, nodeId)
  return ids
    .map((id) => wf.nodes.find((n) => n.id === id))
    .filter((n): n is WorkflowNode => !!n && n.kind !== 'note')
}

/** Everything a template in this step can refer to, in picker order. */
export function templateVariables(wf: Workflow, nodeId: NodeId): TemplateVar[] {
  const vars: TemplateVar[] = [
    {
      ref: 'input',
      label: 'Everything from the steps right before',
      group: 'This step’s input',
      hint: 'Each earlier step’s result under its name'
    },
    { ref: 'now', label: 'Current date and time', group: 'This step’s input' }
  ]
  for (const f of triggerFields(wf)) {
    vars.push({ ref: `trigger.${f.key}`, label: f.label || f.key, group: 'Start inputs' })
  }
  for (const step of availableSteps(wf, nodeId)) {
    if (step.kind === 'trigger') continue // covered by Start inputs
    const group = step.label || step.key
    vars.push({ ref: `steps.${step.key}.text`, label: 'Text result', group })
    const fields = jsonFieldsOf(step)
    if (fields) {
      vars.push({ ref: `steps.${step.key}.json`, label: 'Data (JSON)', group })
      for (const f of fields) vars.push({ ref: `steps.${step.key}.json.${f}`, label: f, group })
    }
    if (makesFiles(step))
      vars.push({ ref: `steps.${step.key}.artifacts`, label: 'Saved files', group })
  }
  return vars
}

/**
 * Plain-words warnings for references that won't resolve when this step runs:
 * unknown steps, steps that don't run before this one, unknown start inputs.
 */
export function lintTemplate(template: string, wf: Workflow, nodeId: NodeId): RefIssue[] {
  const issues: RefIssue[] = []
  const before = new Set(availableSteps(wf, nodeId).map((n) => n.key))
  const fields = new Set(triggerFields(wf).map((f) => f.key))
  const seen = new Set<string>()
  for (const ref of listRefs(template)) {
    if (seen.has(ref)) continue
    seen.add(ref)
    const [head, second, third] = ref.split('.')
    if ((head === 'input' || head === 'now') && second === undefined) continue
    if (head === 'trigger') {
      if (!second) issues.push({ ref, message: 'Pick which start input to use.' })
      else if (!fields.has(second))
        issues.push({ ref, message: `The start step has no input called “${second}”.` })
      continue
    }
    if (head === 'steps') {
      const step = wf.nodes.find((n) => n.kind !== 'note' && n.key === second)
      if (!second || !step) {
        issues.push({ ref, message: `There’s no step with the key “${second ?? ''}”.` })
      } else if (step.id === nodeId) {
        issues.push({ ref, message: 'A step can’t use its own result.' })
      } else if (!before.has(second)) {
        issues.push({
          ref,
          message: `“${step.label}” doesn’t run before this step, so its result isn’t ready. Connect it first.`
        })
      } else if (third && !['text', 'json', 'artifacts'].includes(third)) {
        issues.push({ ref, message: `Use .text, .json or .artifacts after the step key.` })
      }
      continue
    }
    issues.push({ ref, message: 'This isn’t a variable Flowboard knows.' })
  }
  return issues
}

/** Insert {{ref}} into text at a selection, returning the new text and caret. */
export function insertRef(
  text: string,
  ref: string,
  start: number,
  end: number = start
): { text: string; caret: number } {
  const token = `{{${ref}}}`
  const next = text.slice(0, start) + token + text.slice(end)
  return { text: next, caret: start + token.length }
}
