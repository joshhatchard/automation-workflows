import { describe, expect, it } from 'vitest'
import { buildReelsWorkflow } from '@shared/templates/reels'
import { BUILTIN_TOOL_DEFS } from '../tools/builtin/definitions'
import { explainWorkflow } from './explain'

describe('explainWorkflow', () => {
  it('walks the reels template in run order, one line per step', () => {
    const wf = buildReelsWorkflow()
    const text = explainWorkflow(wf, Object.values(BUILTIN_TOOL_DEFS))
    const lines = text.split('\n')
    expect(lines[0]).toBe('“Viral reels to scripts” has 10 steps.')
    expect(lines[1]).toMatch(/^1\. Start: you press Run and fill in /)
    expect(lines[2]).toMatch(
      /^2\. Find similar viral reels: .* It can use web search and fetch web page\.$/
    )
    expect(lines.some((l) => /Pick the best reels: the run waits for you to fill in/.test(l))).toBe(
      true
    )
    expect(lines.some((l) => /Extract key frames: runs extract frames, no AI\./.test(l))).toBe(true)
    expect(lines.at(-1)).toMatch(/^10\. Save content pack: saves the result as /)
    expect(text).not.toContain('{{')
    expect(text).not.toContain('Editing') // notes are left out
  })
})
