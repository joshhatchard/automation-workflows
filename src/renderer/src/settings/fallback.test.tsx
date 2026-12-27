// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = {
  ai: {
    providers: vi.fn(async () => [{ id: 'claude-code', label: 'Claude Code', available: true }]),
    getSettings: vi.fn(),
    setSettings: vi.fn(),
    setAnthropicKey: vi.fn(),
    testProvider: vi.fn()
  },
  tools: { list: vi.fn(async () => []), mcpServers: vi.fn(async () => []) },
  skills: { list: vi.fn(async () => []) },
  reelEngine: { hasKey: vi.fn(async () => false), setKey: vi.fn() }
}
vi.mock('@/lib/api', () => ({ api }))
const { ProvidersPage } = await import('./ProvidersPage')

const LABEL = /When my Claude Code or Codex plan runs out, use my API key/

beforeEach(() => {
  api.ai.getSettings.mockReset()
  api.ai.setSettings.mockReset()
})
afterEach(cleanup)

describe('API key fallback switch', () => {
  it('is off and can’t be turned on without a saved key', async () => {
    api.ai.getSettings.mockResolvedValue({ defaultProvider: 'claude-code', anthropicKeySet: false })
    render(<ProvidersPage />)
    const box = (await screen.findByLabelText(LABEL)) as HTMLInputElement
    expect(box.checked).toBe(false)
    expect(box.disabled).toBe(true)
    expect(screen.getByText(/Save an API key above/)).toBeTruthy()
  })

  it('turns fallbackToApiKey on and off when a key is saved', async () => {
    api.ai.getSettings.mockResolvedValue({ defaultProvider: 'claude-code', anthropicKeySet: true })
    api.ai.setSettings.mockImplementation(async (p: object) => ({
      defaultProvider: 'claude-code',
      anthropicKeySet: true,
      ...p
    }))
    render(<ProvidersPage />)
    const box = (await screen.findByLabelText(LABEL)) as HTMLInputElement
    expect(screen.getByText(/costs money/)).toBeTruthy()
    fireEvent.click(box)
    await waitFor(() => expect(api.ai.setSettings).toHaveBeenCalledWith({ fallbackToApiKey: true }))
    await waitFor(() =>
      expect((screen.getByLabelText(LABEL) as HTMLInputElement).checked).toBe(true)
    )
    fireEvent.click(screen.getByLabelText(LABEL))
    await waitFor(() =>
      expect(api.ai.setSettings).toHaveBeenLastCalledWith({ fallbackToApiKey: undefined })
    )
  })
})
