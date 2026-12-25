import { afterEach, describe, expect, it } from 'vitest'
import { createWorkflow } from '@shared/factory'
import type { TriggerConfig, Workflow } from '@shared/types'
import { DagRunEngine } from '../engine'
import { makeHarness, type Harness } from '../testing'
import { checkCron, nextRun, parseCron } from './cron'
import { engineTriggerHost, TriggerManager, type Clock, type TriggerHost } from './manager'

const at = (iso: string): Date => new Date(iso)
const next = (cron: string, from: string, tz = 'UTC'): string | undefined =>
  nextRun(parseCron(cron), at(from), tz)?.toISOString()

describe('cron', () => {
  it('finds the next time', () => {
    expect(next('*/15 * * * *', '2026-03-01T10:07:30Z')).toBe('2026-03-01T10:15:00.000Z')
    expect(next('0 9 * * mon-fri', '2026-03-06T09:00:00Z')).toBe('2026-03-09T09:00:00.000Z') // Fri -> Mon
    expect(next('@daily', '2026-12-31T23:59:00Z')).toBe('2027-01-01T00:00:00.000Z')
    expect(next('30 6 1 jan,jul *', '2026-02-01T00:00:00Z')).toBe('2026-07-01T06:30:00.000Z')
    expect(next('0 0 * * 7', '2026-03-02T00:00:00Z')).toBe('2026-03-08T00:00:00.000Z') // 7 = Sunday
  })

  it('reads the time in the workflow time zone', () => {
    // 9am in Sydney (UTC+11 in summer) is 22:00 UTC the day before.
    expect(next('0 9 * * *', '2026-12-25T00:00:00Z', 'Australia/Sydney')).toBe(
      '2026-12-25T22:00:00.000Z'
    )
  })

  it('matches either day field when both are set, like classic cron', () => {
    // The 13th, or any Friday.
    expect(next('0 0 13 * fri', '2026-03-01T00:00:00Z')).toBe('2026-03-06T00:00:00.000Z')
  })

  it('returns null for dates that never come and explains bad input', () => {
    expect(next('0 0 31 2 *', '2026-01-01T00:00:00Z')).toBeUndefined()
    expect(checkCron('* * *')).toBe(
      'A schedule needs five parts: minute, hour, day, month and day of the week.'
    )
    expect(checkCron('61 * * * *')).toBe('"61" is out of range for the minute.')
    expect(checkCron('0 9 * * funday')).toBe('"funday" isn\'t a valid day of the week.')
    expect(checkCron('*/0 * * * *')).toBe('"*/0" has a bad step.')
    expect(checkCron('5,10-20/5 * * * *')).toBeNull()
  })
})

class FakeClock implements Clock {
  private t: number
  private timers: { at: number; fn: () => void; id: number }[] = []
  private seq = 0
  constructor(start: string) {
    this.t = Date.parse(start)
  }
  now(): Date {
    return new Date(this.t)
  }
  setTimeout(fn: () => void, ms: number): unknown {
    const id = ++this.seq
    this.timers.push({ at: this.t + ms, fn, id })
    return id
  }
  clearTimeout(h: unknown): void {
    this.timers = this.timers.filter((x) => x.id !== h)
  }
  pending(): number {
    return this.timers.length
  }
  /** Move time forward, firing due timers in order and letting their promises settle. */
  async advance(ms: number): Promise<void> {
    const end = this.t + ms
    for (;;) {
      this.timers.sort((a, b) => a.at - b.at)
      const due = this.timers[0]
      if (!due || due.at > end) break
      this.timers.shift()
      this.t = due.at
      due.fn()
      for (let i = 0; i < 5; i++) await Promise.resolve()
    }
    this.t = end
  }
}

function wfWith(config: TriggerConfig, name = 'W'): Workflow {
  const wf = createWorkflow(name)
  const start = wf.nodes[0]!
  if (start.kind === 'trigger') start.config = config
  return wf
}

function fakeHost(): TriggerHost & {
  started: { id: string; inputs: unknown; via: string }[]
  active: Set<string>
} {
  const started: { id: string; inputs: unknown; via: string }[] = []
  const active = new Set<string>()
  return {
    started,
    active,
    async start(workflowId, inputs, via) {
      started.push({ id: workflowId, inputs, via })
      const runId = `run-${started.length}`
      active.add(runId)
      return runId
    },
    async isActive(runId) {
      return active.has(runId)
    }
  }
}

