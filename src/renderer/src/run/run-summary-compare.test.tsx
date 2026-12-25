// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Artifact, Run, Workflow } from '@shared/types'
import { createMockApi } from '@/lib/mock-api'

const mock = vi.hoisted(() => ({ api: null as unknown as ReturnType<typeof createMockApi> }))
vi.mock('@/lib/api', () => ({
  get api() {
    return mock.api
  }
}))

const { setRunNotifier, useRunStore } = await import('@/store/run-store')
const { useWorkflowStore } = await import('@/store/workflow-store')
const { useUiStore } = await import('@/store/ui-store')
const { RunPanel } = await import('./RunPanel')
const { summaryHeadline } = await import('./RunSummary')
const { makeRun, makeWorkflow, stepId } = await import('./test-fixtures')

const initialRuns = useRunStore.getState()

function finished(run: Run, outputs: Record<string, string>, patch: Partial<Run> = {}): Run {
  const nodes = { ...run.nodes }
  for (const n of run.workflow.nodes) {
    if (n.kind === 'note') continue
    nodes[n.id] = {
      nodeId: n.id,
      status: 'succeeded',
      toolCalls: [],
      logs: [],
      attempt: 1,
      startedAt: run.startedAt,
      finishedAt: run.startedAt,
      usage: n.kind === 'agent' ? { costUsd: 0.02 } : undefined,
      output: { text: outputs[n.label] ?? '', artifacts: [] }
    }
  }
  return {
    ...run,
    status: 'succeeded',
    finishedAt: new Date(Date.parse(run.startedAt) + 72_000).toISOString(),
    nodes,
    ...patch
  }
}

function artifact(run: Run, wf: Workflow, label: string, name: string): Artifact {
  return {
    id: `${run.id}-${name}`,
    workflowId: wf.id,
    runId: run.id,
    nodeId: stepId(wf, label),
    name,
    kind: 'markdown',
    mimeType: 'text/markdown',
    preview: `# ${name}`,
    createdAt: run.startedAt
  }
}

beforeEach(() => {
  mock.api = createMockApi()
  useRunStore.setState({
    ...initialRuns,
    runs: {},
    history: {},
    activeRunId: null,
    dryRunIds: [],
    humanInput: null,
    compare: null,
    error: null
  })
  useUiStore.setState({ view: 'canvas', libraryFocus: null })
  setRunNotifier(() => {})
})
afterEach(() => cleanup())

describe('run summary', () => {
  it('words the ending plainly', () => {
    const wf = makeWorkflow()
    const run = finished(makeRun(wf), {})
    expect(summaryHeadline(run)).toBe('Done in 1m 12s')
    expect(summaryHeadline({ ...run, status: 'cancelled' })).toBe('Stopped after 1m 12s')
    const failed = { ...run, status: 'failed' as const, nodes: { ...run.nodes } }
    failed.nodes[stepId(wf, 'Find ideas')] = {
      ...failed.nodes[stepId(wf, 'Find ideas')]!,
      status: 'failed'
    }
    expect(summaryHeadline(failed)).toBe('Failed at Find ideas')
  })

  it('shows time, cost and files grouped by step, and links to the Library', async () => {
    const wf = makeWorkflow()
    const run = finished(makeRun(wf), { 'Find ideas': 'ideas' })
    const files = [
      artifact(run, wf, 'Save', 'scripts.md'),
      artifact(run, wf, 'Find ideas', 'ideas.md')
    ]
    mock.api.artifacts.list = vi.fn(async () => files)
    const open = vi.fn(async () => {})
    mock.api.artifacts.open = open
    useWorkflowStore.setState({ workflow: wf })
    useRunStore.setState({ runs: { [run.id]: run }, activeRunId: run.id })
    render(<RunPanel />)

    const summary = await screen.findByTestId('run-summary')
    expect(within(summary).getByText('Done in 1m 12s')).toBeTruthy()
    expect(within(summary).getByText('4 done')).toBeTruthy()
    expect(within(summary).getByText('$0.020')).toBeTruthy()
    await within(summary).findByText('2 files')
    // grouped in step order: Find ideas before Save
    const names = within(summary)
      .getAllByTitle(/^Open /)
      .map((b) => b.getAttribute('title'))
    expect(names).toEqual(['Open ideas.md', 'Open scripts.md'])
    fireEvent.click(within(summary).getByTitle('Open scripts.md'))
    expect(open).toHaveBeenCalledWith(`${run.id}-scripts.md`)

    fireEvent.click(within(summary).getByRole('button', { name: /see in library/i }))
    expect(useUiStore.getState()).toMatchObject({
      view: 'library',
      libraryFocus: { workflowId: wf.id, runId: run.id }
    })
  })

  it('switches to the summary when the run ends while you watch', async () => {
    const wf = makeWorkflow()
    useWorkflowStore.setState({ workflow: wf })
    useRunStore.setState({ runs: { 'run-1': makeRun(wf) }, activeRunId: 'run-1' })
    render(<RunPanel />)
    expect(screen.queryByRole('tab', { name: /summary/i })).toBeNull()
    useRunStore.getState().handle({
      type: 'run.status',
      runId: 'run-1',
      status: 'succeeded',
      at: '2026-12-25T10:01:00Z'
    })
    expect(await screen.findByTestId('run-summary')).toBeTruthy()
  })
})

