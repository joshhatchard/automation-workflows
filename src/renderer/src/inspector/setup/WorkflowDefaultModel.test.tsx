// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Workflow } from '@shared/types'
import { buildReelsWorkflow } from '@shared/templates/reels'

vi.mock('@/lib/api', () => ({
  api: {
    workflows: { save: vi.fn(async (w: Workflow) => w), list: vi.fn(async () => []) },
    ai: {
      providers: vi.fn(async () => [
        { id: 'claude-code', label: 'Claude Code', available: true },
        { id: 'codex', label: 'Codex', available: true }
      ]),
      models: vi.fn(async () => [{ id: '', label: 'Default' }]),
      getSettings: vi.fn(async () => ({
        defaultProvider: 'codex',
        defaultModel: 'gpt-5-codex',
        anthropicKeySet: false
      }))
    },
    skills: { list: vi.fn(async () => []) },
    tools: { list: vi.fn(async () => []) }
  }
}))
const { useWorkflowStore } = await import('@/store/workflow-store')
const { useCatalogStore } = await import('../catalog-store')
const { Inspector } = await import('../Inspector')

const node = (key: string) =>
  useWorkflowStore.getState().workflow!.nodes.find((n) => n.key === key)!
const model = (key: string) => {
  const n = node(key)
  if (n.kind !== 'agent') throw new Error('not an agent')
  return n.config.model
}

beforeEach(() => {
  useWorkflowStore.setState({ workflow: buildReelsWorkflow(), selectedNodeIds: [], dirty: false })
  useCatalogStore.setState({ loaded: false, loading: false, providers: [], settings: null })
})
afterEach(() => cleanup())

describe('workflow default model', () => {
  it('lets a step use the workflow default, falling back to Settings', async () => {
    render(<Inspector />)
    act(() => useWorkflowStore.getState().select([node('write_scripts').id]))
    await screen.findByRole('option', { name: 'Codex' })
    fireEvent.change(screen.getByLabelText('Runs on'), { target: { value: '__inherit__' } })
    expect(model('write_scripts').inherit).toBe(true)
    expect(screen.queryByLabelText('Model')).toBeNull()
    expect(await screen.findByText('Codex · gpt-5-codex')).toBeTruthy()
    expect(screen.getByText(/your default in Settings/)).toBeTruthy()
    expect(screen.getByText('Only this step uses the workflow default.')).toBeTruthy()
  })

  it('sets and clears the workflow’s own default', async () => {
    render(<Inspector />)
    act(() => useWorkflowStore.getState().select([node('write_scripts').id]))
    await screen.findByRole('option', { name: 'Codex' })
    fireEvent.change(screen.getByLabelText('Runs on'), { target: { value: '__inherit__' } })
    fireEvent.change(screen.getByLabelText('Workflow default'), {
      target: { value: 'claude-code' }
    })
    expect(useWorkflowStore.getState().workflow!.defaultModel).toEqual({ provider: 'claude-code' })
    expect(screen.getByText(/this workflow’s default/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'opus' } })
    expect(useWorkflowStore.getState().workflow!.defaultModel).toEqual({
      provider: 'claude-code',
      model: 'opus'
    })
    expect(screen.getByText('Claude Code · opus')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(useWorkflowStore.getState().workflow!.defaultModel).toBeUndefined()
  })

  it('names a provider again when one is picked', async () => {
    render(<Inspector />)
    act(() => useWorkflowStore.getState().select([node('write_scripts').id]))
    await screen.findByRole('option', { name: 'Codex' })
    fireEvent.change(screen.getByLabelText('Runs on'), { target: { value: '__inherit__' } })
    fireEvent.change(screen.getByLabelText('Runs on'), { target: { value: 'codex' } })
    expect(model('write_scripts')).toEqual({ provider: 'codex' })
  })
})
