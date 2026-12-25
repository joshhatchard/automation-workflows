import {
  ChevronDown,
  ChevronUp,
  CircleAlert,
  ClipboardList,
  FlaskConical,
  Hand,
  ListChecks,
  RotateCcw,
  ScrollText,
  X
} from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Run } from '@shared/types'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useRunStore } from '@/store/run-store'
import { useWorkflowStore } from '@/store/workflow-store'
import { HumanInputPanel } from './HumanInputPanel'
import { RunCompare } from './RunCompare'
import { RunSummary } from './RunSummary'
import {
  buildRunLog,
  formatClock,
  formatCost,
  formatDuration,
  isActive,
  NODE_STATUS_META,
  RUN_STATUS_META,
  runTotals,
  timelineSteps,
  TONE_CLASS,
  waitingSteps
} from './run-utils'

/** The current time, refreshed every second while `on` (for elapsed times). */
function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [on])
  return now
}

function StepTimeline({ run, now }: { run: Run; now: number }) {
  const select = useWorkflowStore((s) => s.select)
  const openHumanInput = useRunStore((s) => s.openHumanInput)
  const retryNode = useRunStore((s) => s.retryNode)
  const steps = timelineSteps(run, now)
  const runActive = isActive(run.status)
  return (
    <ol className="space-y-0.5 p-2">
      {steps.map(({ node, state, durationMs }) => {
        const meta = NODE_STATUS_META[state.status]
        const waiting = state.status === 'waiting_input'
        const pick = (): void => {
          select([node.id])
          if (waiting) openHumanInput(node.id, run.id)
        }
        return (
          <li key={node.id}>
            <div
              role="button"
              tabIndex={0}
              onClick={pick}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') pick()
              }}
              className="flex w-full cursor-default items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-panel-2"
            >
              <span className={cn('h-2 w-2 shrink-0 rounded-full', TONE_CLASS[meta.tone].dot)} />
              <span className="min-w-0 flex-1 truncate text-[11px] text-fg">{node.label}</span>
              {state.attempt > 1 && (
                <span className="text-[10px] text-fg-3">try {state.attempt}</span>
              )}
              {waiting ? (
                <span className="rounded bg-warn/15 px-1.5 py-px text-[10px] font-medium text-warn">
                  Your turn
                </span>
              ) : (
                <span className={cn('text-[10px]', TONE_CLASS[meta.tone].text)}>{meta.label}</span>
              )}
              {state.status === 'failed' && !runActive && (
                <button
                  type="button"
                  title="Run this step and the ones after it again"
                  aria-label={`Run ${node.label} again`}
                  className="rounded p-0.5 text-fg-3 hover:bg-panel hover:text-fg"
                  onClick={(e) => {
                    e.stopPropagation()
                    void retryNode(run.id, node.id)
                  }}
                >
                  <RotateCcw size={11} />
                </button>
              )}
              <span className="w-12 shrink-0 text-right text-[10px] text-fg-3 tabular-nums">
                {durationMs !== undefined ? formatDuration(durationMs) : ''}
              </span>
            </div>
            {state.status === 'failed' && state.error && (
              <p className="ml-6 line-clamp-2 px-2 pb-1 text-[10px] text-err">{state.error}</p>
            )}
          </li>
        )
      })}
    </ol>
  )
}

