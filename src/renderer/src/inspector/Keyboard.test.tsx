// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Workflow } from '@shared/types'
import { buildReelsWorkflow } from '@shared/templates/reels'

vi.mock('@/lib/api', () => ({
  api: {
    workflows: { save: vi.fn(async (w: Workflow) => w), list: vi.fn(async () => []) },
    ai: { providers: vi.fn(async () => []), models: vi.fn(async () => []) },
    skills: { list: vi.fn(async () => []) },
    tools: { list: vi.fn(async () => []) }
  }
}))
const { useWorkflowStore } = await import('@/store/workflow-store')
const { useRunStore } = await import('@/store/run-store')
const { Inspector, stepsInOrder, tabForShortcut } = await import('./Inspector')

let wf: Workflow
const node = (key: string) =>
  useWorkflowStore.getState().workflow!.nodes.find((n) => n.key === key)!
const selected = () =>
  screen.getAllByRole('tab').find((t) => t.getAttribute('aria-selected') === 'true')!

beforeEach(() => {
  wf = buildReelsWorkflow()
  useWorkflowStore.setState({ workflow: wf, selectedNodeIds: [], dirty: false })
  useRunStore.setState({ runs: {}, activeRunId: null })
})
afterEach(() => cleanup())

describe('inspector keyboard', () => {
  it('moves between tabs with arrow keys, Home and End', () => {
    render(<Inspector />)
    act(() => useWorkflowStore.getState().select([node('write_scripts').id]))
    const list = screen.getByRole('tablist')
    expect(selected().textContent).toBe('Setup')
    expect(selected().tabIndex).toBe(0)
    fireEvent.keyDown(list, { key: 'ArrowRight' })
    expect(selected().textContent).toBe('Input')
    expect(document.activeElement).toBe(selected())
    fireEvent.keyDown(list, { key: 'End' })
    expect(selected().textContent).toBe('Test')
    fireEvent.keyDown(list, { key: 'ArrowRight' })
    expect(selected().textContent).toBe('Setup')
    fireEvent.keyDown(list, { key: 'ArrowLeft' })
    expect(selected().textContent).toBe('Test')
    fireEvent.keyDown(list, { key: 'Home' })
    expect(selected().textContent).toBe('Setup')
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(selected().id)
  })

  it('jumps to a tab with Alt+number from inside the panel', () => {
    render(<Inspector />)
    act(() => useWorkflowStore.getState().select([node('write_scripts').id]))
    fireEvent.keyDown(screen.getByLabelText('Name'), { code: 'Digit3', altKey: true })
    expect(selected().textContent).toMatch(/Output/)
  })

  it('maps shortcuts by physical key and ignores other modifiers', () => {
    const k = { altKey: true, ctrlKey: false, metaKey: false }
    expect(tabForShortcut({ ...k, code: 'Digit1' })).toBe(0)
    expect(tabForShortcut({ ...k, code: 'Digit4' })).toBe(3)
    expect(tabForShortcut({ ...k, code: 'Digit5' })).toBe(4)
    expect(tabForShortcut({ ...k, code: 'Digit9' })).toBeNull()
    expect(tabForShortcut({ ...k, ctrlKey: true, code: 'Digit1' })).toBeNull()
    expect(tabForShortcut({ ...k, altKey: false, code: 'Digit1' })).toBeNull()
  })

  it('lists steps to pick from when nothing is selected, in run order', () => {
    render(<Inspector />)
    const steps = screen.getByRole('list', { name: 'Steps' })
    const buttons = steps.querySelectorAll('button')
    expect(buttons[0]!.textContent).toContain('Start')
    fireEvent.keyDown(steps, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(buttons[0])
    fireEvent.keyDown(steps, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(buttons[1])
    fireEvent.click(screen.getByRole('button', { name: /Write scripts/ }))
    expect(useWorkflowStore.getState().selectedNodeIds).toEqual([node('write_scripts').id])
    expect(stepsInOrder(wf)[0]!.kind).toBe('trigger')
  })

  it('lets you pick one of several selected steps', () => {
    render(<Inspector />)
    act(() => useWorkflowStore.getState().select([node('write_scripts').id, node('start').id]))
    expect(screen.getByText('2 steps selected')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Write scripts/ }))
    expect(useWorkflowStore.getState().selectedNodeIds).toEqual([node('write_scripts').id])
  })

  it('picks a variable with the arrow keys and Enter', () => {
    render(<Inspector />)
    act(() => useWorkflowStore.getState().select([node('write_scripts').id]))
    fireEvent.change(screen.getByLabelText('What it receives'), { target: { value: '' } })
    fireEvent.click(screen.getAllByRole('button', { name: /Variable/ })[1]!)
    const search = screen.getByLabelText('Search variables')
    fireEvent.change(search, { target: { value: 'now' } })
    fireEvent.keyDown(search, { key: 'Enter' })
    const n = node('write_scripts')
    expect(n.kind === 'agent' && n.config.inputTemplate).toBe('{{now}}')

    fireEvent.click(screen.getAllByRole('button', { name: /Variable/ })[1]!)
    const again = screen.getByLabelText('Search variables')
    fireEvent.keyDown(again, { key: 'ArrowDown' })
    const sel = screen
      .getAllByRole('option')
      .filter((o) => o.getAttribute('aria-selected') === 'true')
    expect(sel.map((o) => o.textContent)).toEqual([expect.stringContaining('{{now}}')])
  })
})
