// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWorkflow } from '@shared/factory'
import type { Artifact, ArtifactKind, Run, RunEvent } from '@shared/types'

const wf = createWorkflow('Reels pipeline')
const nodeId = wf.nodes[0]!.id
wf.nodes[0]!.label = 'Hook finder'
const run: Run = {
  id: 'run1',
  workflowId: wf.id,
  workflow: wf,
  status: 'succeeded',
  startedAt: '2026-12-25T00:00:00.000Z',
  nodes: {},
  trigger: 'manual'
}

let store: Artifact[] = []
const listeners = new Set<(e: RunEvent) => void>()
const api = {
  artifacts: {
    list: vi.fn(async () => store.slice()),
    read: vi.fn(async () => ({ text: 'hello', url: 'file:///x' })),
    open: vi.fn(async () => {}),
    reveal: vi.fn(async () => {}),
    pin: vi.fn(async () => {}),
    delete: vi.fn(async () => {})
  },
  workflows: {
    list: vi.fn(async () => [{ id: wf.id, name: wf.name, nodeCount: 1, updatedAt: wf.updatedAt }]),
    get: vi.fn(async (id: string) => (id === wf.id ? wf : null)),
    save: vi.fn(async (w: unknown) => w)
  },
  runs: {
    list: vi.fn(async () => [
      {
        id: 'run1',
        workflowId: wf.id,
        status: 'succeeded',
        startedAt: run.startedAt,
        artifactCount: 2
      }
    ]),
    get: vi.fn(async (id: string) => (id === 'run1' ? run : null)),
    onEvent: (l: (e: RunEvent) => void) => {
      listeners.add(l)
      return () => listeners.delete(l)
    }
  },
  app: { openExternal: vi.fn() }
}
vi.mock('@/lib/api', () => ({ api }))

const { LibraryView } = await import('./LibraryView')
const { useUiStore } = await import('@/store/ui-store')
const { useWorkflowStore } = await import('@/store/workflow-store')
const { useRunStore } = await import('@/store/run-store')

let n = 0
const art = (kind: ArtifactKind, over: Partial<Artifact> = {}): Artifact => ({
  id: `a${n++}`,
  workflowId: wf.id,
  runId: 'run1',
  nodeId,
  name: `out ${n}.${kind}`,
  kind,
  mimeType: 'x',
  preview: kind === 'markdown' ? '# Hook' : undefined,
  createdAt: new Date().toISOString(),
  ...over
})

beforeEach(() => {
  store = [
    art('markdown', { name: 'script.md' }),
    art('video', { name: 'reel.mp4' }),
    art('link', { name: 'Reference', url: 'https://youtube.com/watch?v=1', workflowId: 'gone' })
  ]
  vi.clearAllMocks()
})
afterEach(() => cleanup())

const cards = () => screen.queryAllByTestId('library-card')

