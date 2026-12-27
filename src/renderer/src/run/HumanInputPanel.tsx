import { ExternalLink, Hand, LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import type { HumanInputRequest, NodeOutput, WorkflowNode } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { useRunStore } from '@/store/run-store'
import { FieldList } from './fields'
import { initialValues, normalizeValues, validateValues, type FieldValues } from './human-values'
import { Modal } from './Modal'

// A closed modal is still a waiting run. Keep its draft for this renderer session.
const drafts = new Map<string, FieldValues>()

function UpstreamOutput({ label, output }: { label: string; output: NodeOutput }) {
  const text = output.text.trim()
  return (
    <section className="space-y-1.5">
      <h4 className="text-[11px] font-medium text-fg-2">{label}</h4>
      {text ? (
        <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md bg-panel-2 p-2 font-sans text-[11px] leading-relaxed text-fg select-text">
          {text}
        </pre>
      ) : (
        !output.artifacts.length && <p className="text-[11px] text-fg-3">No text from this step.</p>
      )}
      {output.artifacts.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {output.artifacts.map((a) => (
            <button
              key={a.id}
              type="button"
              title="Open"
              onClick={() => void api.artifacts.open(a.id)}
              className="inline-flex items-center gap-1 rounded bg-panel-2 px-1.5 py-0.5 text-[10px] text-fg-2 hover:text-fg"
            >
              {a.name}
              <ExternalLink size={9} />
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

/** The form itself, keyed by step so it resets when another step opens. */
function HumanInputForm({
  request,
  runId,
  node,
  showUpstream,
  upstreamLabels,
  onClose
}: {
  request: HumanInputRequest
  runId: string
  node?: WorkflowNode
  showUpstream: boolean
  upstreamLabels: Record<string, string>
  onClose(): void
}) {
  const submit = useRunStore((s) => s.submitHumanInput)
  const draftKey = `${runId}:${request.nodeId}`
  const [values, setValues] = useState<FieldValues>(
    () => drafts.get(draftKey) ?? initialValues(request.fields)
  )
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const upstream = Object.entries(request.upstream ?? {})
  const sideBySide = showUpstream && upstream.length > 0

  const onSubmit = async (): Promise<void> => {
    const problems = validateValues(request.fields, values)
    setErrors(problems)
    if (Object.keys(problems).length) {
      // A review list is long, so its problem would be far below what is on screen.
      const review = request.fields.find((f) => f.type === 'review' && problems[f.key])
      setFailure(review ? problems[review.key]! : null)
      return
    }
    setBusy(true)
    setFailure(null)
    try {
      await submit(normalizeValues(request.fields, values))
      drafts.delete(draftKey)
    } catch (e) {
      setFailure(`That didn't go through: ${(e as Error).message}`)
      setBusy(false)
    }
  }

  return (
    <Modal
      title={
        <span className="inline-flex items-center gap-1.5">
          <Hand size={13} className="text-warn" /> Your turn: {node?.label ?? 'a step needs you'}
        </span>
      }
      subtitle="The run carries on once you continue."
      onClose={onClose}
      className={
        sideBySide
          ? 'max-w-4xl'
          : request.fields.some((f) => f.type === 'review')
            ? 'max-w-3xl'
            : 'max-w-xl'
      }
      footer={
        <>
          {failure && <span className="mr-auto text-[11px] text-err">{failure}</span>}
          <Button variant="ghost" onClick={onClose}>
            Later
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void onSubmit()}>
            {busy && <LoaderCircle size={12} className="animate-spin" />}
            Continue
          </Button>
        </>
      }
    >
      <form
        className={sideBySide ? 'grid min-h-0 md:grid-cols-[1fr_minmax(0,0.9fr)]' : ''}
        onSubmit={(e) => {
          e.preventDefault()
          void onSubmit()
        }}
      >
        <div className="space-y-4 p-4">
          {request.instructions.trim() && (
            <p className="whitespace-pre-wrap text-xs leading-relaxed text-fg select-text">
              {request.instructions.trim()}
            </p>
          )}
          {request.fields.length ? (
            <FieldList
              fields={request.fields}
              values={values}
              errors={errors}
              onChange={(k, v) => {
                setValues((s) => {
                  const next = { ...s, [k]: v }
                  drafts.set(draftKey, next)
                  return next
                })
                setFailure(null)
                if (errors[k]) setErrors(({ [k]: _drop, ...rest }) => rest)
              }}
            />
          ) : (
            <p className="text-[11px] text-fg-3">Nothing to fill in. Continue when you're ready.</p>
          )}
          <button type="submit" hidden />
        </div>
        {sideBySide && (
          <aside className="space-y-3 border-t border-border bg-bg/40 p-4 md:border-t-0 md:border-l">
            <h3 className="text-[11px] font-semibold tracking-wide text-fg-3 uppercase">
              From earlier steps
            </h3>
            {upstream.map(([key, output]) => (
              <UpstreamOutput key={key} label={upstreamLabels[key] ?? key} output={output} />
            ))}
          </aside>
        )}
      </form>
    </Modal>
  )
}

/** The "Your turn" panel for the step `useRunStore.humanInput` points at. */
export function HumanInputPanel() {
  const target = useRunStore((s) => s.humanInput)
  const run = useRunStore((s) => (target ? s.runs[target.runId] : undefined))
  const close = useRunStore((s) => s.closeHumanInput)
  const state = target ? run?.nodes[target.nodeId] : undefined
  if (!target || !run || state?.status !== 'waiting_input' || !state.humanRequest) return null
  const node = run.workflow.nodes.find((n) => n.id === target.nodeId)
  const showUpstream = node?.kind === 'human' ? node.config.showUpstream !== false : true
  const upstreamLabels = Object.fromEntries(run.workflow.nodes.map((n) => [n.key, n.label]))
  return (
    <HumanInputForm
      key={`${target.runId}:${target.nodeId}`}
      request={state.humanRequest}
      runId={target.runId}
      node={node}
      showUpstream={showUpstream}
      upstreamLabels={upstreamLabels}
      onClose={close}
    />
  )
}
