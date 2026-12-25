// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEdge, createNode, createWorkflow } from '@shared/factory'
import type { BuildWorkflowRequest, Workflow } from '@shared/types'

const saved = new Map<string, Workflow>()

vi.mock('@/lib/api', () => ({
  api: {
    workflows: {
      list: async () => [],
      save: async (wf: Workflow) => {
        saved.set(wf.id, wf)
        return wf
      },
      create: async () => {
        const wf = createWorkflow()
        saved.set(wf.id, wf)
        return wf
      }
    },
    ai: {
      providers: async () => [
        { id: 'claude-code', label: 'Claude Code', available: true },
        { id: 'mock', label: 'Dry run (no AI)', available: true }
      ],
      getSettings: async () => ({ defaultProvider: 'claude-code', anthropicKeySet: false }),
      buildWorkflow: async (req: BuildWorkflowRequest) => {
        const base = structuredClone(saved.get(req.baseWorkflowId!)!)
        const n = createNode('agent', { label: 'Find reels', position: { x: 320, y: 0 } })
        base.nodes.push(n)
        base.edges.push(createEdge(base.nodes[0]!.id, n.id))
        return { workflow: base, notes: 'Added a step that finds reels.' }
      }
    }
  }
}))
// React Flow needs real layout APIs; the preview has its own module.
vi.mock('./PreviewFlow', () => ({ PreviewFlow: () => <div data-testid="builder-preview" /> }))

const { BuilderPanel } = await import('./BuilderPanel')
const { useWorkflowStore } = await import('@/store/workflow-store')

afterEach(cleanup)

describe('BuilderPanel', () => {
  it('sends a prompt, shows the change, and applies it', async () => {
    render(<BuilderPanel />)
    expect(screen.getByPlaceholderText('Describe your workflow…')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Message'), {
      target: { value: 'Find viral reels in my niche' }
    })
    fireEvent.click(screen.getByLabelText('Send'))

    await screen.findByText('Added a step that finds reels.')
    expect(screen.getByTestId('builder-preview')).toBeTruthy()
    expect(screen.getByText('New')).toBeTruthy()
    expect(screen.getByText('Find reels')).toBeTruthy()

    fireEvent.click(screen.getByText('Apply'))
    await waitFor(() =>
      expect(useWorkflowStore.getState().workflow!.nodes.map((n) => n.label)).toContain(
        'Find reels'
      )
    )
    expect(screen.queryByTestId('builder-proposal')).toBeNull()
    expect(screen.getByText('Applied.')).toBeTruthy()
  })
})
