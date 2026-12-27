import { KEY_PATTERN, slugifyKey, uniqueKey } from '@shared/keys'
import type { HumanField, HumanFieldType } from '@shared/types'

export const FIELD_TYPE_LABELS: Record<HumanFieldType, string> = {
  text: 'Short text',
  longtext: 'Long text',
  url: 'Link',
  number: 'Number',
  choice: 'Pick one',
  multichoice: 'Pick several',
  file: 'File',
  confirm: 'Yes / no',
  review: 'Review a list'
}

export const hasOptions = (t: HumanFieldType): boolean => t === 'choice' || t === 'multichoice' || t === 'review'

export function addField(fields: HumanField[]): HumanField[] {
  const key = uniqueKey(
    'field',
    fields.map((f) => f.key)
  )
  return [...fields, { key, label: 'New field', type: 'text' }]
}

export function updateField(
  fields: HumanField[],
  index: number,
  patch: Partial<HumanField>
): HumanField[] {
  return fields.map((f, i) => {
    if (i !== index) return f
    const next = { ...f, ...patch }
    // options only make sense for choice fields
    if (patch.type && !hasOptions(patch.type)) {
      delete next.options
      delete next.optionsFrom
    }
    return next
  })
}

export function removeField(fields: HumanField[], index: number): HumanField[] {
  return fields.filter((_, i) => i !== index)
}

export function moveField(fields: HumanField[], index: number, dir: -1 | 1): HumanField[] {
  const to = index + dir
  if (to < 0 || to >= fields.length) return fields
  const next = [...fields]
  const [f] = next.splice(index, 1)
  next.splice(to, 0, f!)
  return next
}

export function fieldKeyError(fields: HumanField[], index: number, key: string): string | null {
  if (!KEY_PATTERN.test(key))
    return 'Use lowercase letters, numbers and underscores, starting with a letter.'
  if (fields.some((f, i) => i !== index && f.key === key)) return 'Another field uses this key.'
  return null
}

/** Suggested key for a label, unique within the list. */
export function keyForLabel(fields: HumanField[], index: number, label: string): string {
  return uniqueKey(
    slugifyKey(label),
    fields.filter((_, i) => i !== index).map((f) => f.key)
  )
}

/** Options textarea <-> string[] (one per line, blanks dropped). */
export const parseOptions = (text: string): string[] =>
  text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
