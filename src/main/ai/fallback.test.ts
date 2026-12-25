import { describe, expect, it } from 'vitest'
import type { AiEvent, AiProvider, AiRequest, AiSettings } from '@shared/types'
import { ApiKeyFallback } from './fallback'

function scripted(id: AiProvider['id'], events: AiEvent[], seen?: AiRequest[]): AiProvider {
  return {
    id,
    label: id === 'claude-code' ? 'Claude Code' : id,
    detect: async () => ({ id, label: id, available: true }),
    async *run(req) {
      seen?.push(req)
      for (const e of events) yield e
    }
  }
}

const limit: AiEvent = {
  type: 'error',
  code: 'usage_limit',
  message: 'limit',
  retryAt: '2026-12-25T15:45:00.000Z'
}
const done: AiEvent = { type: 'done', text: 'from the API' }

async function collect(p: AiProvider, req: Partial<AiRequest> = {}): Promise<AiEvent[]> {
  const out: AiEvent[] = []
  for await (const e of p.run(
    { prompt: 'x', outputFormat: 'text', ...req },
    { signal: new AbortController().signal }
  ))
    out.push(e)
  return out
}

const deps = (fallbackToApiKey: boolean, key = true) => ({
  getSettings: async (): Promise<AiSettings> => ({
    defaultProvider: 'claude-code',
    anthropicKeySet: key,
    fallbackToApiKey
  }),
  hasKey: async () => key
})

describe('ApiKeyFallback', () => {
  it('passes the limit on when the fallback is off (so the engine can pause)', async () => {
    const api: AiRequest[] = []
    const p = new ApiKeyFallback(
      scripted('claude-code', [limit]),
      scripted('anthropic', [done], api),
      deps(false)
    )
    expect(await collect(p)).toEqual([limit])
    expect(api).toHaveLength(0)
  })

  it('passes the limit on when no key is saved', async () => {
    const p = new ApiKeyFallback(
      scripted('claude-code', [limit]),
      scripted('anthropic', [done]),
      deps(true, false)
    )
    expect(await collect(p)).toEqual([limit])
  })

  it('runs the step again on the API key, keeping Claude model names', async () => {
    const api: AiRequest[] = []
    const p = new ApiKeyFallback(
      scripted('claude-code', [{ type: 'text', delta: 'partial' }, limit]),
      scripted('anthropic', [done], api),
      deps(true)
    )
    const events = await collect(p, { model: 'sonnet' })
    expect(events[0]).toEqual({ type: 'text', delta: 'partial' })
    expect(events[1]).toMatchObject({ type: 'text', delta: expect.stringMatching(/API key/) })
    expect(events.at(-1)).toEqual(done)
    expect(api[0]?.model).toBe('sonnet')
  })

  it('drops Codex model names on the way to the API', async () => {
    const api: AiRequest[] = []
    const p = new ApiKeyFallback(
      scripted('codex', [limit]),
      scripted('anthropic', [done], api),
      deps(true)
    )
    await collect(p, { model: 'gpt-5-codex' })
    expect(api[0]?.model).toBeUndefined()
  })

  it('leaves other errors and successes untouched', async () => {
    const other: AiEvent = { type: 'error', code: 'rate_limit', message: 'busy' }
    const p = new ApiKeyFallback(
      scripted('claude-code', [other]),
      scripted('anthropic', [done]),
      deps(true)
    )
    expect(await collect(p)).toEqual([other])
    const ok = new ApiKeyFallback(
      scripted('claude-code', [done]),
      scripted('anthropic', []),
      deps(true)
    )
    expect(await collect(ok)).toEqual([done])
  })

  it('keeps the wrapped provider’s identity and extras', async () => {
    const base = scripted('claude-code', [])
    const withExtras = {
      ...base,
      test: async () => ({ ok: true, message: 'm' }),
      models: async () => [{ id: '', label: 'Default' }]
    }
    const p = new ApiKeyFallback(withExtras, scripted('anthropic', []), deps(true))
    expect(p.id).toBe('claude-code')
    expect(await p.test?.()).toEqual({ ok: true, message: 'm' })
    expect(await p.models?.()).toEqual([{ id: '', label: 'Default' }])
  })
})
