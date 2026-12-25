// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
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
    runs: { onEvent: vi.fn(() => () => {}) }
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

const { searchSteps } = await import('./search')
const { Canvas } = await import('./Canvas')
const { useWorkflowStore } = await import('@/store/workflow-store')
const { useCanvasStore } = await import('./canvas-store')

describe('searchSteps', () => {
  const wf = buildReelsWorkflow()

  it('ranks name matches first', () => {
    const r = searchSteps(wf, 'hooks')
    expect(r.length).toBeGreaterThan(1)
    expect(r[0]!.where).toBe('name')
    expect(r[0]!.node.label.toLowerCase()).toContain('hooks')
  })

  it('finds steps by key, kind and their own text', () => {
    const n = wf.nodes[1]!
    expect(searchSteps(wf, n.key)[0]!.node.id).toBe(n.id)
    expect(
      searchSteps(wf, 'your input').every((m) => m.node.kind === 'human' || m.where !== 'kind')
    ).toBe(true)
    const note = createNode('note', { config: { text: 'remember the captions' } })
    const withNote = { ...wf, nodes: [...wf.nodes, note] }
    expect(
      searchSteps(withNote, 'captions').some((m) => m.node.id === note.id && m.where === 'text')
    ).toBe(true)
  })

  it('needs every word to match and returns nothing for an empty query', () => {
    expect(searchSteps(wf, 'hooks zzzz')).toEqual([])
    expect(searchSteps(wf, '   ')).toEqual([])
  })
})

describe('Find a step on the canvas', () => {
  afterEach(() => {
    cleanup()
    useCanvasStore.setState({ searchOpen: false })
  })

  it('Mod+F opens it; Enter selects the best match', () => {
    const wf = buildReelsWorkflow()
    useWorkflowStore.setState({ workflow: wf, selectedNodeIds: [] })
    render(
      <ReactFlowProvider>
        <div style={{ width: 1000, height: 700 }}>
          <Canvas />
        </div>
      </ReactFlowProvider>
    )
    fireEvent.keyDown(window, { key: 'f', ctrlKey: true, metaKey: true })
    const box = screen.getByRole('textbox', { name: 'Find a step' })
    fireEvent.change(box, { target: { value: 'pick' } })
    const target = searchSteps(wf, 'pick')[0]!.node
    expect(screen.getAllByRole('option')[0]!.textContent).toContain(target.label)
    act(() => {
      fireEvent.keyDown(box, { key: 'Enter' })
    })
    expect(useWorkflowStore.getState().selectedNodeIds).toEqual([target.id])
    expect(screen.queryByRole('textbox', { name: 'Find a step' })).toBeNull()
  })

  it('says so when nothing matches', () => {
    useWorkflowStore.setState({ workflow: buildReelsWorkflow(), selectedNodeIds: [] })
    render(
      <ReactFlowProvider>
        <div style={{ width: 1000, height: 700 }}>
          <Canvas />
        </div>
      </ReactFlowProvider>
    )
    act(() => useCanvasStore.getState().setSearchOpen(true))
    fireEvent.change(screen.getByRole('textbox', { name: 'Find a step' }), {
      target: { value: 'nothing like this' }
    })
    expect(screen.getByText('No step matches that.')).toBeTruthy()
  })
})
