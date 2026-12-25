import type {
  Run,
  RunId,
  TriggerSettings,
  TriggerStatus,
  Workflow,
  WorkflowId
} from '@shared/types'
import type { KeyValueStore, TriggerControl, WorkflowStore } from '../../services'
=======
import type { Run, RunId, Workflow, WorkflowId } from '@shared/types'
import type { KeyValueStore, WorkflowStore } from '../../services'
>>>>>>> origin/main
import {
  engineTriggerHost,
  systemClock,
  TriggerManager,
  type Clock,
  type TriggerEvent
} from './manager'
import { HOOKS_PREFIX, WebhookServer } from './webhook-server'

export type { TriggerSettings, TriggerStatus }
=======
export interface TriggerSettings {
  /** Run schedules and listen for webhooks at all. */
  enabled: boolean
  /** Closing the last window keeps Flowboard in the menu bar / tray while triggers exist. */
  keepRunningInBackground: boolean
  /** 127.0.0.1 = this computer only. 0.0.0.0 lets other devices on the network call webhooks. */
  webhookHost: string
  webhookPort: number
}
>>>>>>> origin/main

export const DEFAULT_TRIGGER_SETTINGS: TriggerSettings = {
  enabled: true,
  keepRunningInBackground: true,
  webhookHost: '127.0.0.1',
  webhookPort: 47474
}

=======
export interface TriggerStatus {
  enabled: boolean
  schedules: { workflowId: WorkflowId; name: string; next: string }[]
  webhooks: { workflowId: WorkflowId; name: string; url: string | null }[]
  problems: { workflowId: WorkflowId; name: string; message: string }[]
  server: { listening: boolean; url: string | null; error?: string }
}

>>>>>>> origin/main
interface EngineLike {
  start(
    wf: Workflow,
    opts: { triggerInputs?: Record<string, unknown>; trigger?: Run['trigger'] }
  ): Promise<RunId>
  get(id: RunId): Promise<Run | null>
}

/**
 * Keeps schedules and webhooks running while the app is open: reads every
 * workflow, syncs the TriggerManager, and runs the local webhook server only
 * while some workflow listens for one.
 */
export class TriggerService implements TriggerControl {
=======
export class TriggerService {
>>>>>>> origin/main
  readonly manager: TriggerManager
  private server: WebhookServer | null = null
  private serverError: string | undefined
  private settings: TriggerSettings = DEFAULT_TRIGGER_SETTINGS
  private names = new Map<WorkflowId, string>()
  private queue: Promise<void> = Promise.resolve()
  private readonly changeListeners = new Set<() => void>()
  private stopped = false

  constructor(
    private readonly deps: {
      workflows: WorkflowStore
      engine: EngineLike
      settings: KeyValueStore<TriggerSettings>
      clock?: Clock
    }
  ) {
    this.manager = new TriggerManager(
      engineTriggerHost(deps.engine, deps.workflows),
      deps.clock ?? systemClock
    )
    // A fire moves the schedule's next time on, so listeners (the tray) refresh.
    this.manager.onEvent(() => this.changed())
  }

  /** Load settings and every workflow, then start timers and (if needed) the server. */
  start(): Promise<void> {
    this.stopped = false
    return this.refresh()
  }

  /** Re-read workflows and settings. Safe to call often; calls run one after another. */
  refresh(): Promise<void> {
    this.queue = this.queue
      .then(() => this.doRefresh())
      .catch((e) => {
        console.error('[triggers] refresh failed', e)
      })
    return this.queue
  }

  private soon: ReturnType<typeof setTimeout> | undefined
  /** Refresh after edits settle (workflows are saved often while editing). */
  refreshSoon(delayMs = 500): void {
    if (this.soon) clearTimeout(this.soon)
    this.soon = setTimeout(() => {
      this.soon = undefined
      void this.refresh()
    }, delayMs)
  }

