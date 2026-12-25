import { Hourglass, LoaderCircle, Play, RotateCcw, StickyNote, UserRound } from 'lucide-react'
import type { ReactNode } from 'react'
import { TERMINAL_RUN_STATUSES, type WorkflowNode } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { neverRunsText } from '../lib/kind'
import { STATUS_LABELS, formatDuration, formatTime, formatUsage } from '../lib/format'
import { Chip, Empty, Notice, Pre, Section } from '../ui'
import { ArtifactList } from './ArtifactList'
import { CopyButton } from './CopyButton'
import { useNodeRun } from './use-node-run'

function NoRun() {
  return (
    <Empty icon={Play} title="No run yet">
      Press Run at the top to see what this step receives and makes.
    </Empty>
  )
}

function NotStarted() {
  return <Empty icon={Hourglass}>This step hasn’t started yet in this run.</Empty>
}

function Block({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  return (
    <Section title={title} action={text ? <CopyButton text={text} /> : undefined}>
      {text !== undefined ? <Pre>{text || ' '}</Pre> : children}
    </Section>
  )
}

const json = (v: unknown) => JSON.stringify(v, null, 2)

/** Exactly what this step was given in the latest run. */
export function InputTab({ node }: { node: WorkflowNode }) {
  const { run, state } = useNodeRun(node.id)
  if (node.kind === 'note') return <Empty icon={StickyNote}>{neverRunsText(node)}</Empty>
  if (!run) return <NoRun />

  if (node.kind === 'trigger') {
    const inputs = run.triggerInputs ?? {}
    return Object.keys(inputs).length ? (
      <Block title="What you entered at the start" text={json(inputs)} />
    ) : (
      <Empty>Nothing was entered when this run started.</Empty>
    )
  }
  if (!state || state.status === 'idle' || state.status === 'pending') return <NotStarted />

  const req = state.humanRequest
  const input = state.resolvedInput
  if (!input && !req)
    return (
      <Empty>
        {state.status === 'skipped'
          ? 'This step was skipped.'
          : 'Nothing was recorded for this step.'}
      </Empty>
    )

  return (
    <div>
      {input?.system !== undefined && <Block title="Instructions sent" text={input.system} />}
      {input?.prompt !== undefined && <Block title="Input sent" text={input.prompt} />}
      {input?.params !== undefined && <Block title="Settings sent" text={json(input.params)} />}
      {req && (
        <>
          <Block title="Asked you" text={req.instructions} />
          <Section title="Form">
            <ul className="space-y-1 text-xs">
              {req.fields.map((f) => (
                <li key={f.key}>
                  <span className="text-fg">{f.label}</span>{' '}
                  <span className="font-mono text-[10px] text-fg-3">{f.key}</span>
                  {f.options && (
                    <span className="block text-[11px] text-fg-3">
                      {f.options.length} {f.options.length === 1 ? 'option' : 'options'}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        </>
      )}
    </div>
  )
}

/** What this step produced: live text while it runs, then text, data and files. */
export function OutputTab({ node }: { node: WorkflowNode }) {
  const { run, state } = useNodeRun(node.id)
  if (node.kind === 'note') return <Empty icon={StickyNote}>{neverRunsText(node)}</Empty>
  if (!run) return <NoRun />
  if (!state) return <NotStarted />
  const out = state.output

  if (!out) {
    if (state.status === 'running')
      return state.streamText ? (
        <Block title="Writing…" text={state.streamText} />
      ) : (
        <Empty icon={LoaderCircle}>Working on it…</Empty>
      )
    if (state.status === 'waiting_input')
      return (
        <Empty icon={UserRound} title="Your turn">
          Fill in the form to carry on.
        </Empty>
      )
    if (state.status === 'failed')
      return (
        <div className="p-3">
          <Notice tone="error">{state.error ?? 'This step failed.'}</Notice>
        </div>
      )
    return <Empty>No result yet.</Empty>
  }
  return (
    <div>
      <Block title="Result" text={out.text} />
      {out.json !== undefined && <Block title="Data" text={json(out.json)} />}
      {out.artifacts.length > 0 && (
        <Section title="Files">
          <ArtifactList artifacts={out.artifacts} runId={run.id} nodeId={node.id} />
        </Section>
      )}
    </div>
  )
}

/** Status, timing, cost, tool calls and log lines for this step. */
export function LogsTab({ node }: { node: WorkflowNode }) {
  const { run, state } = useNodeRun(node.id)
  if (node.kind === 'note') return <Empty icon={StickyNote}>{neverRunsText(node)}</Empty>
  if (!run) return <NoRun />
  if (!state) return <NotStarted />

  const duration = formatDuration(state.startedAt, state.finishedAt)
  const usage = formatUsage(state.usage)
  const canRetry = TERMINAL_RUN_STATUSES.includes(run.status) && node.kind !== 'trigger'

  return (
    <div>
      <Section>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
          <dt className="text-fg-3">Status</dt>
          <dd>{STATUS_LABELS[state.status]}</dd>
          {duration && (
            <>
              <dt className="text-fg-3">Took</dt>
              <dd>{duration}</dd>
            </>
          )}
          {usage && (
            <>
              <dt className="text-fg-3">Usage</dt>
              <dd>{usage}</dd>
            </>
          )}
          {state.attempt > 1 && (
            <>
              <dt className="text-fg-3">Attempt</dt>
              <dd>{state.attempt}</dd>
            </>
          )}
        </dl>
        {state.error && <Notice tone="error">{state.error}</Notice>}
        {canRetry && (
          <Button size="sm" onClick={() => void api.runs.retryNode(run.id, node.id)}>
            <RotateCcw className="size-3" /> Run again from here
          </Button>
        )}
      </Section>

      {state.toolCalls.length > 0 && (
        <Section title="Tool calls" action={<Chip>{state.toolCalls.length}</Chip>}>
          <ul className="space-y-1.5">
            {state.toolCalls.map((c) => (
              <li key={c.callId}>
                <details className="rounded-md border border-border">
                  <summary className="flex cursor-pointer items-center gap-1.5 px-2 py-1 text-xs">
                    <span
                      className={cn(
                        'size-1.5 shrink-0 rounded-full',
                        c.ok === undefined ? 'bg-accent' : c.ok ? 'bg-ok' : 'bg-err'
                      )}
                    />
                    <span className="font-mono">{c.toolId}</span>
                    <span className="ml-auto text-[10px] text-fg-3">
                      {c.ok === undefined ? 'running' : formatDuration(c.startedAt, c.finishedAt)}
                    </span>
                  </summary>
                  <div className="space-y-1 border-t border-border p-2">
                    <Pre>{json(c.input)}</Pre>
                    {c.summary && <p className="text-[11px] text-fg-2 select-text">{c.summary}</p>}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Log">
        {state.logs.length === 0 ? (
          <p className="text-[11px] text-fg-3">No log lines.</p>
        ) : (
          <ol className="space-y-0.5 font-mono text-[11px] select-text">
            {state.logs.map((l, i) => (
              <li key={i} className="flex gap-2">
                <span className="shrink-0 text-fg-3">{formatTime(l.at)}</span>
                <span
                  className={cn(
                    'min-w-0 break-words',
                    l.level === 'error' && 'text-err',
                    l.level === 'warn' && 'text-warn',
                    l.level === 'debug' && 'text-fg-3',
                    l.level === 'info' && 'text-fg-2'
                  )}
                >
                  {l.message}
                </span>
              </li>
            ))}
          </ol>
        )}
      </Section>
    </div>
  )
}
