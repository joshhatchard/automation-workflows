import { describe, expect, it } from 'vitest'
import { buildReelsWorkflow } from '@shared/templates/reels'
import { insertRef, lintTemplate, templateVariables } from './variables'

const wf = buildReelsWorkflow()
const id = (k: string) => wf.nodes.find((n) => n.key === k)!.id

describe('templateVariables', () => {
  it('offers input, start inputs and only earlier steps', () => {
    const refs = templateVariables(wf, id('write_hooks_for_my_account')).map((v) => v.ref)
    expect(refs).toContain('input')
    expect(refs).toContain('trigger.niche')
    expect(refs).toContain('steps.break_down_the_hooks.text')
    expect(refs).toContain('steps.find_similar_viral_reels.json.reels')
    expect(refs).toContain('steps.pick_the_best_reels.json.picked')
    expect(refs).not.toContain('steps.write_scripts.text')
    expect(refs).not.toContain('steps.write_hooks_for_my_account.text')
  })
  it('only offers .json for steps that produce data', () => {
    const refs = templateVariables(wf, id('write_scripts')).map((v) => v.ref)
    expect(refs).not.toContain('steps.write_hooks_for_my_account.json')
    expect(refs).toContain('steps.choose_hooks_to_film.json.hooks')
    expect(refs).toContain('steps.write_hooks_for_my_account.artifacts')
  })
})

describe('lintTemplate', () => {
  const node = id('break_down_the_hooks')
  it('passes the shipped template', () => {
    for (const n of wf.nodes) {
      if (n.kind !== 'agent') continue
      expect(lintTemplate(n.config.inputTemplate ?? '', wf, n.id)).toEqual([])
    }
  })
  it('flags unknown, later, self and odd references', () => {
    const t =
      '{{steps.nope.text}} {{steps.write_scripts.text}} {{steps.break_down_the_hooks}} {{trigger.colour}} {{steps.pick_the_best_reels.body}} {{foo}} {{input}} {{now}}'
    const issues = lintTemplate(t, wf, node)
    expect(issues.map((i) => i.ref)).toEqual([
      'steps.nope.text',
      'steps.write_scripts.text',
      'steps.break_down_the_hooks',
      'trigger.colour',
      'steps.pick_the_best_reels.body',
      'foo'
    ])
    expect(issues[1]!.message).toMatch(/doesn’t run before/)
  })
})

describe('insertRef', () => {
  it('inserts at the caret and replaces a selection', () => {
    expect(insertRef('ab', 'input', 1)).toEqual({ text: 'a{{input}}b', caret: 10 })
    expect(insertRef('aXXb', 'now', 1, 3).text).toBe('a{{now}}b')
  })
})
