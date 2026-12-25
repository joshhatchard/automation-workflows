import { ChevronDown, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { runStats } from '@shared/stats'
import type { Run, RunSummary } from '@shared/types'
import { cn } from '@/lib/utils'
import { useRunStore } from '@/store/run-store'
import { compareRuns, type CompareRow, type CompareSide } from './compare'
import { chunkDiff, type DiffLine } from './diff'
import { Modal } from './Modal'
import {
  formatCost,
  formatDuration,
  formatWhen,
  NODE_STATUS_META,
  RUN_STATUS_META,
  TONE_CLASS
} from './run-utils'

function runLabel(r: { startedAt: string }): string {
  const d = new Date(r.startedAt)
  return Number.isFinite(d.getTime())
    ? `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
    : r.startedAt
}

function RunSelect({
  value,
  runs,
  onChange,
  label
}: {
  value: string
  runs: RunSummary[]
  onChange(id: string): void
  label: string
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="no-drag rounded-md border border-border bg-panel-2 px-2 py-1 text-[11px] text-fg outline-none focus:border-accent"
    >
      {runs.map((r) => (
        <option key={r.id} value={r.id}>
          {runLabel(r)} · {RUN_STATUS_META[r.status].label}
        </option>
      ))}
    </select>
  )
}

function RunHeader({ run }: { run: Run }) {
  const stats = runStats(run, run.finishedAt)
  const meta = RUN_STATUS_META[run.status]
  return (
    <div className="flex items-center gap-2 text-[11px]">
      <span className={cn('h-2 w-2 rounded-full', TONE_CLASS[meta.tone].dot)} />
      <span className={TONE_CLASS[meta.tone].text}>{meta.label}</span>
      <span className="text-fg-3 tabular-nums">
        {stats.durationMs !== undefined ? formatDuration(stats.durationMs) : '–'} ·{' '}
        {formatCost(stats.costUsd ?? 0)} · {formatWhen(run.startedAt)}
      </span>
    </div>
  )
}

function SideCell({ side }: { side: CompareSide }) {
  if (!side.node) return <span className="text-[10px] text-fg-3 italic">Not in this run</span>
  const status = side.state?.status ?? 'idle'
  const meta = NODE_STATUS_META[status]
  return (
    <span className="flex items-center gap-1.5 text-[10px]">
      <span className={cn('h-1.5 w-1.5 rounded-full', TONE_CLASS[meta.tone].dot)} />
      <span className={TONE_CLASS[meta.tone].text}>{meta.label}</span>
      {side.stats?.durationMs !== undefined && (
        <span className="text-fg-3 tabular-nums">{formatDuration(side.stats.durationMs)}</span>
      )}
      {side.stats?.costUsd ? (
        <span className="text-fg-3 tabular-nums">{formatCost(side.stats.costUsd)}</span>
      ) : null}
    </span>
  )
}

function DiffView({ lines }: { lines: DiffLine[] }) {
  const [opened, setOpened] = useState<Set<number>>(new Set())
  const chunks = chunkDiff(lines)
  if (!lines.length)
    return <p className="px-3 py-2 text-[11px] text-fg-3">Neither run has output for this step.</p>
  return (
    <div className="max-h-80 overflow-auto font-mono text-[10.5px] leading-relaxed select-text">
      {chunks.map((c, i) =>
        c.kind === 'gap' && !opened.has(i) ? (
          <button
            key={i}
            type="button"
            onClick={() => setOpened((s) => new Set(s).add(i))}
            className="block w-full bg-panel-2/60 px-3 py-0.5 text-left text-fg-3 hover:text-fg"
          >
            {c.count} unchanged lines
          </button>
        ) : (
          c.lines.map((l, j) => (
            <div
              key={`${i}:${j}`}
              data-kind={l.kind}
              className={cn(
                'flex gap-2 px-3 whitespace-pre-wrap',
                l.kind === 'added' && 'bg-ok/10 text-ok',
                l.kind === 'removed' && 'bg-err/10 text-err',
                l.kind === 'same' && 'text-fg-2'
              )}
            >
              <span className="w-3 shrink-0 select-none text-fg-3">
                {l.kind === 'added' ? '+' : l.kind === 'removed' ? '−' : ''}
              </span>
              <span className="min-w-0 break-words">{l.text || ' '}</span>
            </div>
          ))
        )
      )}
    </div>
  )
}

function StepRow({ row, defaultOpen }: { row: CompareRow; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  const filesChanged = row.a.files.join('\n') !== row.b.files.join('\n')
  return (
    <li className="border-b border-border last:border-b-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="grid w-full grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-left hover:bg-panel-2/60"
      >
        <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-fg">
          {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
          <span className="truncate">{row.label}</span>
        </span>
        <SideCell side={row.a} />
        <SideCell side={row.b} />
        <span className="text-[10px] tabular-nums">
          {row.same ? (
            <span className="text-fg-3">Same</span>
          ) : (
            <>
              {row.added > 0 && <span className="text-ok">+{row.added} </span>}
              {row.removed > 0 && <span className="text-err">−{row.removed}</span>}
              {!row.added && !row.removed && <span className="text-warn">Changed</span>}
            </>
          )}
        </span>
      </button>
      {open && (
        <div className="border-t border-border bg-bg/40">
          {filesChanged && (
            <p className="px-3 pt-2 text-[10px] text-fg-3">
              Files: {row.a.files.join(', ') || 'none'} → {row.b.files.join(', ') || 'none'}
            </p>
          )}
          <DiffView lines={row.diff} />
        </div>
      )}
    </li>
  )
}

function CompareBody({ a, b }: { a: Run; b: Run }) {
  const rows = useMemo(() => compareRuns(a, b), [a, b])
  const [onlyChanged, setOnlyChanged] = useState(true)
  const changed = rows.filter((r) => !r.same)
  const shown = onlyChanged ? changed : rows
  return (
    <>
      <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] gap-3 border-b border-border px-3 py-2 text-[10px] font-semibold tracking-wide text-fg-3 uppercase">
        <span>Step</span>
        <span>Earlier run</span>
        <span>Later run</span>
        <span className="w-12" />
      </div>
      {shown.length ? (
        <ul>
          {shown.map((r) => (
            <StepRow key={r.key} row={r} defaultOpen={onlyChanged && shown.length <= 3} />
          ))}
        </ul>
      ) : (
        <p className="px-3 py-6 text-center text-[11px] text-fg-3">
          Every step gave the same result in both runs.
        </p>
      )}
      <label className="flex items-center gap-2 border-t border-border px-3 py-2 text-[11px] text-fg-2">
        <input
          type="checkbox"
          checked={onlyChanged}
          onChange={(e) => setOnlyChanged(e.target.checked)}
        />
        Only steps that changed ({changed.length} of {rows.length})
      </label>
    </>
  )
}

/** Two runs of a workflow side by side, with each step's output diffed. */
export function RunCompare() {
  const pair = useRunStore((s) => s.compare)
  const a = useRunStore((s) => (s.compare ? s.runs[s.compare.a] : undefined))
  const b = useRunStore((s) => (s.compare ? s.runs[s.compare.b] : undefined))
  const history = useRunStore((s) => (a ? s.history[a.workflowId] : undefined))
  const openCompare = useRunStore((s) => s.openCompare)
  const close = useRunStore((s) => s.closeCompare)
  if (!pair || !a || !b) return null
  const runs = history?.length ? history : []
  return (
    <Modal title="Compare runs" subtitle={a.workflow.name} onClose={close} className="max-w-4xl">
      <div className="grid grid-cols-2 gap-3 border-b border-border px-3 py-3">
        {(
          [
            ['Earlier run', a, (id: string) => void openCompare(id, b.id)],
            ['Later run', b, (id: string) => void openCompare(a.id, id)]
          ] as const
        ).map(([label, run, pick]) => (
          <div key={label} className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-semibold tracking-wide text-fg-3 uppercase">
                {label}
              </span>
              {runs.length > 1 && (
                <RunSelect label={label} value={run.id} runs={runs} onChange={pick} />
              )}
            </div>
            <RunHeader run={run} />
          </div>
        ))}
      </div>
      {a.id === b.id ? (
        <p className="px-3 py-6 text-center text-[11px] text-fg-3">Pick two different runs.</p>
      ) : (
        <CompareBody a={a} b={b} />
      )}
    </Modal>
  )
}
