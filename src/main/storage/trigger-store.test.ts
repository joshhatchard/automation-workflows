import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WorkflowTriggers } from '@shared/types'
import { settleWrites } from './json-file'
import { tempDir } from './test-helpers'
import { JsonTriggerStore, emptyTriggers, isValidCron } from './trigger-store'

let dir: string
let cleanup: () => Promise<void>
beforeEach(async () => ({ dir, cleanup } = await tempDir()))
afterEach(async () => {
  await settleWrites()
  await cleanup()
})

const input = (over: Partial<WorkflowTriggers> = {}): WorkflowTriggers => ({
  ...emptyTriggers('wf1'),
  ...over
})

describe('JsonTriggerStore', () => {
  it('returns empty settings when none are saved', async () => {
    const s = new JsonTriggerStore(dir)
    expect(await s.get('wf1')).toMatchObject({ workflowId: 'wf1', schedules: [], webhooks: [] })
  })

  it('saves schedules and webhooks, filling ids, secrets and dates', async () => {
    const s = new JsonTriggerStore(dir)
    const saved = await s.save(
      input({
        schedules: [
          {
            id: '',
            enabled: true,
            cron: ' 0  9 * * 1-5 ',
            timezone: 'Australia/Sydney',
            inputs: { niche: 'design students' },
            createdAt: ''
          }
        ],
        webhooks: [{ id: '', enabled: true, path: 'new-reel', secret: '', createdAt: '' }]
      })
    )
    expect(saved.schedules[0]).toMatchObject({ cron: '0 9 * * 1-5', enabled: true })
    expect(saved.schedules[0]!.id).toBeTruthy()
    expect(saved.webhooks[0]!.secret).toMatch(/^[0-9a-f]{48}$/)
    expect(await new JsonTriggerStore(dir).get('wf1')).toEqual(saved)
  })

  it('keeps an existing secret and id', async () => {
    const s = new JsonTriggerStore(dir)
    const saved = await s.save(
      input({
        webhooks: [{ id: 'w1', enabled: false, path: 'p', secret: 'mine', createdAt: 'x' }]
      })
    )
    expect(saved.webhooks[0]).toMatchObject({ id: 'w1', secret: 'mine', enabled: false })
  })

  it('rejects bad cron, bad paths and paths used twice', async () => {
    const s = new JsonTriggerStore(dir)
    const sched = (cron: string) =>
      input({ schedules: [{ id: '', enabled: true, cron, createdAt: '' }] })
    await expect(s.save(sched('every monday'))).rejects.toThrow(/five parts/)
    await expect(s.save(sched('61 * * * *'))).rejects.toThrow()
    const hook = (path: string) => ({ id: '', enabled: true, path, secret: '', createdAt: '' })
    await expect(s.save(input({ webhooks: [hook('Bad Path')] }))).rejects.toThrow(/lowercase/)
    await expect(s.save(input({ webhooks: [hook('a'), hook('a')] }))).rejects.toThrow(
      /Two webhooks/
    )
    await s.save(input({ webhooks: [hook('shared')] }))
    await expect(s.save({ ...emptyTriggers('wf2'), webhooks: [hook('shared')] })).rejects.toThrow(
      /another workflow/
    )
    // The same workflow can save its own path again.
    await expect(s.save(input({ webhooks: [hook('shared')] }))).resolves.toBeTruthy()
  })

  it('lists every workflow, tolerates a corrupted file and deletes', async () => {
    const s = new JsonTriggerStore(dir)
    await s.save(input())
    await s.save(emptyTriggers('wf2'))
    await writeFile(join(dir, 'broken.json'), 'nope')
    expect((await s.listAll()).map((t) => t.workflowId).sort()).toEqual(['wf1', 'wf2'])
    await s.delete('wf1')
    expect((await s.listAll()).map((t) => t.workflowId)).toEqual(['wf2'])
  })

  it('checks cron fields', () => {
    expect(isValidCron('*/15 * * * *')).toBe(true)
    expect(isValidCron('0 9 1,15 * 0')).toBe(true)
    expect(isValidCron('0 24 * * *')).toBe(false)
    expect(isValidCron('0 9 * *')).toBe(false)
    expect(isValidCron('*/0 * * * *')).toBe(false)
    expect(isValidCron('0 9 * JAN *')).toBe(false)
  })
})
