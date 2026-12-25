import { Card, Section } from '@/settings/ui'
import { TriggerSettingsPanel } from './TriggerSettingsPanel'
import { useTriggers } from './use-triggers'

/** "Schedules and webhooks" on the Settings page. */
export function TriggerSettingsSection() {
  const { status, settings, setSettings } = useTriggers(10_000)
  return (
    <Section title="Schedules and webhooks">
      <Card>
        <TriggerSettingsPanel
          status={status}
          settings={settings}
          onChange={(patch) => void setSettings(patch)}
        />
        {status && !status.schedules.length && !status.webhooks.length && (
          <p className="mt-3 text-[11px] text-fg-3">
            No workflow runs on its own yet. Pick “On a schedule” or “From a link” on a workflow’s
            start step.
          </p>
        )}
      </Card>
    </Section>
  )
}
