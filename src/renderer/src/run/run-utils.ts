import { executableNodes, topoSort } from '@shared/graph'
import {
  TERMINAL_RUN_STATUSES,
  type IsoDate,
  type NodeId,
  type NodeRunState,
  type NodeRunStatus,
  type Run,
  type RunStatus,
  type WorkflowNode
} from '@shared/types'

export type Tone = 'idle' | 'busy' | 'wait' | 'ok' | 'bad' | 'muted'

/** Tailwind text/background classes per tone, shared by chips and dots. */
export const TONE_CLASS: Record<Tone, { dot: string; text: string; chip: string }> = {
  idle: { dot: 'bg-fg-3', text: 'text-fg-3', chip: 'bg-panel-2 text-fg-2' },
  busy: { dot: 'bg-accent animate-pulse', text: 'text-accent', chip: 'bg-accent/15 text-accent' },
  wait: { dot: 'bg-warn animate-pulse', text: 'text-warn', chip: 'bg-warn/15 text-warn' },
  ok: { dot: 'bg-ok', text: 'text-ok', chip: 'bg-ok/15 text-ok' },
  bad: { dot: 'bg-err', text: 'text-err', chip: 'bg-err/15 text-err' },
  muted: { dot: 'bg-fg-3/50', text: 'text-fg-3', chip: 'bg-panel-2 text-fg-3' }
}

export const RUN_STATUS_META: Record<RunStatus, { label: string; tone: Tone }> = {
  queued: { label: 'Starting', tone: 'busy' },
  running: { label: 'Running', tone: 'busy' },
  waiting: { label: 'Your turn', tone: 'wait' },
  succeeded: { label: 'Done', tone: 'ok' },
  failed: { label: 'Failed', tone: 'bad' },
  cancelled: { label: 'Stopped', tone: 'muted' }
}

export const NODE_STATUS_META: Record<NodeRunStatus, { label: string; tone: Tone }> = {
  idle: { label: 'Not run', tone: 'idle' },
  pending: { label: 'Up next', tone: 'idle' },
  running: { label: 'Running', tone: 'busy' },
  waiting_input: { label: 'Your turn', tone: 'wait' },
  succeeded: { label: 'Done', tone: 'ok' },
  failed: { label: 'Failed', tone: 'bad' },
  skipped: { label: 'Skipped', tone: 'muted' },
  cancelled: { label: 'Stopped', tone: 'muted' }
}

export function isActive(status: RunStatus): boolean {
  return !TERMINAL_RUN_STATUSES.includes(status)
}

export function emptyNodeState(nodeId: NodeId): NodeRunState {
  return { nodeId, status: 'idle', toolCalls: [], logs: [], attempt: 0 }
}

export interface TimelineStep {
  node: WorkflowNode
  state: NodeRunState
  durationMs?: number
}

/** The run's steps in the order they run (notes left out). */
export function timelineSteps(run: Run, now = Date.now()): TimelineStep[] {
  const wf = run.workflow
  const byId = new Map(wf.nodes.map((n) => [n.id, n]))
  const order = topoSort(wf) ?? executableNodes(wf).map((n) => n.id)
  return order
    .map((id) => byId.get(id))
    .filter((n): n is WorkflowNode => !!n)
    .map((node) => {
      const state = run.nodes[node.id] ?? emptyNodeState(node.id)
      const start = state.startedAt ? Date.parse(state.startedAt) : NaN
      const end = state.finishedAt
        ? Date.parse(state.finishedAt)
        : state.status === 'running'
          ? now
          : NaN
      const durationMs = Number.isFinite(start) && Number.isFinite(end) ? end - start : undefined
      return { node, state, durationMs }
    })
}

export interface LogLine {
  at: IsoDate
  level: 'info' | 'warn' | 'error' | 'debug'
  nodeId?: NodeId
  step?: string
  message: string
}

