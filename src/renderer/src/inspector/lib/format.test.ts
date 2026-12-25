import { describe, expect, it } from 'vitest'
import { formatDuration, formatUsage } from './format'

describe('format', () => {
  it('formats durations', () => {
    const t = '2026-01-01T00:00:00.000Z'
    expect(formatDuration(undefined)).toBeNull()
    expect(formatDuration(t, '2026-01-01T00:00:00.250Z')).toBe('250 ms')
    expect(formatDuration(t, '2026-01-01T00:00:02.500Z')).toBe('2.5 s')
    expect(formatDuration(t, '2026-01-01T00:01:05.000Z')).toBe('1 min 5 s')
  })
  it('formats usage', () => {
    expect(formatUsage(undefined)).toBeNull()
    expect(formatUsage({ inputTokens: 1200, outputTokens: 30, costUsd: 0.0123 })).toBe(
      `${(1200).toLocaleString()} in · 30 out · $0.01`
    )
  })
})
