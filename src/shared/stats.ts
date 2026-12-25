import type { AiUsage, NodeId, NodeRunState, Run } from './types'

/**
 * Time and cost figures for steps and whole runs, for the run panel, the node
 * pills and the engine's logs. Pure functions over a Run, so main and renderer
 * share them.
 */
export interface StepStats {
  /** Wall time in ms; while running, measured up to `now`. */
  durationMs?: number
  costUsd?: number
  inputTokens?: number
  outputTokens?: number
}

export interface RunStats extends StepStats {
  steps: Record<NodeId, StepStats>
  /** Steps that have finished (any terminal status). */
  finishedSteps: number
  totalSteps: number
}

function between(from?: string, to?: string): number | undefined {
  if (!from || !to) return undefined
  const a = Date.parse(from)
  const b = Date.parse(to)
  if (Number.isNaN(a) || Number.isNaN(b)) return undefined
  return Math.max(0, b - a)
}

export function stepStats(st: NodeRunState, now: string = new Date().toISOString()): StepStats {
  const u: AiUsage = st.usage ?? {}
  return {
    durationMs: between(st.startedAt, st.finishedAt ?? (st.status === 'running' ? now : undefined)),
    costUsd: u.costUsd,
    inputTokens: u.inputTokens,
    outputTokens: u.outputTokens
  }
}

const add = (a: number | undefined, b: number | undefined): number | undefined =>
  a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0)

const FINISHED = ['succeeded', 'failed', 'skipped', 'cancelled']

export function runStats(run: Run, now: string = new Date().toISOString()): RunStats {
  const steps: Record<NodeId, StepStats> = {}
  let costUsd: number | undefined
  let inputTokens: number | undefined
  let outputTokens: number | undefined
  let finishedSteps = 0
  for (const st of Object.values(run.nodes)) {
    const s = stepStats(st, now)
    steps[st.nodeId] = s
    costUsd = add(costUsd, s.costUsd)
    inputTokens = add(inputTokens, s.inputTokens)
    outputTokens = add(outputTokens, s.outputTokens)
    if (FINISHED.includes(st.status)) finishedSteps++
  }
  const live = run.status === 'running' || run.status === 'queued' || run.status === 'waiting'
  return {
    durationMs: between(run.startedAt, run.finishedAt ?? (live ? now : undefined)),
    costUsd,
    inputTokens,
    outputTokens,
    steps,
    finishedSteps,
    totalSteps: Object.keys(run.nodes).length
  }
}

/** "450ms", "3.2s", "42s", "3m 4s", "1h 2m". */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`
  const s = ms / 1000
  if (s < 60) return `${s < 10 ? s.toFixed(1) : Math.round(s)}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${Math.round(s - m * 60)}s`
  return `${Math.floor(m / 60)}h ${m % 60}m`
}

/** "$0", "under $0.001", "$0.012", "$1.50". */
export function formatCost(usd: number): string {
  if (usd === 0) return '$0'
  if (usd < 0.001) return 'under $0.001'
  if (usd < 1) return `$${usd.toFixed(3)}`
  return `$${usd.toFixed(2)}`
}

/** One plain line, e.g. "Took 3.2s · $0.012 · 1,200 in / 340 out tokens". Empty when nothing is known. */
export function formatStats(s: StepStats): string {
  const parts: string[] = []
  if (s.durationMs !== undefined) parts.push(`Took ${formatDuration(s.durationMs)}`)
  if (s.costUsd !== undefined) parts.push(formatCost(s.costUsd))
  if (s.inputTokens !== undefined || s.outputTokens !== undefined) {
    const n = (v?: number): string => (v ?? 0).toLocaleString('en-US')
    parts.push(`${n(s.inputTokens)} in / ${n(s.outputTokens)} out tokens`)
  }
  return parts.join(' · ')
}
