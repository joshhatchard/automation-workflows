import type { TriggerNode } from '@shared/types'
import { Button } from '@/components/ui/button'
import { useNodeEdit } from '../use-node-edit'
import { Chip, Notice, Section } from '../ui'
import { FieldListEditor } from './FieldListEditor'

export function TriggerSetup({ node }: { node: TriggerNode }) {
  const { replaceConfig } = useNodeEdit(node.id)
  const c = node.config
  return (
    <>
      <Section title="How it starts">
        <div className="space-y-1">
          <div className="flex items-center gap-2 rounded-md bg-panel-2 px-2 py-1.5 text-xs">
            <span className="size-2 rounded-full bg-ok" /> When you press Run
            {c.type === 'manual' && <Chip className="ml-auto bg-accent/20 text-accent">On</Chip>}
          </div>
          {(['schedule', 'webhook'] as const).map((t) => (
            <div
              key={t}
              className="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs text-fg-3"
            >
              <span className="size-2 rounded-full bg-fg-3" />
              {t === 'schedule' ? 'On a schedule' : 'From a link (webhook)'}
              <Chip className="ml-auto">Coming soon</Chip>
            </div>
          ))}
        </div>
        {c.type !== 'manual' && (
          <Notice tone="warning">
            This step is set to start{' '}
            {c.type === 'schedule' ? `on a schedule (${c.cron})` : `from a link (${c.path})`}, which
            isn’t ready yet.{' '}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => replaceConfig({ type: 'manual', inputs: [] })}
            >
              Run it by hand instead
            </Button>
          </Notice>
        )}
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
    </>
  )
}
