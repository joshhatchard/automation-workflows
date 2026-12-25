import type { NodeOutput } from './types'

/**
 * Template language used in prompts, params and human-node instructions.
 *
 *   {{input}}                 all direct upstream outputs, each under a "## <label>" heading
 *   {{steps.<key>.text}}      a step's text output   ({{steps.<key>}} is the same)
 *   {{steps.<key>.json}}      a step's JSON output, pretty-printed
 *   {{steps.<key>.json.a.b}}  a path into the JSON (arrays by index: items.0.title)
 *   {{trigger.<field>}}       a value entered when the run started
 *   {{now}}                   current date-time (ISO)
 *
 * Unknown references resolve to "" and are reported in `missing`.
 */
export interface TemplateContext {
  /** Outputs of every finished step, by key. */
  steps: Record<string, NodeOutput & { label?: string }>
  /** Keys of the direct upstream steps, in order, for {{input}}. */
  inputKeys: string[]
  trigger?: Record<string, unknown>
  now?: string
}

export interface TemplateResult {
  text: string
  missing: string[]
}

const TOKEN = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g

export function stringifyValue(v: unknown): string {
  if (v === undefined || v === null) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  return JSON.stringify(v, null, 2)
}

export function getPath(value: unknown, path: string[]): unknown {
  let cur: unknown = value
  for (const p of path) {
    if (cur === null || cur === undefined) return undefined
    if (Array.isArray(cur)) {
      const i = Number(p)
      cur = Number.isInteger(i) ? cur[i] : undefined
    } else if (typeof cur === 'object') {
      cur = (cur as Record<string, unknown>)[p]
    } else return undefined
  }
  return cur
}

export function renderInput(ctx: TemplateContext): string {
  return ctx.inputKeys
    .map((k) => {
      const s = ctx.steps[k]
      if (!s) return ''
      return `## ${s.label ?? k}\n\n${s.text}`.trim()
    })
    .filter(Boolean)
    .join('\n\n')
}

/** Resolve one reference (without braces) to a raw value. */
export function resolveRef(ref: string, ctx: TemplateContext): { found: boolean; value: unknown } {
  const parts = ref.split('.')
  const head = parts[0]
  if (head === 'input' && parts.length === 1) return { found: true, value: renderInput(ctx) }
  if (head === 'now' && parts.length === 1)
    return { found: true, value: ctx.now ?? new Date().toISOString() }
  if (head === 'trigger' && parts.length >= 2) {
    const v = getPath(ctx.trigger ?? {}, parts.slice(1))
    return { found: v !== undefined, value: v }
  }
  if (head === 'steps' && parts.length >= 2) {
    const step = ctx.steps[parts[1]!]
    if (!step) return { found: false, value: undefined }
    const field = parts[2] ?? 'text'
    if (field === 'text') return { found: true, value: step.text }
    if (field === 'json') {
      const v = getPath(step.json, parts.slice(3))
      return { found: v !== undefined, value: v }
    }
    if (field === 'artifacts') return { found: true, value: step.artifacts }
  }
  return { found: false, value: undefined }
}

export function renderTemplate(template: string, ctx: TemplateContext): TemplateResult {
  const missing: string[] = []
  const text = template.replace(TOKEN, (_m, ref: string) => {
    const r = resolveRef(ref, ctx)
    if (!r.found) missing.push(ref)
    return stringifyValue(r.value)
  })
  return { text, missing }
}

/**
 * Resolve templates inside params. A string that is exactly one token keeps the
 * raw value (so arrays/objects pass through); other strings are interpolated.
 */
export function renderParams(
  params: Record<string, unknown>,
  ctx: TemplateContext
): { params: Record<string, unknown>; missing: string[] } {
  const missing: string[] = []
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') {
      const whole = v.match(/^\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}$/)
      if (whole) {
        const r = resolveRef(whole[1]!, ctx)
        if (!r.found) missing.push(whole[1]!)
        return r.value
      }
      const r = renderTemplate(v, ctx)
      missing.push(...r.missing)
      return r.text
    }
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object')
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
    return v
  }
  return { params: walk(params) as Record<string, unknown>, missing }
}

/** List the references used in a template, for the inspector's variable picker and linting. */
export function listRefs(template: string): string[] {
  return [...template.matchAll(TOKEN)].map((m) => m[1]!)
}
