import {
  ArrowUpRight,
  ExternalLink,
  FolderOpen,
  Pin,
  PinOff,
  Search,
  Trash2,
  X
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { Artifact, RunSummary } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useRunStore } from '@/store/run-store'
import { useUiStore } from '@/store/ui-store'
import { useWorkflowStore } from '@/store/workflow-store'
import { ArtifactPreview, KIND_ICON } from './ArtifactPreview'
import {
  KIND_GROUPS,
  countByGroup,
  filterArtifacts,
  formatBytes,
  formatWhen,
  sectionize,
  stepLabel,
  type KindGroup,
  type LibraryFilter
} from './model'
import { loadRun, loadWorkflow, useLibraryArtifacts, useLoader } from './useLibrary'

/** Open the canvas on the run and step that made an artifact. */
export async function goToStep(a: Artifact): Promise<void> {
  useUiStore.getState().setView('canvas')
  await useWorkflowStore.getState().open(a.workflowId)
  const runs = useRunStore.getState()
  await runs.load(a.runId)
  runs.setActive(a.runId)
  if (a.nodeId) useWorkflowStore.getState().select([a.nodeId])
  useUiStore.getState().setRightPanel('inspector')
}

/** Every output from every run, by kind, workflow and run. */
export function LibraryView() {
  const { artifacts, loading, error, setPinned, remove } = useLibraryArtifacts()
  const summaries = useWorkflowStore((s) => s.summaries)
  const refreshList = useWorkflowStore((s) => s.refreshList)
  const [filter, setFilter] = useState<LibraryFilter>({ group: 'all' })
  const [runs, setRuns] = useState<RunSummary[]>([])
  const [openId, setOpenId] = useState<string | null>(null)
  const focus = useUiStore((s) => s.libraryFocus)

  // Another screen sent us here for one workflow or run: show just that, once.
  useEffect(() => {
    if (!focus) return
    setFilter({ group: 'all', workflowId: focus.workflowId, runId: focus.runId })
    setOpenId(null)
    useUiStore.getState().clearLibraryFocus()
  }, [focus])

  useEffect(() => {
    void refreshList()
  }, [refreshList])

  useEffect(() => {
    if (!filter.workflowId) return setRuns([])
    let live = true
    api.runs.list(filter.workflowId).then(
      (r) => live && setRuns(r),
      () => live && setRuns([])
    )
    return () => {
      live = false
    }
  }, [filter.workflowId])

  // Current workflows give step labels on cards; the detail panel uses the run's frozen copy.
  const workflowIds = useMemo(() => artifacts.map((a) => a.workflowId), [artifacts])
  const workflows = useLoader(loadWorkflow, workflowIds)
  const names = useMemo(() => {
    const m: Record<string, string> = {}
    for (const s of summaries) m[s.id] = s.name
    for (const [id, wf] of Object.entries(workflows)) if (wf) m[id] ??= wf.name
    return m
  }, [summaries, workflows])

  // Filters other than kind, so the tab counts match what you'd see.
  const scoped = useMemo(
    () => filterArtifacts(artifacts, { ...filter, group: 'all' }),
    [artifacts, filter]
  )
  const counts = useMemo(() => countByGroup(scoped), [scoped])
  const visible = useMemo(() => filterArtifacts(artifacts, filter), [artifacts, filter])
  const sections = filter.group === 'all' ? sectionize(visible) : null
  const opened = openId ? (artifacts.find((a) => a.id === openId) ?? null) : null

  const cardProps = {
    names,
    workflows,
    onOpen: (a: Artifact) => setOpenId(a.id),
    onPin: (a: Artifact) => void setPinned(a.id, !a.pinned)
  }

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="drag-region h-10 shrink-0" />
        <header className="space-y-3 border-b border-border px-6 pb-3">
          <div className="flex items-center gap-3">
            <h1 className="text-base font-semibold">Library</h1>
            <span className="text-fg-3">
              {artifacts.length} {artifacts.length === 1 ? 'output' : 'outputs'}
            </span>
            <div className="no-drag ml-auto flex h-7 w-64 items-center gap-1.5 rounded-md bg-panel-2 px-2">
              <Search size={13} className="text-fg-3" />
              <input
                aria-label="Search outputs"
                placeholder="Search outputs"
                className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-fg-3"
                value={filter.search ?? ''}
                onChange={(e) => setFilter((f) => ({ ...f, search: e.target.value }))}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <div role="tablist" aria-label="Kind" className="flex flex-wrap gap-1">
              {[{ id: 'all' as const, label: 'All' }, ...KIND_GROUPS].map((g) => (
                <button
                  key={g.id}
                  role="tab"
                  aria-selected={filter.group === g.id}
                  onClick={() => setFilter((f) => ({ ...f, group: g.id as KindGroup | 'all' }))}
                  className={cn(
                    'rounded-full px-2.5 py-1 text-fg-2 hover:bg-panel-2 hover:text-fg',
                    filter.group === g.id && 'bg-panel-2 text-fg'
                  )}
                >
                  {g.label} <span className="text-fg-3">{counts[g.id]}</span>
                </button>
              ))}
            </div>
            <div className="ml-auto flex items-center gap-1.5">
              <select
                aria-label="Workflow"
                className="h-7 max-w-48 rounded-md bg-panel-2 px-2 outline-none"
                value={filter.workflowId ?? ''}
                onChange={(e) =>
                  setFilter((f) => ({
                    ...f,
                    workflowId: e.target.value || undefined,
                    runId: undefined
                  }))
                }
              >
                <option value="">All workflows</option>
                {workflowOptions(artifacts, names).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
              {filter.workflowId && (
                <select
                  aria-label="Run"
                  className="h-7 max-w-48 rounded-md bg-panel-2 px-2 outline-none"
                  value={filter.runId ?? ''}
                  onChange={(e) => setFilter((f) => ({ ...f, runId: e.target.value || undefined }))}
                >
                  <option value="">All runs</option>
                  {runs.map((r) => (
                    <option key={r.id} value={r.id}>
                      {runLabel(r)}
                    </option>
                  ))}
                </select>
              )}
              <button
                aria-pressed={!!filter.pinnedOnly}
                onClick={() => setFilter((f) => ({ ...f, pinnedOnly: !f.pinnedOnly }))}
                className={cn(
                  'flex h-7 items-center gap-1 rounded-md px-2 text-fg-2 hover:bg-panel-2 hover:text-fg',
                  filter.pinnedOnly && 'bg-panel-2 text-fg'
                )}
              >
                <Pin size={12} /> Pinned
              </button>
            </div>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          {error && <div className="mb-3 rounded-md bg-err/15 px-3 py-2 text-err">{error}</div>}
          {loading ? (
            <div className="text-fg-3">Loading…</div>
          ) : artifacts.length === 0 ? (
            <EmptyState
              title="Nothing here yet"
              body="Scripts, videos, images and research from your runs show up here."
            />
          ) : visible.length === 0 ? (
            <EmptyState title="No matches" body="Try another kind, workflow or search." />
          ) : sections ? (
            sections.map((s) => (
              <section key={s.id} className="mb-6">
                <h2 className="mb-2 flex items-center gap-2 font-semibold text-fg-2">
                  {s.label} <span className="font-normal text-fg-3">{s.items.length}</span>
                  {s.items.length > SECTION_LIMIT && (
                    <button
                      className="ml-auto font-normal text-accent hover:underline"
                      onClick={() => setFilter((f) => ({ ...f, group: s.id }))}
                    >
                      See all
                    </button>
                  )}
                </h2>
                <Grid items={s.items.slice(0, SECTION_LIMIT)} {...cardProps} />
              </section>
            ))
          ) : (
            <Grid items={visible} {...cardProps} />
          )}
        </div>
      </div>

      {opened && (
        <DetailPanel
          artifact={opened}
          workflowName={names[opened.workflowId]}
          workflowExists={workflows[opened.workflowId] !== null}
          onClose={() => setOpenId(null)}
          onPin={() => void setPinned(opened.id, !opened.pinned)}
          onDelete={() => {
            setOpenId(null)
            void remove(opened.id)
          }}
        />
      )}
    </div>
  )
}

