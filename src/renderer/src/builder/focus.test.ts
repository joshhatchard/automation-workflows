import { describe, expect, it } from 'vitest'
import { EXPLAIN_PROMPT, fixPrompt, focusPrompt } from './focus'

/**
 * These exact words are what the main-process builder recognises
 * (src/main/builder/requests.ts) and what its recorded tests use.
 */
describe('request wording', () => {
  it('selected step', () => {
    expect(focusPrompt({ label: 'Write scripts', key: 'write_scripts' }, ' use sonnet ')).toBe(
      'About the selected step "Write scripts" (key: write_scripts). Change only this step unless I say otherwise.\n\nuse sonnet'
    )
  })

  it('explain', () => {
    expect(EXPLAIN_PROMPT.startsWith('Explain this workflow in plain words')).toBe(true)
  })

  it('fix, with the last log lines only', () => {
    const logs = Array.from({ length: 20 }, (_, i) => ({ level: 'info', message: `line ${i}` }))
    const p = fixPrompt({ label: 'Find reels', key: 'find_reels' }, 'Boom', logs)
    expect(p).toContain('About the selected step "Find reels" (key: find_reels).')
    expect(p).toContain(
      'This step failed in the last run.\nError: Boom\nLast log lines:\n[info] line 5\n'
    )
    expect(p).not.toContain('line 4\n')
    expect(p).toContain('[info] line 19\n\nFind the cause and change the workflow so it works.')
  })
})