function LiveLog({ run }: { run: Run }) {
  const lines = useMemo(() => buildRunLog(run), [run])
  const labels = useMemo(
    () => new Map(run.workflow.nodes.map((n) => [n.id, n.label])),
    [run.workflow.nodes]
  )
  const writing = Object.values(run.nodes).filter(
    (s) => s.status === 'running' && s.streamText?.trim()
  )
  const ref = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const tail = writing.map((s) => s.streamText?.length ?? 0).join(',')
  useLayoutEffect(() => {
    const el = ref.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [lines.length, tail])

  return (
    <div
      ref={ref}
      data-testid="run-log"
      onScroll={(e) => {
        const el = e.currentTarget
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
      }}
      className="h-full overflow-y-auto p-2 font-mono text-[10.5px] leading-relaxed select-text"
    >
      {lines.map((l, i) => (
        <div
          key={i}
          className={cn(
            'flex gap-2',
            l.level === 'error' ? 'text-err' : l.level === 'warn' ? 'text-warn' : 'text-fg-2'
          )}
        >
          <span className="shrink-0 text-fg-3 tabular-nums">{formatClock(l.at)}</span>
          {l.step && <span className="shrink-0 text-fg">{l.step}</span>}
          <span className="min-w-0 break-words">{l.message}</span>
        </div>
      ))}
      {writing.map((s) => {
        const text = s.streamText ?? ''
        return (
          <div key={s.nodeId} className="mt-1 rounded bg-panel-2 p-1.5 text-fg-2">
            <span className="text-accent">{labels.get(s.nodeId) ?? 'A step'} is writing…</span>
            <div className="mt-0.5 line-clamp-4 whitespace-pre-wrap">
              {text.length > 600 ? `…${text.slice(-600)}` : text}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function YourTurnBanner({ run }: { run: Run }) {
  const openHumanInput = useRunStore((s) => s.openHumanInput)
  const panelOpen = useRunStore((s) => s.humanInput !== null)
  const waiting = waitingSteps(run)
  const first = waiting[0]
  if (!first || panelOpen) return null
  const label = run.workflow.nodes.find((n) => n.id === first.nodeId)?.label ?? 'A step'
  return (
    <div className="pointer-events-none absolute top-3 left-1/2 z-20 -translate-x-1/2">
      <button
        type="button"
        onClick={() => openHumanInput(first.nodeId, run.id)}
        className="pointer-events-auto flex items-center gap-2 rounded-full border border-warn/40 bg-panel px-3 py-1.5 text-[11px] shadow-lg hover:border-warn"
      >
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-warn opacity-60" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-warn" />
        </span>
        <Hand size={12} className="text-warn" />
        <span className="font-medium">Your turn: {label}</span>
        {waiting.length > 1 && <span className="text-fg-3">+{waiting.length - 1} more</span>}
        <span className="text-accent">Open</span>
      </button>
    </div>
  )
}

type Tab = 'summary' | 'steps' | 'log'

function RunCard({ run, dry, now }: { run: Run; dry: boolean; now: number }) {
  const ended = !isActive(run.status)
  const [open, setOpen] = useState(true)
  const [tab, setTab] = useState<Tab>(ended ? 'summary' : 'steps')
  // when the run ends while you watch, show what it made
  const [wasEnded, setWasEnded] = useState(ended)
  if (ended !== wasEnded) {
    setWasEnded(ended)
    setTab(ended ? 'summary' : 'steps')
    if (ended) setOpen(true)
  }
  const tabs = (
    [
      ['summary', 'Summary', ClipboardList],
      ['steps', 'Steps', ListChecks],
      ['log', 'Log', ScrollText]
    ] as const
  ).filter(([id]) => ended || id !== 'summary')
  const meta = RUN_STATUS_META[run.status]
  const totals = runTotals(run, now)
  return (
    <section
      aria-label="Run"
      className="absolute bottom-3 left-1/2 z-20 w-[min(560px,calc(100%-24px))] -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-panel shadow-xl"
    >
      <header className="flex items-center gap-2 px-3 py-2">
        <span
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium',
            TONE_CLASS[meta.tone].chip
          )}
        >
          <span className={cn('h-1.5 w-1.5 rounded-full', TONE_CLASS[meta.tone].dot)} />
          {meta.label}
        </span>
        {dry && (
          <span className="inline-flex items-center gap-1 text-[10px] text-ai">
            <FlaskConical size={10} /> Dry run
          </span>
        )}
        <span className="text-[11px] text-fg-3 tabular-nums">
          {totals.done}/{totals.total} steps · {formatDuration(totals.elapsedMs)}
          {totals.costUsd > 0 && ` · ${formatCost(totals.costUsd)}`}
        </span>
        <div className="flex-1" />
        {open && (
          <div className="flex rounded-md bg-panel-2 p-0.5" role="tablist">
            {tabs.map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={cn(
                  'inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px]',
                  tab === id ? 'bg-panel text-fg' : 'text-fg-3 hover:text-fg'
                )}
              >
                <Icon size={11} /> {label}
              </button>
            ))}
          </div>
        )}
        <Button
          variant="ghost"
          size="icon"
          aria-label={open ? 'Hide run details' : 'Show run details'}
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
        </Button>
      </header>
      {run.status === 'failed' && run.error && (
        <p className="border-t border-border px-3 py-1.5 text-[11px] text-err">{run.error}</p>
      )}
      {open && (
        <div className="h-56 border-t border-border">
          {tab === 'summary' && ended ? (
            <div className="h-full overflow-y-auto">
              <RunSummary run={run} />
            </div>
          ) : tab === 'log' ? (
            <LiveLog run={run} />
          ) : (
            <div className="h-full overflow-y-auto">
              <StepTimeline run={run} now={now} />
            </div>
          )}
        </div>
      )}
    </section>
  )
}

/**
 * Bottom-centre overlay on the canvas: the active run's status, steps, live log,
 * time and cost, plus the "Your turn" banner and panel.
 */
export function RunPanel() {
  const workflowId = useWorkflowStore((s) => s.workflow?.id)
  const run = useRunStore((s) => (s.activeRunId ? s.runs[s.activeRunId] : undefined))
  const dry = useRunStore((s) => !!s.activeRunId && s.dryRunIds.includes(s.activeRunId))
  const error = useRunStore((s) => s.error)
  const clearError = useRunStore((s) => s.clearError)
  const visible = !!run && run.workflowId === workflowId
  const now = useNow(visible && isActive(run.status))

  return (
    <>
      {error && (
        <div
          role="alert"
          className="absolute top-3 right-3 z-30 flex max-w-sm items-start gap-2 rounded-lg border border-err/40 bg-panel px-3 py-2 text-[11px] shadow-lg"
        >
          <CircleAlert size={13} className="mt-px shrink-0 text-err" />
          <span className="min-w-0 flex-1">{error}</span>
          <button
            type="button"
            aria-label="Dismiss"
            className="text-fg-3 hover:text-fg"
            onClick={clearError}
          >
            <X size={12} />
          </button>
        </div>
      )}
      {visible && <YourTurnBanner run={run} />}
      {/* keyed by run so a new run opens fresh on the Steps tab */}
      {visible && <RunCard key={run.id} run={run} dry={dry} now={now} />}
      <HumanInputPanel />
      <RunCompare />
    </>
  )
}
