import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { TERMINAL_RUN_STATUSES } from '@shared/types'
import type { Run, RunId, RunSummary, WorkflowId } from '@shared/types'
import type { RunStore } from '../services'
import { readJson, safeSegment, writeJson } from './json-file'

const INDEX_FILE = 'runs-index.json'

export interface JsonRunStoreOptions {
  /** How long to hold a run's writes while it streams. Default 250ms. */
  debounceMs?: number
}

export function summarizeRun(r: Run): RunSummary {
  return {
    id: r.id,
    workflowId: r.workflowId,
    status: r.status,
    startedAt: r.startedAt,
    finishedAt: r.finishedAt,
    artifactCount: Object.values(r.nodes ?? {}).reduce(
      (s, x) => s + (x.output?.artifacts?.length ?? 0),
      0
    )
  }
}

function looksLikeRun(v: unknown): v is Run {
  const r = v as Run | null
  return !!r && typeof r.id === 'string' && typeof r.workflowId === 'string' && !!r.nodes
}

const isTerminal = (r: Pick<Run, 'status'>): boolean => TERMINAL_RUN_STATUSES.includes(r.status)

/**
 * Runs on disk: <dir>/<workflowId>/<runId>.json, plus a per-workflow
 * runs-index.json of summaries so the run picker never reads every run.
 *
 * - `save` is cheap to call on every engine event: the first write and any
 *   write that finishes the run go straight to disk; the rest are debounced.
 * - The index is derived data. If it's missing, corrupted or out of step with
 *   the folder, it is rebuilt from the run files.
 * - Call `flush()` before quitting so the last debounced write lands.
 */
export class JsonRunStore implements RunStore {
  /** Runs still in flight, and recently written ones. */
  private readonly cache = new Map<RunId, Run>()
  private readonly timers = new Map<RunId, ReturnType<typeof setTimeout>>()
  private readonly written = new Set<RunId>()
  private readonly indexes = new Map<WorkflowId, Promise<Map<RunId, RunSummary>>>()
  private readonly debounceMs: number

  constructor(
    private readonly dir: string,
    opts: JsonRunStoreOptions = {}
  ) {
    this.debounceMs = opts.debounceMs ?? 250
  }

  private wfDir(workflowId: WorkflowId): string {
    return join(this.dir, safeSegment(workflowId))
  }
  private file(run: Pick<Run, 'id' | 'workflowId'>): string {
    return join(this.wfDir(run.workflowId), `${safeSegment(run.id)}.json`)
  }

  async save(run: Run): Promise<void> {
    this.cache.set(run.id, run)
    const index = await this.index(run.workflowId)
    index.set(run.id, summarizeRun(run))
    if (!this.written.has(run.id) || isTerminal(run)) {
      await this.writeNow(run.id)
      return
    }
    if (!this.timers.has(run.id)) {
      this.timers.set(
        run.id,
        setTimeout(() => void this.writeNow(run.id).catch(logWriteError), this.debounceMs)
      )
    }
  }

  /** Write any debounced runs now (all, or one). */
  async flush(runId?: RunId): Promise<void> {
    const ids = runId ? [runId] : [...this.timers.keys()]
    await Promise.all(ids.filter((id) => this.timers.has(id)).map((id) => this.writeNow(id)))
  }

  private async writeNow(id: RunId): Promise<void> {
    const t = this.timers.get(id)
    if (t) clearTimeout(t)
    this.timers.delete(id)
    const run = this.cache.get(id)
    if (!run) return
    this.written.add(id)
    await writeJson(this.file(run), run)
    await this.writeIndex(run.workflowId)
    // Finished runs don't need to stay in memory; they're cheap to read back.
    if (isTerminal(run) && !this.timers.has(id) && this.cache.get(id) === run) this.cache.delete(id)
  }

