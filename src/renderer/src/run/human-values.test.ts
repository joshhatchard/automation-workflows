import { describe, expect, it } from 'vitest'
import type { HumanField } from '@shared/types'
import { initialValues, normalizeValues, toggleOption, validateValues } from './human-values'

const fields: HumanField[] = [
  { key: 'title', label: 'Title', type: 'text', required: true },
  { key: 'notes', label: 'Notes', type: 'longtext' },
  { key: 'link', label: 'Link', type: 'url' },
  { key: 'count', label: 'How many', type: 'number', defaultValue: 3 },
  { key: 'tone', label: 'Tone', type: 'choice', options: ['Funny', 'Calm'], required: true },
  { key: 'picks', label: 'Picks', type: 'multichoice', options: ['a', 'b', 'c'] },
  { key: 'files', label: 'Files', type: 'file' },
  { key: 'ok', label: 'Looks good', type: 'confirm', required: true }
]

describe('human values', () => {
  it('starts from defaults in editing shape', () => {
    expect(initialValues(fields)).toEqual({
      title: '',
      notes: '',
      link: '',
      count: '3',
      tone: '',
      picks: [],
      files: [],
      ok: false
    })
  })

  it('reports missing and malformed answers in plain words', () => {
    const v = { ...initialValues(fields), link: 'example.com', count: 'lots' }
    expect(validateValues(fields, v)).toEqual({
      title: 'This one is needed.',
      tone: 'Pick at least one.',
      ok: 'Tick this to carry on.',
      link: 'Use a full link, like https://example.com',
      count: 'Use a number.'
    })
  })

  it('normalises for the engine', () => {
    const v = {
      ...initialValues(fields),
      title: '  Desk tour ',
      notes: 'line one\nline two\n\n',
      count: '5',
      tone: 'Funny',
      picks: ['c', 'a'],
      files: ['/Users/josh/clip.mp4'],
      ok: true
    }
    expect(validateValues(fields, v)).toEqual({})
    expect(normalizeValues(fields, v)).toEqual({
      title: 'Desk tour',
      notes: 'line one\nline two',
      count: 5,
      tone: 'Funny',
      picks: ['c', 'a'],
      files: ['/Users/josh/clip.mp4'],
      ok: true
    })
  })

  it('toggles options and keeps their order', () => {
    expect(toggleOption(['c'], 'a', ['a', 'b', 'c'])).toEqual(['a', 'c'])
    expect(toggleOption(['a', 'c'], 'a', ['a', 'b', 'c'])).toEqual(['c'])
  })

  it('reports invalid edited review scripts before continuing', () => {
    const review: HumanField[] = [
      {
        key: 'scripts',
        label: 'Scripts',
        type: 'review',
        required: true,
        maxLines: 1,
        reviewOptions: [{ id: 'a', title: 'Late launch', premise: 'p', script: 'Good.' }]
      }
    ]
    expect(
      validateValues(review, {
        scripts: [{ id: 'a', status: 'approved', script: 'one\ntwo', note: '' }]
      })
    ).toEqual({
      scripts: 'Late launch: The script has 2 lines (most 1).'
    })
  })
})
