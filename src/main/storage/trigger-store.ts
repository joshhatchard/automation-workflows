import { randomBytes } from 'node:crypto'
import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { newId, nowIso } from '@shared/ids'
import type { WorkflowId, WorkflowTriggers } from '@shared/types'
import type { TriggerStore } from '../services'
import { readJson, safeSegment, writeJson } from './json-file'

// minute hour day-of-month month day-of-week; numbers, *, ranges, lists and steps.
const CRON_FIELD = /^(\*|\d+(-\d+)?)(\/\d+)?(,(\*|\d+(-\d+)?)(\/\d+)?)*$/
const CRON_LIMITS: [number, number][] = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7]
]

/** True for a plain five-field cron expression with numbers in range. */
export function isValidCron(cron: string): boolean {
  const parts = cron.trim().split(/\s+/)
  if (parts.length !== 5) return false
  return parts.every((p, i) => {
    if (!CRON_FIELD.test(p)) return false
    const [lo, hi] = CRON_LIMITS[i]!
    const nums = p.split(/[^\d]+/).filter(Boolean)
    // Step values (after "/") only need to be positive.
    const steps = [...p.matchAll(/\/(\d+)/g)].map((m) => m[1])
    return nums.every((n) => {
      const v = Number(n)
      return steps.includes(n) ? v > 0 : v >= lo && v <= hi
    })
  })
}

const scheduleSchema = z.object({
  id: z.string().optional(),
  enabled: z.boolean().default(true),
  label: z.string().max(120).optional(),
  cron: z.string().refine(isValidCron, 'Use five parts: minute hour day month weekday'),
  timezone: z.string().max(64).optional(),
  inputs: z.record(z.string(), z.unknown()).optional(),
  createdAt: z.string().optional(),
  lastRunAt: z.string().optional()
})

const webhookSchema = z.object({
  id: z.string().optional(),
  enabled: z.boolean().default(true),
  label: z.string().max(120).optional(),
  path: z
    .string()
    .regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, 'Use lowercase letters, numbers, - and _ (up to 64)'),
  secret: z.string().max(200).optional().default(''),
  inputs: z.record(z.string(), z.string()).optional(),
  createdAt: z.string().optional(),
  lastCalledAt: z.string().optional()
})

const triggersSchema = z.object({
  workflowId: z.string().min(1),
  schedules: z.array(scheduleSchema).default([]),
  webhooks: z.array(webhookSchema).default([])
})

export const emptyTriggers = (workflowId: WorkflowId): WorkflowTriggers => ({
  workflowId,
  schedules: [],
  webhooks: [],
  updatedAt: nowIso()
})

/**
 * Schedule and webhook settings: one file per workflow at <dir>/<workflowId>.json.
 * Storage only; nothing runs these yet.
 */
export class JsonTriggerStore implements TriggerStore {
  private chain: Promise<unknown> = Promise.resolve()
  constructor(private readonly dir: string) {}

  private file(id: WorkflowId): string {
    return join(this.dir, `${safeSegment(id)}.json`)
  }

  async get(workflowId: WorkflowId): Promise<WorkflowTriggers> {
    const t = await readJson<WorkflowTriggers>(this.file(workflowId))
    if (!t || !Array.isArray(t.schedules) || !Array.isArray(t.webhooks))
      return emptyTriggers(workflowId)
    return { ...t, workflowId }
  }

  save(input: WorkflowTriggers): Promise<WorkflowTriggers> {
    const next = this.chain.catch(() => {}).then(() => this.saveNow(input))
    this.chain = next
    return next
  }

  private async saveNow(input: WorkflowTriggers): Promise<WorkflowTriggers> {
    const parsed = triggersSchema.safeParse(input)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      throw new Error(`Trigger settings aren't valid: ${issue?.path.join('.')} ${issue?.message}`)
    }
    const t = parsed.data
    const now = nowIso()

    const seen = new Set<string>()
    for (const w of t.webhooks) {
      if (seen.has(w.path)) throw new Error(`Two webhooks use the path "${w.path}"`)
      seen.add(w.path)
    }
    for (const other of await this.listAll()) {
      if (other.workflowId === t.workflowId) continue
      const clash = other.webhooks.find((w) => seen.has(w.path))
      if (clash) throw new Error(`The webhook path "${clash.path}" is used by another workflow`)
    }

    const out: WorkflowTriggers = {
      workflowId: t.workflowId,
      schedules: t.schedules.map((s) => ({
        ...s,
        id: s.id || newId(),
        cron: s.cron.trim().replace(/\s+/g, ' '),
        createdAt: s.createdAt || now
      })),
      webhooks: t.webhooks.map((w) => ({
        ...w,
        id: w.id || newId(),
        secret: w.secret || randomBytes(24).toString('hex'),
        createdAt: w.createdAt || now
      })),
      updatedAt: now
    }
    await writeJson(this.file(t.workflowId), out)
    return out
  }

  async listAll(): Promise<WorkflowTriggers[]> {
    let names: string[]
    try {
      names = (await readdir(this.dir)).filter((n) => n.endsWith('.json'))
    } catch {
      return []
    }
    const out: WorkflowTriggers[] = []
    for (const n of names) {
      const t = await readJson<WorkflowTriggers>(join(this.dir, n))
      if (t && typeof t.workflowId === 'string' && Array.isArray(t.webhooks)) out.push(t)
    }
    return out
  }

  async delete(workflowId: WorkflowId): Promise<void> {
    await rm(this.file(workflowId), { force: true })
  }
}
