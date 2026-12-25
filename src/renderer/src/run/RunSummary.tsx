import { GitCompare, Library } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { runStats } from '@shared/stats'
import type { Artifact, Run } from '@shared/types'
import { Button } from '@/components/ui/button'
import { ArtifactPreview, KIND_ICON } from '@/library'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useRunStore } from '@/store/run-store'
import { useUiStore } from '@/store/ui-store'
import { formatCost, formatDuration, timelineSteps } from './run-utils'

/** One plain sentence on how the run ended. */
export function summaryHeadline(run: Run): string {
  const stats = runStats(run, run.finishedAt)
  const dur = stats.durationMs !== undefined ? formatDuration(stats.durationMs) : null
  if (run.status === 'succeeded') return dur ? `Done in ${dur}` : 'Done'
  if (run.status === 'cancelled') return dur ? `Stopped after ${dur}` : 'Stopped'
  if (run.status === 'failed') {
    const failed = timelineSteps(run).find((s) => s.state.status === 'failed')
    return failed ? `Failed at ${failed.node.label}` : 'Failed'
  }
  return 'Still going'
}

/** The run's files, kept fresh as late ones arrive. */
function useRunArtifacts(run: Run): { files: Artifact[]; loading: boolean } {
  const [files, setFiles] = useState<Artifact[]>([])
  const [loading, setLoading] = useState(true)
  const known = Object.values(run.nodes).reduce((n, s) => n + (s.output?.artifacts.length ?? 0), 0)
  useEffect(() => {
    let live = true
    api.artifacts
      .list({ runId: run.id })
      .then(
        (list) => live && setFiles(list),
        () => live && setFiles([])
      )
      .finally(() => live && setLoading(false))
    return () => {
      live = false
    }
  }, [run.id, run.status, known])
  return { files, loading }
}

function Fact({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] text-fg-3">{label}</div>
      <div className={cn('truncate text-[13px] font-medium tabular-nums', tone)}>{value}</div>
    </div>
  )
}

/** What a finished run produced: time, cost, step counts and its files, with ways onward. */
export function RunSummary({ run }: { run: Run }) {
  const { files, loading } = useRunArtifacts(run)
  const history = useRunStore((s) => s.history[run.workflowId])
  const openCompare = useRunStore((s) => s.openCompare)
  const openLibrary = useUiStore((s) => s.openLibrary)
  const steps = timelineSteps(run)
  const stats = runStats(run, run.finishedAt)
  const count = (st: string): number => steps.filter((s) => s.state.status === st).length
  const failed = count('failed')
  const skipped = count('skipped')
  const labels = useMemo(
    () => new Map(run.workflow.nodes.map((n) => [n.id, n.label])),
    [run.workflow.nodes]
  )
  // the run that came before this one, to compare with
  const previous = (history ?? []).find((r) => r.startedAt < run.startedAt)

  const byStep = useMemo(() => {
    const order = new Map(steps.map((s, i) => [s.node.id, i]))
    const groups = new Map<string, Artifact[]>()
    for (const f of files) groups.set(f.nodeId, [...(groups.get(f.nodeId) ?? []), f])
    return [...groups.entries()].sort(([x], [y]) => (order.get(x) ?? 999) - (order.get(y) ?? 999))
  }, [files, steps])

  return (
    <div className="space-y-3 p-3" data-testid="run-summary">
      <div className="grid grid-cols-4 gap-3">
        <Fact
          label="Result"
          value={summaryHeadline(run)}
          tone={
            run.status === 'succeeded'
              ? 'text-ok'
              : run.status === 'failed'
                ? 'text-err'
                : 'text-fg-2'
          }
        />
        <Fact
          label="Steps"
          value={`${count('succeeded')} done${failed ? `, ${failed} failed` : ''}${skipped ? `, ${skipped} skipped` : ''}`}
        />
        <Fact
          label="Time"
          value={stats.durationMs !== undefined ? formatDuration(stats.durationMs) : '–'}
        />
        <Fact label="Cost" value={formatCost(stats.costUsd ?? 0)} />
      </div>

      {run.status === 'failed' && run.error && (
        <p className="rounded-md bg-err/10 px-2 py-1.5 text-[11px] text-err">{run.error}</p>
      )}

      <div className="flex items-center gap-2">
        <h4 className="text-[11px] font-semibold text-fg-2">
          {loading
            ? 'Files'
            : files.length
              ? `${files.length} file${files.length === 1 ? '' : 's'}`
              : 'No files from this run'}
        </h4>
        <div className="flex-1" />
        {previous && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void openCompare(previous.id, run.id)}
            title="See what changed since the run before"
          >
            <GitCompare size={11} /> Compare with the last run
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => openLibrary({ workflowId: run.workflowId, runId: run.id })}
        >
          <Library size={11} /> See in Library
        </Button>
      </div>

      {byStep.map(([nodeId, list]) => (
        <section key={nodeId} className="space-y-1.5">
          <div className="text-[10px] text-fg-3">{labels.get(nodeId) ?? 'Step'}</div>
          <div className="grid grid-cols-3 gap-2">
            {list.map((f) => {
              const Icon = KIND_ICON[f.kind]
              return (
                <button
                  key={f.id}
                  type="button"
                  title={`Open ${f.name}`}
                  onClick={() => void api.artifacts.open(f.id)}
                  className="group overflow-hidden rounded-lg border border-border bg-panel-2/50 text-left hover:border-fg-3"
                >
                  <div className="h-16 overflow-hidden">
                    <ArtifactPreview artifact={f} variant="card" />
                  </div>
                  <div className="flex items-center gap-1 border-t border-border px-1.5 py-1 text-[10px] text-fg-2">
                    <Icon size={10} className="shrink-0 text-fg-3" />
                    <span className="truncate">{f.name}</span>
                  </div>
                </button>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
