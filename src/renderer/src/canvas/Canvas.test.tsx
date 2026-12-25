// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ReactFlowProvider } from '@xyflow/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildReelsWorkflow } from '@shared/templates/reels'
import type { Run, Workflow } from '@shared/types'

vi.mock('@/lib/api', () => ({
  api: {
    workflows: { save: vi.fn(async (wf: Workflow) => wf), list: vi.fn(async () => []) },
    tools: { list: vi.fn(async () => [{ id: 'web_search', name: 'Web search' }]) },
    artifacts: { read: vi.fn(async () => ({})) },
    runs: { onEvent: vi.fn(() => () => {}) }
  }
}))

beforeAll(() => {
  // jsdom has no layout; React Flow needs these to mount.
  globalThis.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  } as unknown as typeof ResizeObserver
  ;(globalThis as { DOMMatrixReadOnly?: unknown }).DOMMatrixReadOnly ??= class {
    m22 = 1
    constructor(_t?: string) {}
  }
})

const { Canvas } = await import('./Canvas')
const { useWorkflowStore } = await import('@/store/workflow-store')
const { useRunStore } = await import('@/store/run-store')
const { useCanvasStore } = await import('./canvas-store')

function mount(): void {
  render(
    <ReactFlowProvider>
      <div style={{ width: 1000, height: 700 }}>
        <Canvas />
      </div>
    </ReactFlowProvider>
  )
}

const wf = () => useWorkflowStore.getState().workflow!

describe('Canvas', () => {
  let reels: Workflow
  beforeEach(() => {
    reels = buildReelsWorkflow()
    useWorkflowStore.setState({ workflow: reels, selectedNodeIds: [] })
    useRunStore.setState({ runs: {}, activeRunId: null })
    useCanvasStore.setState({ addMenu: null, clipboard: null, selectedEdgeIds: [], tool: 'select' })
  })
  afterEach(() => cleanup())

  it('shows a card for every step with its key', () => {
    mount()
    for (const n of reels.nodes.filter((x) => x.kind !== 'note'))
      expect(screen.getByTestId(`step-${n.key}`)).toBeTruthy()
  })

  it('"+" adds the next step, connected after the step', () => {
    mount()
    const start = reels.nodes[0]!
    const card = screen.getByTestId(`step-${start.key}`)
    fireEvent.click(card.querySelector('[aria-label="Add the next step"]')!)
    expect(screen.getByRole('menu', { name: 'Add a step' })).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: /Agent/ }))
    const added = wf().nodes.at(-1)!
    expect(added.kind).toBe('agent')
    expect(wf().edges.some((e) => e.source === start.id && e.target === added.id)).toBe(true)
    expect(useWorkflowStore.getState().selectedNodeIds).toEqual([added.id])
  })

  it('deletes the selection with the Delete key and undoes it', () => {
    mount()
    const victim = reels.nodes[1]!
    act(() => useWorkflowStore.getState().select([victim.id]))
    fireEvent.keyDown(window, { key: 'Delete' })
    expect(wf().nodes.some((n) => n.id === victim.id)).toBe(false)
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true, metaKey: true })
    expect(wf().nodes.some((n) => n.id === victim.id)).toBe(true)
  })

  it('duplicates with the shortcut', () => {
    mount()
    const n = reels.nodes[2]!
    act(() => useWorkflowStore.getState().select([n.id]))
    fireEvent.keyDown(window, { key: 'd', ctrlKey: true, metaKey: true })
    expect(wf().nodes).toHaveLength(reels.nodes.length + 1)
  })

  it('ignores shortcuts while typing in a field', () => {
    mount()
    act(() => useWorkflowStore.getState().select([reels.nodes[1]!.id]))
    const input = document.createElement('input')
    document.body.appendChild(input)
    fireEvent.keyDown(input, { key: 'Backspace' })
    expect(wf().nodes).toHaveLength(reels.nodes.length)
    input.remove()
  })

  it('shows run status and output preview from the active run', () => {
    const n = reels.nodes[1]!
    const run: Run = {
      id: 'r1',
      workflowId: reels.id,
      workflow: reels,
      status: 'running',
      startedAt: new Date().toISOString(),
      trigger: 'manual',
      nodes: {
        [n.id]: {
          nodeId: n.id,
          status: 'succeeded',
          toolCalls: [],
          logs: [],
          attempt: 1,
          output: { text: 'First hook\nSecond hook', artifacts: [] }
        }
      }
    }
    useRunStore.setState({ runs: { r1: run }, activeRunId: 'r1' })
    mount()
    const card = screen.getByTestId(`step-${n.key}`)
    expect(card.className).toContain('fb-tone-done')
    expect(card.textContent).toContain('Done')
    expect(card.textContent).toContain('First hook')
  })

  it('tidy up keeps every step and records one undo step', () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Tidy up' }))
    expect(wf().nodes).toHaveLength(reels.nodes.length)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(wf().nodes.map((n) => n.position)).toEqual(reels.nodes.map((n) => n.position))
  })

  it('Shift+S puts the selection in a section you can rename', () => {
    mount()
    const ids = [reels.nodes[1]!.id, reels.nodes[2]!.id]
    act(() => useWorkflowStore.getState().select(ids))
    fireEvent.keyDown(window, { key: 'S', code: 'KeyS', shiftKey: true })
    const section = wf().nodes[0]!
    expect(section.kind === 'note' && section.config.style).toBe('section')
    const label = screen.getByTestId(`section-${section.key}`)
    fireEvent.doubleClick(label)
    const input = screen.getByRole('textbox', { name: 'Section name' })
    fireEvent.change(input, { target: { value: 'Research' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    const renamed = wf().nodes[0]!
    expect(renamed.kind === 'note' && renamed.config.text).toBe('Research')
    expect(renamed.label).toBe('Research')
  })
})
