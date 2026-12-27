import { create } from 'zustand'
import {
  TERMINAL_NODE_STATUSES,
  TERMINAL_RUN_STATUSES,
  type NodeId,
  type NodeRunState,
  type Run,
  type RunEvent,
  type RunId,
  type RunSummary,
  type WorkflowId
} from '@shared/types'
import { api } from '@/lib/api'
import { runNotice, type RunNotice } from '@/run/run-utils'

/**
 * Live runs, rebuilt from RunEvents. The run workstream owns this file.
 * `applyRunEvent` is pure so it can be unit tested.
 */
export function applyRunEvent(run: Run, e: RunEvent): Run {
  const node = (id: string): NodeRunState =>
    run.nodes[id] ?? { nodeId: id, status: 'idle', toolCalls: [], logs: [], attempt: 0 }
  const withNode = (id: string, patch: Partial<NodeRunState>): Run => ({
    ...run,
    nodes: { ...run.nodes, [id]: { ...node(id), ...patch } }
  })
  switch (e.type) {
    case 'run.started':
      return run
    case 'run.status':
      return {
        ...run,
        status: e.status,
        error: e.error,
        finishedAt: TERMINAL_RUN_STATUSES.includes(e.status) ? e.at : undefined
      }
    case 'node.status': {
      const prev = node(e.nodeId)
      // a step that ran before and goes back to pending (or straight to running) is a retry:
      // start it clean so the old output and log don't show beside the new attempt
      const ranBefore = !!prev.startedAt
      const retrying =
        ranBefore &&
        (e.status === 'pending' || (e.status === 'running' && prev.status !== 'running'))
      const base: NodeRunState = retrying
        ? {
            nodeId: prev.nodeId,
            status: prev.status,
            toolCalls: [],
            logs: [],
            attempt: Math.max(prev.attempt, 1) + 1
          }
        : prev
      const starting = e.status === 'running' && prev.status !== 'running'
      return {
        ...run,
        nodes: {
          ...run.nodes,
          [e.nodeId]: {
            ...base,
            status: e.status,
            error: e.error,
            ...(starting
              ? { startedAt: e.at, streamText: '', attempt: Math.max(base.attempt, 1) }
              : {}),
            ...(e.status === 'pending' || starting ? { finishedAt: undefined } : {}),
            ...(TERMINAL_NODE_STATUSES.includes(e.status) ? { finishedAt: e.at } : {}),
            ...(e.status !== 'waiting_input' ? { humanRequest: undefined } : {})
          }
        }
      }
    }
    case 'node.input':
      return withNode(e.nodeId, { resolvedInput: e.resolvedInput })
    case 'node.text':
      return withNode(e.nodeId, { streamText: (node(e.nodeId).streamText ?? '') + e.delta })
    case 'node.log':
      return withNode(e.nodeId, { logs: [...node(e.nodeId).logs, e.entry] })
    case 'node.tool_call': {
      const calls = node(e.nodeId).toolCalls.filter((c) => c.callId !== e.call.callId)
      return withNode(e.nodeId, { toolCalls: [...calls, e.call] })
    }
    case 'node.waiting_input':
      return withNode(e.nodeId, { status: 'waiting_input', humanRequest: e.request })
    case 'node.output':
      return withNode(e.nodeId, { output: e.output, usage: e.usage, humanRequest: undefined })
    case 'artifact.created': {
      const out = node(e.nodeId).output
      if (!out || out.artifacts.some((a) => a.id === e.artifact.id)) return run
      return withNode(e.nodeId, { output: { ...out, artifacts: [...out.artifacts, e.artifact] } })
    }
  }
}

export function summarizeRun(run: Run): RunSummary {
  return {
    id: run.id,
    workflowId: run.workflowId,
    status: run.status,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    artifactCount: Object.values(run.nodes).reduce(
      (n, s) => n + (s.output?.artifacts.length ?? 0),
      0
    )
  }
}

/** Stored summaries plus the live copy of any run of this workflow held in memory, newest first. */
export function mergeHistory(
  workflowId: WorkflowId,
  stored: RunSummary[],
  live: Record<RunId, Run>
): RunSummary[] {
  const byId = new Map(stored.map((r) => [r.id, r]))
  for (const run of Object.values(live))
    if (run.workflowId === workflowId) byId.set(run.id, summarizeRun(run))
  return [...byId.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt))
}

type Notifier = (notice: RunNotice, run: Run) => void

/** Default: a desktop notification, only when the window isn't in front. */
const desktopNotifier: Notifier = (notice, run) => {
  if (typeof Notification === 'undefined') return
  if (typeof document !== 'undefined' && document.hasFocus()) return
  const show = (): void => {
    const n = new Notification(notice.title, { body: notice.body })
    n.onclick = () => {
      window.focus()
      const s = useRunStore.getState()
      s.setActive(run.id)
      if (notice.nodeId) s.openHumanInput(notice.nodeId, run.id)
    }
  }
  if (Notification.permission === 'granted') show()
  else if (Notification.permission !== 'denied')
    void Notification.requestPermission().then((p) => {
      if (p === 'granted') show()
    })
}