describe('compare runs', () => {
  it('opens from the summary and diffs the steps that changed', async () => {
    const wf = makeWorkflow()
    const older = finished(makeRun(wf, { id: 'old', startedAt: '2026-12-24T10:00:00Z' }), {
      'Find ideas': 'Desk setup\nCoffee hack'
    })
    const newer = finished(makeRun(wf, { id: 'new', startedAt: '2026-12-25T10:00:00Z' }), {
      'Find ideas': 'Desk setup\nMorning routine'
    })
    mock.api = createMockApi({ workflows: [wf], runs: [older, newer] })
    useWorkflowStore.setState({ workflow: wf })
    useRunStore.setState({ runs: { new: newer }, activeRunId: 'new' })
    await useRunStore.getState().loadHistory(wf.id)
    render(<RunPanel />)

    fireEvent.click(await screen.findByRole('button', { name: /compare with the last run/i }))
    const dialog = await screen.findByRole('dialog', { name: 'Compare runs' })
    expect(useRunStore.getState().compare).toEqual({ a: 'old', b: 'new' })
    // only the changed step is listed, opened with its diff
    expect(within(dialog).getByText(/only steps that changed \(1 of 4\)/i)).toBeTruthy()
    const lines = [...dialog.querySelectorAll('[data-kind]')].map(
      (el) => `${el.getAttribute('data-kind')}:${el.textContent?.replace(/^[+−]/, '')}`
    )
    expect(lines).toEqual(['same:Desk setup', 'removed:Coffee hack', 'added:Morning routine'])

    fireEvent.click(within(dialog).getByRole('checkbox'))
    expect(within(dialog).getAllByText('Same')).toHaveLength(3)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(useRunStore.getState().compare).toBeNull()
  })

  it('says so when nothing changed', async () => {
    const wf = makeWorkflow()
    const a = finished(makeRun(wf, { id: 'a', startedAt: '2026-12-24T10:00:00Z' }), {})
    const b = finished(makeRun(wf, { id: 'b', startedAt: '2026-12-25T10:00:00Z' }), {})
    useWorkflowStore.setState({ workflow: wf })
    useRunStore.setState({ runs: { a, b }, activeRunId: 'b' })
    render(<RunPanel />)
    await useRunStore.getState().openCompare('b', 'a')
    expect(useRunStore.getState().compare).toEqual({ a: 'a', b: 'b' })
    expect(await screen.findByText(/every step gave the same result/i)).toBeTruthy()
  })
})

describe('badge', () => {
  it('counts runs waiting for you, and clears when they move on', async () => {
    const wf = makeWorkflow()
    const waiting = makeRun(wf, { id: 'w', status: 'waiting' })
    mock.api = createMockApi({ workflows: [wf], runs: [waiting] })
    const setBadge = vi.fn(async () => {})
    mock.api.app.setBadge = setBadge
    await useRunStore.getState().syncWaiting()
    expect(useRunStore.getState().runs.w).toBeDefined()
    expect(setBadge).toHaveBeenLastCalledWith(1)
    useRunStore.getState().handle({ type: 'run.status', runId: 'w', status: 'running', at: 'x' })
    await waitFor(() => expect(setBadge).toHaveBeenLastCalledWith(0))
  })
})
