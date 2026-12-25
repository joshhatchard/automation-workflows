import { createHash } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { newId } from '@shared/ids'
import type {
  VersionChanges,
  VersionId,
  Workflow,
  WorkflowId,
  WorkflowVersion,
  WorkflowVersionSummary
} from '@shared/types'
import type { RecordVersionOptions, VersionStore } from '../services'
import { readJson, safeSegment, writeJson } from './json-file'

type IndexEntry = WorkflowVersionSummary & { hash: string }

export interface JsonVersionStoreOptions {
  /** Edits closer together than this merge into one version. Default 2 minutes. */
  mergeWindowMs?: number
  /** Most versions kept per workflow; the oldest unnamed ones go first. Default 100. */
  maxVersions?: number
  /** For tests. */
  now?: () => Date
}

/** What counts as a change: not positions, sizes, viewport or timestamps. */
function meaningful(wf: Workflow): unknown {
  return {
    name: wf.name,
    description: wf.description ?? null,
    icon: wf.icon ?? null,
    tags: wf.tags ?? [],
    nodes: wf.nodes.map(({ position: _p, size: _s, ...rest }) => rest),
    edges: wf.edges
  }
}

export function workflowHash(wf: Workflow): string {
  return createHash('sha1')
    .update(JSON.stringify(meaningful(wf)))
    .digest('hex')
}

/** Steps added, removed and changed between two versions (by step id; moves don't count). */
export function diffSteps(prev: Workflow | null, next: Workflow): VersionChanges {
  const strip = (n: Workflow['nodes'][number]): string => {
    const { position: _p, size: _s, ...rest } = n
    return JSON.stringify(rest)
  }
  const before = new Map((prev?.nodes ?? []).map((n) => [n.id, strip(n)]))
  let added = 0
  let changed = 0
  for (const n of next.nodes) {
    const b = before.get(n.id)
    if (b === undefined) added++
    else if (b !== strip(n)) changed++
    before.delete(n.id)
  }
  return { added, removed: before.size, changed }
}

/**
 * Workflow history: <dir>/<workflowId>/<versionId>.json snapshots plus an
 * index.json of summaries (oldest first on disk, newest first from list()).
 */
export class JsonVersionStore implements VersionStore {
  private readonly chains = new Map<string, Promise<unknown>>()
  private readonly mergeWindowMs: number
  private readonly maxVersions: number
  private readonly now: () => Date

  constructor(
    private readonly dir: string,
    opts: JsonVersionStoreOptions = {}
  ) {
    this.mergeWindowMs = opts.mergeWindowMs ?? 120_000
    this.maxVersions = opts.maxVersions ?? 100
    this.now = opts.now ?? (() => new Date())
  }

  private wfDir(id: WorkflowId): string {
    return join(this.dir, safeSegment(id))
  }
  private indexFile(id: WorkflowId): string {
    return join(this.wfDir(id), 'index.json')
  }
  private snapFile(wfId: WorkflowId, vId: VersionId): string {
    return join(this.wfDir(wfId), `${safeSegment(vId)}.json`)
  }

  /** One change at a time per workflow. */
  private serial<T>(wfId: WorkflowId, fn: () => Promise<T>): Promise<T> {
    const key = safeSegment(wfId)
    const next = (this.chains.get(key) ?? Promise.resolve()).catch(() => {}).then(fn)
    this.chains.set(key, next)
    return next
  }

  private async loadIndex(wfId: WorkflowId): Promise<IndexEntry[]> {
    const list = await readJson<IndexEntry[]>(this.indexFile(wfId))
    return Array.isArray(list) ? list.filter((e) => e && typeof e.id === 'string') : []
  }

  record(wf: Workflow, opts: RecordVersionOptions): Promise<WorkflowVersionSummary | null> {
    return this.serial(wf.id, async () => {
      const index = await this.loadIndex(wf.id)
      const hash = workflowHash(wf)
      const latest = index[index.length - 1]
      const now = this.now()
      const snapshot: Workflow = { ...wf, viewport: undefined }

      if (latest && latest.hash === hash && !opts.force) {
        // Nothing changed. A run still gets noted on the version it ran.
        if (opts.reason === 'run' && opts.runId) {
          latest.runIds = [...(latest.runIds ?? []), opts.runId]
          await writeJson(this.indexFile(wf.id), index)
          return strip(latest)
        }
        return null
      }

      const mergeable =
        opts.reason === 'edit' &&
        !opts.force &&
        latest?.reason === 'edit' &&
        !latest.label &&
        !latest.runIds?.length &&
        now.getTime() - Date.parse(latest.createdAt) < this.mergeWindowMs

      const prevEntry = mergeable ? index[index.length - 2] : latest
      const prev = prevEntry ? await this.readSnapshot(wf.id, prevEntry.id) : null
      const entry: IndexEntry = {
        id: mergeable ? latest!.id : newId(),
        workflowId: wf.id,
        createdAt: now.toISOString(),
        reason: opts.reason,
        name: wf.name,
        nodeCount: wf.nodes.filter((n) => n.kind !== 'note').length,
        changes: prevEntry ? diffSteps(prev, wf) : undefined,
        hash,
        ...(opts.label ? { label: opts.label } : {}),
        ...(opts.runId ? { runIds: [opts.runId] } : {}),
        ...(opts.restoredFrom ? { restoredFrom: opts.restoredFrom } : {})
      }
      await writeJson(this.snapFile(wf.id, entry.id), snapshot)
      if (mergeable) index[index.length - 1] = entry
      else index.push(entry)
      await this.trim(wf.id, index)
      await writeJson(this.indexFile(wf.id), index)
      return strip(entry)
    })
  }

  /** Drop the oldest unnamed versions past the limit (never the newest). */
  private async trim(wfId: WorkflowId, index: IndexEntry[]): Promise<void> {
    while (index.length > this.maxVersions) {
      let i = index.findIndex((e, k) => k < index.length - 1 && !e.label && e.reason !== 'manual')
      if (i < 0) i = 0
      const [gone] = index.splice(i, 1)
      await rm(this.snapFile(wfId, gone!.id), { force: true })
    }
  }

  private async readSnapshot(wfId: WorkflowId, vId: VersionId): Promise<Workflow | null> {
    const wf = await readJson<Workflow>(this.snapFile(wfId, vId))
    return wf && Array.isArray(wf.nodes) ? wf : null
  }

  async list(workflowId: WorkflowId): Promise<WorkflowVersionSummary[]> {
    await this.chains.get(safeSegment(workflowId))?.catch(() => {})
    return (await this.loadIndex(workflowId)).map(strip).reverse()
  }

  async get(workflowId: WorkflowId, versionId: VersionId): Promise<WorkflowVersion | null> {
    await this.chains.get(safeSegment(workflowId))?.catch(() => {})
    const entry = (await this.loadIndex(workflowId)).find((e) => e.id === versionId)
    if (!entry) return null
    const workflow = await this.readSnapshot(workflowId, versionId)
    return workflow ? { ...strip(entry), workflow } : null
  }

  deleteForWorkflow(workflowId: WorkflowId): Promise<void> {
    return this.serial(workflowId, () =>
      rm(this.wfDir(workflowId), { recursive: true, force: true })
    )
  }
}

function strip({ hash: _h, ...rest }: IndexEntry): WorkflowVersionSummary {
  return rest
}