describe('LibraryView', () => {
  it('shows every output in kind sections with workflow and step', async () => {
    render(<LibraryView />)
    await waitFor(() => expect(cards()).toHaveLength(3))
    expect(screen.getByRole('heading', { name: /Videos/ })).toBeTruthy()
    expect(screen.getByRole('heading', { name: /Scripts and text/ })).toBeTruthy()
    expect(screen.getByRole('heading', { name: /Links/ })).toBeTruthy()
    const script = screen.getByRole('button', { name: 'script.md' })
    await waitFor(() =>
      expect(within(script).getByText(/Reels pipeline · Hook finder/)).toBeTruthy()
    )
    expect(
      within(screen.getByRole('button', { name: 'Reference' })).getByText(/Deleted workflow/)
    ).toBeTruthy()
  })

  it('filters by kind tab, search and workflow', async () => {
    render(<LibraryView />)
    await waitFor(() => expect(cards()).toHaveLength(3))
    fireEvent.click(screen.getByRole('tab', { name: /Videos/ }))
    expect(cards().map((c) => c.getAttribute('aria-label'))).toEqual(['reel.mp4'])
    fireEvent.click(screen.getByRole('tab', { name: /All/ }))
    fireEvent.change(screen.getByLabelText('Search outputs'), { target: { value: 'script' } })
    expect(cards().map((c) => c.getAttribute('aria-label'))).toEqual(['script.md'])
    fireEvent.change(screen.getByLabelText('Search outputs'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Workflow'), { target: { value: wf.id } })
    expect(cards()).toHaveLength(2)
    await waitFor(() => expect(api.runs.list).toHaveBeenCalledWith(wf.id))
    expect(screen.getByLabelText('Run')).toBeTruthy()
  })

  it('pins from the card and shows an empty state', async () => {
    render(<LibraryView />)
    await waitFor(() => expect(cards()).toHaveLength(3))
    fireEvent.click(within(screen.getByRole('button', { name: 'reel.mp4' })).getByLabelText('Pin'))
    expect(api.artifacts.pin).toHaveBeenCalledWith(store[1]!.id, true)
    fireEvent.click(screen.getByRole('button', { name: /Pinned/ }))
    expect(cards().map((c) => c.getAttribute('aria-label'))).toEqual(['reel.mp4'])
  })

  it('opens details, deletes after a second press, and goes to the step', async () => {
    render(<LibraryView />)
    await waitFor(() => expect(cards()).toHaveLength(3))
    fireEvent.click(screen.getByRole('button', { name: 'script.md' }))
    const panel = await screen.findByRole('complementary', { name: 'Output details' })
    await waitFor(() => expect(within(panel).getByText('Hook finder')).toBeTruthy())

    fireEvent.click(within(panel).getByRole('button', { name: /Show in folder/ }))
    expect(api.artifacts.reveal).toHaveBeenCalledWith(store[0]!.id)

    fireEvent.click(within(panel).getByRole('button', { name: /Go to step/ }))
    await waitFor(() => expect(useUiStore.getState().view).toBe('canvas'))
    await waitFor(() => expect(useWorkflowStore.getState().selectedNodeIds).toEqual([nodeId]))
    expect(useRunStore.getState().activeRunId).toBe('run1')

    useUiStore.getState().setView('library')
    fireEvent.click(within(panel).getByRole('button', { name: /^Delete$/ }))
    expect(api.artifacts.delete).not.toHaveBeenCalled()
    fireEvent.click(within(panel).getByRole('button', { name: /Delete for good/ }))
    expect(api.artifacts.delete).toHaveBeenCalledWith(store[0]!.id)
    expect(screen.queryByRole('complementary', { name: 'Output details' })).toBeNull()
  })

  it('reloads when a run saves a new output', async () => {
    render(<LibraryView />)
    await waitFor(() => expect(cards()).toHaveLength(3))
    store.push(art('image', { name: 'frame.png' }))
    for (const l of listeners)
      l({
        type: 'artifact.created',
        runId: 'run1',
        nodeId,
        artifact: { id: 'x', name: 'frame.png', kind: 'image' }
      })
    await waitFor(() => expect(cards()).toHaveLength(4), { timeout: 2000 })
  })

  it('opens filtered to the workflow and run another screen asked for', async () => {
    store.push(art('image', { name: 'other-run.png', runId: 'run2' }))
    useUiStore.getState().openLibrary({ workflowId: wf.id, runId: 'run1' })
    render(<LibraryView />)
    await waitFor(() => expect(cards()).toHaveLength(2))
    expect(
      cards()
        .map((c) => c.getAttribute('aria-label'))
        .sort()
    ).toEqual(['reel.mp4', 'script.md'])
    expect(useUiStore.getState().libraryFocus).toBeNull()
    expect((screen.getByLabelText('Workflow') as HTMLSelectElement).value).toBe(wf.id)
    await waitFor(() =>
      expect((screen.getByLabelText('Run') as HTMLSelectElement).value).toBe('run1')
    )
  })

  it('says when there is nothing yet', async () => {
    store = []
    render(<LibraryView />)
    expect(await screen.findByText('Nothing here yet')).toBeTruthy()
  })
})
