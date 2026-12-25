import { describe, expect, it } from 'vitest'
import { createEdge, createNode } from '@shared/factory'
import { buildReelsWorkflow } from '@shared/templates/reels'
import type { Workflow } from '@shared/types'
import { changedSince, diffWorkflows } from './diff'

const clone = (wf: Workflow): Workflow => structuredClone(wf)

describe('diffWorkflows', () => {
  it('finds added, changed and removed steps and connections', () => {
    const base = buildReelsWorkflow()
    const next = clone(base)
    const scripts = next.nodes.find((n) => n.label === 'Write scripts')!
    const voice = next.nodes.find((n) => n.label === 'Voiceover (preview)')!
    if (scripts.kind !== 'agent') throw new Error('expected agent')
    scripts.config.instructions = 'Shorter please'
    scripts.position = { x: 9999, y: 9999 } // moving alone isn't a change
    next.nodes = next.nodes.filter((n) => n.id !== voice.id)
    next.edges = next.edges.filter((e) => e.source !== voice.id && e.target !== voice.id)
    const captions = createNode('agent', { label: 'Captions' })
    next.nodes.push(captions)
    next.edges.push(createEdge(scripts.id, captions.id))
    next.name = 'Reels v2'

    const d = diffWorkflows(base, next)
    expect(d.added).toEqual([captions.id])
    expect(d.changed).toEqual([scripts.id])
    expect(d.removed.map((n) => n.id)).toEqual([voice.id])
    expect(d.addedEdges).toHaveLength(1)
    expect(d.removedEdges.length).toBeGreaterThan(0)
    expect(d.meta).toEqual({ name: 'Reels v2' })
    expect(d.items.find((i) => i.kind === 'changed')?.fields).toEqual(['instructions'])
    expect(d.empty).toBe(false)
  })

  it('reports an empty diff when nothing changed', () => {
    const base = buildReelsWorkflow()
    const d = diffWorkflows(base, { ...clone(base), updatedAt: 'later', lastEditedBy: 'ai' })
    expect(d.empty).toBe(true)
  })

  it('treats a re-created connection with a new id as the same', () => {
    const base = buildReelsWorkflow()
    const next = clone(base)
    next.edges[0] = { ...next.edges[0]!, id: 'fresh' }
    const d = diffWorkflows(base, next)
    expect(d.addedEdges).toEqual([])
    expect(d.removedEdges).toEqual([])
  })
})

describe('changedSince', () => {
  it('ignores save timestamps but not edits', () => {
    const base = buildReelsWorkflow()
    expect(changedSince(base, { ...base, updatedAt: 'x', lastEditedBy: 'user' })).toBe(false)
    const edited = clone(base)
    edited.nodes[1]!.label = 'Renamed'
    expect(changedSince(base, edited)).toBe(true)
  })
})
