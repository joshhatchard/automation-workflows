import { describe, expect, it } from 'vitest'
import { chunkDiff, diffCounts, diffLines } from './diff'

const show = (before: string, after: string): string[] =>
  diffLines(before, after).map(
    (l) => `${l.kind === 'added' ? '+' : l.kind === 'removed' ? '-' : ' '}${l.text}`
  )

describe('diffLines', () => {
  it('marks added, removed and unchanged lines in order', () => {
    expect(show('hook\nsetup\npayoff', 'hook\ntwist\npayoff\ncta')).toEqual([
      ' hook',
      '-setup',
      '+twist',
      ' payoff',
      '+cta'
    ])
  })

  it('handles empty sides and windows line endings', () => {
    expect(show('', 'a\nb')).toEqual(['+a', '+b'])
    expect(show('a\r\nb\r\n', 'a\nb')).toEqual([' a', ' b'])
    expect(diffLines('', '')).toEqual([])
  })

  it('counts changes', () => {
    expect(diffCounts(diffLines('a\nb\nc', 'a\nc\nd'))).toEqual({ added: 1, removed: 1 })
  })

  it('stays fast on long, mostly equal outputs', () => {
    const big = Array.from({ length: 5000 }, (_, i) => `line ${i}`)
    const changed = [...big]
    changed[2500] = 'changed'
    const t = Date.now()
    expect(diffCounts(diffLines(big.join('\n'), changed.join('\n')))).toEqual({
      added: 1,
      removed: 1
    })
    expect(Date.now() - t).toBeLessThan(500)
  })
})

describe('chunkDiff', () => {
  it('folds long unchanged stretches and keeps context around changes', () => {
    const before = Array.from({ length: 20 }, (_, i) => `l${i}`).join('\n')
    const after = before.replace('l10', 'X')
    const chunks = chunkDiff(diffLines(before, after), 2)
    expect(
      chunks.map((c) => (c.kind === 'gap' ? `gap ${c.count}` : `${c.lines.length} lines`))
    ).toEqual(['gap 8', '6 lines', 'gap 7'])
  })

  it('does not fold short stretches', () => {
    const chunks = chunkDiff(diffLines('a\nb\nc', 'a\nB\nc'), 2)
    expect(chunks).toHaveLength(1)
  })
})
