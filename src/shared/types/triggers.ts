import type { WorkflowId } from './ids'

/** Settings for schedules and webhooks (stored in main as settings/triggers.json). */
export interface TriggerSettings {
  /** Run schedules and listen for webhooks at all. */
  enabled: boolean
  /** Closing the last window keeps Flowboard in the menu bar / tray while triggers exist. */
  keepRunningInBackground: boolean
  /** 127.0.0.1 = this computer only. 0.0.0.0 lets other devices on the network call webhooks. */
  webhookHost: string
  webhookPort: number
}

/** What schedules and webhooks are doing right now. */
export interface TriggerStatus {
  enabled: boolean
  /** Next time each scheduled workflow runs (ISO), soonest first. */
  schedules: { workflowId: WorkflowId; name: string; next: string }[]
  /** Full URL to call for each webhook workflow (null while the server isn't listening). */
  webhooks: { workflowId: WorkflowId; name: string; url: string | null }[]
  /** Bad schedules, clashing webhook paths. */
  problems: { workflowId: WorkflowId; name: string; message: string }[]
  server: { listening: boolean; url: string | null; error?: string }
}