/** Every step's starts, finishes, tool use and log lines, oldest first. */
export function buildRunLog(run: Run): LogLine[] {
  const lines: LogLine[] = []
  const labels = new Map(run.workflow.nodes.map((n) => [n.id, n.label]))
  lines.push({ at: run.startedAt, level: 'info', message: 'Run started' })
  for (const s of Object.values(run.nodes)) {
    const step = labels.get(s.nodeId) ?? 'Step'
    const base = { nodeId: s.nodeId, step }
    if (s.startedAt) lines.push({ ...base, at: s.startedAt, level: 'info', message: 'Started' })
    for (const l of s.logs) lines.push({ ...base, at: l.at, level: l.level, message: l.message })
    for (const c of s.toolCalls) {
      lines.push({
        ...base,
        at: c.startedAt,
        level: c.ok === false ? 'warn' : 'info',
        message: `Used ${c.toolId}${c.summary ? `: ${c.summary}` : ''}${c.ok === false ? ' (failed)' : ''}`
      })
    }
    if (s.finishedAt) {
      const msg =
        s.status === 'failed'
          ? `Failed${s.error ? `: ${s.error}` : ''}`
          : s.status === 'skipped'
            ? 'Skipped'
            : s.status === 'cancelled'
              ? 'Stopped'
              : 'Done'
      lines.push({
        ...base,
        at: s.finishedAt,
        level: s.status === 'failed' ? 'error' : 'info',
        message: msg
      })
    }
  }
  if (run.finishedAt) {
    lines.push({
      at: run.finishedAt,
      level: run.status === 'failed' ? 'error' : 'info',
      message:
        run.status === 'failed'
          ? `Run failed${run.error ? `: ${run.error}` : ''}`
          : run.status === 'cancelled'
            ? 'Run stopped'
            : 'Run finished'
    })
  }
  // stable sort keeps insertion order for equal timestamps
  return lines
    .map((l, i) => ({ l, i }))
    .sort((a, b) => a.l.at.localeCompare(b.l.at) || a.i - b.i)
    .map(({ l }) => l)
}

export interface RunTotals {
  elapsedMs: number
  costUsd: number
  inputTokens: number
  outputTokens: number
  done: number
  total: number
}

export function runTotals(run: Run, now = Date.now()): RunTotals {
  const steps = executableNodes(run.workflow)
  let costUsd = 0
  let inputTokens = 0
  let outputTokens = 0
  let done = 0
  for (const n of steps) {
    const s = run.nodes[n.id]
    if (!s) continue
    costUsd += s.usage?.costUsd ?? 0
    inputTokens += s.usage?.inputTokens ?? 0
    outputTokens += s.usage?.outputTokens ?? 0
    if (['succeeded', 'skipped'].includes(s.status)) done++
  }
  const start = Date.parse(run.startedAt)
  const end = run.finishedAt ? Date.parse(run.finishedAt) : now
  const elapsedMs = Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, end - start) : 0
  return { elapsedMs, costUsd, inputTokens, outputTokens, done, total: steps.length }
}

export function waitingSteps(run: Run): NodeRunState[] {
  return Object.values(run.nodes).filter((s) => s.status === 'waiting_input' && s.humanRequest)
}

export function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

export function formatCost(usd: number): string {
  if (usd <= 0) return '$0'
  if (usd < 0.01) return '<$0.01'
  return `$${usd.toFixed(2)}`
}

export function formatWhen(iso: IsoDate, now = Date.now()): string {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return ''
  const diff = Math.max(0, now - t)
  const min = Math.floor(diff / 60_000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h} h ago`
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

export function formatClock(iso: IsoDate): string {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return ''
  return new Date(t).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
}

export interface RunNotice {
  title: string
  body: string
  /** The step that needs the user, when there is one. */
  nodeId?: NodeId
}

/**
 * Whether a change from `prev` to `next` deserves a desktop notification:
 * a step started waiting for the user, or the run finished or failed.
 */
export function runNotice(prev: Run | undefined, next: Run): RunNotice | null {
  const name = next.workflow.name
  const wasWaiting = new Set(prev ? waitingSteps(prev).map((s) => s.nodeId) : [])
  const newlyWaiting = waitingSteps(next).find((s) => !wasWaiting.has(s.nodeId))
  if (newlyWaiting) {
    const node = next.workflow.nodes.find((n) => n.id === newlyWaiting.nodeId)
    const firstLine = newlyWaiting.humanRequest?.instructions.split('\n').find((l) => l.trim())
    return {
      title: `Your turn: ${node?.label ?? 'a step needs you'}`,
      body: firstLine?.trim() || `${name} is waiting for you.`,
      nodeId: newlyWaiting.nodeId
    }
  }
  if (prev && prev.status !== next.status) {
    if (next.status === 'succeeded') return { title: 'Run finished', body: name }
    if (next.status === 'failed')
      return { title: 'Run failed', body: next.error ? `${name}: ${next.error}` : name }
  }
  return null
}