describe('TriggerManager', () => {
  it('fires schedules on time and skips while the last run is still going', async () => {
    const clock = new FakeClock('2026-03-01T10:00:30Z')
    const host = fakeHost()
    const m = new TriggerManager(host, clock)
    const events: string[] = []
    m.onEvent((e) => events.push(e.outcome))
    const wf = wfWith({ type: 'schedule', cron: '*/5 * * * *', timezone: 'UTC' })
    m.sync([wf])
    expect(m.upcoming()[0]!.next.toISOString()).toBe('2026-03-01T10:05:00.000Z')

    await clock.advance(5 * 60_000)
    expect(host.started).toEqual([{ id: wf.id, inputs: {}, via: 'schedule' }])
    await clock.advance(5 * 60_000) // run-1 still going
    expect(host.started).toHaveLength(1)
    host.active.clear()
    await clock.advance(5 * 60_000)
    expect(host.started).toHaveLength(2)
    expect(events).toEqual(['started', 'skipped', 'started'])
  })

  it('re-syncs: changed, removed and manual workflows', () => {
    const clock = new FakeClock('2026-03-01T10:00:00Z')
    const m = new TriggerManager(fakeHost(), clock)
    const wf = wfWith({ type: 'schedule', cron: '0 * * * *' })
    m.sync([wf])
    m.sync([wf]) // unchanged: keeps its one timer
    expect(clock.pending()).toBe(1)
    const start = wf.nodes[0]!
    if (start.kind === 'trigger') start.config = { type: 'manual' }
    m.sync([wf])
    expect(clock.pending()).toBe(0)
    m.sync([wfWith({ type: 'schedule', cron: 'nonsense' })])
    expect([...m.problems.values()][0]).toContain('five parts')
  })

  it('routes webhooks by path, checks the secret, and passes the body as start inputs', async () => {
    const host = fakeHost()
    const m = new TriggerManager(host, new FakeClock('2026-03-01T00:00:00Z'))
    const open = wfWith({ type: 'webhook', path: 'new-reel' }, 'Open')
    const locked = wfWith({ type: 'webhook', path: '/Locked/', secret: 's3cret' }, 'Locked')
    const clash = wfWith({ type: 'webhook', path: 'locked' }, 'Clash')
    m.sync([open, locked, clash])
    expect(m.problems.get(clash.id)).toBe('Another workflow already listens on /locked.')

    expect((await m.handleWebhook({ path: '/nope' })).status).toBe(404)
    const ok = await m.handleWebhook({ path: '/new-reel/', body: '{"url":"https://x"}' })
    expect(ok).toEqual({ status: 202, body: { ok: true, runId: 'run-1', message: 'Run started.' } })
    expect(host.started[0]).toEqual({ id: open.id, inputs: { url: 'https://x' }, via: 'webhook' })

    expect((await m.handleWebhook({ path: '/locked', body: {} })).status).toBe(401)
    const authed = await m.handleWebhook({
      path: '/locked',
      headers: { 'X-Flowboard-Secret': 's3cret' },
      body: 'plain text'
    })
    expect(authed.status).toBe(202)
    expect(host.started[1]!.inputs).toEqual({ body: 'plain text' })
    expect((await m.handleWebhook({ path: '/locked', query: { secret: 's3cret' } })).status).toBe(
      409
    )
  })
})

describe('engineTriggerHost', () => {
  let h: Harness
  let engine: DagRunEngine
  afterEach(async () => {
    await engine?.dispose()
    await h?.cleanup()
  })

  it('starts real runs marked with how they were started', async () => {
    h = await makeHarness()
    engine = new DagRunEngine(h.deps, { saveThrottleMs: 5 })
    const wf = wfWith({ type: 'webhook', path: 'go' })
    const host = engineTriggerHost(engine, { get: async (id) => (id === wf.id ? wf : null) })
    const m = new TriggerManager(host, new FakeClock('2026-03-01T00:00:00Z'))
    m.sync([wf])
    const res = await m.handleWebhook({ path: '/go', body: { topic: 'cats' } })
    const run = (await engine.whenSettled(res.body.runId!))!
    expect(run.trigger).toBe('webhook')
    expect(run.status).toBe('succeeded')
    expect(run.nodes[wf.nodes[0]!.id]!.output).toMatchObject({
      text: 'topic: cats',
      json: { topic: 'cats' }
    })
    expect(await host.start('missing', {}, 'schedule')).toBeNull()
  })
})

describe('describeCron', () => {
  it('says common schedules in plain words', async () => {
    const { describeCron } = await import('@shared/cron')
    expect(describeCron('0 9 * * *')).toBe('Every day at 9:00 AM')
    expect(describeCron('30 17 * * 1-5')).toBe('Weekdays at 5:30 PM')
    expect(describeCron('0 10 * * sat,sun')).toBe('Weekends at 10:00 AM')
    expect(describeCron('0 9 * * 1')).toBe('Every Monday at 9:00 AM')
    expect(describeCron('0 0 1 * *')).toBe('On day 1 of every month at 12:00 AM')
    expect(describeCron('@hourly')).toBe('Every hour')
    expect(describeCron('*/15 * * * *')).toBe('Every 15 minutes')
    expect(describeCron('0 9 1 jan *')).toBe('0 9 1 jan *')
    expect(describeCron('nonsense')).toBe('nonsense')
  })
})
