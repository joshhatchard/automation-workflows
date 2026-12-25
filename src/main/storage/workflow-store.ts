import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { parseWorkflow } from '@shared/schema'
import { nowIso } from '@shared/ids'
import type { Workflow, WorkflowId, WorkflowSummary } from '@shared/types'
import type { WorkflowStore } from '../services'
import { readJson, writeJson } from './json-file'

/** One JSON file per workflow: <dir>/<id>.json */
export class JsonWorkflowStore implements WorkflowStore {
  constructor(private readonly dir: string) {}

  private file(id: WorkflowId): string {
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error('Bad workflow id')
    return join(this.dir, `${id}.json`)
  }

  async list(): Promise<WorkflowSummary[]> {
    let names: string[]
    try {
      names = (await readdir(this.dir)).filter((n) => n.endsWith('.json'))
    } catch {
      return []
    }
    const out: WorkflowSummary[] = []
    for (const n of names) {
      const wf = await readJson<Workflow>(join(this.dir, n)).catch(() => null)
      if (!wf) continue
      out.push({
        id: wf.id,
        name: wf.name,
        icon: wf.icon,
        description: wf.description,
        nodeCount: wf.nodes.length,
        updatedAt: wf.updatedAt
      })
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async get(id: WorkflowId): Promise<Workflow | null> {
    return readJson<Workflow>(this.file(id))
  }

  async save(wf: Workflow): Promise<Workflow> {
    const parsed = parseWorkflow(wf)
    if (!parsed.ok) throw new Error(`Workflow is not valid: ${parsed.error}`)
    const next = { ...parsed.workflow, updatedAt: nowIso() }
    await writeJson(this.file(wf.id), next)
    return next
  }

  async delete(id: WorkflowId): Promise<void> {
    await rm(this.file(id), { force: true })
  }
}