  async get(id: RunId): Promise<Run | null> {
    const cached = this.cache.get(id)
    if (cached) return cached
    const name = `${safeSegment(id)}.json`
    for (const wf of await this.workflowIds()) {
      const index = await this.index(wf)
      if (!index.has(id)) continue
      const r = await readJson<Run>(join(this.wfDir(wf), name))
      if (looksLikeRun(r)) return r
    }
    return null
  }

  async list(workflowId: WorkflowId): Promise<RunSummary[]> {
    const index = await this.index(workflowId)
    return [...index.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  }

  async delete(id: RunId): Promise<void> {
    const t = this.timers.get(id)
    if (t) clearTimeout(t)
    this.timers.delete(id)
    this.written.delete(id)
    const cached = this.cache.get(id)
    this.cache.delete(id)
    const wfs = cached ? [cached.workflowId] : await this.workflowIds()
    for (const wf of wfs) {
      const index = await this.index(wf)
      if (!index.has(id) && !cached) continue
      index.delete(id)
      await rm(join(this.wfDir(wf), `${safeSegment(id)}.json`), { force: true })
      await this.writeIndex(wf)
    }
  }

  async listUnfinished(): Promise<Run[]> {
    const out: Run[] = []
    for (const wf of await this.workflowIds()) {
      for (const s of (await this.index(wf)).values()) {
        if (s.status === 'running' || s.status === 'queued' || s.status === 'waiting') {
          const r = await this.get(s.id)
          if (r) out.push(r)
        }
      }
    }
    return out
  }

  /** Every workflow that has a runs folder. */
  async workflowIds(): Promise<WorkflowId[]> {
    let names: string[] = []
    try {
      const entries = await readdir(this.dir, { withFileTypes: true })
      names = entries.filter((e) => e.isDirectory()).map((e) => e.name)
    } catch {
      /* no runs yet */
    }
    // Folders are safe segments; workflows with unusual ids still map back via the index.
    for (const r of this.cache.values()) {
      if (!names.includes(safeSegment(r.workflowId))) names.push(safeSegment(r.workflowId))
    }
    return names
  }

  // ---------- index ----------

  private index(workflowId: WorkflowId): Promise<Map<RunId, RunSummary>> {
    const key = safeSegment(workflowId)
    let p = this.indexes.get(key)
    if (!p) {
      p = this.loadIndex(key)
      this.indexes.set(key, p)
      p.catch(() => this.indexes.delete(key))
    }
    return p
  }

  private async loadIndex(wfSegment: string): Promise<Map<RunId, RunSummary>> {
    const dir = join(this.dir, wfSegment)
    const stored = await readJson<RunSummary[]>(join(dir, INDEX_FILE))
    const map = new Map<RunId, RunSummary>()
    if (Array.isArray(stored)) for (const s of stored) if (s?.id) map.set(s.id, s)

    let files: string[]
    try {
      files = (await readdir(dir)).filter(
        (n) => n.endsWith('.json') && n !== INDEX_FILE && !n.includes('.corrupt-')
      )
    } catch {
      return map
    }
    // Reconcile: add runs the index doesn't know, drop entries whose file is gone.
    const onDisk = new Set(files.map((n) => n.slice(0, -'.json'.length)))
    let changed = !Array.isArray(stored)
    for (const id of [...map.keys()]) {
      if (!onDisk.has(safeSegment(id))) {
        map.delete(id)
        changed = true
      }
    }
    const known = new Set([...map.keys()].map(safeSegment))
    for (const seg of onDisk) {
      if (known.has(seg)) continue
      const r = await readJson<Run>(join(dir, `${seg}.json`))
      if (looksLikeRun(r)) map.set(r.id, summarizeRun(r))
      changed = true
    }
    if (changed && (map.size > 0 || stored)) {
      await writeJson(join(dir, INDEX_FILE), [...map.values()])
    }
    return map
  }

  private async writeIndex(workflowId: WorkflowId): Promise<void> {
    const index = await this.index(workflowId)
    await writeJson(join(this.wfDir(workflowId), INDEX_FILE), [...index.values()])
  }
}

function logWriteError(e: unknown): void {
  console.error('[storage] could not save run', e)
}
