import { describe, expect, it } from 'vitest'
import { listRefs, renderParams, renderTemplate, type TemplateContext } from './template'

const ctx: TemplateContext = {
  steps: {
    find: {
      label: 'Find reels',
      text: 'found 2',
      json: { reels: [{ title: 'A' }, { title: 'B' }] },
      artifacts: []
    },
    hooks: { label: 'Hooks', text: 'hook list', artifacts: [] }
  },
  inputKeys: ['find', 'hooks'],
  trigger: { niche: 'design students' },
  now: '2026-12-25T00:00:00.000Z'
}

describe('renderTemplate', () => {
  it('renders input with headings', () => {
    expect(renderTemplate('{{input}}', ctx).text).toBe(
      '## Find reels\n\nfound 2\n\n## Hooks\n\nhook list'
    )
  })
  it('resolves steps, json paths and trigger values', () => {
    const r = renderTemplate(
      '{{ steps.find }} / {{steps.find.json.reels.1.title}} / {{trigger.niche}} / {{now}}',
      ctx
    )
    expect(r.text).toBe('found 2 / B / design students / 2026-12-25T00:00:00.000Z')
    expect(r.missing).toEqual([])
  })
  it('reports missing refs and renders them empty', () => {
    const r = renderTemplate('x{{steps.nope.text}}y{{trigger.age}}', ctx)
    expect(r.text).toBe('xy')
    expect(r.missing).toEqual(['steps.nope.text', 'trigger.age'])
  })
  it('pretty-prints objects', () => {
    expect(renderTemplate('{{steps.find.json.reels.0}}', ctx).text).toBe('{\n  "title": "A"\n}')
  })
})

describe('renderParams', () => {
  it('keeps raw values for whole-token strings', () => {
    const r = renderParams(
      {
        list: '{{steps.find.json.reels}}',
        label: 'n={{trigger.niche}}',
        nested: ['{{steps.hooks}}']
      },
      ctx
    )
    expect(r.params.list).toEqual([{ title: 'A' }, { title: 'B' }])
    expect(r.params.label).toBe('n=design students')
    expect(r.params.nested).toEqual(['hook list'])
  })
})

describe('listRefs', () => {
  it('lists refs', () => {
    expect(listRefs('{{input}} and {{ steps.a.json.b }}')).toEqual(['input', 'steps.a.json.b'])
  })
})
