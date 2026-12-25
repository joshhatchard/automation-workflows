import { Bot, Clock, History, Pencil, Play, Plus, RotateCcw, Save, Sparkles, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { VersionReason, WorkflowVersion, WorkflowVersionSummary } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { toast } from '@/store/toast-store'
import { useWorkflowStore } from '@/store/workflow-store'
import { REASON_LABEL, describeChanges, groupByDay, restorePreview, timeLabel } from './model'

const REASON_ICON: Record<VersionReason, typeof Clock> = {
  created: Plus,
  edit: Pencil,
  ai: Bot,
  run: Play,
  restore: RotateCcw,
  manual: Save
}

export interface VersionHistoryPanelProps {
  onClose?(): void
}

/**
 * The open workflow's history: every saved version, newest first. Pick one to
 * see what restoring it would change, then restore it. Restoring saves a new
 * version, so it can be undone the same way.
 */
export function VersionHistoryPanel({ onClose }: VersionHistoryPanelProps) {
  const workflow = useWorkflowStore((s) => s.workflow)
  const workflowId = workflow?.id
  const [versions, setVersions] = useState<WorkflowVersionSummary[] | null>(null)
  const [selected, setSelected] = useState<WorkflowVersion | null>(null)
  const [label, setLabel] = useState('')
  const [naming, setNaming] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    if (!workflowId) return
    try {
      setVersions(await api.versions.list(workflowId))
    } catch (e) {
      toast((e as Error).message, 'error')
      setVersions([])
    }
  }, [workflowId])

  // Reload when the workflow is saved (its updatedAt moves) or a different one opens.
  useEffect(() => {
    void reload()
  }, [reload, workflow?.updatedAt])

  useEffect(() => {
    setSelected(null)
    setConfirming(false)
  }, [workflowId])

  if (!workflow) return <div className="p-4 text-fg-3">Open a workflow to see its history.</div>

  const pick = async (v: WorkflowVersionSummary) => {
    setConfirming(false)
    if (selected?.id === v.id) return setSelected(null)
    const full = await api.versions.get(workflow.id, v.id).catch(() => null)
    if (!full) toast('That version is no longer kept.', 'error')
    setSelected(full)
  }

  const saveNamed = async () => {
    setBusy(true)
    try {
      await useWorkflowStore.getState().save()
      await api.versions.save(workflow.id, label)
      setLabel('')
      setNaming(false)
      await reload()
      toast('Version saved')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const restore = async () => {
    if (!selected) return
    setBusy(true)
    try {
      const store = useWorkflowStore.getState()
      await store.save()
      await api.versions.restore(workflow.id, selected.id)
      await store.open(workflow.id)
      setSelected(null)
      setConfirming(false)
      await reload()
      toast('Version restored. Your previous version is still in the history.')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const preview = selected ? restorePreview(workflow, selected.workflow) : null
  const isCurrent = !!selected && versions?.[0]?.id === selected.id

  return (
    <div className="flex h-full flex-col" aria-label="Version history">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
        <History size={14} className="text-fg-3" />
        <span className="flex-1 font-semibold">History</span>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setNaming((v) => !v)}
          title="Save the workflow as it is now, with a name"
        >
          <Save size={12} /> Save version
        </Button>
        {onClose && (
          <Button size="icon" variant="ghost" aria-label="Close history" onClick={onClose}>
            <X size={14} />
          </Button>
        )}
      </div>

      {naming && (
        <form
          className="flex gap-1.5 border-b border-border p-3"
          onSubmit={(e) => {
            e.preventDefault()
            void saveNamed()
          }}
        >
          <input
            autoFocus
            aria-label="Version name"
            placeholder="Name, e.g. Before new hooks"
            className="h-7 min-w-0 flex-1 rounded-md bg-panel-2 px-2 outline-none placeholder:text-fg-3"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
          <Button type="submit" size="md" variant="primary" disabled={busy}>
            Save
          </Button>
        </form>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {versions === null ? (
          <div className="p-3 text-fg-3">Loading…</div>
        ) : versions.length === 0 ? (
          <div className="p-3 text-fg-3">
            No versions yet. One is saved as you edit, and each time you run.
          </div>
        ) : (
          groupByDay(versions).map((g) => (
            <div key={g.day}>
              <div className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-fg-3">
                {g.day}
              </div>
              {g.items.map((v) => {
                const Icon = REASON_ICON[v.reason] ?? Clock
                const open = selected?.id === v.id
                const changes = describeChanges(v.changes)
                const current = versions[0]?.id === v.id
                return (
                  <div key={v.id}>
                    <button
                      data-testid="version-row"
                      aria-expanded={open}
                      onClick={() => void pick(v)}
                      className={cn(
                        'flex w-full items-start gap-2 px-3 py-1.5 text-left hover:bg-panel-2',
                        open && 'bg-panel-2'
                      )}
                    >
                      <Icon
                        size={13}
                        className={cn(
                          'mt-0.5 shrink-0',
                          v.reason === 'ai' ? 'text-ai' : 'text-fg-3'
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate font-medium">
                            {v.label ?? REASON_LABEL[v.reason]}
                          </span>
                          {current && (
                            <span className="rounded bg-accent/15 px-1 text-[10px] text-accent">
                              Now
                            </span>
                          )}
                        </span>
                        <span className="block truncate text-[11px] text-fg-3">
                          {[
                            timeLabel(v.createdAt),
                            v.label ? REASON_LABEL[v.reason] : '',
                            changes,
                            v.runIds?.length
                              ? `${v.runIds.length} ${v.runIds.length === 1 ? 'run' : 'runs'}`
                              : ''
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                    </button>
                    {open && preview && (
                      <div className="mx-3 mb-2 rounded-md border border-border bg-panel p-2.5">
                        {isCurrent ? (
                          <div className="text-fg-3">This is how the workflow is now.</div>
                        ) : (
                          <>
                            <PreviewLine
                              icon={<Sparkles size={11} />}
                              label="Comes back"
                              names={preview.comesBack}
                            />
                            <PreviewLine icon={<X size={11} />} label="Goes" names={preview.goes} />
                            <PreviewLine
                              icon={<Pencil size={11} />}
                              label="Changes"
                              names={preview.changes}
                            />
                            {!preview.comesBack.length &&
                              !preview.goes.length &&
                              !preview.changes.length && (
                                <div className="text-fg-3">
                                  Same steps as now; the name, notes or links differ.
                                </div>
                              )}
                            <div className="mt-2">
                              {confirming ? (
                                <Button
                                  size="sm"
                                  variant="primary"
                                  disabled={busy}
                                  onClick={() => void restore()}
                                >
                                  <RotateCcw size={11} /> Yes, restore it
                                </Button>
                              ) : (
                                <Button size="sm" onClick={() => setConfirming(true)}>
                                  <RotateCcw size={11} /> Restore this version
                                </Button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          ))
        )}
      </div>
    </div>
  )
}

function PreviewLine({
  icon,
  label,
  names
}: {
  icon: React.ReactNode
  label: string
  names: string[]
}) {
  if (!names.length) return null
  return (
    <div className="mb-1 flex gap-1.5 text-[11px]">
      <span className="mt-0.5 text-fg-3">{icon}</span>
      <span>
        <span className="text-fg-3">{label}: </span>
        {names.join(', ')}
      </span>
    </div>
  )
}
