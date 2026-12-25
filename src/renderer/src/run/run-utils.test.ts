// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/api', () => ({ api: {} }))
const { applyRunEvent } = await import('@/store/run-store')
const {
  buildRunLog,
  formatCost,
  formatDuration,
  runNotice,
  runTotals,
  timelineSteps,
  waitingSteps
} = await import('./run-utils')
const { eventsToWaiting, makeRun, makeWorkflow, stepId } = await import('./test-fixtures')

const replay = (wf = makeWorkflow()) => {
  const events = eventsToWaiting(wf)
  return events.reduce(applyRunEvent, makeRun(wf))
}

describe('timelineSteps', () => {
  it('lists runnable steps in run order and leaves notes out', () => {
    const wf = makeWorkflow()
    const steps = timelineSteps(replay(wf), Date.parse('2026-12-25T10:00:06Z'))
    expect(steps.map((s) => s.node.label)).toEqual(['Start', 'Find ideas', 'Pick ideas', 'Save'])
    expect(steps.map((s) => s.state.status)).toEqual([
      'succeeded',
      'succeeded',
      'waiting_input',
      'idle'
    ])
    expect(steps[1]!.durationMs).toBe(4000)
  })
})

describe('buildRunLog', () => {
  it('merges starts, tool use and finishes in time order', () => {
    const run = replay()
    const lines = buildRunLog(run).map((l) => `${l.step ?? '-'}: ${l.message}`)
    expect(lines).toEqual([
      '-: Run started',
      'Start: Started',
      'Start: Done',
      'Find ideas: Started',
      'Find ideas: Used web_search: 8 results',
      'Find ideas: Done'
    ])
  })

  it('says why a run failed', () => {
    const wf = makeWorkflow()
    let run = replay(wf)
    run = applyRunEvent(run, {
      type: 'run.status',
      runId: run.id,
      status: 'failed',
      at: '2026-12-25T10:01:00Z',
      error: 'Claude Code not found'
    })
    expect(buildRunLog(run).at(-1)).toMatchObject({
      level: 'error',
      message: 'Run failed: Claude Code not found'
    })
  })
})

describe('runTotals', () => {
  it('adds up cost, tokens and finished steps', () => {
    const t = runTotals(replay(), Date.parse('2026-12-25T10:00:10Z'))
    expect(t).toMatchObject({ costUsd: 0.012, inputTokens: 100, done: 2, total: 4 })
    expect(t.elapsedMs).toBe(10_000)
  })
})

describe('runNotice', () => {
  it('fires once when a step starts waiting', () => {
    const wf = makeWorkflow()
    const events = eventsToWaiting(wf)
    const beforeWait = events.slice(0, -2).reduce(applyRunEvent, makeRun(wf))
    const waiting = applyRunEvent(beforeWait, events.at(-2)!)
    expect(runNotice(beforeWait, waiting)).toEqual({
      title: 'Your turn: Pick ideas',
      body: 'Pick the ideas you like.',
      nodeId: stepId(wf, 'Pick ideas')
    })
    expect(runNotice(waiting, applyRunEvent(waiting, events.at(-1)!))).toBeNull()
  })

  it('fires when the run finishes or fails, not when stopped', () => {
    const run = makeRun()
    const done = { ...run, status: 'succeeded' as const }
    expect(runNotice(run, done)?.title).toBe('Run finished')
    expect(runNotice(run, { ...run, status: 'failed', error: 'boom' })?.body).toBe(
      'Reel ideas: boom'
    )
    expect(runNotice(run, { ...run, status: 'cancelled' })).toBeNull()
  })
})

describe('waitingSteps and formatting', () => {
  it('finds the waiting step', () => {
    expect(waitingSteps(replay()).map((s) => s.status)).toEqual(['waiting_input'])
  })
  it('formats time and money plainly', () => {
    expect(formatDuration(4_000)).toBe('4s')
    expect(formatDuration(75_000)).toBe('1m 15s')
    expect(formatDuration(3_720_000)).toBe('1h 02m')
    expect(formatCost(0)).toBe('$0')
    expect(formatCost(0.004)).toBe('<$0.01')
    expect(formatCost(0.126)).toBe('$0.13')
  })
})
