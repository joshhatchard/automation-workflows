import { Hand, Search, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { TemplateInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/store/ui-store'
import { useWorkflowStore } from '@/store/workflow-store'

/** Plain names for built-in tools, for the chips on each card. */
export const TOOL_NAMES: Record<string, string> = {
  web_search: 'Web search',
  web_fetch: 'Reads pages',
  file_read: 'Reads files',
  file_write: 'Writes files',
  video_download: 'Video download',
  video_frames: 'Video stills',
  text_to_speech: 'Voiceover'
}

const CATEGORY_ORDER = ['Start', 'Content', 'Research', 'Marketing']

/** Group templates by category, known categories first, "More" last. */
export function groupTemplates(
  list: TemplateInfo[]
): { category: string; items: TemplateInfo[] }[] {
  const groups = new Map<string, TemplateInfo[]>()
  for (const t of list) {
    const c = t.category ?? 'More'
    groups.set(c, [...(groups.get(c) ?? []), t])
  }
  const rank = (c: string) => {
    const i = CATEGORY_ORDER.indexOf(c)
    return i < 0 ? (c === 'More' ? 999 : 100) : i
  }
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([category, items]) => ({ category, items }))
}

export function matchesTemplate(t: TemplateInfo, q: string): boolean {
  const s = q.trim().toLowerCase()
  if (!s) return true
  return [
    t.name,
    t.description,
    t.category ?? '',
    ...(t.tools ?? []).map((x) => TOOL_NAMES[x] ?? x)
  ]
    .join(' ')
    .toLowerCase()
    .includes(s)
}

export interface TemplateGalleryProps {
  /** Called after the workflow is made and opened. */
  onCreated?(): void
  className?: string
}

/** Every starter workflow, grouped by category, with what each one does and uses. */
export function TemplateGallery({ onCreated, className }: TemplateGalleryProps) {
  const create = useWorkflowStore((s) => s.create)
  const setView = useUiStore((s) => s.setView)
  const [templates, setTemplates] = useState<TemplateInfo[] | null>(null)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    api.workflows.templates().then(
      (t) => live && setTemplates(t),
      () => live && setTemplates([])
    )
    return () => {
      live = false
    }
  }, [])

  const groups = useMemo(
    () => groupTemplates((templates ?? []).filter((t) => matchesTemplate(t, query))),
    [templates, query]
  )

  const use = async (t: TemplateInfo) => {
    setBusy(t.id)
    try {
      await create(t.id)
      setView('canvas')
      onCreated?.()
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className={cn('space-y-5', className)}>
      <div className="flex h-8 max-w-sm items-center gap-1.5 rounded-md bg-panel-2 px-2">
        <Search size={13} className="text-fg-3" />
        <input
          aria-label="Search templates"
          placeholder="Search templates"
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-fg-3"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {templates === null ? (
        <div className="text-fg-3">Loading…</div>
      ) : groups.length === 0 ? (
        <div className="text-fg-3">No templates match that.</div>
      ) : (
        groups.map((g) => (
          <section key={g.category}>
            <h2 className="mb-2 font-semibold text-fg-2">{g.category}</h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
              {g.items.map((t) => (
                <button
                  key={t.id}
                  data-testid="template-card"
                  aria-label={t.name}
                  disabled={busy !== null}
                  onClick={() => void use(t)}
                  className="flex flex-col rounded-xl border border-border bg-panel p-4 text-left transition-colors hover:border-accent disabled:opacity-60"
                >
                  <div className="flex items-start justify-between">
                    <span className="text-2xl">{t.icon}</span>
                    {t.stepCount !== undefined && (
                      <span className="text-[11px] text-fg-3">
                        {t.stepCount} {t.stepCount === 1 ? 'step' : 'steps'}
                      </span>
                    )}
                  </div>
                  <div className="mt-2 text-[13px] font-medium">{t.name}</div>
                  <div className="mt-1 flex-1 leading-snug text-fg-2">{t.description}</div>
                  {(t.hasHumanStep || (t.tools && t.tools.length > 0)) && (
                    <div className="mt-3 flex flex-wrap gap-1">
                      {t.hasHumanStep && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-warn/15 px-2 py-0.5 text-[10px] text-warn">
                          <Hand size={10} /> Asks you to pick
                        </span>
                      )}
                      {t.tools?.map((id) => (
                        <span
                          key={id}
                          className="rounded-full bg-panel-2 px-2 py-0.5 text-[10px] text-fg-2"
                        >
                          {TOOL_NAMES[id] ?? id}
                        </span>
                      ))}
                    </div>
                  )}
                  {busy === t.id && <div className="mt-2 text-[11px] text-fg-3">Making it…</div>}
                </button>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  )
}

/** The gallery in a dialog, for a "New workflow" button. */
export function TemplateGalleryDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-8"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-label="New workflow"
        className="flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-border bg-bg shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <h1 className="text-[14px] font-semibold">Start from a template</h1>
          <Button size="icon" variant="ghost" aria-label="Close" onClick={onClose}>
            <X size={14} />
          </Button>
        </div>
        <div className="overflow-y-auto p-5">
          <TemplateGallery onCreated={onClose} />
        </div>
      </div>
    </div>
  )
}
