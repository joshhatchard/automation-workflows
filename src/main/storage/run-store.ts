import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { Run, RunId, RunSummary, WorkflowId } from '@shared/types'
import type { RunStore } from '../services'
import { readJson, writeJson } from './json-file'

/**
 * Basic run store: <dir>/<workflowId>/<runId>.json.
 * TODO(storage workstream): debounce writes, keep an index for fast lists, prune old runs.
 */
export class JsonRunStore implements RunStore {
  private readonly cache = new Map<RunId, Run>()
  constructor(private readonly dir: string) {}

  private file(run: Pick<Run, 'id' | 'workflowId'>): string {
    return join(this.dir, run.workflowId, `${run.id}.json`)
  }

  async save(run: Run): Promise<void> {
    this.cache.set(run.id, run)
    await writeJson(this.file(run), run)
  }

  async get(id: RunId): Promise<Run | null> {
    const cached = this.cache.get(id)
    if (cached) return cached
    for (const wf of await this.workflowDirs()) {
      const r = await readJson<Run>(join(this.dir, wf, `${id}.json`))
      if (r) return r
    }
    return null
  }

  async list(workflowId: WorkflowId): Promise<RunSummary[]> {
    const dir = join(this.dir, workflowId)
    let names: string[]
    try {
      names = (await readdir(dir)).filter((n) => n.endsWith('.json'))
    } catch {
      return []
    }
    const out: RunSummary[] = []
    for (const n of names) {
      const r = await readJson<Run>(join(dir, n)).catch(() => null)
      if (!r) continue
      const artifactCount = Object.values(r.nodes).reduce(
        (s, x) => s + (x.output?.artifacts.length ?? 0),
        0
      )
      out.push({
        id: r.id,
        workflowId: r.workflowId,
        status: r.status,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt,
        artifactCount
      })
    }
    return out.sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  }

  async delete(id: RunId): Promise<void> {
    const run = await this.get(id)
    this.cache.delete(id)
    if (run) await rm(this.file(run), { force: true })
  }

  async listUnfinished(): Promise<Run[]> {
    const out: Run[] = []
    for (const wf of await this.workflowDirs()) {
      for (const s of await this.list(wf)) {
        if (s.status === 'running' || s.status === 'queued' || s.status === 'waiting') {
          const r = await this.get(s.id)
          if (r) out.push(r)
        }
      }
    }
    return out
  }

  private async workflowDirs(): Promise<string[]> {
    try {
      return await readdir(this.dir)
    } catch {
      return []
    }
  }
}
