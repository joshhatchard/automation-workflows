import { describe, expect, it } from 'vitest'
import { parseRequest } from './requests'

describe('parseRequest', () => {
  it('reads a selected-step request', () => {
    const r = parseRequest(
      'About the selected step "Write scripts" (key: write_scripts). Change only this step unless I say otherwise.\n\nuse sonnet'
    )
    expect(r).toEqual({
      kind: 'build',
      text: 'use sonnet',
      focus: { label: 'Write scripts', key: 'write_scripts' }
    })
  })
  it('reads explain and fix requests', () => {
    expect(
      parseRequest('Explain this workflow in plain words, one short line per step.').kind
    ).toBe('explain')
    const fix = parseRequest(
      'About the selected step "A" (key: a). Change only this step unless I say otherwise.\n\nThis step failed in the last run.\nError: boom'
    )
    expect(fix.kind).toBe('fix')
    expect(fix.focus?.key).toBe('a')
  })
  it('treats anything else as a build', () => {
    expect(parseRequest('add captions')).toEqual({ kind: 'build', text: 'add captions' })
  })
})
