import { upstreamIds } from '@shared/graph'
import { resolveRef, renderTemplate, stringifyValue, type TemplateContext } from '@shared/template'
import type { HumanField, NodeId, NodeOutput, ReviewOption, Run, WorkflowNode } from '@shared/types'
import { honixScriptProblem } from '@shared/honix'

/**
 * Pure helpers the engine uses to turn finished steps into the inputs of the
 * next one. No I/O here, so they are easy to test.
 */

/**
 * Template context for one node: every finished step by key, direct parents as {{input}}.
 * `parents` narrows {{input}} to the connections that were taken (branches).
 */
export function buildTemplateContext(
  run: Run,
  nodeId: NodeId,
  now?: string,
  parents: NodeId[] = upstreamIds(run.workflow, nodeId)
): TemplateContext {
  const wf = run.workflow
  const steps: TemplateContext['steps'] = {}
  for (const n of wf.nodes) {
    const out = run.nodes[n.id]?.output
    // Succeeded steps, plus optional (continueOnError) steps that failed with an empty output,
    // so references to them resolve to "" instead of being reported missing.
    if (out) steps[n.key] = { ...out, label: n.label }
  }
  const inputKeys = parents
    .map((id) => wf.nodes.find((n) => n.id === id))
    .filter(
      (n): n is WorkflowNode => !!n && !!steps[n.key] && run.nodes[n.id]?.status === 'succeeded'
    )
    .map((n) => n.key)
  return { steps, inputKeys, trigger: run.triggerInputs ?? {}, now }
}

/** Direct upstream outputs keyed by node key (shown beside a human step's form). */
export function upstreamOutputs(
  run: Run,
  nodeId: NodeId,
  parents: NodeId[] = upstreamIds(run.workflow, nodeId)
): Record<string, NodeOutput> {
  const out: Record<string, NodeOutput> = {}
  for (const id of parents) {
    const n = run.workflow.nodes.find((x) => x.id === id)
    const o = run.nodes[id]?.output
    if (n && o) out[n.key] = o
  }
  return out
}

function isEmpty(v: unknown): boolean {
  return (
    v === undefined ||
    v === null ||
    (typeof v === 'string' && v.trim() === '') ||
    (Array.isArray(v) && v.length === 0)
  )
}

function displayValue(v: unknown): string {
  if (Array.isArray(v) && v.every((item) => item && typeof item === 'object' && 'status' in item))
    return v
      .map((item) => {
        const choice = item as Record<string, unknown>
        return `${choice.id}: ${choice.status}${choice.note ? ` (${choice.note})` : ''}\n${choice.script ?? ''}`
      })
      .join('\n\n')
  if (Array.isArray(v)) return v.map((x) => stringifyValue(x)).join(', ')
  if (typeof v === 'boolean') return v ? 'Yes' : 'No'
  return stringifyValue(v)
}

/** "Label: value" lines for every field that has a value. */
export function fieldsAsText(fields: HumanField[], values: Record<string, unknown>): string {
  const lines: string[] = []
  const known = new Set(fields.map((f) => f.key))
  for (const f of fields) {
    const v = values[f.key]
    if (isEmpty(v)) continue
    const shown = displayValue(v)
    lines.push(shown.includes('\n') ? `${f.label}:\n${shown}` : `${f.label}: ${shown}`)
  }
  // Values without a field (older form, extra data) still go through.
  for (const [k, v] of Object.entries(values)) {
    if (!known.has(k) && !isEmpty(v)) lines.push(`${k}: ${displayValue(v)}`)
  }
  return lines.join('\n')
}

/** Output of the start step: what the user typed on the start form. */
export function triggerOutput(
  node: WorkflowNode,
  inputs: Record<string, unknown> | undefined
): NodeOutput {
  const values = inputs ?? {}
  const fields =
    node.kind === 'trigger' && node.config.type === 'manual' ? (node.config.inputs ?? []) : []
  return { text: fieldsAsText(fields, values), json: values, artifacts: [] }
}

/** One option label from an upstream item (string, or object with a title/url/name). */
export function optionLabel(item: unknown): string {
  if (typeof item === 'string') return item
  if (typeof item === 'number' || typeof item === 'boolean') return String(item)
  if (item && typeof item === 'object') {
    const o = item as Record<string, unknown>
    const pick = (k: string): string | undefined =>
      typeof o[k] === 'string' && (o[k] as string).trim() ? (o[k] as string).trim() : undefined
    const title = pick('title') ?? pick('name') ?? pick('label')
    const url = pick('url') ?? pick('link')
    // Keep the link in the option so later steps (and tools) can still see it.
    if (title && url) return `${title} — ${url}`
    return title ?? url ?? JSON.stringify(item)
  }
  return ''
}