/** Runs that are waiting for the user right now. */
export function waitingRunCount(runs: Record<RunId, Run>): number {
  return Object.values(runs).filter((r) => r.status === 'waiting').length
}

let lastBadge = -1
/** Keep the Dock / taskbar badge in step with how many runs need the user. */
function syncBadge(runs: Record<RunId, Run>): void {
  const count = waitingRunCount(runs)
  if (count === lastBadge) return
  lastBadge = count
  void api.app?.setBadge?.(count)?.catch(() => {})
}

let notifier: Notifier = desktopNotifier
/** Swap the notifier (tests, or the shell if it prefers native notifications). Null restores the default. */
export function setRunNotifier(fn: Notifier | null): void {
  notifier = fn ?? desktopNotifier
}

interface RunState {
  runs: Record<RunId, Run>
  /** The run shown on the canvas for the open workflow. */
  activeRunId: RunId | null
  /** Past runs per workflow, newest first. */
  history: Record<WorkflowId, RunSummary[]>
  /** "Dry run": agents use the offline mock, no AI calls. Remembered between launches. */
  dryRun: boolean
  /** Runs started as dry runs in this session (shown with a badge). */
  dryRunIds: RunId[]
  /** The "Your turn" panel: which run and step it is open for. */
  humanInput: { runId: RunId; nodeId: NodeId } | null
  /** Last thing that went wrong, in plain words, for the run panel to show. */
  error: string | null
  /** Two runs open side by side (older first). */
  compare: { a: RunId; b: RunId } | null

  start(workflowId: WorkflowId, triggerInputs?: Record<string, unknown>): Promise<RunId | null>
  stop(runId?: RunId): Promise<void>
  retryNode(runId: RunId, nodeId: NodeId): Promise<void>
  load(runId: RunId): Promise<Run | null>
  loadHistory(workflowId: WorkflowId): Promise<RunSummary[]>
  /** When a workflow opens: show its newest run, or nothing. */
  showLatest(workflowId: WorkflowId): Promise<void>
  setActive(runId: RunId | null): void
  setDryRun(on: boolean): void
  /** Open the "Your turn" panel for a waiting step (defaults to the active run). False if it isn't waiting. */
  openHumanInput(nodeId: NodeId, runId?: RunId): boolean
  closeHumanInput(): void
  /** Send the open panel's answers; the engine carries the run on. */
  submitHumanInput(values: Record<string, unknown>): Promise<void>
  clearError(): void
  /** Open the comparison of two runs of the same workflow (loads them if needed). */
  openCompare(a: RunId, b: RunId): Promise<void>
  closeCompare(): void
  /** Load runs left waiting for the user (e.g. from before a restart) so they badge and notify. */
  syncWaiting(): Promise<void>
  handle(e: RunEvent): void
}

const DRY_RUN_KEY = 'flowboard.dryRun'
function readDryRun(): boolean {
  try {
    return localStorage.getItem(DRY_RUN_KEY) === '1'
  } catch {
    return false
  }
}

/** Events that arrive while a run is still loading, replayed once it lands. */
const pending = new Map<RunId, RunEvent[]>()

