import { describe, expect, it } from 'vitest'
import { createNode, createWorkflow } from '@shared/factory'
import { describeChanges, groupByDay, restorePreview } from './model'

describe('history model', () => {
  it('describes changes in plain words', () => {
    expect(describeChanges(undefined)).toBe('')
    expect(describeChanges({ added: 0, removed: 0, changed: 0 })).toBe('')
    expect(describeChanges({ added: 1, removed: 0, changed: 0 })).toBe('1 step added')
    expect(describeChanges({ added: 2, removed: 1, changed: 3 })).toBe(
      '2 steps added, 1 removed, 3 changed'
    )
    expect(describeChanges({ added: 0, removed: 0, changed: 2 })).toBe('2 steps changed')
  })

  it('previews what a restore would bring back, remove and change', () => {
    const then = createWorkflow()
    const kept = createNode('agent', { label: 'Write hooks' })
    const old = createNode('agent', { label: 'Old research' })
    then.nodes.push(kept, old)
    const now = {
      nodes: [
        then.nodes[0]!,
        { ...kept, label: 'Write better hooks', position: { x: 9, y: 9 } },
        createNode('tool', { label: 'New fetch' })
      ]
    }
    expect(restorePreview(now, then)).toEqual({
      comesBack: ['Old research'],
      goes: ['New fetch'],
      changes: ['Write hooks']
    })
    // A move alone is not a change.
    const moved = { nodes: then.nodes.map((n) => ({ ...n, position: { x: 5, y: 5 } })) }
    expect(restorePreview(moved, then)).toEqual({ comesBack: [], goes: [], changes: [] })
  })

  it('groups by day', () => {
    const now = new Date(2026, 11, 25, 15)
    const list = [
      { createdAt: new Date(2026, 11, 25, 14).toISOString() },
      { createdAt: new Date(2026, 11, 25, 9).toISOString() },
      { createdAt: new Date(2026, 11, 24, 20).toISOString() },
      { createdAt: new Date(2026, 10, 2, 20).toISOString() }
    ]
    const g = groupByDay(list, now)
    expect(g.map((x) => [x.day, x.items.length]).slice(0, 2)).toEqual([
      ['Today', 2],
      ['Yesterday', 1]
    ])
    expect(g).toHaveLength(3)
  })
})
