// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNode, createWorkflow } from '@shared/factory'
import type { Workflow } from '@shared/types'

vi.mock('@/lib/api', () => ({
  api: {
    workflows: { save: vi.fn(async (w: Workflow) => w), list: vi.fn(async () => []) },
    ai: { providers: vi.fn(async () => []), models: vi.fn(async () => []) },
    skills: { list: vi.fn(async () => []) },
    tools: { list: vi.fn(async () => []) }
  }
}))
const { useWorkflowStore } = await import('@/store/workflow-store')
const { Inspector } = await import('../Inspector')

let wf: Workflow
const sectionId = () => wf.nodes.find((n) => n.kind === 'note' && n.config.style === 'section')!.id

beforeEach(() => {
  wf = createWorkflow()
  wf.nodes.push(
    createNode('note', { label: 'Research', config: { text: 'Research', style: 'section' } }),
    createNode('note', { label: 'Reminder', config: { text: 'Check the hooks' } })
  )
  useWorkflowStore.setState({ workflow: wf, selectedNodeIds: [], dirty: false })
})
afterEach(() => cleanup())

describe('sections in the inspector', () => {
  it('labels a section note as a Section, not a Note', () => {
    render(<Inspector />)
    act(() => useWorkflowStore.getState().select([sectionId()]))
    const header = screen.getByRole('banner')
    expect(within(header).getByText('Section')).toBeTruthy()
    expect(within(header).queryByText('Note')).toBeNull()
    const label = screen.getByLabelText('Section label') as HTMLTextAreaElement
    expect(label.value).toBe('Research')
    fireEvent.change(label, { target: { value: 'Ideas' } })
    const n = useWorkflowStore.getState().workflow!.nodes.find((x) => x.id === sectionId())!
    expect(n.kind === 'note' && n.config.text).toBe('Ideas')
    fireEvent.click(screen.getByRole('tab', { name: /Output/ }))
    expect(screen.getByText(/Sections only group steps/)).toBeTruthy()
  })

  it('keeps sticky notes as Notes, and tells them apart in the step list', () => {
    render(<Inspector />)
    const list = screen.getByRole('list', { name: 'Steps' })
    expect(within(list).getByRole('button', { name: /Research\s*Section/ })).toBeTruthy()
    expect(within(list).getByRole('button', { name: /Reminder\s*Note/ })).toBeTruthy()
    fireEvent.click(within(list).getByRole('button', { name: /Reminder/ }))
    expect(screen.getByLabelText('Note text')).toBeTruthy()
  })
})
