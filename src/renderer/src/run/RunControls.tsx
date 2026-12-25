import {
  Check,
  ChevronDown,
  FlaskConical,
  GitCompare,
  History,
  LoaderCircle,
  Play,
  Square
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { HumanField, Workflow } from '@shared/types'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useRunStore } from '@/store/run-store'
import { useWorkflowStore } from '@/store/workflow-store'
import { formatWhen, isActive, RUN_STATUS_META, TONE_CLASS } from './run-utils'
import { StartRunDialog } from './StartRunDialog'

/** What the trigger asks for before a run starts (manual triggers only). */
export function startFields(wf: Workflow): HumanField[] {
  const trigger = wf.nodes.find((n) => n.kind === 'trigger')
  if (trigger?.kind !== 'trigger' || trigger.config.type !== 'manual') return []
  return trigger.config.inputs ?? []
}

function RunPicker({ workflowId }: { workflowId: string }) {
  const history = useRunStore((s) => s.history[workflowId])
  const activeRunId = useRunStore((s) => s.activeRunId)
  const dryRunIds = useRunStore((s) => s.dryRunIds)
  const setActive = useRunStore((s) => s.setActive)
  const loadHistory = useRunStore((s) => s.loadHistory)
  const openCompare = useRunStore((s) => s.openCompare)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [open])

  const runs = history ?? []
  return (
    <div ref={ref} className="no-drag relative">
      <Button
        variant="ghost"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Past runs"
        onClick={() => {
          if (!open) void loadHistory(workflowId)
          setOpen(!open)
        }}
      >
        <History size={13} /> Runs
        {runs.length > 0 && <span className="text-fg-3">{runs.length}</span>}
        <ChevronDown size={11} className="text-fg-3" />
      </Button>
      {open && (
        <div
          role="menu"
          className="absolute top-full right-0 z-40 mt-1 max-h-80 w-64 overflow-y-auto rounded-lg border border-border bg-panel p-1 shadow-xl"
        >
          {runs.length === 0 ? (
            <p className="px-2 py-3 text-center text-[11px] text-fg-3">
              No runs yet. Press Run to start one.
            </p>
          ) : (
            runs.slice(0, 50).map((r) => {
              const meta = RUN_STATUS_META[r.status]
              const selected = r.id === activeRunId
              return (
                <button
                  key={r.id}
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    setActive(r.id)
                    setOpen(false)
                  }}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11px] hover:bg-panel-2',
                    selected && 'bg-panel-2'
                  )}
                >
                  <span
                    className={cn('h-2 w-2 shrink-0 rounded-full', TONE_CLASS[meta.tone].dot)}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-fg">{formatWhen(r.startedAt)}</span>
                    <span className={cn('block', TONE_CLASS[meta.tone].text)}>
                      {meta.label}
                      {r.artifactCount > 0 &&
                        ` · ${r.artifactCount} file${r.artifactCount === 1 ? '' : 's'}`}
                      {dryRunIds.includes(r.id) && ' · dry run'}
                    </span>
                  </span>
                  {selected && <Check size={12} className="text-accent" />}
                </button>
              )
            })
          )}
          {runs.length > 1 && (
            <button
              role="menuitem"
              type="button"
              onClick={() => {
                // the shown run against the one before it, or the two newest
                const i = Math.max(
                  0,
                  runs.findIndex((r) => r.id === activeRunId)
                )
                const later = runs[i === runs.length - 1 ? i - 1 : i]!
                const earlier = runs[runs.indexOf(later) + 1]!
                void openCompare(earlier.id, later.id)
                setOpen(false)
              }}
              className="mt-1 flex w-full items-center gap-2 rounded-md border-t border-border px-2 py-1.5 text-left text-[11px] text-fg-2 hover:bg-panel-2 hover:text-fg"
            >
              <GitCompare size={12} /> Compare runs
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Run controls for the top bar: dry run toggle, past runs, and Run or Stop.
 * Mount once in the top bar while a workflow is open.
 */
export function RunControls() {
  const workflow = useWorkflowStore((s) => s.workflow)
  const workflowId = workflow?.id
  const activeRun = useRunStore((s) => (s.activeRunId ? s.runs[s.activeRunId] : undefined))
  const dryRun = useRunStore((s) => s.dryRun)
  const setDryRun = useRunStore((s) => s.setDryRun)
  const start = useRunStore((s) => s.start)
  const stop = useRunStore((s) => s.stop)
  const showLatest = useRunStore((s) => s.showLatest)
  const [asking, setAsking] = useState<HumanField[] | null>(null)
  const [busy, setBusy] = useState<'start' | 'stop' | null>(null)

  useEffect(() => {
    if (workflowId) void showLatest(workflowId)
  }, [workflowId, showLatest])

  if (!workflow) return null
  const running = activeRun?.workflowId === workflow.id && isActive(activeRun.status)

  const begin = async (inputs?: Record<string, unknown>): Promise<void> => {
    setAsking(null)
    setBusy('start')
    try {
      await start(workflow.id, inputs)
    } finally {
      setBusy(null)
    }
  }

  const onRun = async (): Promise<void> => {
    // the engine runs the saved copy, so save pending edits first
    await useWorkflowStore.getState().save()
    const fields = startFields(workflow)
    if (!fields.length) return begin()
    // prefill with what the last run of this workflow was given
    const last = activeRun?.workflowId === workflow.id ? activeRun.triggerInputs : undefined
    setAsking(fields.map((f) => (last && f.key in last ? { ...f, defaultValue: last[f.key] } : f)))
  }

  const onStop = async (): Promise<void> => {
    setBusy('stop')
    try {
      await stop()
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="no-drag flex items-center gap-1">
      <Button
        variant={dryRun ? 'ai' : 'ghost'}
        aria-pressed={dryRun}
        title={
          dryRun
            ? 'Dry run is on: agents give placeholder answers, no AI calls, no cost'
            : 'Turn on dry run to test the flow without AI calls'
        }
        onClick={() => setDryRun(!dryRun)}
      >
        <FlaskConical size={13} /> Dry run
      </Button>
      <RunPicker workflowId={workflow.id} />
      {running ? (
        <Button variant="danger" disabled={busy === 'stop'} onClick={() => void onStop()}>
          {busy === 'stop' ? (
            <LoaderCircle size={13} className="animate-spin" />
          ) : (
            <Square size={11} fill="currentColor" />
          )}
          Stop
        </Button>
      ) : (
        <Button variant="primary" disabled={busy === 'start'} onClick={() => void onRun()}>
          {busy === 'start' ? (
            <LoaderCircle size={13} className="animate-spin" />
          ) : (
            <Play size={13} />
          )}
          Run
        </Button>
      )}
      {asking && (
        <StartRunDialog
          workflowName={workflow.name}
          fields={asking}
          dryRun={dryRun}
          onStart={(v) => void begin(v)}
          onClose={() => setAsking(null)}
        />
      )}
    </div>
  )
}
