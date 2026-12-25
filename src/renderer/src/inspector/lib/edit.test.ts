import { describe, expect, it } from 'vitest'
import { buildReelsWorkflow } from '@shared/templates/reels'
import { countRefsTo, keyError, patchConfig, patchNode, renameStepKey, rewriteRefs } from './edit'

const wf = buildReelsWorkflow()
const byKey = (w: typeof wf, k: string) => w.nodes.find((n) => n.key === k)!

describe('rewriteRefs', () => {
  it('renames step references and leaves look-alikes alone', () => {
    const t = '{{steps.a.text}} {{ steps.a }} {{steps.ab.text}} {{steps.a.json.x}} {{trigger.a}}'
    expect(rewriteRefs(t, 'a', 'b')).toBe(
      '{{steps.b.text}} {{ steps.b }} {{steps.ab.text}} {{steps.b.json.x}} {{trigger.a}}'
    )
  })
})

describe('keyError', () => {
  const find = byKey(wf, 'find_similar_viral_reels')
  it('accepts a fresh valid key and the current one', () => {
    expect(keyError(wf, find.id, 'find_reels')).toBeNull()
    expect(keyError(wf, find.id, find.key)).toBeNull()
  })
  it('rejects bad shapes and clashes', () => {
    expect(keyError(wf, find.id, '')).toMatch(/empty/)
    expect(keyError(wf, find.id, 'Find Reels')).toMatch(/lowercase/)
    expect(keyError(wf, find.id, '1abc')).toMatch(/lowercase/)
    expect(keyError(wf, find.id, 'write_scripts')).toMatch(/already uses/)
  })
})

describe('renameStepKey', () => {
  it('renames the step and every template that points at it', () => {
    const find = byKey(wf, 'find_similar_viral_reels')
    expect(countRefsTo(wf, find.key)).toBe(1)
    const next = renameStepKey(wf, find.id, 'find_reels')
    expect(byKey(next, 'find_reels').id).toBe(find.id)
    const pick = byKey(next, 'pick_the_best_reels')
    expect(pick.kind === 'human' && pick.config.fields[0]!.optionsFrom).toBe(
      '{{steps.find_reels.json.reels}}'
    )
    expect(countRefsTo(next, 'find_similar_viral_reels')).toBe(0)
  })
  it('updates tool params too', () => {
    const pick = byKey(wf, 'pick_the_best_reels')
    const next = renameStepKey(wf, pick.id, 'picks')
    const frames = byKey(next, 'extract_key_frames')
    expect(frames.kind === 'tool' && frames.config.params.urls).toBe('{{steps.picks.json.picked}}')
  })
  it('does not touch the original workflow', () => {
    const before = JSON.stringify(wf)
    renameStepKey(wf, byKey(wf, 'write_scripts').id, 'scripts')
    expect(JSON.stringify(wf)).toBe(before)
  })
})

describe('patchNode / patchConfig', () => {
  it('merges onto the right node only', () => {
    const scripts = byKey(wf, 'write_scripts')
    const next = patchConfig(patchNode(wf, scripts.id, { label: 'Scripts' }), scripts.id, {
      maxTurns: 4
    })
    const n = next.nodes.find((x) => x.id === scripts.id)!
    expect(n.label).toBe('Scripts')
    expect(n.kind === 'agent' && n.config.maxTurns).toBe(4)
    expect(n.kind === 'agent' && n.config.saveAs).toBe('scripts.md')
    expect(next.nodes.filter((x) => x !== n)).toEqual(wf.nodes.filter((x) => x.id !== scripts.id))
  })
})
