import { timingSafeEqual } from 'node:crypto'
import type { Run, RunId, Workflow, WorkflowId } from '@shared/types'
import { nextRun, parseCron, type CronSpec } from './cron'

/**
 * Start triggers other than "by hand": schedules (cron) and webhooks.
 *
 * Ready for v1.1, not wired up yet. To turn on, the app shell would:
 *   const triggers = new TriggerManager(engineTriggerHost(services.engine, services.workflows))
 *   triggers.sync(await allWorkflows())        // at boot and after every workflow save/delete
 *   http server -> triggers.handleWebhook(...)  // when a local webhook server exists
 *   triggers.stopAll()                          // on quit
 */

export type AutoTrigger = 'schedule' | 'webhook'

export interface TriggerHost {
  /** Start a run of this workflow. Returns its id, or null if it couldn't start. */
  start(
    workflowId: WorkflowId,
    inputs: Record<string, unknown>,
    via: AutoTrigger
  ): Promise<RunId | null>
  /** True while a run started earlier is still going (or waiting for the user). */
  isActive(runId: RunId): Promise<boolean>
}

export interface Clock {
  now(): Date
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export const systemClock: Clock = {
  now: () => new Date(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>)
}

/** Longest single timer (setTimeout overflows past ~24.8 days). */
const MAX_TIMER_MS = 2 ** 31 - 1

export interface TriggerEvent {
  at: string
  workflowId: WorkflowId
  via: AutoTrigger
  outcome: 'started' | 'skipped' | 'failed'
  runId?: RunId
  message?: string
}

interface ScheduleEntry {
  kind: 'schedule'
  workflowId: WorkflowId
  key: string
  spec: CronSpec
  timeZone?: string
  timer?: unknown
  next?: Date
}

interface WebhookEntry {
  kind: 'webhook'
  workflowId: WorkflowId
  key: string
  path: string
  secret?: string
}

export interface WebhookRequest {
  /** Path the request came in on, e.g. "/hooks/new-reel". */
  path: string
  headers?: Record<string, string | string[] | undefined>
  /** Query string values (a `secret` here also works). */
  query?: Record<string, string | undefined>
  /** Parsed JSON body or raw text. */
  body?: unknown
}

export interface WebhookResponse {
  status: number
  body: { ok: boolean; runId?: RunId; message: string }
}

export function normalisePath(p: string): string {
  const s = '/' + p.trim().replace(/^\/+|\/+$/g, '')
  return s.toLowerCase()
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

function header(req: WebhookRequest, name: string): string | undefined {
  const entry = Object.entries(req.headers ?? {}).find(([k]) => k.toLowerCase() === name)
  const v = entry?.[1]
  return Array.isArray(v) ? v[0] : v
}

/** Body -> start-form values: objects as they are, anything else under `body`. */
export function webhookInputs(body: unknown): Record<string, unknown> {
  if (body && typeof body === 'object' && !Array.isArray(body))
    return body as Record<string, unknown>
  if (typeof body === 'string') {
    try {
      const parsed: unknown = JSON.parse(body)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
        return parsed as Record<string, unknown>
      return { body: parsed }
    } catch {
      return body ? { body } : {}
    }
  }
  return body === undefined || body === null ? {} : { body }
}

/**
 * Keeps one schedule timer or webhook route per workflow whose start step is a
 * schedule or webhook. A trigger that fires while its previous run is still
 * going is skipped, so slow runs don't pile up.
 */
export class TriggerManager {
  private readonly entries = new Map<WorkflowId, ScheduleEntry | WebhookEntry>()
  private readonly lastRun = new Map<WorkflowId, RunId>()
  private readonly listeners = new Set<(e: TriggerEvent) => void>()
  /** Problems found on the last sync (bad cron, clashing webhook paths), by workflow. */
  readonly problems = new Map<WorkflowId, string>()

  constructor(
    private readonly host: TriggerHost,
    private readonly clock: Clock = systemClock
  ) {}

  onEvent(fn: (e: TriggerEvent) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  /** Bring timers and routes in line with these workflows. Call after any save or delete. */
  sync(workflows: Workflow[]): void {
    const seen = new Set<WorkflowId>()
    const paths = new Map<string, WorkflowId>()
    this.problems.clear()
    for (const wf of workflows) {
      const start = wf.nodes.find((n) => n.kind === 'trigger')
      if (!start || start.kind !== 'trigger' || start.disabled) continue
      const cfg = start.config
      if (cfg.type === 'manual') continue
      seen.add(wf.id)
      const key = JSON.stringify(cfg)
      const existing = this.entries.get(wf.id)
      if (existing?.key === key) {
        if (existing.kind === 'webhook') paths.set(existing.path, wf.id)
        continue
      }
      this.remove(wf.id)
      try {
        if (cfg.type === 'schedule') {
          const entry: ScheduleEntry = {
            kind: 'schedule',
            workflowId: wf.id,
            key,
            spec: parseCron(cfg.cron),
            timeZone: cfg.timezone || undefined
          }
          this.entries.set(wf.id, entry)
          this.arm(entry)
        } else {
          const path = normalisePath(cfg.path)
          const clash = paths.get(path)
          if (clash) throw new Error(`Another workflow already listens on ${path}.`)
          paths.set(path, wf.id)
          this.entries.set(wf.id, {
            kind: 'webhook',
            workflowId: wf.id,
            key,
            path,
            secret: cfg.secret
          })
        }
      } catch (e) {
        this.problems.set(wf.id, (e as Error).message)
      }
    }
    for (const id of [...this.entries.keys()]) if (!seen.has(id)) this.remove(id)
  }

  /** When each scheduled workflow fires next. */
  upcoming(): { workflowId: WorkflowId; next: Date }[] {
    return [...this.entries.values()]
      .filter((e): e is ScheduleEntry => e.kind === 'schedule' && !!e.next)
      .map((e) => ({ workflowId: e.workflowId, next: e.next! }))
      .sort((a, b) => a.next.getTime() - b.next.getTime())
  }

  webhookPaths(): { workflowId: WorkflowId; path: string }[] {
    return [...this.entries.values()]
      .filter((e): e is WebhookEntry => e.kind === 'webhook')
      .map((e) => ({ workflowId: e.workflowId, path: e.path }))
  }

  async handleWebhook(req: WebhookRequest): Promise<WebhookResponse> {
    const path = normalisePath(req.path)
    const entry = [...this.entries.values()].find(
      (e): e is WebhookEntry => e.kind === 'webhook' && e.path === path
    )
    if (!entry) return { status: 404, body: { ok: false, message: 'No workflow listens here.' } }
    if (entry.secret) {
      const given = header(req, 'x-flowboard-secret') ?? req.query?.secret ?? ''
      if (!safeEqual(given, entry.secret))
        return { status: 401, body: { ok: false, message: 'The secret is wrong or missing.' } }
    }
    const result = await this.fire(entry.workflowId, 'webhook', webhookInputs(req.body))
    if (result.outcome === 'started')
      return { status: 202, body: { ok: true, runId: result.runId, message: 'Run started.' } }
    if (result.outcome === 'skipped')
      return { status: 409, body: { ok: false, message: result.message ?? 'Skipped.' } }
    return {
      status: 500,
      body: { ok: false, message: result.message ?? 'The run could not start.' }
    }
  }

  stopAll(): void {
    for (const id of [...this.entries.keys()]) this.remove(id)
  }

  private remove(id: WorkflowId): void {
    const e = this.entries.get(id)
    if (e?.kind === 'schedule' && e.timer !== undefined) this.clock.clearTimeout(e.timer)
    this.entries.delete(id)
  }

  private arm(entry: ScheduleEntry): void {
    const now = this.clock.now()
    const next = nextRun(entry.spec, now, entry.timeZone)
    entry.next = next ?? undefined
    if (!next) return
    const wait = Math.min(next.getTime() - now.getTime(), MAX_TIMER_MS)
    entry.timer = this.clock.setTimeout(
      () => {
        if (this.entries.get(entry.workflowId) !== entry) return
        if (this.clock.now().getTime() < next.getTime()) {
          this.arm(entry) // long wait split into several timers, or the clock moved back
          return
        }
        void this.fire(entry.workflowId, 'schedule', {}).finally(() => {
          if (this.entries.get(entry.workflowId) === entry) this.arm(entry)
        })
      },
      Math.max(0, wait)
    )
  }

  private async fire(
    workflowId: WorkflowId,
    via: AutoTrigger,
    inputs: Record<string, unknown>
  ): Promise<TriggerEvent> {
    const at = this.clock.now().toISOString()
    let event: TriggerEvent
    try {
      const prev = this.lastRun.get(workflowId)
      if (prev && (await this.host.isActive(prev))) {
        event = { at, workflowId, via, outcome: 'skipped', message: 'The last run is still going.' }
      } else {
        const runId = await this.host.start(workflowId, inputs, via)
        if (runId) {
          this.lastRun.set(workflowId, runId)
          event = { at, workflowId, via, outcome: 'started', runId }
        } else {
          event = { at, workflowId, via, outcome: 'failed', message: "The workflow wasn't found." }
        }
      }
    } catch (e) {
      event = { at, workflowId, via, outcome: 'failed', message: (e as Error).message }
    }
    for (const l of this.listeners) l(event)
    return event
  }
}

/** Host backed by the real engine and workflow store. */
export function engineTriggerHost(
  engine: {
    start(
      wf: Workflow,
      opts: { triggerInputs?: Record<string, unknown>; trigger?: Run['trigger'] }
    ): Promise<RunId>
    get(id: RunId): Promise<Run | null>
  },
  workflows: { get(id: WorkflowId): Promise<Workflow | null> }
): TriggerHost {
  return {
    async start(workflowId, inputs, via) {
      const wf = await workflows.get(workflowId)
      if (!wf) return null
      return engine.start(wf, { triggerInputs: inputs, trigger: via })
    },
    async isActive(runId) {
      const r = await engine.get(runId)
      return !!r && (r.status === 'queued' || r.status === 'running' || r.status === 'waiting')
    }
  }
}
