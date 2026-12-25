import { TERMINAL_RUN_STATUSES } from '@shared/types'
import type { RunId, WorkflowId } from '@shared/types'
import type { ArtifactStore, RunStore } from '../services'

export interface PruneOptions {
  /** Always keep this many most recent finished runs per workflow. Default 20. */
  keepPerWorkflow?: number
  /** Never prune runs younger than this. Default 30 days. */
  minAgeDays?: number
  /** For tests. */
  now?: Date
}

export interface PruneResult {
  deletedRuns: RunId[]
  /** Old runs kept because the user pinned one of their files. */
  keptForPins: RunId[]
  deletedArtifacts: number
}

type PrunableRuns = RunStore & { workflowIds(): Promise<WorkflowId[]> }
type PrunableArtifacts = ArtifactStore & {
  deleteRunFiles(runId: RunId, opts?: { keepPinned?: boolean }): Promise<number>
}

/**
 * Clean up old runs. A run is old when it is finished, outside the newest
 * `keepPerWorkflow` finished runs of its workflow, and older than `minAgeDays`.
 * Old runs lose their unpinned files; the run record itself is deleted unless
 * a pinned file still points back to it (so the Library can link to the step).
 * Running and waiting runs are never touched.
 */
export async function pruneOldRuns(
  runs: PrunableRuns,
  artifacts: PrunableArtifacts,
  opts: PruneOptions = {}
): Promise<PruneResult> {
  const keep = opts.keepPerWorkflow ?? 20
  const cutoff = (opts.now ?? new Date()).getTime() - (opts.minAgeDays ?? 30) * 86_400_000
  const result: PruneResult = { deletedRuns: [], keptForPins: [], deletedArtifacts: 0 }

  for (const wf of await runs.workflowIds()) {
    const finished = (await runs.list(wf))
      .filter((s) => TERMINAL_RUN_STATUSES.includes(s.status))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    for (const s of finished.slice(keep)) {
      const t = Date.parse(s.finishedAt ?? s.startedAt)
      if (!Number.isFinite(t) || t > cutoff) continue
      result.deletedArtifacts += await artifacts.deleteRunFiles(s.id, { keepPinned: true })
      const pinned = (await artifacts.list({ runId: s.id })).some((a) => a.pinned)
      if (pinned) {
        result.keptForPins.push(s.id)
      } else {
        await runs.delete(s.id)
        result.deletedRuns.push(s.id)
      }
    }
  }
  return result
}
