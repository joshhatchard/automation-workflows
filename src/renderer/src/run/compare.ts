import { stepStats, type StepStats } from '@shared/stats'
import type { NodeOutput, NodeRunState, Run, WorkflowNode } from '@shared/types'
import { diffCounts, diffLines, type DiffLine } from './diff'
import { timelineSteps } from './run-utils'

/** The text we compare for a step: its answer, or its JSON when it has no text. */
export function outputText(out: NodeOutput | undefined): string {
  if (!out) return ''
  if (out.text.trim()) return out.text
  if (out.json !== undefined) {
    try {
      return JSON.stringify(out.json, null, 2)
    } catch {
      return String(out.json)
    }
  }
  return ''
}

export interface CompareSide {
  node?: WorkflowNode
  state?: NodeRunState
  stats?: StepStats
  text: string
  files: string[]
}

export interface CompareRow {
  /** Node key, which stays the same across edits and runs. */
  key: string
  label: string
  a: CompareSide
  b: CompareSide
  diff: DiffLine[]
  added: number
  removed: number
  /** Status, output text and file names all match. */
  same: boolean
}

function side(run: Run, node: WorkflowNode | undefined): CompareSide {
  if (!node) return { text: '', files: [] }
  const state = run.nodes[node.id]
  return {
    node,
    state,
    stats: state ? stepStats(state, run.finishedAt) : undefined,
    text: outputText(state?.output),
    files: (state?.output?.artifacts ?? []).map((f) => f.name).sort()
  }
}

/**
 * Lines up the steps of two runs (A is the older one) by step key, in the
 * newer run's order with steps only the older run had added where they fit.
 */
export function compareRuns(a: Run, b: Run): CompareRow[] {
  const stepsA = timelineSteps(a).map((s) => s.node)
  const stepsB = timelineSteps(b).map((s) => s.node)
  const byKeyA = new Map(stepsA.map((n) => [n.key, n]))
  const byKeyB = new Map(stepsB.map((n) => [n.key, n]))
  const keys: string[] = stepsB.map((n) => n.key)
  stepsA.forEach((n, i) => {
    if (byKeyB.has(n.key)) return
    // put it after the step that came before it in A, if B has that one
    const prev = stepsA
      .slice(0, i)
      .reverse()
      .find((p) => keys.includes(p.key))
    keys.splice(prev ? keys.indexOf(prev.key) + 1 : 0, 0, n.key)
  })
  return keys.map((key) => {
    const na = byKeyA.get(key)
    const nb = byKeyB.get(key)
    const sa = side(a, na)
    const sb = side(b, nb)
    const diff = diffLines(sa.text, sb.text)
    const { added, removed } = diffCounts(diff)
    return {
      key,
      label: nb?.label ?? na?.label ?? key,
      a: sa,
      b: sb,
      diff,
      added,
      removed,
      same:
        !!na &&
        !!nb &&
        sa.state?.status === sb.state?.status &&
        added === 0 &&
        removed === 0 &&
        sa.files.join('\n') === sb.files.join('\n')
    }
  })
}

/** Oldest first, so the diff reads "what changed since". */
export function orderPair(x: Run, y: Run): [Run, Run] {
  return x.startedAt <= y.startedAt ? [x, y] : [y, x]
}
