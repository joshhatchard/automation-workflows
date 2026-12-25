// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Run, ToolDefinition, Workflow } from '@shared/types'
import { buildReelsWorkflow } from '@shared/templates/reels'

const tools: ToolDefinition[] = [
  {
    id: 'web_search',
    name: 'Web search',
    description: 'Search the web.',
    category: 'web',
    source: 'builtin',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
    available: true
  },
  {
    id: 'video_frames',
    name: 'Extract frames',
    description: 'Pull frames.',
    category: 'media',
    source: 'builtin',
    inputSchema: {
      type: 'object',
      properties: { urls: { type: 'array' }, everySeconds: { type: 'number' } }
    },
    available: false,
    reason: 'ffmpeg isn’t installed.'
  }
]

const api = {
  workflows: { save: vi.fn(async (w: Workflow) => w), list: vi.fn(async () => []) },
  ai: {
    providers: vi.fn(async () => [
      { id: 'claude-code', label: 'Claude Code', available: true },
      { id: 'mock', label: 'Dry run (no AI)', available: true }
    ])
  },
  skills: {
    list: vi.fn(async () => [
      {
        id: 'hooks',
        name: 'Hook writing',
        description: 'Write scroll-stopping hooks.',
        instructions: '',
        source: 'builtin',
        updatedAt: 'x'
      }
    ])
  },
  tools: { list: vi.fn(async () => tools) },
  runs: { retryNode: vi.fn(async () => {}) },
  artifacts: {
    list: vi.fn(async () => [
      {
        id: 'a1',
        workflowId: 'w',
        runId: 'run1',
        nodeId: 'n',
        name: 'scripts.md',
        kind: 'markdown',
        mimeType: 'text/markdown',
        createdAt: 'x'
      }
    ]),
    read: vi.fn(async () => ({ text: '# Hooks\n\nFirst hook' })),
    open: vi.fn(),
    reveal: vi.fn()
  }
}
vi.mock('@/lib/api', () => ({ api }))

const { useWorkflowStore } = await import('@/store/workflow-store')
const { useRunStore } = await import('@/store/run-store')
const { useCatalogStore } = await import('./catalog-store')
const { Inspector } = await import('./Inspector')

let wf: Workflow
const node = (key: string) =>
  useWorkflowStore.getState().workflow!.nodes.find((n) => n.key === key)!
const select = (key: string) => act(() => useWorkflowStore.getState().select([node(key).id]))

beforeEach(() => {
  wf = buildReelsWorkflow()
  useWorkflowStore.setState({ workflow: wf, selectedNodeIds: [], dirty: false })
  useRunStore.setState({ runs: {}, activeRunId: null })
  useCatalogStore.setState({ loaded: false, loading: false, providers: [], skills: [], tools: [] })
})
afterEach(() => cleanup())

