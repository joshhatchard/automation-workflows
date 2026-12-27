import type { HumanField } from '@shared/types'
import { honixScriptProblem } from '@shared/honix'

/**
 * Form state for a human step or the start form. Values stay in their "editing"
 * shape (numbers as strings) until `normalizeValues` turns them into what the
 * engine receives.
 */
export interface ReviewDecision {
  id: string
  status?: 'approved' | 'rejected'
  script: string
  note: string
}
export type FieldValue = string | string[] | boolean | ReviewDecision[]
export type FieldValues = Record<string, FieldValue>

function asStringArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => String(x))
  if (typeof v === 'string' && v) return [v]
  return []
}

export function initialValue(field: HumanField): FieldValue {
  const d = field.defaultValue
  switch (field.type) {
    case 'multichoice':
    case 'file':
      return asStringArray(d)
    case 'confirm':
      return d === true
    case 'review':
      return (field.reviewOptions ?? []).map((option) => ({
        id: option.id,
        script: option.script,
        note: ''
      }))
    default:
      return d === undefined || d === null ? '' : String(d)
  }
}

export function initialValues(fields: HumanField[]): FieldValues {
  return Object.fromEntries(fields.map((f) => [f.key, initialValue(f)]))
}

function isEmpty(v: FieldValue | undefined): boolean {
  if (v === undefined) return true
  if (typeof v === 'boolean') return !v
  if (Array.isArray(v)) return v.length === 0
  return v.trim() === ''
}

function isLink(s: string): boolean {
  try {
    const u = new URL(s.trim())
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

/** Plain-words problems keyed by field key. Empty object means good to go. */
export function validateValues(fields: HumanField[], values: FieldValues): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const f of fields) {
    const v = values[f.key]
    if (isEmpty(v)) {
      if (f.required) {
        errors[f.key] =
          f.type === 'confirm'
            ? 'Tick this to carry on.'
            : f.type === 'choice' || f.type === 'multichoice'
              ? 'Pick at least one.'
              : f.type === 'file'
                ? 'Add a file.'
                : 'This one is needed.'
      }
      continue
    }
    if (f.type === 'review' && Array.isArray(v)) {
      const choices = v as ReviewDecision[]
      const missing = (f.reviewOptions ?? []).filter(
        (option) => !choices.some((choice) => choice.id === option.id && choice.status)
      )
      if (missing.length)
        errors[f.key] = `Choose Approve or Reject for: ${missing.map((x) => x.title).join(', ')}.`
      const bad = choices.find((choice) => {
        const option = f.reviewOptions?.find((item) => item.id === choice.id)
        return option && honixScriptProblem(choice.script, f).length > 0
      })
      if (bad) {
        const title =
          f.reviewOptions?.find((option) => option.id === bad.id)?.title ?? 'this script'
        errors[f.key] = `${title}: ${honixScriptProblem(bad.script, f)}`
      }
    }
    if (f.type === 'number' && typeof v === 'string' && !Number.isFinite(Number(v.trim()))) {
      errors[f.key] = 'Use a number.'
    }
    if (f.type === 'url' && typeof v === 'string' && !isLink(v)) {
      errors[f.key] = 'Use a full link, like https://example.com'
    }
  }
  return errors
}

/**
 * What the engine receives: numbers as numbers, links and text trimmed,
 * empty optional fields left out. Files are a list of paths.
 */
export function normalizeValues(
  fields: HumanField[],
  values: FieldValues
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const f of fields) {
    const v = values[f.key]
    if (f.type === 'confirm') {
      out[f.key] = v === true
      continue
    }
    if (isEmpty(v)) continue
    if (f.type === 'number' && typeof v === 'string') out[f.key] = Number(v.trim())
    else if (f.type === 'longtext' && typeof v === 'string') out[f.key] = v.replace(/\s+$/, '')
    else if (typeof v === 'string') out[f.key] = v.trim()
    else out[f.key] = v
  }
  return out
}

/** Toggle an option in a multichoice list, keeping the options' own order. */
export function toggleOption(selected: string[], option: string, options: string[]): string[] {
  const next = selected.includes(option)
    ? selected.filter((o) => o !== option)
    : [...selected, option]
  return [...next].sort((a, b) => options.indexOf(a) - options.indexOf(b))
}
