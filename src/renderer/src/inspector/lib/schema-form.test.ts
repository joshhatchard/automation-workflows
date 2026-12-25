import { describe, expect, it } from 'vitest'
import { carryParams, formatParam, paramFields, parseParam } from './schema-form'

const schema = {
  type: 'object',
  properties: {
    url: { type: 'string', description: 'Page link' },
    limit: { type: 'integer' },
    deep: { type: 'boolean' },
    urls: { type: 'array', items: { type: 'string' } },
    mode: { enum: ['fast', 'slow'] }
  },
  required: ['url']
}

describe('paramFields', () => {
  it('maps schema props to simple kinds', () => {
    expect(paramFields(schema)).toEqual([
      {
        name: 'url',
        kind: 'string',
        required: true,
        description: 'Page link',
        enumValues: undefined
      },
      {
        name: 'limit',
        kind: 'number',
        required: false,
        description: undefined,
        enumValues: undefined
      },
      {
        name: 'deep',
        kind: 'boolean',
        required: false,
        description: undefined,
        enumValues: undefined
      },
      {
        name: 'urls',
        kind: 'json',
        required: false,
        description: undefined,
        enumValues: undefined
      },
      {
        name: 'mode',
        kind: 'string',
        required: false,
        description: undefined,
        enumValues: ['fast', 'slow']
      }
    ])
    expect(paramFields(undefined)).toEqual([])
  })
})

describe('parseParam / formatParam', () => {
  const [, limit, , urls] = paramFields(schema)
  it('parses plain numbers and JSON, keeps templates as text', () => {
    expect(parseParam(limit!, '5')).toBe(5)
    expect(parseParam(limit!, '{{trigger.n}}')).toBe('{{trigger.n}}')
    expect(parseParam(urls!, '["a"]')).toEqual(['a'])
    expect(parseParam(urls!, '{{steps.x.json.picked}}')).toBe('{{steps.x.json.picked}}')
    expect(parseParam(urls!, '[oops')).toBe('[oops')
    expect(parseParam(limit!, '  ')).toBeUndefined()
  })
  it('formats values back for editing', () => {
    expect(formatParam(limit!, 5)).toBe('5')
    expect(formatParam(urls!, ['a'])).toBe('[\n  "a"\n]')
    expect(formatParam(urls!, undefined)).toBe('')
  })
})

describe('carryParams', () => {
  it('keeps only params the new tool knows', () => {
    expect(carryParams({ url: 'x', other: 1 }, schema)).toEqual({ url: 'x' })
  })
})
