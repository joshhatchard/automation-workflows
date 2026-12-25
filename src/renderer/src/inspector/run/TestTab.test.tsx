// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Run, StartRunOptions, Workflow } from '@shared/types'
import { buildReelsWorkflow } from '@shared/templates/reels'

const started: StartRunOptions[] = []
const api = {
  workflows: { save: vi.fn(async (w: Workflow) => w), list: vi.fn(async () => []) },
  ai: { providers: vi.fn(async () => []), models: vi.fn(async () => []) },
  skills: { list: vi.fn(async () => []) },
  tools: { list: vi.fn(async () => []) },
  runs: {
    start: vi.fn(async (_id: string, opts: StartRunOptions) => {
      started.push(opts)
      return 'test-run'
    }),
    get: vi.fn(async (): Promise<Run | null> => null),
    list: vi.fn(async () => [])
  }
}
vi.mock('@/lib/api', () => ({ api }))

const { useWorkflowStore } = await import('@/store/workflow-store')
const { useRunStore } = await import('@/store/run-store')
const { Inspector } = await import('../Inspector')

let wf: Workflow
const node = (key: string) => wf.nodes.find((n) => n.key === key)!

beforeEach(() => {
  started.length = 0
  wf = buildReelsWorkflow()
  useWorkflowStore.setState({ workflow: wf, selectedNodeIds: [], dirty: false })
  useRunStore.setState({ runs: {}, activeRunId: null, dryRun: false, dryRunIds: [] })
})
afterEach(() => cleanup())

describe('Test tab', () => {
  it('runs just this step with the samples and start inputs it uses', async () => {
    render(<Inspector />)
    act(() => useWorkflowStore.getState().select([node('write_hooks_for_my_account').id]))
    fireEvent.click(screen.getByRole('tab', { name: 'Test' }))

    fireEvent.change(screen.getByLabelText('Your niche'), { target: { value: 'founders' } })
    fireEvent.change(screen.getByLabelText('Text result'), {
      target: { value: 'Pattern: POV' }
    })
    fireEvent.click(screen.getByLabelText(/Dry run/))
    fireEvent.click(screen.getByRole('button', { name: /Test this step/ }))

    await waitFor(() => expect(started).toHaveLength(1))
    const opts = started[0]!
    expect(opts.testNodeId).toBe(node('write_hooks_for_my_account').id)
    expect(opts.dryRun).toBe(true)
    expect(opts.triggerInputs).toMatchObject({ niche: 'founders' })
    expect(opts.sampleOutputs?.break_down_the_hooks).toEqual({
      text: 'Pattern: POV',
      artifacts: []
    })
    expect(opts.sampleOutputs?.start?.text).toContain('Your niche: founders')
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: /Output/ }).getAttribute('aria-selected')).toBe('true')
    )
    expect(useRunStore.getState().activeRunId).toBe('test-run')
    expect(useRunStore.getState().dryRunIds).toEqual(['test-run'])
  })

  it('stops on sample data that isn’t valid JSON', async () => {
    render(<Inspector />)
    act(() => useWorkflowStore.getState().select([node('break_down_the_hooks').id]))
    fireEvent.click(screen.getByRole('tab', { name: 'Test' }))
    fireEvent.change(screen.getAllByLabelText('Data (JSON)')[0]!, { target: { value: '{' } })
    fireEvent.click(screen.getByRole('button', { name: /Test this step/ }))
    expect(await screen.findByText(/isn’t valid JSON yet/)).toBeTruthy()
    expect(started).toHaveLength(0)
  })

  it('explains that the start step and notes have nothing to test', () => {
    render(<Inspector />)
    act(() => useWorkflowStore.getState().select([node('start').id]))
    fireEvent.click(screen.getByRole('tab', { name: 'Test' }))
    expect(screen.getByText(/Test the step after it/)).toBeTruthy()
  })
})
