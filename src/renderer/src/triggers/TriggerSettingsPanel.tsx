import type { TriggerSettings, TriggerStatus, WorkflowId } from '@shared/types'
import { Checkbox, Notice } from '@/inspector/ui'
import { formatWhen } from './use-triggers'

/** The "keep running in the background" switch, with what it means right now. */
export function BackgroundToggle({
  settings,
  onChange
}: {
  settings: TriggerSettings | null
  onChange(patch: Partial<TriggerSettings>): void
}) {
  const mac =
    typeof window !== 'undefined' && (window as { platform?: string }).platform === 'darwin'
  return (
    <Checkbox
      label="Keep running in the background"
      description={`When you close the window, Flowboard stays in the ${mac ? 'menu bar' : 'tray'} so schedules and webhooks keep working.`}
      checked={settings?.keepRunningInBackground ?? true}
      disabled={!settings}
      onChange={(keepRunningInBackground) => onChange({ keepRunningInBackground })}
    />
  )
}

/** Problems and server state for one workflow (or all), in plain words. */
export function TriggerNotices({
  status,
  workflowId
}: {
  status: TriggerStatus | null
  workflowId?: WorkflowId
}) {
  if (!status) return null
  if (!status.enabled)
    return <Notice tone="warning">Schedules and webhooks are turned off in settings.</Notice>
  const problems = status.problems.filter((p) => !workflowId || p.workflowId === workflowId)
  const usesWebhook = status.webhooks.some((w) => !workflowId || w.workflowId === workflowId)
  return (
    <>
      {problems.map((p) => (
        <Notice key={p.workflowId} tone="error">
          {workflowId ? p.message : `${p.name}: ${p.message}`}
        </Notice>
      ))}
      {usesWebhook && status.server.error && <Notice tone="error">{status.server.error}</Notice>}
    </>
  )
}

/**
 * Everything about schedules and webhooks in one place, for a settings page:
 * on/off, background mode, who can call webhooks, and what's coming up.
 */
export function TriggerSettingsPanel({
  status,
  settings,
  onChange
}: {
  status: TriggerStatus | null
  settings: TriggerSettings | null
  onChange(patch: Partial<TriggerSettings>): void
}) {
  return (
    <div className="space-y-3 text-xs">
      <Checkbox
        label="Run schedules and webhooks"
        description="Turn off to stop every workflow from starting on its own."
        checked={settings?.enabled ?? true}
        disabled={!settings}
        onChange={(enabled) => onChange({ enabled })}
      />
      <BackgroundToggle settings={settings} onChange={onChange} />
      <Checkbox
        label="Let other devices on my network call webhooks"
        description="Off: only this computer can. Use a secret on each webhook if you turn this on."
        checked={settings?.webhookHost === '0.0.0.0'}
        disabled={!settings}
        onChange={(open) => onChange({ webhookHost: open ? '0.0.0.0' : '127.0.0.1' })}
      />
      <TriggerNotices status={status} />
      {status && status.schedules.length > 0 && (
        <div>
          <div className="text-[11px] font-semibold text-fg">Coming up</div>
          <ul className="mt-1 space-y-0.5 text-[11px] text-fg-2">
            {status.schedules.map((s) => (
              <li key={s.workflowId}>
                {s.name}: {formatWhen(new Date(s.next))}
              </li>
            ))}
          </ul>
        </div>
      )}
      {status && status.webhooks.length > 0 && (
        <div>
          <div className="text-[11px] font-semibold text-fg">Webhooks</div>
          <ul className="mt-1 space-y-0.5 text-[11px] text-fg-2">
            {status.webhooks.map((w) => (
              <li key={w.workflowId} className="truncate">
                {w.name}: <span className="font-mono select-text">{w.url ?? 'not listening'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
