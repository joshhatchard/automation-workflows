import { ArrowUp, BookOpen, Check, Crosshair, Loader2, Sparkles, Wrench, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ProviderId } from '@shared/types'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useWorkflowStore } from '@/store/workflow-store'
import { useBuilderStore, useFailedSteps, type Proposal } from './builder-store'
import type { ChangeKind } from './diff'
import { STARTERS } from './focus'
import { PreviewFlow } from './PreviewFlow'

/** "Build with AI": describe a workflow or a change, preview it, then apply or discard. */
export function BuilderPanel() {
  const workflow = useWorkflowStore((s) => s.workflow)
  const selected = useWorkflowStore((s) => s.selectedNodeIds)
  const { messages, busy, proposal, provider, providers, model, workflowId, dismissedFocusId } =
    useBuilderStore()
  const { send, apply, discard, setProvider, setModel, loadProviders, reset, dismissFocus } =
    useBuilderStore()
  const { explain, fixStep } = useBuilderStore()
  const failed = useFailedSteps()
  const [draft, setDraft] = useState('')
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void loadProviders()
  }, [loadProviders])

  // The chat belongs to one workflow; start fresh when another one opens.
  useEffect(() => {
    if (workflow && workflowId && workflow.id !== workflowId) reset(workflow.id)
  }, [workflow, workflowId, reset])

  useEffect(() => {
    listRef.current?.scrollTo?.({ top: listRef.current.scrollHeight })
  }, [messages, proposal, busy])

  const isNew = !workflow || workflow.nodes.filter((n) => n.kind !== 'note').length <= 1
  // One selected step (not a note) points the chat at that step until the chip is closed.
  const focusNode =
    selected.length === 1 && selected[0] !== dismissedFocusId
      ? workflow?.nodes.find((n) => n.id === selected[0] && n.kind !== 'note')
      : undefined
  const starters = focusNode ? STARTERS.step : isNew ? STARTERS.new : STARTERS.edit
  const submit = () => {
    const text = draft.trim()
    if (!text || busy) return
    setDraft('')
    void send(text, focusNode?.id ?? null)
  }
  const options = providers.length
    ? providers
    : [{ id: provider, label: provider, available: true, reason: undefined }]

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <Sparkles size={14} className="text-ai" />
        <span className="whitespace-nowrap font-semibold">Build with AI</span>
        <div className="flex-1" />
        {!isNew && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void explain()}
            disabled={busy}
            title="Explain this workflow in plain words"
          >
            <BookOpen size={12} /> Explain
          </Button>
        )}
        <select
          aria-label="AI to use"
          className="min-w-0 max-w-32 rounded bg-panel-2 px-1.5 py-1 text-[11px] outline-none"
          value={provider}
          onChange={(e) => setProvider(e.target.value as ProviderId)}
          disabled={busy}
        >
          {options.map((p) => (
            <option key={p.id} value={p.id} disabled={!p.available} title={p.reason}>
              {p.label}
              {p.available ? '' : ' (not set up)'}
            </option>
          ))}
        </select>
      </div>
      {provider !== 'mock' && (
        <div className="border-b border-border px-3 py-1.5">
          <input
            aria-label="Model"
            className="w-full rounded bg-transparent px-1 py-0.5 text-[11px] text-fg-2 outline-none placeholder:text-fg-3 hover:bg-panel-2 focus:bg-panel-2"
            placeholder="Model (optional, e.g. sonnet)"
            value={model}
            onChange={(e) => setModel(e.target.value)}
          />
        </div>
      )}

      {failed.length > 0 && (
        <div className="space-y-1 border-b border-border px-3 py-2" data-testid="builder-failed">
          {failed.slice(0, 3).map((f) => (
            <div key={f.id} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-[11px]" title={f.error}>
                <span className="text-err">●</span> “{f.label}” failed in the last run
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => void fixStep(f.id)}
              >
                <Wrench size={11} /> Fix with AI
              </Button>
            </div>
          ))}
        </div>
      )}

      <div ref={listRef} className="flex-1 space-y-2 overflow-y-auto p-3">
        {messages.length === 0 && !busy && (
          <div className="space-y-2">
            <p className="text-fg-2">
              {focusNode
                ? `Describe a change to “${focusNode.label}”. You’ll see it before anything changes.`
                : isNew
                  ? 'Describe the workflow you want and I’ll lay out the steps. You can change anything after.'
                  : 'Describe a change to this workflow. You’ll see it before anything changes.'}
            </p>
            {starters.map((ex) => (
              <button
                key={ex}
                className="block w-full rounded-md border border-border px-2 py-1.5 text-left text-fg-2 hover:bg-panel-2 hover:text-fg"
                onClick={() => setDraft(ex)}
              >
                {ex}
              </button>
            ))}
          </div>
        )}
        {messages.map((m) => (
          <div
            key={m.id}
            className={cn(
              'select-text whitespace-pre-wrap rounded-md px-2.5 py-1.5',
              m.role === 'user' && 'ml-6 bg-panel-2',
              m.role === 'ai' && 'mr-6 border border-ai/40',
              m.role === 'system' && 'px-0 text-[11px] text-fg-3'
            )}
          >
            {m.about && <div className="mb-0.5 text-[10px] text-fg-3">About {m.about}</div>}
            {m.text}
          </div>
        ))}
        {busy && (
          <div className="flex items-center gap-1.5 text-fg-3">
            <Loader2 size={12} className="animate-spin" /> Working on it…
          </div>
        )}
        {proposal && !busy && (
          <ProposalCard proposal={proposal} onApply={() => void apply()} onDiscard={discard} />
        )}
      </div>

      <div className="border-t border-border p-2">
        {focusNode && (
          <div className="mb-1.5 space-y-1.5" data-testid="builder-focus">
            <div className="flex items-center gap-1.5 rounded-md bg-ai/10 px-2 py-1 text-[11px]">
              <Crosshair size={12} className="shrink-0 text-ai" />
              <span className="min-w-0 flex-1 truncate">
                Changing <span className="font-medium">{focusNode.label}</span> only
              </span>
              <button
                aria-label="Change the whole workflow instead"
                title="Change the whole workflow instead"
                className="rounded p-0.5 text-fg-3 hover:bg-panel-2 hover:text-fg"
                onClick={() => dismissFocus(focusNode.id)}
              >
                <X size={12} />
              </button>
            </div>
            {messages.length > 0 && !draft && !busy && (
              <div className="flex flex-wrap gap-1">
                {STARTERS.step.map((ex) => (
                  <button
                    key={ex}
                    className="rounded-full border border-border px-2 py-0.5 text-[11px] text-fg-2 hover:bg-panel-2 hover:text-fg"
                    onClick={() => setDraft(ex)}
                  >
                    {ex}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="flex items-end gap-1.5 rounded-md bg-panel-2 p-1.5">
          <textarea
            aria-label="Message"
            rows={2}
            className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-1 text-xs outline-none placeholder:text-fg-3"
            placeholder={
              proposal
                ? 'Ask for more changes…'
                : focusNode
                  ? `Describe a change to ${focusNode.label}…`
                  : isNew
                    ? 'Describe your workflow…'
                    : 'Describe a change…'
            }
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                submit()
              }
            }}
          />
          <Button
            size="icon"
            variant="ai"
            aria-label="Send"
            disabled={busy || !draft.trim()}
            onClick={submit}
            className="h-7 w-7"
          >
            <ArrowUp size={14} />
          </Button>
        </div>
      </div>
    </div>
  )
}

const BADGE: Record<ChangeKind, { label: string; className: string }> = {
  added: { label: 'New', className: 'bg-ok/15 text-ok' },
  changed: { label: 'Changed', className: 'bg-warn/15 text-warn' },
  removed: { label: 'Removed', className: 'bg-err/15 text-err' }
}

function ProposalCard({
  proposal,
  onApply,
  onDiscard
}: {
  proposal: Proposal
  onApply(): void | Promise<void>
  onDiscard(): void
}) {
  const { diff } = proposal
  const edgeCount = diff.addedEdges.length + diff.removedEdges.length
  return (
    <div className="space-y-2 rounded-md border border-ai/50 p-2" data-testid="builder-proposal">
      <PreviewFlow proposal={proposal} />
      <ul className="space-y-1">
        {diff.meta?.name && (
          <li className="flex items-center gap-1.5">
            <span
              className={cn(
                'rounded px-1.5 py-0.5 text-[10px] font-medium',
                BADGE.changed.className
              )}
            >
              Name
            </span>
            <span className="truncate">{diff.meta.name}</span>
          </li>
        )}
        {diff.items.map((it) => (
          <li key={`${it.kind}:${it.nodeId}`} className="flex items-start gap-1.5">
            <span
              className={cn(
                'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium',
                BADGE[it.kind].className
              )}
            >
              {BADGE[it.kind].label}
            </span>
            <span className="min-w-0">
              <span className={cn(it.kind === 'removed' && 'text-fg-3 line-through')}>
                {it.label}
              </span>
              {it.fields?.length ? (
                <span className="text-fg-3"> · {it.fields.join(', ')}</span>
              ) : null}
            </span>
          </li>
        ))}
        {(proposal.newSkills ?? []).map((k) => (
          <li key={`skill:${k.id}`} className="flex items-start gap-1.5">
            <span
              className={cn(
                'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium',
                BADGE.added.className
              )}
            >
              New skill
            </span>
            <span className="min-w-0">
              {k.name}
              {k.description ? <span className="text-fg-3"> · {k.description}</span> : null}
            </span>
          </li>
        ))}
        {(proposal.newTools ?? []).map((t) => (
          <li key={`tool:${t.id}`} className="space-y-0.5" data-testid="builder-new-tool">
            <div className="flex items-start gap-1.5">
              <span
                className={cn(
                  'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium',
                  BADGE.added.className
                )}
              >
                New tool
              </span>
              <span className="min-w-0">
                {t.name}
                {t.description ? <span className="text-fg-3"> · {t.description}</span> : null}
              </span>
            </div>
            {t.kind === 'command' ? (
              <div className="rounded bg-warn/10 px-1.5 py-1 text-[10px] text-warn">
                Runs on your computer:{' '}
                <code className="select-text break-all font-mono">
                  {[t.command, ...t.args].join(' ')}
                </code>
              </div>
            ) : (
              <div className="truncate text-[10px] text-fg-3" title={t.url}>
                Calls {t.method} <code className="select-text font-mono">{t.url}</code>
              </div>
            )}
          </li>
        ))}
        {diff.items.length === 0 && edgeCount > 0 && (
          <li className="text-fg-2">
            {edgeCount === 1 ? 'One connection changed.' : `${edgeCount} connections changed.`}
          </li>
        )}
      </ul>
      <div className="flex gap-1.5">
        <Button variant="ai" className="flex-1" onClick={onApply}>
          <Check size={13} />{' '}
          {proposal.newSkills?.length || proposal.newTools?.length ? 'Save and apply' : 'Apply'}
        </Button>
        <Button variant="ghost" onClick={onDiscard}>
          <X size={13} /> Discard
        </Button>
      </div>
    </div>
  )
}