const SECTION_LIMIT = 8

function workflowOptions(artifacts: Artifact[], names: Record<string, string>) {
  const ids = [...new Set(artifacts.map((a) => a.workflowId))]
  return ids
    .map((id) => ({ id, name: names[id] ?? 'Deleted workflow' }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

function runLabel(r: RunSummary): string {
  const when = new Date(r.startedAt).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit'
  })
  const status = r.status === 'succeeded' ? '' : ` · ${r.status}`
  return `${when}${status}`
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="mx-auto mt-16 max-w-sm text-center">
      <FolderOpen size={28} className="mx-auto mb-2 text-fg-3" />
      <div className="font-medium">{title}</div>
      <div className="mt-1 text-fg-3">{body}</div>
    </div>
  )
}

interface CardCommon {
  names: Record<string, string>
  workflows: Record<string, { nodes: { id: string; label: string }[] } | null>
  onOpen(a: Artifact): void
  onPin(a: Artifact): void
}

function Grid({ items, ...rest }: CardCommon & { items: Artifact[] }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
      {items.map((a) => (
        <Card key={a.id} artifact={a} {...rest} />
      ))}
    </div>
  )
}

function Card({
  artifact: a,
  names,
  workflows,
  onOpen,
  onPin
}: CardCommon & { artifact: Artifact }) {
  const Icon = KIND_ICON[a.kind]
  const step = stepLabel(a.nodeId, null, workflows[a.workflowId])
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={a.name}
      data-testid="library-card"
      onClick={() => onOpen(a)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpen(a)
        }
      }}
      className="group cursor-pointer overflow-hidden rounded-lg border border-border bg-panel text-left outline-none hover:border-fg-3 focus-visible:border-accent"
    >
      <div className="pointer-events-none h-36 border-b border-border">
        <ArtifactPreview artifact={a} variant="card" />
      </div>
      <div className="flex items-start gap-2 p-2.5">
        <Icon size={13} className="mt-0.5 shrink-0 text-fg-3" />
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium" title={a.name}>
            {a.name}
          </div>
          <div className="truncate text-[11px] text-fg-3">
            {[names[a.workflowId] ?? 'Deleted workflow', step, formatWhen(a.createdAt)]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>
        <button
          aria-label={a.pinned ? 'Unpin' : 'Pin'}
          title={a.pinned ? 'Unpin' : 'Pin so it’s kept when old runs are cleaned up'}
          onClick={(e) => {
            e.stopPropagation()
            onPin(a)
          }}
          className={cn(
            'shrink-0 rounded p-0.5 text-fg-3 hover:text-fg',
            a.pinned ? 'text-accent' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
          )}
        >
          <Pin size={13} fill={a.pinned ? 'currentColor' : 'none'} />
        </button>
      </div>
    </div>
  )
}