export const useRunStore = create<RunState>((set, get) => ({
  runs: {},
  activeRunId: null,
  history: {},
  dryRun: readDryRun(),
  dryRunIds: [],
  humanInput: null,
  error: null,
  compare: null,

  async start(workflowId, triggerInputs) {
    const dryRun = get().dryRun
    try {
      const id = await api.runs.start(workflowId, {
        ...(triggerInputs ? { triggerInputs } : {}),
        ...(dryRun ? { dryRun: true } : {})
      })
      set((s) => ({
        activeRunId: id,
        humanInput: null,
        error: null,
        dryRunIds: dryRun ? [...s.dryRunIds, id] : s.dryRunIds
      }))
      await get().load(id)
      void get().loadHistory(workflowId)
      return id
    } catch (e) {
      set({ error: `Couldn't start the run: ${(e as Error).message}` })
      return null
    }
  },

  async stop(runId) {
    const id = runId ?? get().activeRunId
    if (!id) return
    try {
      await api.runs.cancel(id)
    } catch (e) {
      set({ error: `Couldn't stop the run: ${(e as Error).message}` })
    }
  },

  async retryNode(runId, nodeId) {
    try {
      await api.runs.retryNode(runId, nodeId)
    } catch (e) {
      set({ error: `Couldn't run that step again: ${(e as Error).message}` })
    }
  },

  async load(runId) {
    if (!pending.has(runId)) pending.set(runId, [])
    let run = await api.runs.get(runId).catch(() => null)
    const queued = pending.get(runId) ?? []
    pending.delete(runId)
    if (!run) return null
    // the snapshot already holds the text streamed so far; replay everything else
    for (const e of queued) if (e.type !== 'node.text') run = applyRunEvent(run, e)
    const loaded = run
    set((s) => ({ runs: { ...s.runs, [runId]: loaded } }))
    syncBadge(get().runs)
    return loaded
  },

  async loadHistory(workflowId) {
    const stored = await api.runs.list(workflowId).catch(() => get().history[workflowId] ?? [])
    const merged = mergeHistory(workflowId, stored, get().runs)
    set((s) => ({ history: { ...s.history, [workflowId]: merged } }))
    return merged
  },

  async showLatest(workflowId) {
    const activeId = get().activeRunId
    if (activeId && get().runs[activeId]?.workflowId === workflowId) return
    set({ activeRunId: null, humanInput: null })
    const list = await get().loadHistory(workflowId)
    const latest = list[0]
    if (!latest) return
    const run = get().runs[latest.id] ?? (await get().load(latest.id))
    // only if nothing else became active while we loaded (another workflow, a new run)
    if (run && get().activeRunId === null) set({ activeRunId: run.id })
  },

  setActive(runId) {
    set((s) => ({
      activeRunId: runId,
      humanInput: s.humanInput && s.humanInput.runId !== runId ? null : s.humanInput
    }))
    if (runId && !get().runs[runId]) void get().load(runId)
  },

  setDryRun(on) {
    try {
      localStorage.setItem(DRY_RUN_KEY, on ? '1' : '0')
    } catch {
      // storage unavailable: keep it for this session only
    }
    set({ dryRun: on })
  },

  openHumanInput(nodeId, runId) {
    const id = runId ?? get().activeRunId
    const state = id ? get().runs[id]?.nodes[nodeId] : undefined
    if (!id || state?.status !== 'waiting_input' || !state.humanRequest) return false
    set({ humanInput: { runId: id, nodeId }, activeRunId: id })
    return true
  },

  closeHumanInput() {
    set({ humanInput: null })
  },

  async submitHumanInput(values) {
    const target = get().humanInput
    if (!target) return
    await api.runs.submitHumanInput(target.runId, target.nodeId, values)
    set((s) => (s.humanInput === target ? { humanInput: null } : {}))
  },

  clearError() {
    set({ error: null })
  },

  async openCompare(a, b) {
    const [ra, rb] = await Promise.all(
      [a, b].map(async (id) => get().runs[id] ?? (await get().load(id)))
    )
    if (!ra || !rb) {
      set({ error: "Couldn't open one of those runs to compare." })
      return
    }
    const older = ra.startedAt <= rb.startedAt
    set({ compare: older ? { a, b } : { a: b, b: a } })
  },

  closeCompare() {
    set({ compare: null })
  },

  async syncWaiting() {
    try {
      const workflows = await api.workflows.list()
      const lists = await Promise.all(workflows.map((w) => api.runs.list(w.id).catch(() => [])))
      const waiting = lists.flat().filter((r) => r.status === 'waiting' && !get().runs[r.id])
      await Promise.all(waiting.map((r) => get().load(r.id)))
    } catch {
      // best effort: the badge catches up as runs load
    }
    syncBadge(get().runs)
  },

  handle(e) {
    const queue = pending.get(e.runId)
    if (queue) {
      queue.push(e)
      return
    }
    const prev = get().runs[e.runId]
    if (!prev) {
      // a run we haven't seen (started elsewhere, or a resumed waiting run)
      void get()
        .load(e.runId)
        .then((run) => {
          if (!run) return
          if (get().history[run.workflowId]) void get().loadHistory(run.workflowId)
          // Runs started in main (schedules and the Honix build chain) should take over the
          // canvas when it is already showing that workflow.
          const active = get().activeRunId
          if (active && get().runs[active]?.workflowId === run.workflowId) get().setActive(run.id)
        })
      return
    }
    const next = applyRunEvent(prev, e)
    set((s) => {
      const hist = s.history[next.workflowId]
      const open = s.humanInput
      return {
        runs: { ...s.runs, [e.runId]: next },
        ...(hist && next.status !== prev.status
          ? {
              history: {
                ...s.history,
                [next.workflowId]: mergeHistory(next.workflowId, hist, { [next.id]: next })
              }
            }
          : {}),
        // the step was answered elsewhere, or the run stopped: close its panel
        ...(open?.runId === e.runId && next.nodes[open.nodeId]?.status !== 'waiting_input'
          ? { humanInput: null }
          : {})
      }
    })
    if (next.status !== prev.status) syncBadge(get().runs)
    const notice = runNotice(prev, next)
    if (notice) {
      try {
        notifier(notice, next)
      } catch {
        // notifications are best effort
      }
    }
  }
}))

let subscribed = false
/** Call once from the app shell. */
export function subscribeToRunEvents(): () => void {
  if (subscribed) return () => {}
  subscribed = true
  const off = api.runs.onEvent((e) => useRunStore.getState().handle(e))
  void useRunStore.getState().syncWaiting()
  return () => {
    subscribed = false
    off()
  }
}
