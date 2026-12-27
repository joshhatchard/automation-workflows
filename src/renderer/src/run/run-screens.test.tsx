// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Workflow } from '@shared/types'
import { createMockApi } from '@/lib/mock-api'

const mock = vi.hoisted(() => ({ api: null as unknown as ReturnType<typeof createMockApi> }))
vi.mock('@/lib/api', () => ({
  get api() {
    return mock.api
  }
}))

const { setRunNotifier, useRunStore } = await import('@/store/run-store')
const { useWorkflowStore } = await import('@/store/workflow-store')
const { RunControls } = await import('./RunControls')
const { RunPanel } = await import('./RunPanel')
const { filePath, FieldInput } = await import('./fields')
const { eventsToWaiting, makeRun, makeWorkflow, stepId } = await import('./test-fixtures')

const initialRuns = useRunStore.getState()

function withStartInputs(wf: Workflow): Workflow {
  return {
    ...wf,
    nodes: wf.nodes.map((n) =>
      n.kind === 'trigger'
        ? {
            ...n,
            config: {
              type: 'manual' as const,
              inputs: [{ key: 'niche', label: 'Niche', type: 'text' as const, required: true }]
            }
          }
        : n
    )
  }
}

function openWorkflow(wf: Workflow): void {
  useWorkflowStore.setState({ workflow: wf, dirty: false, selectedNodeIds: [] })
}

/** Puts the fixture run, waiting on "Pick ideas", in the store as the active run. */
function waitingRun(wf: Workflow): void {
  useRunStore.setState({ runs: { 'run-1': makeRun(wf) }, activeRunId: 'run-1' })
  for (const e of eventsToWaiting(wf)) useRunStore.getState().handle(e)
}

const reviewOptions = [
  {
    id: 'one',
    title: 'First script',
    premise: 'You build the wrong thing.',
    judge: 'The ending lands.',
    script: 'Line one.\nLine two.\nLine three.'
  },
  {
    id: 'two',
    title: 'Second script',
    premise: 'You ask polite friends.',
    judge: 'The setup is clear.',
    script: 'Another line.\nAnd another.\nThe ending.'
  }
]

function reviewWaiting(runId = 'run-1'): Workflow {
  const wf = makeWorkflow()
  const human = wf.nodes.find((node) => node.kind === 'human')!
  if (human.kind === 'human') {
    human.config = {
      instructions: 'Approve or reject every script.',
      showUpstream: false,
      fields: [{ key: 'choices', label: 'Scripts', type: 'review', required: true }]
    }
  }
  useRunStore.setState({ runs: { [runId]: makeRun(wf, { id: runId }) }, activeRunId: runId })
  for (const event of eventsToWaiting(wf, runId)) useRunStore.getState().handle(event)
  useRunStore.getState().handle({
    type: 'node.waiting_input',
    runId,
    nodeId: human.id,
    request: {
      nodeId: human.id,
      instructions: 'Approve or reject every script.',
      fields: [{ key: 'choices', label: 'Scripts', type: 'review', required: true, reviewOptions }],
      upstream: {}
    }
  })
  return wf
}

beforeEach(() => {
  mock.api = createMockApi()
  useRunStore.setState({
    ...initialRuns,
    runs: {},
    history: {},
    activeRunId: null,
    dryRun: false,
    dryRunIds: [],
    humanInput: null,
    error: null
  })
  setRunNotifier(() => {})
})
afterEach(() => cleanup())

