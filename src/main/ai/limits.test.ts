import { describe, expect, it } from 'vitest'
import { classifyLimit, friendlyTime, parseResetTime } from './limits'

// Tue 23 Dec 2026, 10:00 local time.
const now = new Date(2026, 11, 22, 10, 0, 0)

describe('classifyLimit', () => {
  it('spots plan limits from Claude Code and Codex', () => {
    for (const t of [
      "You've hit your session limit · resets 3:45pm",
      "You've hit your weekly limit · resets Mon 12:00am",
      "You've hit your Opus limit · resets 3:45pm",
      'Usage limit reached · wrapping up',
      'Out of usage credits · waiting for auto-reload',
      'Credit balance is too low',
      "You've hit your usage limit. Upgrade to Pro or try again in 2 hours 5 minutes.",
      'usage_limit_reached'
    ])
      expect(classifyLimit(t), t).toBe('usage_limit')
  })

  it('spots short-term rate limits and overload', () => {
    for (const t of [
      'Server is temporarily limiting requests',
      'Request rejected (429)',
      'API Error: Repeated 529 Overloaded errors',
      'Opus is experiencing high load',
      'exceeded retry limit, last status: 429 Too Many Requests'
    ])
      expect(classifyLimit(t), t).toBe('rate_limit')
  })

  it('leaves other errors alone', () => {
    expect(classifyLimit('Not logged in · Please run /login')).toBeNull()
    expect(classifyLimit('stream disconnected before completion')).toBeNull()
  })
})

describe('parseResetTime', () => {
  it('reads a clock time later today, or tomorrow once it has passed', () => {
    expect(new Date(parseResetTime('resets 3:45pm', now)!)).toEqual(new Date(2026, 11, 22, 15, 45))
    expect(new Date(parseResetTime('resets 9am', now)!)).toEqual(new Date(2026, 11, 23, 9, 0))
  })

  it('reads a weekday', () => {
    expect(new Date(parseResetTime('resets Mon 12:00am', now)!)).toEqual(
      new Date(2026, 11, 28, 0, 0)
    )
  })

  it('reads epoch seconds and "try again in"', () => {
    expect(parseResetTime('Claude AI usage limit reached|1767225600', now)).toBe(
      new Date(1767225600 * 1000).toISOString()
    )
    expect(new Date(parseResetTime('try again in 2 hours 5 minutes', now)!)).toEqual(
      new Date(2026, 11, 22, 12, 5)
    )
    expect(new Date(parseResetTime('Try again in 1 day', now)!)).toEqual(
      new Date(2026, 11, 23, 10, 0)
    )
    expect(parseResetTime('no time here', now)).toBeUndefined()
  })

  it('formats times in plain words', () => {
    expect(friendlyTime(new Date(2026, 11, 22, 15, 45).toISOString(), now)).toMatch(/3:45/)
    expect(friendlyTime(new Date(2026, 11, 28, 0, 0).toISOString(), now)).toMatch(/Mon/)
  })
})