describe('Inspector', () => {
  it('asks for a selection, and handles several', () => {
    render(<Inspector />)
    expect(screen.getByText('Select a step to see its setup.')).toBeTruthy()
    act(() => useWorkflowStore.getState().select([wf.nodes[0]!.id, wf.nodes[1]!.id]))
    expect(screen.getByText(/2 steps selected/)).toBeTruthy()
  })

  it('edits an agent’s name, instructions and model through the store', async () => {
    render(<Inspector />)
    select('write_scripts')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Scripts' } })
    expect(node('write_scripts').label).toBe('Scripts')

    fireEvent.change(screen.getByLabelText('Role and instructions'), {
      target: { value: 'Be brief.' }
    })
    const n = node('write_scripts')
    expect(n.kind === 'agent' && n.config.instructions).toBe('Be brief.')

    await screen.findByRole('option', { name: 'Dry run (no AI)' })
    fireEvent.change(screen.getByLabelText('Runs on'), { target: { value: 'mock' } })
    const m = node('write_scripts')
    expect(m.kind === 'agent' && m.config.model.provider).toBe('mock')
  })

  it('validates the key and renames references when it changes', () => {
    render(<Inspector />)
    select('find_similar_viral_reels')
    const key = screen.getByLabelText('Key')
    fireEvent.change(key, { target: { value: 'write_scripts' } })
    expect(screen.getByRole('alert').textContent).toMatch(/already uses/)
    fireEvent.change(key, { target: { value: 'find_reels' } })
    fireEvent.keyDown(key, { key: 'Enter' })
    expect(node('find_reels')).toBeTruthy()
    const pick = node('pick_the_best_reels')
    expect(pick.kind === 'human' && pick.config.fields[0]!.optionsFrom).toBe(
      '{{steps.find_reels.json.reels}}'
    )
  })

  it('greys out unavailable tools with the reason, and toggles skills', async () => {
    render(<Inspector />)
    select('write_scripts')
    const frames = (await screen.findByText('Extract frames')).closest('label')!
    expect(frames.textContent).toMatch(/ffmpeg isn’t installed/)
    expect((frames.querySelector('input') as HTMLInputElement).disabled).toBe(true)
    fireEvent.click(screen.getByLabelText(/Hook writing/))
    const n = node('write_scripts')
    expect(n.kind === 'agent' && n.config.skills).toEqual(['hooks'])
  })

  it('inserts a variable from an earlier step', async () => {
    render(<Inspector />)
    select('write_scripts')
    const box = screen.getByLabelText('What it receives') as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: '' } })
    fireEvent.click(screen.getAllByRole('button', { name: /Variable/ })[1]!)
    fireEvent.click(
      await screen.findByRole('option', {
        name: /hooks\s*\{\{steps.choose_hooks_to_film.json.hooks\}\}/
      })
    )
    const n = node('write_scripts')
    expect(n.kind === 'agent' && n.config.inputTemplate).toBe(
      '{{steps.choose_hooks_to_film.json.hooks}}'
    )
  })

  it('warns about a reference to a later step', () => {
    render(<Inspector />)
    select('break_down_the_hooks')
    fireEvent.change(screen.getByLabelText('What it receives'), {
      target: { value: '{{steps.write_scripts.text}}' }
    })
    expect(screen.getByText(/doesn’t run before this step/)).toBeTruthy()
  })

  it('edits a human step’s form fields', () => {
    render(<Inspector />)
    select('choose_hooks_to_film')
    fireEvent.click(screen.getByRole('button', { name: /Add field/ }))
    fireEvent.change(screen.getByLabelText('Field label'), { target: { value: 'Tone' } })
    fireEvent.change(screen.getByLabelText('Field type'), { target: { value: 'choice' } })
    fireEvent.change(screen.getByLabelText('Options'), { target: { value: 'Funny\nSerious' } })
    const n = node('choose_hooks_to_film')
    expect(n.kind === 'human' && n.config.fields[1]).toEqual({
      key: 'field',
      label: 'Tone',
      type: 'choice',
      options: ['Funny', 'Serious']
    })
  })

  it('builds a params form from the tool’s schema', async () => {
    render(<Inspector />)
    select('extract_key_frames')
    expect(await screen.findByText('ffmpeg isn’t installed.')).toBeTruthy()
    const every = screen.getByLabelText('everySeconds')
    fireEvent.change(every, { target: { value: '2' } })
    const n = node('extract_key_frames')
    expect(n.kind === 'tool' && n.config.params.everySeconds).toBe(2)
    expect((screen.getByLabelText('urls') as HTMLTextAreaElement).value).toBe(
      '{{steps.pick_the_best_reels.json.picked}}'
    )
  })

  it('shows validation issues for the step', () => {
    render(<Inspector />)
    select('write_scripts')
    fireEvent.change(screen.getByLabelText('Role and instructions'), { target: { value: ' ' } })
    expect(screen.getByText(/has no instructions yet/)).toBeTruthy()
  })

  it('shows the latest run’s input, output and logs', async () => {
    const id = node('write_scripts').id
    const run: Run = {
      id: 'run1',
      workflowId: wf.id,
      workflow: wf,
      status: 'succeeded',
      startedAt: '2026-01-01T00:00:00.000Z',
      trigger: 'manual',
      nodes: {
        [id]: {
          nodeId: id,
          status: 'succeeded',
          startedAt: '2026-01-01T00:00:00.000Z',
          finishedAt: '2026-01-01T00:00:03.000Z',
          resolvedInput: { system: 'Write a script.', prompt: 'Hook: POV you forgot' },
          output: {
            text: 'SCRIPT BODY',
            artifacts: [{ id: 'a1', name: 'scripts.md', kind: 'markdown' }]
          },
          toolCalls: [
            {
              callId: 'c1',
              toolId: 'web_search',
              input: { query: 'hooks' },
              ok: true,
              summary: '5 results',
              startedAt: '2026-01-01T00:00:01.000Z'
            }
          ],
          logs: [{ at: '2026-01-01T00:00:01.000Z', level: 'warn', message: 'Slow answer' }],
          usage: { costUsd: 0.25 },
          attempt: 1
        }
      }
    }
    useRunStore.setState({ runs: { run1: run }, activeRunId: 'run1' })
    render(<Inspector />)
    select('write_scripts')
    expect(screen.getByText('Done')).toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: 'Input' }))
    expect(screen.getByText('Hook: POV you forgot')).toBeTruthy()
    expect(screen.getByText('Write a script.')).toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: /Output/ }))
    expect(screen.getByText('SCRIPT BODY')).toBeTruthy()
    const file = screen.getByRole('button', { name: 'scripts.md' })
    await waitFor(() => expect((file as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(file)
    await waitFor(() => expect(screen.getByText('First hook')).toBeTruthy())
    expect(api.artifacts.list).toHaveBeenCalledWith({ runId: 'run1', nodeId: id })

    fireEvent.click(screen.getByRole('tab', { name: 'Logs' }))
    expect(screen.getByText('Slow answer')).toBeTruthy()
    expect(screen.getByText('web_search')).toBeTruthy()
    expect(screen.getByText('3.0 s')).toBeTruthy()
    expect(screen.getByText('$0.25')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Run again from here/ }))
    expect(api.runs.retryNode).toHaveBeenCalledWith('run1', id)
  })

  it('shows live text while a step runs and ignores runs of other workflows', () => {
    const id = node('write_scripts').id
    const base: Run = {
      id: 'r',
      workflowId: wf.id,
      workflow: wf,
      status: 'running',
      startedAt: 'x',
      trigger: 'manual',
      nodes: {
        [id]: {
          nodeId: id,
          status: 'running',
          streamText: 'Half a scr',
          toolCalls: [],
          logs: [],
          attempt: 1
        }
      }
    }
    useRunStore.setState({ runs: { r: base }, activeRunId: 'r' })
    render(<Inspector />)
    select('write_scripts')
    fireEvent.click(screen.getByRole('tab', { name: /Output/ }))
    expect(screen.getByText('Half a scr')).toBeTruthy()
    act(() => useRunStore.setState({ runs: { r: { ...base, workflowId: 'other' } } }))
    expect(screen.getByText(/Run the workflow to see/)).toBeTruthy()
  })
})
