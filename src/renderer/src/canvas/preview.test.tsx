// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ReactFlowProvider } from '@xyflow/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createNode } from '@shared/factory'
import { buildReelsWorkflow } from '@shared/templates/reels'
import type { Workflow } from '@shared/types'

vi.mock('@/lib/api', () => ({
  api: {
    workflows: { save: vi.fn(async (wf: Workflow) => wf), list: vi.fn(async () => []) },
    tools: { list: vi.fn(async () => []) },
    artifacts: { read: vi.fn(async () => ({})) },
    runs: { onEvent: vi.fn(() => () => {}) },
    ai: { providers: vi.fn(async () => []) }
  }
}))

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  } as unknown as typeof ResizeObserver
  ;(globalThis as { DOMMatrixReadOnly?: unknown }).DOMMatrixReadOnly ??= class {
    m22 = 1
  }
})

const { diffWorkflows, useBuilderStore } = await import('@/builder')
const { useWorkflowStore } = await import('@/store/workflow-store')
const { Canvas } = await import('./Canvas')
const { previewDisplay, previewSummary } = await import('./preview')

function proposalFor(base: Workflow) {
  const added = createNode('agent', {
    label: 'Check facts',
    position: { x: 2000, y: 0 },
    takenKeys: base.nodes.map((n) => n.key)
  })
  const removed = base.nodes.find((n) => n.kind === 'output')!
  const changed = base.nodes[1]!
  const next: Workflow = {
    ...base,
    nodes: [
      ...base.nodes
        .filter((n) => n.id !== removed.id)
        .map((n) => (n.id === changed.id ? { ...n, label: 'Renamed' } : n)),
      added
    ],
    edges: [
      ...base.edges.filter((e) => e.source !== removed.id && e.target !== removed.id),
      { id: 'new-edge', source: changed.id, target: added.id }
    ]
  }
  return {
    proposal: {
      workflowId: base.id,
      base,
      workflow: next,
      notes: 'Added a fact check.',
      diff: diffWorkflows(base, next),
      prompt: 'add a fact check'
    },
    added,
    removed,
    changed
  }
}

describe('previewDisplay', () => {
  it('marks new, changed and removed steps and keeps removed ones to show faded', () => {
    const base = buildReelsWorkflow()
    const { proposal, added, removed, changed } = proposalFor(base)
    const d = previewDisplay(proposal)
    expect(d.nodeMarks.get(added.id)).toBe('added')
    expect(d.nodeMarks.get(changed.id)).toBe('changed')
    expect(d.nodeMarks.get(removed.id)).toBe('removed')
    expect(d.workflow.nodes.some((n) => n.id === removed.id)).toBe(true)
    expect(d.edgeMarks.get('new-edge')).toBe('added')
    expect([...d.edgeMarks.values()]).toContain('removed')
    expect(previewSummary(proposal)).toBe('1 new, 1 changed, 1 removed')
  })
})

describe('Canvas with a waiting AI change', () => {
  afterEach(() => {
    cleanup()
    useBuilderStore.setState({ proposal: null })
  })

  it('shows the change read-only with Apply and Discard', () => {
    const base = buildReelsWorkflow()
    useWorkflowStore.setState({ workflow: base, selectedNodeIds: [] })
    const { proposal, added, removed } = proposalFor(base)
    useBuilderStore.setState({ proposal })
    render(
      <ReactFlowProvider>
        <div style={{ width: 1000, height: 700 }}>
          <Canvas />
        </div>
      </ReactFlowProvider>
    )
    expect(screen.getByRole('status').textContent).toContain('1 new, 1 changed, 1 removed')
    const addedCard = screen.getByTestId(`step-${added.key}`)
    expect(addedCard.closest('.react-flow__node')!.className).toContain('fb-preview-added')
    expect(
      screen.getByTestId(`step-${removed.key}`).closest('.react-flow__node')!.className
    ).toContain('fb-preview-removed')
    // no editing while previewing
    expect(screen.queryByRole('button', { name: 'Add step' })).toBeNull()
    useWorkflowStore.getState().select([base.nodes[1]!.id])
    fireEvent.keyDown(window, { key: 'Delete' })
    expect(useWorkflowStore.getState().workflow!.nodes).toHaveLength(base.nodes.length)

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(useBuilderStore.getState().proposal).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })
})