  async updateSettings(patch: Partial<TriggerSettings>): Promise<TriggerSettings> {
    const next = await this.deps.settings.set(patch)
    const serverChanged =
      patch.webhookHost !== undefined || patch.webhookPort !== undefined || patch.enabled === false
    if (serverChanged) await this.stopServer()
    await this.refresh()
    return next
  }

  async stop(): Promise<void> {
    this.stopped = true
    if (this.soon) clearTimeout(this.soon)
    await this.queue
    this.manager.stopAll()
    await this.stopServer()
    this.changed()
  }

  onChange(fn: () => void): () => void {
    this.changeListeners.add(fn)
    return () => this.changeListeners.delete(fn)
  }

  onFire(fn: (e: TriggerEvent & { name: string }) => void): () => void {
    return this.manager.onEvent((e) =>
      fn({ ...e, name: this.names.get(e.workflowId) ?? 'A workflow' })
    )
  }

  getSettings(): Promise<TriggerSettings> {
    return this.deps.settings.get()
  }

  get currentSettings(): TriggerSettings {
    return this.settings
  }

  /** True when some workflow runs on a schedule or webhook. */
  hasActiveTriggers(): boolean {
    return this.manager.upcoming().length > 0 || this.manager.webhookPaths().length > 0
  }

  status(): TriggerStatus {
    const name = (id: WorkflowId): string => this.names.get(id) ?? 'Untitled workflow'
    const base = this.server?.url ?? null
    return {
      enabled: this.settings.enabled,
      schedules: this.manager.upcoming().map((s) => ({
        workflowId: s.workflowId,
        name: name(s.workflowId),
        next: s.next.toISOString()
      })),
      webhooks: this.manager.webhookPaths().map((w) => ({
        workflowId: w.workflowId,
        name: name(w.workflowId),
        url: base ? `${base}${HOOKS_PREFIX}${w.path}` : null
      })),
      problems: [...this.manager.problems].map(([workflowId, message]) => ({
        workflowId,
        name: name(workflowId),
        message
      })),
      server: { listening: !!this.server?.listening, url: base, error: this.serverError }
    }
  }

  private async doRefresh(): Promise<void> {
    if (this.stopped) return
    this.settings = await this.deps.settings.get()
    if (!this.settings.enabled) {
      this.manager.stopAll()
      await this.stopServer()
      this.changed()
      return
    }
    const workflows: Workflow[] = []
    for (const s of await this.deps.workflows.list()) {
      const wf = await this.deps.workflows.get(s.id).catch(() => null)
      if (!wf) continue
      this.names.set(wf.id, wf.name)
      workflows.push(wf)
    }
    this.manager.sync(workflows)
    if (this.manager.webhookPaths().length) await this.startServer()
    else await this.stopServer()
    this.changed()
  }

  private async startServer(): Promise<void> {
    if (this.server) return
    const server = new WebhookServer({
      host: this.settings.webhookHost,
      port: this.settings.webhookPort,
      handle: (req) => this.manager.handleWebhook(req)
    })
    try {
      await server.start()
      this.server = server
      this.serverError = undefined
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      this.serverError =
        code === 'EADDRINUSE'
          ? `Port ${this.settings.webhookPort} is already in use, so webhooks can't be received.`
          : `Webhooks can't be received: ${(e as Error).message}`
    }
  }

  private async stopServer(): Promise<void> {
    const s = this.server
    this.server = null
    if (s) await s.stop()
  }

  private changed(): void {
    for (const fn of this.changeListeners) {
      try {
        fn()
      } catch (e) {
        console.error('[triggers] change listener failed', e)
      }
    }
  }
}

/** Wraps a workflow store so every save or delete calls `onChange` (to refresh triggers). */
export function notifyOnChange(store: WorkflowStore, onChange: () => void): WorkflowStore {
  return {
    list: () => store.list(),
    get: (id) => store.get(id),
    async save(wf) {
      const saved = await store.save(wf)
      onChange()
      return saved
    },
    async delete(id) {
      await store.delete(id)
      onChange()
    }
  }
}