describe('RunControls', () => {
  it('asks for start inputs, then starts a dry run with them', async () => {
    const wf = withStartInputs(makeWorkflow())
    const run = makeRun(wf)
    mock.api = createMockApi({ workflows: [wf], runs: [run] })
    const start = vi.fn(async () => run.id)
    mock.api.runs.start = start
    openWorkflow(wf)
    render(<RunControls />)

    fireEvent.click(screen.getByRole('button', { name: /dry run/i }))
    fireEvent.click(screen.getByRole('button', { name: /^run$/i }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/no ai calls/i)).toBeTruthy()

    fireEvent.click(within(dialog).getByRole('button', { name: /start/i }))
    expect(within(dialog).getByRole('alert').textContent).toBe('This one is needed.')
    expect(start).not.toHaveBeenCalled()

    fireEvent.change(within(dialog).getByLabelText(/niche/i), {
      target: { value: 'desk setups' }
    })
    fireEvent.click(within(dialog).getByRole('button', { name: /start/i }))
    await waitFor(() =>
      expect(start).toHaveBeenCalledWith(wf.id, {
        triggerInputs: { niche: 'desk setups' },
        dryRun: true
      })
    )
    expect(screen.queryByRole('dialog')).toBeNull()
    // the run is active and still going, so Stop replaces Run
    expect(await screen.findByRole('button', { name: /stop/i })).toBeTruthy()
  })

  it('starts straight away when the trigger asks for nothing, and Stop cancels', async () => {
    const wf = makeWorkflow()
    const run = makeRun(wf)
    mock.api = createMockApi({ workflows: [wf], runs: [run] })
    const start = vi.fn(async () => run.id)
    const cancel = vi.fn(async () => {})
    mock.api.runs.start = start
    mock.api.runs.cancel = cancel
    openWorkflow(wf)
    render(<RunControls />)
    fireEvent.click(screen.getByRole('button', { name: /^run$/i }))
    await waitFor(() => expect(start).toHaveBeenCalledWith(wf.id, {}))
    fireEvent.click(await screen.findByRole('button', { name: /stop/i }))
    await waitFor(() => expect(cancel).toHaveBeenCalledWith(run.id))
  })

  it('lists past runs and switches between them', async () => {
    const wf = makeWorkflow()
    const older = makeRun(wf, { id: 'a', status: 'failed', startedAt: '2026-12-24T09:00:00Z' })
    const newer = makeRun(wf, { id: 'b', status: 'succeeded', startedAt: '2026-12-25T09:00:00Z' })
    mock.api = createMockApi({ workflows: [wf], runs: [older, newer] })
    openWorkflow(wf)
    render(<RunControls />)
    await waitFor(() => expect(useRunStore.getState().activeRunId).toBe('b'))
    fireEvent.click(screen.getByRole('button', { name: /runs/i }))
    const items = await screen.findAllByRole('menuitem')
    expect(items.map((i) => i.textContent)).toEqual([
      expect.stringContaining('Done'),
      expect.stringContaining('Failed'),
      expect.stringContaining('Compare runs')
    ])
    fireEvent.click(items[1]!)
    expect(useRunStore.getState().activeRunId).toBe('a')
  })
})

