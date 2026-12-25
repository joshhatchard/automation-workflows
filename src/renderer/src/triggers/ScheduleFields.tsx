import { useMemo } from 'react'
import { checkCron, describeCron, nextRun, parseCron } from '@shared/cron'
import { Field, Select, TextInput } from '@/inspector/ui'
import { formatWhen } from './use-triggers'

export const SCHEDULE_PRESETS: { label: string; cron: string }[] = [
  { label: 'Every hour', cron: '0 * * * *' },
  { label: 'Every day at 9:00 AM', cron: '0 9 * * *' },
  { label: 'Weekdays at 9:00 AM', cron: '0 9 * * 1-5' },
  { label: 'Every Monday at 9:00 AM', cron: '0 9 * * 1' },
  { label: 'First of the month at 9:00 AM', cron: '0 9 1 * *' }
]

export function localTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

function validZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/** The next few times a schedule runs, or an error in plain words. */
export function previewSchedule(
  cron: string,
  timeZone: string | undefined,
  count = 3,
  from = new Date()
): { times: Date[]; error: string | null } {
  const error = checkCron(cron)
  if (error) return { times: [], error }
  if (timeZone && !validZone(timeZone))
    return { times: [], error: `"${timeZone}" isn't a time zone, e.g. Australia/Sydney.` }
  const spec = parseCron(cron)
  const times: Date[] = []
  let t = from
  for (let i = 0; i < count; i++) {
    const n = nextRun(spec, t, timeZone || undefined)
    if (!n) break
    times.push(n)
    t = n
  }
  return { times, error: times.length ? null : 'That date never comes (e.g. 31 February).' }
}

export function ScheduleFields({
  cron,
  timezone,
  onChange
}: {
  cron: string
  timezone?: string
  onChange(next: { cron: string; timezone?: string }): void
}) {
  const preset = SCHEDULE_PRESETS.find((p) => p.cron === cron.trim())?.cron ?? 'custom'
  const { times, error } = useMemo(() => previewSchedule(cron, timezone), [cron, timezone])
  return (
    <div className="space-y-2">
      <Field label="How often" htmlFor="schedule-preset">
        <Select
          id="schedule-preset"
          value={preset}
          onChange={(e) => {
            if (e.target.value !== 'custom') onChange({ cron: e.target.value, timezone })
          }}
        >
          {SCHEDULE_PRESETS.map((p) => (
            <option key={p.cron} value={p.cron}>
              {p.label}
            </option>
          ))}
          <option value="custom">Custom…</option>
        </Select>
      </Field>
      <Field
        label="Schedule (cron)"
        htmlFor="schedule-cron"
        error={error}
        hint={
          <>
            {describeCron(cron)}. Five parts: minute, hour, day, month, day of the week, e.g.{' '}
            <code>30 8 * * 1-5</code>.
          </>
        }
      >
        <TextInput
          id="schedule-cron"
          className="font-mono"
          value={cron}
          invalid={!!error}
          spellCheck={false}
          onChange={(e) => onChange({ cron: e.target.value, timezone })}
        />
      </Field>
      <Field label="Time zone" htmlFor="schedule-tz" hint="Leave empty to use this computer's.">
        <TextInput
          id="schedule-tz"
          value={timezone ?? ''}
          placeholder={localTimeZone()}
          spellCheck={false}
          onChange={(e) => onChange({ cron, timezone: e.target.value.trim() || undefined })}
        />
      </Field>
      {times.length > 0 && (
        <div className="text-[11px] text-fg-2">
          <div className="text-fg-3">Next runs</div>
          <ul className="mt-0.5 space-y-0.5">
            {times.map((t) => (
              <li key={t.toISOString()}>{formatWhen(t)}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
