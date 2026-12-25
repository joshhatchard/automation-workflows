import type { TriggerConfig, TriggerNode } from '@shared/types'
import { useWorkflowStore } from '@/store/workflow-store'
import {
  BackgroundToggle,
  cleanPath,
  localTimeZone,
  ScheduleFields,
  TriggerNotices,
  useTriggers,
  WebhookFields
} from '@/triggers'
import { cn } from '@/lib/utils'
import { useNodeEdit } from '../use-node-edit'
import { Section } from '../ui'
import { FieldListEditor } from './FieldListEditor'

const MODES: { type: TriggerConfig['type']; label: string; hint: string }[] = [
  { type: 'manual', label: 'When you press Run', hint: 'You start it yourself.' },
  { type: 'schedule', label: 'On a schedule', hint: 'Runs by itself while Flowboard is open.' },
  { type: 'webhook', label: 'From a link (webhook)', hint: 'Another app calls an address.' }
]

export function TriggerSetup({ node }: { node: TriggerNode }) {
  const { replaceConfig } = useNodeEdit(node.id)
  const workflow = useWorkflowStore((s) => s.workflow)
  const c = node.config
  const auto = c.type !== 'manual'
  const { status, settings, setSettings } = useTriggers(auto ? 4000 : 60_000)

  const pick = (type: TriggerConfig['type']): void => {
    if (type === c.type) return
    if (type === 'manual') replaceConfig({ type: 'manual', inputs: [] })
    if (type === 'schedule')
      replaceConfig({ type: 'schedule', cron: '0 9 * * 1-5', timezone: localTimeZone() })
    if (type === 'webhook')
      replaceConfig({ type: 'webhook', path: cleanPath(workflow?.name ?? '') || 'start' })
  }

  return (
    <>
      <Section title="How it starts">
        <div role="radiogroup" aria-label="How it starts" className="space-y-1">
          {MODES.map((m) => (
            <button
              key={m.type}
              type="button"
              role="radio"
              aria-checked={c.type === m.type}
              onClick={() => pick(m.type)}
              className={cn(
                'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs',
                c.type === m.type ? 'bg-accent/15 text-fg' : 'text-fg-2 hover:bg-panel-2'
              )}
            >
              <span
                className={cn(
                  'size-2 shrink-0 rounded-full',
                  c.type === m.type ? 'bg-accent' : 'bg-fg-3'
                )}
              />
              <span className="min-w-0">
                <span className="block">{m.label}</span>
                <span className="block text-[11px] text-fg-3">{m.hint}</span>
              </span>
            </button>
          ))}
        </div>
      </Section>

      {c.type === 'manual' && (
        <Section title="Ask when starting">
          <FieldListEditor
            nodeId={node.id}
            fields={c.inputs ?? []}
            allowOptionsFrom={false}
            onChange={(inputs) => replaceConfig({ ...c, inputs })}
            emptyText="Nothing is asked when you press Run."
          />
          <p className="text-[11px] text-fg-3">Later steps use these as {'{{trigger.<key>}}'}.</p>
        </Section>
      )}

      {c.type === 'schedule' && (
        <Section title="Schedule">
          <ScheduleFields
            cron={c.cron}
            timezone={c.timezone}
            onChange={(next) => replaceConfig({ type: 'schedule', ...next })}
          />
          <TriggerNotices status={status} workflowId={workflow?.id} />
        </Section>
      )}

      {c.type === 'webhook' && (
        <Section title="Webhook">
          <WebhookFields
            path={c.path}
            secret={c.secret}
            workflowId={workflow?.id}
            status={status}
            settings={settings}
            onChange={(next) => replaceConfig({ type: 'webhook', ...next })}
          />
          <TriggerNotices status={status} workflowId={workflow?.id} />
        </Section>
      )}

      {auto && (
        <Section title="While the window is closed">
          <BackgroundToggle settings={settings} onChange={(p) => void setSettings(p)} />
        </Section>
      )}
    </>
  )
}
