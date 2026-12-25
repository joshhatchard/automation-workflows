import type { IsoDate, WorkflowId } from './ids'

/**
 * Saved schedule and webhook settings for a workflow, kept in their own file
 * beside it. Stored only for now: nothing runs them yet.
 */
export interface ScheduleTrigger {
  id: string
  enabled: boolean
  label?: string
  /** Five-field cron: minute hour day-of-month month day-of-week. */
  cron: string
  /** IANA zone, e.g. "Australia/Sydney". Default: the computer's zone. */
  timezone?: string
  /** Values for the start step's inputs on each run. */
  inputs?: Record<string, unknown>
  createdAt: IsoDate
  lastRunAt?: IsoDate
}

export interface WebhookTrigger {
  id: string
  enabled: boolean
  label?: string
  /** URL path segment, unique across all workflows: lowercase letters, digits, - and _. */
  path: string
  /** Shared secret callers must send. Generated when left empty. */
  secret: string
  /** Start-step input key -> dot path in the request's JSON body. */
  inputs?: Record<string, string>
  createdAt: IsoDate
  lastCalledAt?: IsoDate
}

export interface WorkflowTriggers {
  workflowId: WorkflowId
  schedules: ScheduleTrigger[]
  webhooks: WebhookTrigger[]
  updatedAt: IsoDate
}