/** Turn whatever `optionsFrom` resolves to into a list of option labels. */
export function resolveOptions(optionsFrom: string, ctx: TemplateContext): string[] {
  const whole = optionsFrom.trim().match(/^\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}$/)
  let value: unknown = whole
    ? resolveRef(whole[1]!, ctx).value
    : renderTemplate(optionsFrom, ctx).text
  if (typeof value === 'string') {
    const s = value.trim()
    if (s.startsWith('[') || s.startsWith('{')) {
      try {
        value = JSON.parse(s)
      } catch {
        // fall through to lines
      }
    }
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    // An object holding one list, e.g. { reels: [...] }.
    const lists = Object.values(value as Record<string, unknown>).filter(Array.isArray)
    value = lists.length === 1 ? lists[0] : [value]
  }
  const items: unknown[] = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value
          .split('\n')
          .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim())
          .filter(Boolean)
      : []
  const labels = items.map(optionLabel).filter(Boolean)
  return [...new Set(labels)]
}

/** Fields with optionsFrom resolved into options (static options are kept and merged). */
export function resolveHumanFields(fields: HumanField[], ctx: TemplateContext): HumanField[] {
  return fields.map((f) => {
    if (!f.optionsFrom) return { ...f }
    if (f.type === 'review') {
      const whole = f.optionsFrom.trim().match(/^\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}$/)
      const raw = whole ? resolveRef(whole[1]!, ctx).value : undefined
      const items = Array.isArray(raw) ? raw : []
      const reviewOptions = items.filter(
        (item): item is ReviewOption =>
          !!item &&
          typeof item === 'object' &&
          typeof (item as ReviewOption).id === 'string' &&
          typeof (item as ReviewOption).title === 'string' &&
          typeof (item as ReviewOption).premise === 'string' &&
          typeof (item as ReviewOption).script === 'string'
      )
      return { ...f, reviewOptions }
    }
    const resolved = resolveOptions(f.optionsFrom, ctx)
    const options = [...new Set([...(f.options ?? []), ...resolved])]
    return { ...f, options }
  })
}

export class HumanInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'HumanInputError'
  }
}

/**
 * Check and normalise what the user submitted. Throws HumanInputError with a
 * plain-words message when something required is missing or doesn't fit.
 */
export function normaliseHumanValues(
  fields: HumanField[],
  values: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...values }
  const problems: string[] = []
  for (const f of fields) {
    let v = values[f.key]
    if (isEmpty(v) && f.defaultValue !== undefined) v = f.defaultValue
    if (f.type === 'number' && typeof v === 'string' && v.trim() !== '') {
      const n = Number(v)
      if (Number.isNaN(n)) problems.push(`${f.label} needs a number.`)
      else v = n
    }
    if (f.type === 'multichoice' && typeof v === 'string') v = v ? [v] : []
    if (f.type === 'review') {
      if (!Array.isArray(v)) problems.push(`${f.label} needs a decision for every script.`)
      else {
        const choices = v as Record<string, unknown>[]
        const missing = (f.reviewOptions ?? []).filter(
          (option) =>
            !choices.some(
              (choice) =>
                choice.id === option.id &&
                (choice.status === 'approved' || choice.status === 'rejected')
            )
        )
        if (missing.length)
          problems.push(`${f.label} is missing: ${missing.map((x) => x.title).join(', ')}.`)
        const ids = new Set<string>()
        for (const choice of choices) {
          const id = typeof choice.id === 'string' ? choice.id : ''
          if (!id || !f.reviewOptions?.some((option) => option.id === id) || ids.has(id))
            problems.push(`${f.label} has an invalid script choice.`)
          ids.add(id)
          if (typeof choice.script !== 'string' || !choice.script.trim())
            problems.push(`${f.label} has an empty edited script.`)
          else {
            const option = f.reviewOptions?.find((item) => item.id === id)
            const problem = option && honixScriptProblem(choice.script, f)
            if (problem) problems.push(`${option.title}: ${problem}`)
          }
          if (choice.note !== undefined && typeof choice.note !== 'string')
            problems.push(`${f.label} has an invalid note.`)
        }
      }
    }
    if (f.type === 'confirm') {
      if (v === 'true') v = true
      if (v === 'false') v = false
    }
    if (f.required) {
      const missing = f.type === 'confirm' ? v !== true : isEmpty(v)
      if (missing) problems.push(`${f.label} is required.`)
    }
    if (v !== undefined) out[f.key] = v
  }
  if (problems.length) throw new HumanInputError(problems.join(' '))
  return out
}
