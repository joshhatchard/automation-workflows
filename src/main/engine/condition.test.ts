import { describe, expect, it } from 'vitest'
import type { TemplateContext } from '@shared/template'
import { checkCondition, evaluateCondition, isTruthy } from './condition'

const ctx: TemplateContext = {
  steps: {
    judge: {
      text: 'Looks good, no errors',
      json: { approved: true, score: 8, tags: ['Funny', 'fast'], format: 'skit', empty: [] },
      artifacts: []
    },
    other: { text: 'no', artifacts: [] }
  },
  inputKeys: ['judge'],
  trigger: { force: 'yes', count: '3' }
}

const ev = (expr: string): boolean => {
  const r = evaluateCondition(expr, ctx, 'judge')
  if (!r.ok) throw new Error(r.error)
  return r.value
}

describe('conditions', () => {
  it('is true when empty', () => {
    expect(evaluateCondition('', ctx)).toEqual({ ok: true, value: true })
    expect(evaluateCondition(undefined, ctx)).toEqual({ ok: true, value: true })
  })

  it('checks truthiness', () => {
    expect(ev('{{output.json.approved}}')).toBe(true)
    expect(ev('{{output.json.empty}}')).toBe(false)
    expect(ev('{{steps.other.text}}')).toBe(false)
    expect(ev('{{output.json.missing}}')).toBe(false)
    expect(ev('{{output}}')).toBe(true)
  })

  it('compares numbers, text and booleans', () => {
    expect(ev('{{output.json.score}} >= 7')).toBe(true)
    expect(ev('{{output.json.score}} < 7')).toBe(false)
    expect(ev('{{trigger.count}} == 3')).toBe(true)
    expect(ev('{{output.json.format}} == "skit"')).toBe(true)
    expect(ev("{{output.json.format}} != 'skit'")).toBe(false)
    expect(ev('{{output.json.format}} = skit')).toBe(true)
    expect(ev('{{output.json.approved}} == true')).toBe(true)
    expect(ev('{{output.json.missing}} == empty')).toBe(true)
  })

  it('checks contains on text and lists, any case', () => {
    expect(ev('{{output.text}} contains "ERRORS"')).toBe(true)
    expect(ev('{{output.json.tags}} contains funny')).toBe(true)
    expect(ev('{{output.json.tags}} not contains "slow"')).toBe(true)
  })

  it('combines with and, or, not and brackets', () => {
    expect(ev('{{output.json.approved}} and {{output.json.score}} > 9')).toBe(false)
    expect(ev('{{output.json.score}} > 9 or {{trigger.force}}')).toBe(true)
    expect(ev('not ({{output.json.score}} > 9 || {{steps.other.text}})')).toBe(true)
    expect(ev('!{{output.json.approved}} && true')).toBe(false)
  })

  it('reports broken conditions in plain words', () => {
    expect(checkCondition('{{output.json.x')).toBe('A {{ has no closing }}.')
    expect(checkCondition('(true')).toBe('A ( is never closed.')
    expect(checkCondition('"open')).toBe('A quote is never closed.')
    expect(checkCondition('true false')).toBe('There is something extra at the end.')
    expect(checkCondition('{{output.json.score}} >')).toBe('Something to compare is missing.')
    expect(checkCondition('{{output.json.score}} > 3')).toBeNull()
    expect(evaluateCondition('(true', ctx)).toEqual({ ok: false, error: 'A ( is never closed.' })
  })

  it('treats the usual falsy words as false', () => {
    for (const v of [undefined, null, false, 0, '', ' no ', 'FALSE', '0', [], {}])
      expect(isTruthy(v)).toBe(false)
    for (const v of [true, 1, 'yes', 'anything', [0], { a: 1 }]) expect(isTruthy(v)).toBe(true)
  })
})
