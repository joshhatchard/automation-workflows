import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FsArtifactStore } from './artifact-store'
import { settleWrites } from './json-file'
import { pruneOldRuns } from './prune'
import { JsonRunStore } from './run-store'
import { makeRun, tempDir } from './test-helpers'

let dir: string
let cleanup: () => Promise<void>
beforeEach(async () => ({ dir, cleanup } = await tempDir()))
afterEach(async () => {
  await settleWrites()
  await cleanup()
})

const day = (n: number) => new Date(Date.UTC(2026, 0, n)).toISOString()

describe('pruneOldRuns', () => {
  it('keeps recent, unfinished and pinned runs; deletes the rest with their files', async () => {
    const runs = new JsonRunStore(`${dir}/runs`)
    const artifacts = new FsArtifactStore(`${dir}/artifacts`)
    const wf = 'wf'
    const mk = (d: number, status: 'succeeded' | 'waiting' = 'succeeded') =>
      makeRun({ workflowId: wf, status, startedAt: day(d), finishedAt: day(d) })
    const oldPlain = mk(1)
    const oldPinned = mk(2)
    const oldWaiting = mk(3, 'waiting')
    const recentA = mk(20)
    const recentB = mk(21)
    for (const r of [oldPlain, oldPinned, oldWaiting, recentA, recentB]) await runs.save(r)

    await artifacts.save(
      { workflowId: wf, runId: oldPlain.id, nodeId: 'n' },
      { name: 'a.md', kind: 'markdown', content: 'a' }
    )
    const keep = await artifacts.save(
      { workflowId: wf, runId: oldPinned.id, nodeId: 'n' },
      { name: 'keep.md', kind: 'markdown', content: 'k' }
    )
    await artifacts.save(
      { workflowId: wf, runId: oldPinned.id, nodeId: 'n' },
      { name: 'drop.md', kind: 'markdown', content: 'd' }
    )
    await artifacts.pin(keep.id, true)

    const res = await pruneOldRuns(runs, artifacts, {
      keepPerWorkflow: 2,
      minAgeDays: 7,
      now: new Date(day(25))
    })
    expect(res.deletedRuns).toEqual([oldPlain.id])
    expect(res.keptForPins).toEqual([oldPinned.id])
    expect(res.deletedArtifacts).toBe(2)

    const left = (await runs.list(wf)).map((r) => r.id).sort()
    expect(left).toEqual([oldPinned.id, oldWaiting.id, recentA.id, recentB.id].sort())
    expect((await artifacts.list({ runId: oldPinned.id })).map((a) => a.name)).toEqual(['keep.md'])
  })

  it('does nothing when every run is young enough', async () => {
    const runs = new JsonRunStore(`${dir}/runs`)
    const artifacts = new FsArtifactStore(`${dir}/artifacts`)
    for (let i = 1; i <= 5; i++)
      await runs.save(makeRun({ workflowId: 'wf', status: 'failed', startedAt: day(i) }))
    const res = await pruneOldRuns(runs, artifacts, {
      keepPerWorkflow: 1,
      minAgeDays: 30,
      now: new Date(day(10))
    })
    expect(res.deletedRuns).toEqual([])
    expect(await runs.list('wf')).toHaveLength(5)
  })
})
