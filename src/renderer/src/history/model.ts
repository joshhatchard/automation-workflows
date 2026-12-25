import type { VersionChanges, VersionReason, Workflow } from '@shared/types'

export const REASON_LABEL: Record<VersionReason, string> = {
  created: 'Created',
  edit: 'Edited',
  ai: 'AI change',
  run: 'Run started',
  restore: 'Restored',
  manual: 'Saved version'
}

/** "2 steps added, 1 changed" (empty when nothing changed). */
export function describeChanges(c?: VersionChanges): string {
  if (!c) return ''
  const parts: string[] = []
  const n = (k: number) => `${k} ${k === 1 ? 'step' : 'steps'}`
  if (c.added) parts.push(`${n(c.added)} added`)
  if (c.removed) parts.push(parts.length ? `${c.removed} removed` : `${n(c.removed)} removed`)
  if (c.changed) parts.push(parts.length ? `${c.changed} changed` : `${n(c.changed)} changed`)
  return parts.join(', ')
}

/** What restoring `version` would do to `current`, by step label. */
export function restorePreview(
  current: Pick<Workflow, 'nodes'>,
  version: Pick<Workflow, 'nodes'>
): { comesBack: string[]; goes: string[]; changes: string[] } {
  const strip = (n: Workflow['nodes'][number]) => {
    const { position: _p, size: _s, ...rest } = n
    return JSON.stringify(rest)
  }
  const now = new Map(current.nodes.map((n) => [n.id, n]))
  const then = new Map(version.nodes.map((n) => [n.id, n]))
  const comesBack: string[] = []
  const changes: string[] = []
  for (const [id, n] of then) {
    const c = now.get(id)
    if (!c) comesBack.push(n.label)
    else if (strip(c) !== strip(n)) changes.push(n.label)
  }
  const goes = [...now.values()].filter((n) => !then.has(n.id)).map((n) => n.label)
  return { comesBack, goes, changes }
}

/** "Today", "Yesterday" or a date, for grouping the list. */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((start(now) - start(d)) / 86_400_000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {})
  })
}

export function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

/** Consecutive runs of the same day, keeping order. */
export function groupByDay<T extends { createdAt: string }>(
  list: T[],
  now: Date = new Date()
): { day: string; items: T[] }[] {
  const out: { day: string; items: T[] }[] = []
  for (const v of list) {
    const day = dayLabel(v.createdAt, now)
    const last = out[out.length - 1]
    if (last && last.day === day) last.items.push(v)
    else out.push({ day, items: [v] })
  }
  return out
}
