// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelRef } from '@shared/types'

const api = {
  ai: {
    models: vi.fn(async (id: string) =>
      id === 'claude-code'
        ? [
            { id: '', label: 'Default' },
            { id: 'sonnet', label: 'Sonnet', description: 'Fast and capable' },
            { id: 'opus', label: 'Opus' }
          ]
        : [{ id: '', label: 'Default' }]
    )
  }
}
vi.mock('@/lib/api', () => ({ api }))
const { useCatalogStore } = await import('../catalog-store')
const { ModelPicker } = await import('./ModelPicker')

function Harness({ initial }: { initial: ModelRef }) {
  const onChange = (m: string | undefined) => {
    changes.push(m)
  }
  return <ModelPicker model={initial} onChange={onChange} />
}
let changes: (string | undefined)[] = []

beforeEach(() => {
  changes = []
  useCatalogStore.setState({ models: {} })
  api.ai.models.mockClear()
})
afterEach(() => cleanup())

describe('ModelPicker', () => {
  it('lists the provider’s models and picks one', async () => {
    render(<Harness initial={{ provider: 'claude-code' }} />)
    await screen.findByRole('option', { name: 'Sonnet' })
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'sonnet' } })
    expect(changes).toEqual(['sonnet'])
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: '' } })
    expect(changes).toEqual(['sonnet', undefined])
  })

  it('keeps a typed model that isn’t in the list, and lets you type another', async () => {
    render(<Harness initial={{ provider: 'claude-code', model: 'claude-x' }} />)
    await screen.findByRole('option', { name: 'claude-x (typed)' })
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: '__other__' } })
    const box = screen.getByLabelText('Model') as HTMLInputElement
    expect(box.tagName).toBe('INPUT')
    fireEvent.change(box, { target: { value: 'my-model' } })
    expect(changes).toEqual(['my-model'])
    fireEvent.click(screen.getByRole('button', { name: 'Pick from list' }))
    expect(screen.getByLabelText('Model').tagName).toBe('SELECT')
  })

  it('falls back to a text box when the provider lists no models', async () => {
    render(<Harness initial={{ provider: 'codex' }} />)
    await act(async () => {})
    expect(screen.getByLabelText('Model').tagName).toBe('INPUT')
  })

  it('asks each provider once', async () => {
    await Promise.all([
      useCatalogStore.getState().loadModels('claude-code'),
      useCatalogStore.getState().loadModels('claude-code')
    ])
    await useCatalogStore.getState().loadModels('claude-code')
    expect(api.ai.models).toHaveBeenCalledTimes(1)
  })
})