function DetailPanel({
  artifact: a,
  workflowName,
  workflowExists,
  onClose,
  onPin,
  onDelete
}: {
  artifact: Artifact
  workflowName?: string
  workflowExists: boolean
  onClose(): void
  onPin(): void
  onDelete(): void
}) {
  const runs = useLoader(loadRun, [a.runId])
  const run = runs[a.runId]
  const step = stepLabel(a.nodeId, run)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => setConfirming(false), [a.id])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const facts: [string, string][] = [
    ['Workflow', workflowName ?? 'Deleted workflow'],
    ['Step', step ?? (run === undefined ? '…' : 'Unknown step')],
    [
      'Run',
      run
        ? `${new Date(run.startedAt).toLocaleString()} · ${run.status}`
        : run === null
          ? 'Run was cleaned up'
          : '…'
    ],
    ['Made', new Date(a.createdAt).toLocaleString()],
    ['Type', a.mimeType],
    ...(a.sizeBytes !== undefined ? [['Size', formatBytes(a.sizeBytes)] as [string, string]] : [])
  ]

  return (
    <aside
      aria-label="Output details"
      className="flex w-[420px] shrink-0 flex-col border-l border-border bg-panel"
    >
      <div className="drag-region h-10 shrink-0" />
      <div className="flex items-center gap-2 px-4 pb-3">
        <div className="min-w-0 flex-1 truncate text-[13px] font-semibold" title={a.name}>
          {a.name}
        </div>
        <Button
          size="icon"
          variant="ghost"
          aria-label="Close"
          className="no-drag"
          onClick={onClose}
        >
          <X size={14} />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-4 overflow-hidden rounded-md border border-border">
          <ArtifactPreview artifact={a} variant="full" />
        </div>
        <dl className="mx-4 my-4 grid grid-cols-[72px_1fr] gap-x-3 gap-y-1.5">
          {facts.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-fg-3">{k}</dt>
              <dd className="m-0 truncate" title={v}>
                {v}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="flex flex-wrap gap-1.5 border-t border-border p-3">
        <Button
          variant="primary"
          disabled={!workflowExists || run === null}
          title={
            !workflowExists
              ? 'This workflow was deleted'
              : run === null
                ? 'This run was cleaned up'
                : 'Show this step on the canvas'
          }
          onClick={() => void goToStep(a)}
        >
          <ArrowUpRight size={13} /> Go to step
        </Button>
        <Button onClick={() => void api.artifacts.open(a.id)}>
          <ExternalLink size={13} /> Open
        </Button>
        {a.kind !== 'link' && (
          <Button onClick={() => void api.artifacts.reveal(a.id)}>
            <FolderOpen size={13} /> Show in folder
          </Button>
        )}
        <Button onClick={onPin}>
          {a.pinned ? <PinOff size={13} /> : <Pin size={13} />} {a.pinned ? 'Unpin' : 'Pin'}
        </Button>
        {confirming ? (
          <Button variant="danger" onClick={onDelete}>
            <Trash2 size={13} /> Delete for good
          </Button>
        ) : (
          <Button variant="ghost" onClick={() => setConfirming(true)}>
            <Trash2 size={13} /> Delete
          </Button>
        )}
      </div>
    </aside>
  )
}
