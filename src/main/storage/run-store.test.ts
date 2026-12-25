import { readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Run } from '@shared/types'
import { settleWrites } from './json-file'
import { JsonRunStore } from './run-store'
import { makeRun, tempDir } from './test-helpers'

let dir: string
let cleanup: () => Promise<void>
beforeEach(async () => ({ dir, cleanup } = await tempDir()))
afterEach(async () => {
  await settleWrites()
  await cleanup()
})

const readRunFile = async (r: Run): Promise<Run> =>
  JSON.parse(await readFile(join(dir, r.workflowId, `${r.id}.json`), 'utf8')) as Run

describe('JsonRunStore', () => {
  it('writes the first save at once and debounces the rest', async () => {
    const store = new JsonRunStore(dir, { debounceMs: 10_000 })
    const run = makeRun()
    await store.save(run)
    expect((await readRunFile(run)).status).toBe('running')

    await store.save({ ...run, error: 'one' })
    await store.save({ ...run, error: 'two' })
    expect((await readRunFile(run)).error).toBeUndefined()
    // Reads see the latest state straight away.
    expect((await store.get(run.id))?.error).toBe('two')

    await store.flush()
    expect((await readRunFile(run)).error).toBe('two')
  })

  it('writes at once when a run finishes', async () => {
    const store = new JsonRunStore(dir, { debounceMs: 10_000 })
    const run = makeRun()
    await store.save(run)
    await store.save({ ...run, status: 'succeeded', finishedAt: new Date().toISOString() })
    expect((await readRunFile(run)).status).toBe('succeeded')
  })

  it('flushes on its own after the debounce', async () => {
    const store = new JsonRunStore(dir, { debounceMs: 5 })
    const run = makeRun()
    await store.save(run)
    await store.save({ ...run, error: 'later' })
    await new Promise((r) => setTimeout(r, 40))
    await settleWrites()
    expect((await readRunFile(run)).error).toBe('later')
  })

  it('lists newest first from the index, with artifact counts', async () => {
    const store = new JsonRunStore(dir)
    const wf = 'wf1'
    const old = makeRun({ workflowId: wf, startedAt: '2026-01-01T00:00:00.000Z', status: 'failed' })
    const recent = makeRun({
      workflowId: wf,
      startedAt: '2026-02-01T00:00:00.000Z',
      status: 'succeeded',
      nodes: {
        a: {
          nodeId: 'a',
          status: 'succeeded',
          toolCalls: [],
          logs: [],
          attempt: 1,
          output: { text: '', artifacts: [{ id: 'x', name: 'x.md', kind: 'markdown' }] }
        }
      }
    })
    await store.save(old)
    await store.save(recent)
    const list = await store.list(wf)
    expect(list.map((r) => r.id)).toEqual([recent.id, old.id])
    expect(list[0]!.artifactCount).toBe(1)
    expect(await readdir(join(dir, wf))).toContain('runs-index.json')
  })

  it('rebuilds a missing or corrupted index from the run files', async () => {
    const a = new JsonRunStore(dir)
    const r1 = makeRun({ workflowId: 'wf', status: 'succeeded' })
    const r2 = makeRun({ workflowId: 'wf', status: 'waiting' })
    await a.save(r1)
    await a.save(r2)
    await writeFile(join(dir, 'wf', 'runs-index.json'), 'not json')

    const b = new JsonRunStore(dir)
    expect((await b.list('wf')).map((r) => r.id).sort()).toEqual([r1.id, r2.id].sort())
    expect((await b.listUnfinished()).map((r) => r.id)).toEqual([r2.id])
  })

  it('drops index entries whose file is gone and skips corrupted run files', async () => {
    const a = new JsonRunStore(dir)
    const r1 = makeRun({ workflowId: 'wf', status: 'succeeded' })
    const r2 = makeRun({ workflowId: 'wf', status: 'succeeded' })
    await a.save(r1)
    await a.save(r2)
    await rm(join(dir, 'wf', `${r1.id}.json`))
    // Index goes stale, and a third run file is half-written.
    await writeFile(join(dir, 'wf', 'broken.json'), '{')
    const b = new JsonRunStore(dir)
    expect((await b.list('wf')).map((r) => r.id)).toEqual([r2.id])
    expect(await b.get(r1.id)).toBeNull()
  })

  it('gets runs from disk in a new store and deletes them', async () => {
    const a = new JsonRunStore(dir)
    const run = makeRun({ status: 'succeeded' })
    await a.save(run)
    const b = new JsonRunStore(dir)
    expect((await b.get(run.id))?.id).toBe(run.id)
    await b.delete(run.id)
    expect(await b.get(run.id)).toBeNull()
    expect(await b.list(run.workflowId)).toEqual([])
    expect(await new JsonRunStore(dir).list(run.workflowId)).toEqual([])
  })

  it('a delete cancels a pending debounced write', async () => {
    const store = new JsonRunStore(dir, { debounceMs: 5 })
    const run = makeRun()
    await store.save(run)
    await store.save({ ...run, error: 'pending' })
    await store.delete(run.id)
    await new Promise((r) => setTimeout(r, 30))
    await settleWrites()
    expect(await readdir(join(dir, run.workflowId))).not.toContain(`${run.id}.json`)
  })
})
