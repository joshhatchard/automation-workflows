import type { AiUsage, NodeRunStatus } from '@shared/types'

export const STATUS_LABELS: Record<NodeRunStatus, string> = {
  idle: 'Not run',
  pending: 'Waiting to start',
  running: 'Running',
  waiting_input: 'Your turn',
  succeeded: 'Done',
  failed: 'Failed',
  skipped: 'Skipped',
  cancelled: 'Stopped'
}

export const STATUS_TONE: Record<NodeRunStatus, string> = {
  idle: 'bg-panel-2 text-fg-3',
  pending: 'bg-panel-2 text-fg-2',
  running: 'bg-accent/20 text-accent',
  waiting_input: 'bg-warn/20 text-warn',
  succeeded: 'bg-ok/20 text-ok',
  failed: 'bg-err/20 text-err',
  skipped: 'bg-panel-2 text-fg-3',
  cancelled: 'bg-panel-2 text-fg-2'
}

export function formatDuration(start?: string, end?: string, now = Date.now()): string | null {
  if (!start) return null
  const a = Date.parse(start)
  const b = end ? Date.parse(end) : now
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  const ms = Math.max(0, b - a)
  if (ms < 1000) return `${ms} ms`
  const s = ms / 1000
  if (s < 60) return `${s.toFixed(s < 10 ? 1 : 0)} s`
  const m = Math.floor(s / 60)
  return `${m} min ${Math.round(s - m * 60)} s`
}

export function formatUsage(u?: AiUsage): string | null {
  if (!u) return null
  const parts: string[] = []
  if (u.inputTokens !== undefined) parts.push(`${u.inputTokens.toLocaleString()} in`)
  if (u.outputTokens !== undefined) parts.push(`${u.outputTokens.toLocaleString()} out`)
  if (u.costUsd !== undefined) parts.push(`$${u.costUsd.toFixed(u.costUsd < 0.01 ? 4 : 2)}`)
  return parts.length ? parts.join(' · ') : null
}

export function formatTime(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString([], { hour12: false })
}