describe('RunPanel and "Your turn"', () => {
  it('shows the banner, opens the panel, validates, and resumes the run', async () => {
    const wf = makeWorkflow()
    openWorkflow(wf)
    waitingRun(wf)
    const submit = vi.fn(async () => {})
    mock.api.runs.submitHumanInput = submit
    render(<RunPanel />)

    // run status chip and the waiting step both say so
    const panel = screen.getByRole('region', { name: 'Run' })
    expect(within(panel).getAllByText('Your turn')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: /your turn: pick ideas/i }))
    const dialog = await screen.findByRole('dialog')
    // upstream output beside the form, labelled with the step's name
    expect(within(dialog).getByText('Find ideas')).toBeTruthy()
    expect(within(dialog).getByText(/1\. Desk setup/)).toBeTruthy()

    fireEvent.click(within(dialog).getByRole('button', { name: /continue/i }))
    expect(within(dialog).getByRole('alert').textContent).toBe('Pick at least one.')

    fireEvent.click(within(dialog).getByRole('checkbox', { name: /coffee hack/i }))
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /desk setup/i }))
    fireEvent.click(within(dialog).getByRole('button', { name: /continue/i }))
    await waitFor(() =>
      expect(submit).toHaveBeenCalledWith('run-1', stepId(wf, 'Pick ideas'), {
        picks: ['Desk setup', 'Coffee hack']
      })
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('opens from the store, as the canvas does for a waiting node', async () => {
    const wf = makeWorkflow()
    openWorkflow(wf)
    waitingRun(wf)
    render(<RunPanel />)
    act(() => {
      useRunStore.getState().openHumanInput(stepId(wf, 'Pick ideas'))
    })
    expect(await screen.findByRole('dialog')).toBeTruthy()
    // the banner hides while the panel is open
    expect(screen.queryByRole('button', { name: /your turn: pick ideas/i })).toBeNull()
  })

  it('blocks an incomplete review, then sends edits and rejection notes', async () => {
    const wf = reviewWaiting()
    openWorkflow(wf)
    const submit = vi.fn(async () => {})
    mock.api.runs.submitHumanInput = submit
    render(<RunPanel />)
    fireEvent.click(screen.getByRole('button', { name: /your turn: pick ideas/i }))
    const dialog = await screen.findByRole('dialog')

    fireEvent.click(within(dialog).getByRole('button', { name: /continue/i }))
    expect(within(dialog).getByRole('alert').textContent).toBe(
      'Choose Approve or Reject for: First script, Second script.'
    )
    expect(submit).not.toHaveBeenCalled()

    fireEvent.click(
      within(within(dialog).getByText('First script').closest('section')!).getByRole('button', {
        name: 'Approve'
      })
    )
    fireEvent.click(
      within(within(dialog).getByText('Second script').closest('section')!).getByRole('button', {
        name: 'Reject'
      })
    )
    fireEvent.change(within(dialog).getByLabelText('First script script'), {
      target: { value: 'Edited line one.\nEdited line two.' }
    })
    fireEvent.change(within(dialog).getByLabelText('Second script note'), {
      target: { value: 'Too close to the last batch.' }
    })
    fireEvent.click(within(dialog).getByRole('button', { name: /continue/i }))
    await waitFor(() =>
      expect(submit).toHaveBeenCalledWith('run-1', stepId(wf, 'Pick ideas'), {
        choices: [
          {
            id: 'one',
            script: 'Edited line one.\nEdited line two.',
            note: '',
            status: 'approved'
          },
          {
            id: 'two',
            script: reviewOptions[1]!.script,
            note: 'Too close to the last batch.',
            status: 'rejected'
          }
        ]
      })
    )
  })

  it('keeps a review draft when closed, but never gives it to another run', async () => {
    const first = reviewWaiting()
    openWorkflow(first)
    render(<RunPanel />)
    fireEvent.click(screen.getByRole('button', { name: /your turn: pick ideas/i }))
    let dialog = await screen.findByRole('dialog')
    fireEvent.click(
      within(within(dialog).getByText('First script').closest('section')!).getByRole('button', {
        name: 'Approve'
      })
    )
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    fireEvent.click(screen.getByRole('button', { name: /your turn: pick ideas/i }))
    dialog = await screen.findByRole('dialog')
    expect(
      within(within(dialog).getByText('First script').closest('section')!)
        .getByRole('button', { name: 'Approve' })
        .getAttribute('aria-pressed')
    ).toBe('true')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))

    const second = reviewWaiting('run-2')
    openWorkflow(second)
    act(() => {
      useRunStore.getState().openHumanInput(stepId(second, 'Pick ideas'), 'run-2')
    })
    dialog = await screen.findByRole('dialog')
    expect(
      within(dialog).getAllByRole('button', { name: 'Approve' })[0]!.getAttribute('aria-pressed')
    ).toBe('false')
  })

  it('shows the live log, totals, and a retry for a failed step', async () => {
    const wf = makeWorkflow()
    openWorkflow(wf)
    useRunStore.setState({ runs: { 'run-1': makeRun(wf) }, activeRunId: 'run-1' })
    const agent = stepId(wf, 'Find ideas')
    const s = useRunStore.getState()
    for (const e of eventsToWaiting(wf).slice(0, 7)) s.handle(e)
    s.handle({
      type: 'node.status',
      runId: 'run-1',
      nodeId: agent,
      status: 'failed',
      at: '2026-12-25T10:00:06Z',
      error: 'Claude Code not found'
    })
    s.handle({
      type: 'run.status',
      runId: 'run-1',
      status: 'failed',
      at: '2026-12-25T10:00:07Z',
      error: 'A step failed'
    })
    const retry = vi.fn(async () => {})
    mock.api.runs.retryNode = retry
    render(<RunPanel />)

    const panel = screen.getByRole('region', { name: 'Run' })
    // a finished run opens on its summary
    expect(
      within(panel)
        .getByRole('tab', { name: /summary/i })
        .getAttribute('aria-selected')
    ).toBe('true')
    fireEvent.click(within(panel).getByRole('tab', { name: /steps/i }))
    expect(within(panel).getByText(/1\/4 steps · 7\.0s · \$0\.012/)).toBeTruthy()
    expect(within(panel).getByText('Claude Code not found')).toBeTruthy()
    fireEvent.click(within(panel).getByRole('button', { name: /run find ideas again/i }))
    await waitFor(() => expect(retry).toHaveBeenCalledWith('run-1', agent))

    fireEvent.click(within(panel).getByRole('tab', { name: /log/i }))
    const log = screen.getByTestId('run-log')
    expect(log.textContent).toContain('Used web_search: 8 results')
    expect(log.textContent).toContain('Run failed: A step failed')
  })

  it('hides when the active run belongs to another workflow', () => {
    const wf = makeWorkflow()
    waitingRun(wf)
    openWorkflow(makeWorkflow())
    render(<RunPanel />)
    expect(screen.queryByRole('region', { name: 'Run' })).toBeNull()
  })
})

describe('fields', () => {
  it('uses the preload bridge for real file paths when it is there', () => {
    const file = new File(['x'], 'clip.mp4')
    expect(filePath(file)).toBe('clip.mp4')
    ;(window as unknown as { files: unknown }).files = { pathFor: () => '/Users/josh/clip.mp4' }
    expect(filePath(file)).toBe('/Users/josh/clip.mp4')
    delete (window as unknown as { files?: unknown }).files
  })

  it('adds dropped files and removes them again', () => {
    const onChange = vi.fn()
    const field = { key: 'f', label: 'Clips', type: 'file' as const }
    const { rerender } = render(<FieldInput field={field} value={[]} onChange={onChange} />)
    fireEvent.change(screen.getByTestId('file-input'), {
      target: { files: [new File(['a'], 'a.mp4'), new File(['b'], 'b.mp4')] }
    })
    expect(onChange).toHaveBeenLastCalledWith(['a.mp4', 'b.mp4'])
    rerender(<FieldInput field={field} value={['a.mp4', 'b.mp4']} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove a.mp4' }))
    expect(onChange).toHaveBeenLastCalledWith(['b.mp4'])
  })
})
