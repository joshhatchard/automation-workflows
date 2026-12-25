import { describe, expect, it } from 'vitest'
import { createEdge, createNode, createWorkflow } from '@shared/factory'
import { buildReelsWorkflow } from '@shared/templates/reels'
import type { Run } from '@shared/types'
import {
  buildSamples,
  samplesFromRun,
  stepsUsedBy,
  triggerFieldsUsedBy,
  triggerSample,
  usesInput
} from './test-inputs'

const wf = buildReelsWorkflow()
const node = (k: string) => wf.nodes.find((n) => n.key === k)!

describe('stepsUsedBy', () => {
  it('lists the steps a step refers to', () => {
    expect(stepsUsedBy(wf, node('break_down_the_hooks').id).map((s) => s.key)).toEqual(
      expect.arrayContaining(['pick_the_best_reels', 'extract_key_frames'])
    )
    expect(stepsUsedBy(wf, node('write_scripts').id).map((s) => s.key)).toEqual([
      'choose_hooks_to_film'
    ])
  })
  it('includes direct parents when the step takes {{input}}', () => {
    const w = createWorkflow()
    const a = createNode('agent', { label: 'A', takenKeys: ['start'] })
    const out = createNode('output', { label: 'Out', takenKeys: ['start', 'a'] })
    w.nodes.push(a, out)
    w.edges.push(createEdge(w.nodes[0]!.id, a.id), createEdge(a.id, out.id))
    expect(usesInput(out)).toBe(true)
    expect(usesInput(node('save_content_pack'))).toBe(false)
    expect(stepsUsedBy(w, out.id).map((s) => s.key)).toEqual(['a'])
  })
})

describe('triggerFieldsUsedBy', () => {
  it('asks only for the start inputs the step uses', () => {
    expect(
      triggerFieldsUsedBy(wf, node('write_hooks_for_my_account').id).map((f) => f.key)
    ).toEqual(['templates', 'niche', 'account'])
    expect(triggerFieldsUsedBy(wf, node('write_scripts').id)).toEqual([])
  })
})

describe('samples', () => {
  it('prefills from a run and builds sample outputs', () => {
    const pick = node('pick_the_best_reels')
    const run = {
      triggerInputs: {},
      nodes: {
        [pick.id]: { output: { text: 'Picked: a', json: { picked: ['a'] }, artifacts: [] } }
      }
    } as unknown as Run
    const drafts = samplesFromRun(wf, node('break_down_the_hooks').id, run)
    expect(drafts.pick_the_best_reels).toEqual({
      text: 'Picked: a',
      json: '{\n  "picked": [\n    "a"\n  ]\n}'
    })
    expect(drafts.extract_key_frames).toEqual({ text: '', json: '' })
    const { samples, error } = buildSamples(drafts)
    expect(error).toBeUndefined()
    expect(samples.pick_the_best_reels).toEqual({
      text: 'Picked: a',
      json: { picked: ['a'] },
      artifacts: []
    })
    expect(samples.extract_key_frames).toEqual({ text: '', artifacts: [] })
  })
  it('reports bad JSON', () => {
    expect(buildSamples({ x: { text: '', json: '{' } }).error?.key).toBe('x')
  })
  it('renders the start step like the engine does', () => {
    const fields = [
      { key: 'a', label: 'A', type: 'text' as const },
      { key: 'b', label: 'B', type: 'text' as const }
    ]
    expect(triggerSample(fields, { a: 'x', b: '' }).text).toBe('A: x')
  })
})
