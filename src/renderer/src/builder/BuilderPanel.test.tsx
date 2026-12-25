// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEdge, createNode, createWorkflow } from '@shared/factory'
import type { BuildWorkflowRequest, Workflow } from '@shared/types'

const saved = new Map<string, Workflow>()
const prompts: string[] = []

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
        prompts.push(req.prompt)
        const base = structuredClone(saved.get(req.baseWorkflowId!)!)
        const n = createNode('agent', { label: 'Find reels', position: { x: 320, y: 0 } })
        base.nodes.push(n)
        base.edges.push(createEdge(base.nodes[0]!.id, n.id))
        return {
          workflow: base,
          notes: 'Added a step that finds reels.',
          ...(req.prompt.includes('transcribe')
            ? {
                newTools: [
                  {
                    kind: 'command',
                    id: 'custom:transcribe',
                    name: 'Transcribe audio',
                    description: 'Runs whisper',
                    command: 'whisper',
                    args: ['{{input.file}}', '--model', 'base'],
                    inputSchema: {}
                  }
                ]
              }
            : {})
        }
      }
    }
  }
}))
// React Flow needs real layout APIs; the preview has its own module.
vi.mock('./PreviewFlow', () => ({ PreviewFlow: () => <div data-testid="builder-preview" /> }))

const { BuilderPanel } = await import('./BuilderPanel')
const { useWorkflowStore } = await import('@/store/workflow-store')
const { useBuilderStore } = await import('./builder-store')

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

  it('changes only the selected step until the chip is closed', async () => {
    useBuilderStore.setState({ messages: [], proposal: null })
    const step = useWorkflowStore.getState().workflow!.nodes.find((n) => n.label === 'Find reels')!
    useWorkflowStore.getState().select([step.id])
    render(<BuilderPanel />)

    expect(screen.getByTestId('builder-focus').textContent).toContain('Changing Find reels only')
    fireEvent.click(screen.getByText('Use Sonnet for this step')) // starter fills the box
    fireEvent.click(screen.getByLabelText('Send'))
    await screen.findByText('About Find reels')
    expect(prompts.at(-1)).toContain('About the selected step "Find reels"')
    expect(prompts.at(-1)).toContain('Use Sonnet for this step')

    fireEvent.click(screen.getByText('Discard'))
    fireEvent.click(screen.getByLabelText('Change the whole workflow instead'))
    expect(screen.queryByTestId('builder-focus')).toBeNull()
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'add captions' } })
    fireEvent.click(screen.getByLabelText('Send'))
    await waitFor(() => expect(prompts.at(-1)).toBe('add captions'))
  })

  it('shows a new command tool with exactly what it runs', async () => {
    useBuilderStore.setState({ messages: [], proposal: null })
    useWorkflowStore.getState().select([])
    render(<BuilderPanel />)
    fireEvent.change(screen.getByLabelText('Message'), {
      target: { value: 'transcribe the reels' }
    })
    fireEvent.click(screen.getByLabelText('Send'))
    const tool = await screen.findByTestId('builder-new-tool')
    expect(tool.textContent).toContain('Transcribe audio')
    expect(tool.textContent).toContain('Runs on your computer: whisper {{input.file}} --model base')
    expect(screen.getByText('Save and apply')).toBeTruthy()
  })
})
