import { describe, expect, it } from 'vitest'
import type { TemplateContext } from '@shared/template'
import type { HumanField } from '@shared/types'
import {
  fieldsAsText,
  HumanInputError,
  normaliseHumanValues,
  optionLabel,
  resolveOptions
} from './context'
import { artifactKindFor, changedFiles } from './files'
import { checkJsonSchema, parseJsonAnswer } from './json'

const ctx = (json: unknown, text = ''): TemplateContext => ({
  steps: { find: { text, json, artifacts: [], label: 'Find' } },
  inputKeys: ['find']
})

describe('parseJsonAnswer', () => {
  it('reads bare, fenced and embedded JSON', () => {
    expect(parseJsonAnswer('{"a":1}')).toEqual({ ok: true, value: { a: 1 } })
    expect(parseJsonAnswer('Here:\n```json\n[1,2]\n```')).toEqual({ ok: true, value: [1, 2] })
    expect(parseJsonAnswer('Sure! {"a": {"b": 2}} hope that helps')).toEqual({
      ok: true,
      value: { a: { b: 2 } }
    })
    expect(parseJsonAnswer('nope')).toEqual({ ok: false })
  })
})

describe('checkJsonSchema', () => {
  const schema = {
    type: 'object',
    required: ['reels'],
    properties: {
      reels: {
        type: 'array',
        items: { type: 'object', required: ['url'], properties: { views: { type: 'number' } } }
      },
      mood: { enum: ['fun', 'calm'] }
    }
  }
  it('accepts a matching value', () => {
    expect(checkJsonSchema({ reels: [{ url: 'x', views: 3 }], mood: 'fun' }, schema)).toEqual([])
  })
  it('explains what is wrong', () => {
    expect(checkJsonSchema({}, schema)).toEqual(['reels is missing.'])
    expect(checkJsonSchema({ reels: [{ views: '3' }], mood: 'sad' }, schema)).toEqual([
      'reels.0.url is missing.',
      'reels.0.views should be number, not string.',
      'mood should be one of "fun", "calm".'
    ])
    expect(checkJsonSchema([], schema)).toEqual(['The answer should be object, not array.'])
  })
})

describe('human step helpers', () => {
  it('labels options from strings and objects', () => {
    expect(optionLabel('a')).toBe('a')
    expect(optionLabel({ title: 'Clip', url: 'https://x' })).toBe('Clip — https://x')
    expect(optionLabel({ name: 'Sam' })).toBe('Sam')
    expect(optionLabel({ id: 3 })).toBe('{"id":3}')
  })

  it('resolves optionsFrom arrays, wrapped lists and newline text', () => {
    expect(resolveOptions('{{steps.find.json}}', ctx([{ title: 'A' }, 'B', 'B']))).toEqual([
      'A',
      'B'
    ])
    expect(resolveOptions('{{steps.find.json}}', ctx({ reels: [{ url: 'u1' }] }))).toEqual(['u1'])
    expect(resolveOptions('{{steps.find.text}}', ctx(undefined, '- one\n2. two\n\nthree'))).toEqual(
      ['one', 'two', 'three']
    )
    expect(resolveOptions('{{steps.find.text}}', ctx(undefined, '["x","y"]'))).toEqual(['x', 'y'])
    expect(resolveOptions('{{steps.gone.json}}', ctx(null))).toEqual([])
  })

  const fields: HumanField[] = [
    { key: 'picked', label: 'Picked', type: 'multichoice', required: true },
    { key: 'n', label: 'Count', type: 'number' },
    { key: 'ok', label: 'Looks good', type: 'confirm', required: true },
    { key: 'notes', label: 'Notes', type: 'longtext' }
  ]

  it('validates and normalises submitted values', () => {
    expect(normaliseHumanValues(fields, { picked: 'a', n: '4', ok: 'true' })).toEqual({
      picked: ['a'],
      n: 4,
      ok: true
    })
    expect(() => normaliseHumanValues(fields, { n: 'x' })).toThrow(HumanInputError)
    expect(() => normaliseHumanValues(fields, { n: 'x' })).toThrow(
      'Picked is required. Count needs a number. Looks good is required.'
    )
  })

  it('rejects edited review scripts over their shared limits', () => {
    const review: HumanField[] = [
      {
        key: 'scripts',
        label: 'Scripts',
        type: 'review',
        maxWords: 1,
        reviewOptions: [{ id: 'a', title: 'Too long', premise: 'p', script: 'Fine.' }]
      }
    ]
    expect(() =>
      normaliseHumanValues(review, {
        scripts: [{ id: 'a', status: 'approved', script: 'two words' }]
      })
    ).toThrow('Too long: The script has 2 words (most 1).')
  })

  it('renders answers as "Label: value" lines', () => {
    expect(
      fieldsAsText(fields, {
        picked: ['a', 'b'],
        n: 2,
        ok: true,
        notes: 'line 1\nline 2',
        extra: 'x'
      })
    ).toBe('Picked: a, b\nCount: 2\nLooks good: Yes\nNotes:\nline 1\nline 2\nextra: x')
  })
})

describe('file helpers', () => {
  it('guesses artifact kinds', () => {
    expect(artifactKindFor('a.MD')).toBe('markdown')
    expect(artifactKindFor('clip.mp4')).toBe('video')
    expect(artifactKindFor('notes', 'json')).toBe('json')
    expect(artifactKindFor('blob.bin')).toBe('file')
  })
  it('finds new and changed files', () => {
    const before = new Map([
      ['a.txt', '1:1'],
      ['b.txt', '1:1']
    ])
    const after = new Map([
      ['a.txt', '1:1'],
      ['b.txt', '2:5'],
      ['c/d.png', '9:9']
    ])
    expect(changedFiles(before, after)).toEqual(['b.txt', 'c/d.png'])
  })
})
