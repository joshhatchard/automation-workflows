import type { NodeRunStatus } from '@shared/types'

export type StatusTone = 'idle' | 'running' | 'waiting' | 'done' | 'failed' | 'muted'

export interface StatusLook {
  label: string
  tone: StatusTone
}

/** How each node run status shows on the canvas. Plain words, sentence case. */
export const STATUS_LOOK: Record<NodeRunStatus, StatusLook> = {
  idle: { label: 'Idle', tone: 'idle' },
  pending: { label: 'Queued', tone: 'idle' },
  running: { label: 'Running', tone: 'running' },
  waiting_input: { label: 'Your turn', tone: 'waiting' },
  succeeded: { label: 'Done', tone: 'done' },
  failed: { label: 'Failed', tone: 'failed' },
  skipped: { label: 'Skipped', tone: 'muted' },
  cancelled: { label: 'Stopped', tone: 'muted' }
}

/** CSS colour for a tone (border, pill and minimap). */
export const TONE_COLOR: Record<StatusTone, string> = {
  idle: 'var(--text-3)',
  running: 'var(--accent)',
  waiting: 'var(--warn)',
  done: 'var(--ok)',
  failed: 'var(--err)',
  muted: 'var(--text-3)'
}

export function statusLook(status: NodeRunStatus | undefined): StatusLook {
  return STATUS_LOOK[status ?? 'idle']
}
