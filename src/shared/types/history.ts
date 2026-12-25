import type { IsoDate, RunId, WorkflowId } from './ids'
import type { Workflow } from './workflow'

export type VersionId = string

/**
 * Why a version was saved.
 * - created: the workflow was made (blank, template, duplicate or import)
 * - edit: the user changed it (nearby edits are merged into one version)
 * - ai: an AI build was applied
 * - run: the workflow as it was when a run started
 * - restore: an older version was brought back
 * - manual: the user saved a named version
 */
export type VersionReason = 'created' | 'edit' | 'ai' | 'run' | 'restore' | 'manual'

export interface VersionChanges {
  added: number
  removed: number
  changed: number
}

/** A row in the history list. */
export interface WorkflowVersionSummary {
  id: VersionId
  workflowId: WorkflowId
  createdAt: IsoDate
  reason: VersionReason
  /** User-given name ("Before I changed the hooks"). */
  label?: string
  /** Workflow name at the time. */
  name: string
  nodeCount: number
  /** Runs that started from exactly this version. */
  runIds?: RunId[]
  /** For restore versions: the version that was brought back. */
  restoredFrom?: VersionId
  /** Steps added, removed and changed compared with the version before. */
  changes?: VersionChanges
}

export interface WorkflowVersion extends WorkflowVersionSummary {
  workflow: Workflow
}
