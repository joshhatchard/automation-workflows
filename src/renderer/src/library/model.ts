import type { Artifact, ArtifactKind } from '@shared/types'

/** Library sections, in the order they're shown. */
export type KindGroup = 'text' | 'images' | 'videos' | 'audio' | 'data' | 'links'

export const KIND_GROUPS: { id: KindGroup; label: string; kinds: ArtifactKind[] }[] = [
  { id: 'videos', label: 'Videos', kinds: ['video'] },
  { id: 'text', label: 'Scripts and text', kinds: ['markdown', 'text'] },
  { id: 'images', label: 'Images', kinds: ['image'] },
  { id: 'audio', label: 'Audio', kinds: ['audio'] },
  { id: 'data', label: 'Data and files', kinds: ['json', 'file'] },
  { id: 'links', label: 'Links', kinds: ['link'] }
]

export function groupOf(kind: ArtifactKind): KindGroup {
  return KIND_GROUPS.find((g) => g.kinds.includes(kind))?.id ?? 'data'
}

export interface LibraryFilter {
  group: KindGroup | 'all'
  workflowId?: string
  runId?: string
  search?: string
  pinnedOnly?: boolean
}

export function filterArtifacts(list: Artifact[], f: LibraryFilter): Artifact[] {
  const q = f.search?.trim().toLowerCase()
  return list.filter(
    (a) =>
      (f.group === 'all' || groupOf(a.kind) === f.group) &&
      (!f.workflowId || a.workflowId === f.workflowId) &&
      (!f.runId || a.runId === f.runId) &&
      (!f.pinnedOnly || a.pinned) &&
      (!q ||
        a.name.toLowerCase().includes(q) ||
        (a.preview ?? '').toLowerCase().includes(q) ||
        (a.url ?? '').toLowerCase().includes(q))
  )
}

/** Counts per section, for the filter tabs. */
export function countByGroup(list: Artifact[]): Record<KindGroup | 'all', number> {
  const out = { all: list.length } as Record<KindGroup | 'all', number>
  for (const g of KIND_GROUPS) out[g.id] = 0
  for (const a of list) out[groupOf(a.kind)]++
  return out
}

/** Split into non-empty sections, keeping the list's order inside each. */
export function sectionize(
  list: Artifact[]
): { id: KindGroup; label: string; items: Artifact[] }[] {
  return KIND_GROUPS.map((g) => ({
    id: g.id,
    label: g.label,
    items: list.filter((a) => groupOf(a.kind) === g.id)
  })).filter((s) => s.items.length > 0)
}

export function formatBytes(n?: number): string {
  if (n === undefined) return ''
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB']
  let v = n / 1024
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`
}

/** "Just now", "5 min ago", "3 hours ago", "Yesterday", or a short date. */
export function formatWhen(iso: string, now: Date = new Date()): string {
  const t = new Date(iso)
  const diff = (now.getTime() - t.getTime()) / 1000
  if (!Number.isFinite(diff)) return ''
  if (diff < 60) return 'Just now'
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`
  if (diff < 86_400) {
    const h = Math.floor(diff / 3600)
    return `${h} hour${h === 1 ? '' : 's'} ago`
  }
  if (diff < 172_800) return 'Yesterday'
  return t.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(t.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {})
  })
}

/** The step's label, from the run's frozen workflow if we have it, else the current one. */
type HasNodes = { nodes: { id: string; label: string }[] }

export function stepLabel(
  nodeId: string,
  run?: { workflow: HasNodes } | null,
  workflow?: HasNodes | null
): string | undefined {
  return (
    run?.workflow.nodes.find((n) => n.id === nodeId)?.label ??
    workflow?.nodes.find((n) => n.id === nodeId)?.label
  )
}

export function hostOf(url?: string): string {
  if (!url) return ''
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** Pretty-print JSON text; falls back to the raw text. */
export function prettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

export const isTextKind = (k: ArtifactKind): boolean =>
  k === 'text' || k === 'markdown' || k === 'json'
