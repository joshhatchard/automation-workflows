// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNode, createWorkflow } from '@shared/factory'
import type { Workflow, WorkflowVersion, WorkflowVersionSummary } from '@shared/types'

const original = createWorkflow('Reels')
const oldStep = createNode('agent', { label: 'Old research' })
const versionWf: Workflow = { ...original, nodes: [...original.nodes, oldStep] }
const current: Workflow = {
  ...original,
  nodes: [...original.nodes, createNode('tool', { label: 'New fetch' })]
}

const at = (h: number) => new Date(new Date().setHours(h, 0, 0, 0)).toISOString()
let versions: WorkflowVersionSummary[] = []
const api = {
  versions: {
    list: vi.fn(async () => versions),
    get: vi.fn(async (_w: string, id: string): Promise<WorkflowVersion | null> => {
      const v = versions.find((x) => x.id === id)
      return v ? { ...v, workflow: id === 'v1' ? versionWf : current } : null
    }),
    save: vi.fn(async (_w: string, label?: string) => {
      const v: WorkflowVersionSummary = {
        id: 'v9',
        workflowId: original.id,
        createdAt: new Date().toISOString(),
        reason: 'manual',
        label,
        name: 'Reels',
        nodeCount: 2
      }
      versions = [v, ...versions]
      return v
    }),
    restore: vi.fn(async () => versionWf)
  },
  workflows: {
    get: vi.fn(async () => versionWf),
    save: vi.fn(async (w: Workflow) => w),
    list: vi.fn(async () => [])
  }
}
vi.mock('@/lib/api', () => ({ api }))
const { VersionHistoryPanel } = await import('./VersionHistoryPanel')
const { useWorkflowStore } = await import('@/store/workflow-store')

beforeEach(() => {
  vi.clearAllMocks()
  versions = [
    {
      id: 'v3',
      workflowId: original.id,
      createdAt: at(1),
      reason: 'edit',
      name: 'Reels',
      nodeCount: 2,
      changes: { added: 1, removed: 1, changed: 0 }
    },
    {
      id: 'v2',
      workflowId: original.id,
      createdAt: at(0),
      reason: 'ai',
      name: 'Reels',
      nodeCount: 2,
      runIds: ['r1', 'r2']
    },
    {
      id: 'v1',
      workflowId: original.id,
      createdAt: at(0),
      reason: 'manual',
      label: 'Before new hooks',
      name: 'Reels',
      nodeCount: 2
    }
  ]
  useWorkflowStore.setState({ workflow: current, dirty: false })
})
afterEach(() => cleanup())

const rows = () => screen.getAllByTestId('version-row')

describe('VersionHistoryPanel', () => {
  it('lists versions newest first with reasons, names, changes and runs', async () => {
    render(<VersionHistoryPanel />)
    await waitFor(() => expect(rows()).toHaveLength(3))
    expect(within(rows()[0]!).getByText('Edited')).toBeTruthy()
    expect(within(rows()[0]!).getByText('Now')).toBeTruthy()
    expect(within(rows()[0]!).getByText(/1 step added, 1 removed/)).toBeTruthy()
    expect(within(rows()[1]!).getByText(/2 runs/)).toBeTruthy()
    expect(within(rows()[2]!).getByText('Before new hooks')).toBeTruthy()
    expect(screen.getByText('Today')).toBeTruthy()
  })

  it('previews and restores an older version after a second press', async () => {
    render(<VersionHistoryPanel />)
    await waitFor(() => expect(rows()).toHaveLength(3))
    fireEvent.click(rows()[2]!)
    expect(await screen.findByText('Old research')).toBeTruthy()
    expect(screen.getByText('New fetch')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Restore this version/ }))
    expect(api.versions.restore).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /Yes, restore it/ }))
    await waitFor(() => expect(api.versions.restore).toHaveBeenCalledWith(original.id, 'v1'))
    await waitFor(() => expect(useWorkflowStore.getState().workflow).toEqual(versionWf))
  })

  it('says when the picked version is the current one', async () => {
    render(<VersionHistoryPanel />)
    await waitFor(() => expect(rows()).toHaveLength(3))
    fireEvent.click(rows()[0]!)
    expect(await screen.findByText('This is how the workflow is now.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Restore/ })).toBeNull()
  })

  it('saves a named version', async () => {
    render(<VersionHistoryPanel />)
    await waitFor(() => expect(rows()).toHaveLength(3))
    fireEvent.click(screen.getByRole('button', { name: /Save version/ }))
    fireEvent.change(screen.getByLabelText('Version name'), { target: { value: 'Good one' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.versions.save).toHaveBeenCalledWith(original.id, 'Good one'))
    await waitFor(() => expect(rows()).toHaveLength(4))
  })

  it('asks for a workflow when none is open', () => {
    useWorkflowStore.setState({ workflow: null })
    render(<VersionHistoryPanel />)
    expect(screen.getByText('Open a workflow to see its history.')).toBeTruthy()
  })
})
