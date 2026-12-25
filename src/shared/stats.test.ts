import { describe, expect, it } from 'vitest'
import type { NodeRunState, Run } from './types'
import { formatCost, formatDuration, formatStats, runStats, stepStats } from './stats'

const node = (id: string, patch: Partial<NodeRunState>): NodeRunState => ({
  nodeId: id,
  status: 'succeeded',
  toolCalls: [],
  logs: [],
  attempt: 1,
  ...patch
})

describe('stats', () => {
  it('measures a step', () => {
    const s = stepStats(
      node('a', {
        startedAt: '2026-01-01T00:00:00.000Z',
        finishedAt: '2026-01-01T00:00:03.200Z',
        usage: { costUsd: 0.012, inputTokens: 1200, outputTokens: 340 }
      })
    )
    expect(s).toEqual({ durationMs: 3200, costUsd: 0.012, inputTokens: 1200, outputTokens: 340 })
    expect(formatStats(s)).toBe('Took 3.2s · $0.012 · 1,200 in / 340 out tokens')
  })

  it('measures a running step up to now and leaves out unknowns', () => {
    const s = stepStats(
      node('a', { status: 'running', startedAt: '2026-01-01T00:00:00.000Z' }),
      '2026-01-01T00:01:05.000Z'
    )
    expect(s.durationMs).toBe(65000)
    expect(formatStats(s)).toBe('Took 1m 5s')
    expect(formatStats(stepStats(node('b', {})))).toBe('')
  })

  it('adds up a run', () => {
    const run = {
      status: 'succeeded',
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:00:10.000Z',
      nodes: {
        a: node('a', { usage: { costUsd: 0.01, inputTokens: 10, outputTokens: 5 } }),
        b: node('b', { usage: { costUsd: 0.02 } }),
        c: node('c', { status: 'pending' })
      }
    } as unknown as Run
    const s = runStats(run)
    expect(s.durationMs).toBe(10000)
    expect(s.costUsd).toBeCloseTo(0.03)
    expect(s.inputTokens).toBe(10)
    expect(s.finishedSteps).toBe(2)
    expect(s.totalSteps).toBe(3)
  })

  it('formats', () => {
    expect(formatDuration(450)).toBe('450ms')
    expect(formatDuration(42000)).toBe('42s')
    expect(formatDuration(3_720_000)).toBe('1h 2m')
    expect(formatCost(0)).toBe('$0')
    expect(formatCost(0.0004)).toBe('under $0.001')
    expect(formatCost(1.5)).toBe('$1.50')
  })
})
