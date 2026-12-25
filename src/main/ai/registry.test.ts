import { describe, expect, it } from 'vitest'
import type { AiSettings } from '@shared/types'
import { DefaultProviderRegistry, DEFAULT_AI_SETTINGS } from './registry'
import { MockProvider } from './providers/mock'

function registry() {
  let settings: AiSettings = { ...DEFAULT_AI_SETTINGS }
  let key: string | null = null
  return new DefaultProviderRegistry(
    {
      get: async () => settings,
      set: async (p) => (settings = { ...settings, ...p })
    },
    { get: async () => key, set: async (v) => void (key = v) }
  )
}

describe('DefaultProviderRegistry', () => {
  it('registers the real providers and the dry run', () => {
    expect(
      registry()
        .list()
        .map((p) => p.id)
    ).toEqual(['claude-code', 'codex', 'anthropic', 'mock'])
  })

  it('routes test and models through the provider', async () => {
    const r = registry()
    expect(await r.test('anthropic')).toEqual({
      ok: false,
      message: 'No Anthropic API key saved. Add one in Settings.'
    })
    await r.setAnthropicKey('sk-x')
    expect((await r.settings.get()).anthropicKeySet).toBe(true)
    expect(await r.test('mock')).toEqual({ ok: true, message: 'Built in' })
    expect(await r.models('mock')).toEqual([{ id: '', label: 'Default' }])
    expect((await r.models('claude-code'))[0]?.id).toBe('')
  })

  it('accepts injected providers for tests', () => {
    const r = new DefaultProviderRegistry(
      { get: async () => DEFAULT_AI_SETTINGS, set: async () => DEFAULT_AI_SETTINGS },
      { get: async () => null, set: async () => {} },
      [new MockProvider()]
    )
    expect(r.list()).toHaveLength(1)
  })
})
