// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createWorkflow } from '@shared/factory'
import type { Workflow } from '@shared/types'

vi.mock('@/lib/api', () => ({
  api: {
    workflows: {
      save: vi.fn(async (wf: Workflow) => wf),
      list: vi.fn(async () => [])
    }
  }
}))

const { History, bindHistory, commit, undo, redo, useHistoryStore } = await import('./history')
const { useWorkflowStore } = await import('@/store/workflow-store')

const rename = (wf: Workflow, name: string): Workflow => ({ ...wf, name })

describe('History (pure)', () => {
  it('records changes and undoes / redoes them', () => {
    let t = 0
    const h = new History(() => t)
    const a = createWorkflow('a')
    h.reset(a)
    const b = rename(a, 'b')
    t = 1000
    expect(h.observe(b, a)).toBe(true)
    const back = h.undo(b)!
    expect(back.name).toBe('a')
    expect(h.redo({ ...b, ...back })!.name).toBe('b')
  })

  it('merges quick changes into one step', () => {
    let t = 1000
    const h = new History(() => t)
    const a = createWorkflow('a')
    h.reset(a)
    const b = rename(a, 'ab')
    h.observe(b, a)
    t += 100
    const c = rename(b, 'abc')
    h.observe(c, b)
    expect(h.past).toHaveLength(1)
    t += 1000
    h.observe(rename(c, 'abcd'), c)
    expect(h.past).toHaveLength(2)
  })

  it('ignores changes that leave the content the same (save round trips, viewport)', () => {
    const h = new History(() => 5000)
    const a = createWorkflow('a')
    h.reset(a)
    expect(h.observe({ ...a, updatedAt: 'later', viewport: { x: 1, y: 1, zoom: 2 } }, a)).toBe(
      false
    )
    expect(h.past).toHaveLength(0)
  })

  it('starts over when another workflow opens', () => {
    const h = new History(() => 5000)
    const a = createWorkflow('a')
    h.reset(a)
    h.observe(rename(a, 'x'), a)
    h.observe(createWorkflow('other'), a)
    expect(h.past).toHaveLength(0)
  })

  it('does not record while applying an undo', () => {
    const h = new History(() => 5000)
    const a = createWorkflow('a')
    h.reset(a)
    h.silently(() => h.observe(rename(a, 'z'), a))
    expect(h.past).toHaveLength(0)
  })
})

describe('bound to the workflow store', () => {
  beforeEach(() => {
    useWorkflowStore.setState({ workflow: createWorkflow('one'), selectedNodeIds: [] })
    bindHistory()
  })

  it('commit makes one undo step, undo and redo restore it', () => {
    const before = useWorkflowStore.getState().workflow!
    commit((wf) => rename(wf, 'two'))
    expect(useWorkflowStore.getState().workflow!.name).toBe('two')
    expect(useHistoryStore.getState().canUndo).toBe(true)
    undo()
    expect(useWorkflowStore.getState().workflow!.name).toBe('one')
    expect(useWorkflowStore.getState().workflow!.id).toBe(before.id)
    expect(useHistoryStore.getState().canRedo).toBe(true)
    redo()
    expect(useWorkflowStore.getState().workflow!.name).toBe('two')
  })

  it('records edits made elsewhere (inspector) too', () => {
    useWorkflowStore.getState().update((wf) => rename(wf, 'from inspector'))
    undo()
    expect(useWorkflowStore.getState().workflow!.name).toBe('one')
  })

  it('a commit with no change records nothing', () => {
    commit((wf) => wf)
    expect(useHistoryStore.getState().canUndo).toBe(false)
  })
})
