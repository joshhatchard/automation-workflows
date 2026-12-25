import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createNode, createWorkflow } from '@shared/factory'
import type { Workflow } from '@shared/types'
import { settleWrites } from './json-file'
import { tempDir } from './test-helpers'
import { JsonVersionStore, diffSteps, workflowHash } from './version-store'

let dir: string
let cleanup: () => Promise<void>
beforeEach(async () => ({ dir, cleanup } = await tempDir()))
afterEach(async () => {
  await settleWrites()
  await cleanup()
})

/** A clock the test moves by hand. */
function clock(start = Date.UTC(2026, 11, 25, 10)) {
  let t = start
  return { now: () => new Date(t), advance: (ms: number) => (t += ms) }
}

const addStep = (wf: Workflow, label: string): Workflow => {
  const n = createNode('agent', { label, takenKeys: wf.nodes.map((x) => x.key) })
  return { ...wf, nodes: [...wf.nodes, n] }
}

describe('JsonVersionStore', () => {
  it('saves a first version and skips saves that change nothing meaningful', async () => {
    const c = clock()
    const s = new JsonVersionStore(dir, { now: c.now })
    const wf = createWorkflow('Reels')
    expect(await s.record(wf, { reason: 'created' })).toMatchObject({
      reason: 'created',
      name: 'Reels'
    })
    // Moving a step or panning the canvas is not a new version.
    const moved: Workflow = {
      ...wf,
      viewport: { x: 5, y: 5, zoom: 2 },
      updatedAt: 'later',
      nodes: wf.nodes.map((n) => ({ ...n, position: { x: 99, y: 99 } }))
    }
    expect(await s.record(moved, { reason: 'edit' })).toBeNull()
    expect(await s.list(wf.id)).toHaveLength(1)
  })

  it('merges close edits into one version and starts a new one after a pause', async () => {
    const c = clock()
    const s = new JsonVersionStore(dir, { now: c.now, mergeWindowMs: 60_000 })
    let wf = createWorkflow()
    await s.record(wf, { reason: 'created' })
    wf = addStep(wf, 'Find reels')
    const first = await s.record(wf, { reason: 'edit' })
    c.advance(10_000)
    wf = addStep(wf, 'Write hooks')
    const merged = await s.record(wf, { reason: 'edit' })
    expect(merged!.id).toBe(first!.id)
    expect(merged!.changes).toEqual({ added: 2, removed: 0, changed: 0 })

    c.advance(120_000)
    wf = { ...wf, nodes: wf.nodes.slice(0, -1) }
    const later = await s.record(wf, { reason: 'edit' })
    expect(later!.id).not.toBe(first!.id)
    expect(later!.changes).toEqual({ added: 0, removed: 1, changed: 0 })
    expect((await s.list(wf.id)).map((v) => v.reason)).toEqual(['edit', 'edit', 'created'])
  })

  it('never merges into AI changes, runs or named versions', async () => {
    const c = clock()
    const s = new JsonVersionStore(dir, { now: c.now })
    let wf = createWorkflow()
    await s.record(wf, { reason: 'created' })
    wf = addStep(wf, 'AI step')
    await s.record(wf, { reason: 'ai' })
    wf = addStep(wf, 'Mine')
    await s.record(wf, { reason: 'edit' })
    await s.record(wf, { reason: 'run', runId: 'run1' })
    wf = addStep(wf, 'After run')
    await s.record(wf, { reason: 'edit' })
    expect((await s.list(wf.id)).map((v) => v.reason)).toEqual(['edit', 'edit', 'ai', 'created'])
  })

  it('notes runs on the version they ran and keeps named versions even when unchanged', async () => {
    const s = new JsonVersionStore(dir)
    const wf = createWorkflow()
    await s.record(wf, { reason: 'created' })
    const ran = await s.record(wf, { reason: 'run', runId: 'r1' })
    expect(ran).toMatchObject({ reason: 'created', runIds: ['r1'] })
    const named = await s.record(wf, { reason: 'manual', label: 'Good one', force: true })
    expect(named).toMatchObject({ reason: 'manual', label: 'Good one' })
    expect(await s.list(wf.id)).toHaveLength(2)
  })

  it('returns full snapshots without the viewport', async () => {
    const s = new JsonVersionStore(dir)
    const wf = { ...createWorkflow('Snap'), viewport: { x: 1, y: 2, zoom: 1 } }
    const v = await s.record(wf, { reason: 'created' })
    const got = await s.get(wf.id, v!.id)
    expect(got?.workflow.name).toBe('Snap')
    expect(got?.workflow.viewport).toBeUndefined()
    expect(await s.get(wf.id, 'missing')).toBeNull()
  })

  it('keeps at most maxVersions, dropping the oldest unnamed ones', async () => {
    const c = clock()
    const s = new JsonVersionStore(dir, { now: c.now, maxVersions: 3, mergeWindowMs: 0 })
    let wf = createWorkflow()
    await s.record(wf, { reason: 'manual', label: 'Keep me', force: true })
    for (let i = 0; i < 4; i++) {
      c.advance(1000)
      wf = addStep(wf, `Step ${i}`)
      await s.record(wf, { reason: 'edit' })
    }
    const list = await s.list(wf.id)
    expect(list).toHaveLength(3)
    expect(list.at(-1)!.label).toBe('Keep me')
    expect(list[0]!.nodeCount).toBe(5)
  })

  it('survives a corrupted index and deletes a workflow’s history', async () => {
    const s = new JsonVersionStore(dir)
    const wf = createWorkflow()
    await s.record(wf, { reason: 'created' })
    await writeFile(join(dir, wf.id, 'index.json'), '{{')
    expect(await new JsonVersionStore(dir).list(wf.id)).toEqual([])
    await s.record(addStep(wf, 'x'), { reason: 'edit' })
    expect(await s.list(wf.id)).toHaveLength(1)
    await s.deleteForWorkflow(wf.id)
    expect(await s.list(wf.id)).toEqual([])
    await expect(readFile(join(dir, wf.id, 'index.json'))).rejects.toThrow()
  })

  it('records parallel saves one at a time', async () => {
    const c = clock()
    const s = new JsonVersionStore(dir, { now: c.now, mergeWindowMs: 0 })
    const base = createWorkflow()
    await Promise.all(
      Array.from({ length: 5 }, (_, i) => s.record(addStep(base, `S${i}`), { reason: 'ai' }))
    )
    expect(await s.list(base.id)).toHaveLength(5)
  })

  it('hashes and diffs by meaning, not layout', () => {
    const a = createWorkflow()
    const b = { ...a, nodes: a.nodes.map((n) => ({ ...n, position: { x: 1, y: 1 } })) }
    expect(workflowHash(a)).toBe(workflowHash(b))
    const c = { ...a, nodes: a.nodes.map((n) => ({ ...n, label: 'Renamed' })) }
    expect(workflowHash(a)).not.toBe(workflowHash(c))
    expect(diffSteps(a, c)).toEqual({ added: 0, removed: 0, changed: 1 })
    expect(diffSteps(null, a)).toEqual({ added: 1, removed: 0, changed: 0 })
  })
})
