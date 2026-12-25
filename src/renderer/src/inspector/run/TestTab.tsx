import { FlaskConical, RotateCcw } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { WorkflowNode } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { useRunStore } from '@/store/run-store'
import { useWorkflowStore } from '@/store/workflow-store'
import {
  buildSamples,
  samplesFromRun,
  stepsUsedBy,
  triggerFieldsUsedBy,
  triggerSample,
  triggerValuesFromRun,
  type SampleDraft
} from '../lib/test-inputs'
import { neverRunsText } from '../lib/kind'
import { Checkbox, Empty, Field, Notice, Section, TextArea, TextInput } from '../ui'
import { useNodeRun } from './use-node-run'

/**
 * "Test this step": run just this step with sample results for the steps it
 * reads from. Nothing after it runs. Samples start from the latest run.
 */
export function TestTab({ node, onStarted }: { node: WorkflowNode; onStarted(): void }) {
  const workflow = useWorkflowStore((s) => s.workflow)
  const { run } = useNodeRun(node.id)
  const steps = useMemo(() => (workflow ? stepsUsedBy(workflow, node.id) : []), [workflow, node.id])
  const fields = useMemo(
    () => (workflow ? triggerFieldsUsedBy(workflow, node.id) : []),
    [workflow, node.id]
  )
  const [drafts, setDrafts] = useState<Record<string, SampleDraft>>(() =>
    workflow ? samplesFromRun(workflow, node.id, run) : {}
  )
  const [values, setValues] = useState<Record<string, string>>(() =>
    triggerValuesFromRun(fields, run)
  )
  const [dryRun, setDryRun] = useState(() => useRunStore.getState().dryRun)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (node.kind === 'note') return <Empty>{neverRunsText(node)}</Empty>
  if (node.kind === 'trigger')
    return <Empty>The start step just passes on what you enter. Test the step after it.</Empty>
  if (!workflow) return null

  const draft = (key: string): SampleDraft => drafts[key] ?? { text: '' }
  const setDraft = (key: string, patch: Partial<SampleDraft>) =>
    setDrafts((d) => ({ ...d, [key]: { ...draft(key), ...patch } }))

  const refill = () => {
    setDrafts(samplesFromRun(workflow, node.id, run))
    setValues(triggerValuesFromRun(fields, run))
  }

  const start = async () => {
    const built = buildSamples(drafts)
    if (built.error) {
      const label = steps.find((s) => s.key === built.error!.key)?.label ?? built.error.key
      setError(`The data for “${label}” isn’t valid JSON yet: ${built.error.message}`)
      return
    }
    const trigger = workflow.nodes.find((n) => n.kind === 'trigger')
    const triggerInputs = { ...(run?.triggerInputs ?? {}), ...values }
    const samples = { ...built.samples }
    if (trigger && fields.length) samples[trigger.key] = triggerSample(fields, values)
    setBusy(true)
    setError(null)
    try {
      await useWorkflowStore.getState().save()
      const id = await api.runs.start(workflow.id, {
        testNodeId: node.id,
        sampleOutputs: samples,
        triggerInputs,
        ...(run ? { reuseRunId: run.id } : {}),
        ...(dryRun ? { dryRun: true } : {})
      })
      useRunStore.setState((s) => ({
        activeRunId: id,
        dryRunIds: dryRun ? [...s.dryRunIds, id] : s.dryRunIds
      }))
      await useRunStore.getState().load(id)
      void useRunStore.getState().loadHistory(workflow.id)
      onStarted()
    } catch (e) {
      setError(`Couldn’t start the test: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const isAgent = node.kind === 'agent'
  const nothingToFill = steps.length === 0 && fields.length === 0

  return (
    <div>
      <Section>
        <p className="text-[11px] text-fg-2">
          Run just this step with sample input. Nothing after it runs.
          {run ? ' The samples start from the latest run.' : ''}
        </p>
        {run && !nothingToFill && (
          <Button variant="ghost" size="sm" onClick={refill}>
            <RotateCcw className="size-3" /> Use the latest run again
          </Button>
        )}
      </Section>

      {fields.length > 0 && (
        <Section title="Start inputs">
          {fields.map((f) => (
            <Field key={f.key} label={f.label || f.key} htmlFor={`test-trigger-${f.key}`}>
              {f.type === 'longtext' ? (
                <TextArea
                  id={`test-trigger-${f.key}`}
                  rows={3}
                  placeholder={f.placeholder}
                  value={values[f.key] ?? ''}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                />
              ) : (
                <TextInput
                  id={`test-trigger-${f.key}`}
                  placeholder={f.placeholder}
                  value={values[f.key] ?? ''}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                />
              )}
            </Field>
          ))}
        </Section>
      )}

      {steps.map((s) => (
        <Section key={s.key} title={`From “${s.label}”`}>
          <Field label="Text result" htmlFor={`test-text-${s.key}`}>
            <TextArea
              id={`test-text-${s.key}`}
              rows={3}
              placeholder="What this step would hand on"
              value={draft(s.key).text}
              onChange={(e) => setDraft(s.key, { text: e.target.value })}
            />
          </Field>
          {draft(s.key).json !== undefined && (
            <Field label="Data (JSON)" htmlFor={`test-json-${s.key}`}>
              <TextArea
                id={`test-json-${s.key}`}
                rows={4}
                spellCheck={false}
                className="font-mono text-[11px]"
                placeholder='{ "items": [] }'
                value={draft(s.key).json}
                onChange={(e) => setDraft(s.key, { json: e.target.value })}
              />
            </Field>
          )}
        </Section>
      ))}

      {nothingToFill && (
        <Section>
          <p className="text-[11px] text-fg-3">
            This step doesn’t read anything from earlier steps, so there’s nothing to fill in.
          </p>
        </Section>
      )}

      <Section>
        {isAgent && (
          <Checkbox
            label="Dry run"
            description="Use a stand-in AI: no real call, no cost."
            checked={dryRun}
            onChange={setDryRun}
          />
        )}
        {error && <Notice tone="error">{error}</Notice>}
        <Button variant="primary" disabled={busy} onClick={() => void start()}>
          <FlaskConical className="size-3.5" /> {busy ? 'Starting…' : 'Test this step'}
        </Button>
      </Section>
    </div>
  )
}
