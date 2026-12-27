import { describe, expect, it } from 'vitest'
import type { HumanField } from '@shared/types'
import {
  addField,
  fieldKeyError,
  FIELD_TYPE_LABELS,
  hasOptions,
  keyForLabel,
  moveField,
  parseOptions,
  removeField,
  updateField
} from './fields'

const base: HumanField[] = [
  { key: 'a', label: 'A', type: 'choice', options: ['x'], optionsFrom: '{{steps.s.json}}' },
  { key: 'b', label: 'B', type: 'text' }
]

describe('field list helpers', () => {
  it('offers the structured review field type', () => {
    expect(FIELD_TYPE_LABELS.review).toBe('Review a list')
    expect(hasOptions('review')).toBe(true)
  })

  it('adds a field with a unique key', () => {
    const one = addField(base)
    const two = addField(one)
    expect(two.map((f) => f.key)).toEqual(['a', 'b', 'field', 'field_2'])
  })
  it('drops options when the type no longer needs them', () => {
    expect(updateField(base, 0, { type: 'text' })[0]).toEqual({
      key: 'a',
      label: 'A',
      type: 'text'
    })
    expect(updateField(base, 0, { type: 'multichoice' })[0]!.options).toEqual(['x'])
  })
  it('moves and removes', () => {
    expect(moveField(base, 0, 1).map((f) => f.key)).toEqual(['b', 'a'])
    expect(moveField(base, 0, -1)).toBe(base)
    expect(removeField(base, 0).map((f) => f.key)).toEqual(['b'])
  })
  it('validates keys', () => {
    expect(fieldKeyError(base, 0, 'b')).toMatch(/Another/)
    expect(fieldKeyError(base, 0, 'Bad Key')).toMatch(/lowercase/)
    expect(fieldKeyError(base, 0, 'c')).toBeNull()
    expect(keyForLabel(base, 0, 'B')).toBe('b_2')
  })
  it('parses options one per line', () => {
    expect(parseOptions(' one\n\n two \n')).toEqual(['one', 'two'])
  })
})
