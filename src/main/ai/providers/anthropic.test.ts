import Anthropic from '@anthropic-ai/sdk'
import type {
  BetaMessage,
  BetaMessageStreamParams,
  BetaRawMessageStreamEvent
} from '@anthropic-ai/sdk/resources/beta/messages/messages'
import { describe, expect, it } from 'vitest'
import type { AiEvent, AiRequest } from '@shared/types'
import { AnthropicProvider, estimateCost, resolveModel, type AnthropicApi } from './anthropic'
import { toolNames } from '../shared'

interface Turn {
  deltas?: BetaRawMessageStreamEvent[]
  message: Partial<BetaMessage>
}

function msg(
  content: unknown[],
  stop_reason: string,
  model = 'claude-opus-5-6'
): Partial<BetaMessage> {
  return {
    id: 'msg',
    model,
    content: content as BetaMessage['content'],
    stop_reason: stop_reason as BetaMessage['stop_reason'],
    usage: { input_tokens: 1000, output_tokens: 100 } as BetaMessage['usage']
  }
}

const textDelta = (text: string) =>
  ({
    type: 'content_block_delta',
    index: 0,
    delta: { type: 'text_delta', text }
  }) as BetaRawMessageStreamEvent

/** A fake SDK that replays turns and records every request. */
function fakeApi(turns: Turn[], opts: { listError?: Error } = {}) {
  const requests: BetaMessageStreamParams[] = []
  const api: AnthropicApi = {
    stream(params) {
      // Record a copy: the provider keeps appending to the same messages array.
      requests.push(structuredClone(params))
      const turn = turns.shift()
      if (!turn) throw new Error('unexpected extra request')
      return {
        async *[Symbol.asyncIterator]() {
          for (const d of turn.deltas ?? []) yield d
        },
        finalMessage: async () => turn.message as BetaMessage
      }
    },
    async listModels() {
      if (opts.listError) throw opts.listError
      return [
        { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6' },
        { id: 'claude-opus-5-6', label: 'Claude Opus 5.6' },
        { id: 'claude-new-model', label: 'Claude New' }
      ]
    }
  }
  return { api, requests }
}

async function run(
  provider: AnthropicProvider,
  req: Partial<AiRequest>,
  executeTool?: (id: string, input: unknown) => Promise<{ ok: boolean; content: string }>
): Promise<AiEvent[]> {
  const out: AiEvent[] = []
  for await (const e of provider.run(
    { prompt: 'Write a hook', outputFormat: 'text', ...req },
    { signal: new AbortController().signal, executeTool }
  ))
    out.push(e)
  return out
}

const withKey = (api: AnthropicApi) =>
  new AnthropicProvider({ getKey: async () => 'sk-test', api: () => api })

describe('AnthropicProvider', () => {
  it('streams text with current defaults', async () => {
    const { api, requests } = fakeApi([
      {
        deltas: [textDelta('Stop '), textDelta('scrolling.')],
        message: msg([{ type: 'text', text: 'Stop scrolling.' }], 'end_turn')
      }
    ])
    const events = await run(withKey(api), { system: 'You write hooks.' })
    expect(
      events.filter((e) => e.type === 'text').map((e) => (e as { delta: string }).delta)
    ).toEqual(['Stop ', 'scrolling.'])
    expect(events.at(-1)).toEqual({
      type: 'done',
      text: 'Stop scrolling.',
      usage: { inputTokens: 1000, outputTokens: 100, costUsd: 0.006 }
    })
    const r = requests[0]! as BetaMessageStreamParams & { fallbacks?: unknown; betas?: string[] }
    expect(r.model).toBe('claude-opus-5-6')
    expect(r.system).toBe('You write hooks.')
    expect(r.thinking).toEqual({ type: 'adaptive', display: 'summarized' })
    expect(r.output_config?.effort).toBe('medium')
    expect(r.fallbacks).toBe('default')
    expect(r.betas).toContain('server-side-fallback-2026-07-01')
    expect(r).not.toHaveProperty('tools')
  })

  it('runs the tool loop through executeTool and sends results back', async () => {
    const assistant = [
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'tool_use', id: 'tu_1', name: 'mcp_apify_search', input: { q: 'reels' } }
    ]
    const { api, requests } = fakeApi([
      { message: msg(assistant, 'tool_use') },
      { message: msg([{ type: 'text', text: 'Found 3 reels.' }], 'end_turn') }
    ])
    const calls: [string, unknown][] = []
    const events = await run(
      withKey(api),
      {
        tools: [
          {
            id: 'mcp:apify:search',
            name: 'Search',
            description: 'Find reels',
            inputSchema: { type: 'object', properties: { q: { type: 'string' } } }
          }
        ]
      },
      async (id, input) => {
        calls.push([id, input])
        return { ok: true, content: '3 results' }
      }
    )
    expect(calls).toEqual([['mcp:apify:search', { q: 'reels' }]])
    expect(events).toContainEqual({
      type: 'tool_call',
      callId: 'tu_1',
      toolId: 'mcp:apify:search',
      input: { q: 'reels' }
    })
    expect(events).toContainEqual({
      type: 'tool_result',
      callId: 'tu_1',
      ok: true,
      summary: '3 results'
    })
    expect(requests[0]!.tools?.[0]).toMatchObject({
      name: 'mcp_apify_search',
      description: 'Find reels'
    })
    // The assistant turn (thinking block included) goes back unchanged, then the results.
    const second = requests[1]!.messages
    expect(second[1]).toEqual({ role: 'assistant', content: assistant })
    expect(second[2]).toEqual({
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'tu_1', content: '3 results' }]
    })
    const done = events.at(-1)
    expect(done).toMatchObject({
      type: 'done',
      text: 'Found 3 reels.',
      usage: { inputTokens: 2000, outputTokens: 200 }
    })
  })

  it('answers unknown tools with an error result instead of running them', async () => {
    const { api, requests } = fakeApi([
      { message: msg([{ type: 'tool_use', id: 'tu_x', name: 'rm_rf', input: {} }], 'tool_use') },
      { message: msg([{ type: 'text', text: 'ok' }], 'end_turn') }
    ])
    let ran = false
    await run(withKey(api), {}, async () => {
      ran = true
      return { ok: true, content: '' }
    })
    expect(ran).toBe(false)
    expect(requests[1]!.messages[2]).toMatchObject({ content: [{ is_error: true }] })
  })

  it('uses structured outputs for JSON steps', async () => {
    const schema = {
      type: 'object',
      properties: { hooks: { type: 'array', items: { type: 'string' } } }
    }
    const { api, requests } = fakeApi([
      { message: msg([{ type: 'text', text: '{"hooks":["a"]}' }], 'end_turn') }
    ])
    const events = await run(withKey(api), { outputFormat: 'json', jsonSchema: schema })
    expect(requests[0]!.output_config?.format).toEqual({ type: 'json_schema', schema })
    expect(events.at(-1)).toMatchObject({ type: 'done', json: { hooks: ['a'] } })
  })

  it('retries once when the output misses the schema', async () => {
    const { api, requests } = fakeApi([
      { message: msg([], 'schema_enforcement_failed') },
      { message: msg([{ type: 'text', text: '{"a":1}' }], 'end_turn') }
    ])
    const events = await run(withKey(api), { outputFormat: 'json', jsonSchema: { type: 'object' } })
    expect(requests).toHaveLength(2)
    expect(events.at(-1)).toMatchObject({ type: 'done', json: { a: 1 } })
  })

  it('stops on a refusal', async () => {
    const { api } = fakeApi([{ message: msg([], 'refusal') }])
    expect((await run(withKey(api), {})).at(-1)).toEqual({
      type: 'error',
      message: 'The model declined this step.'
    })
  })

  it('stops at max turns', async () => {
    const tu = msg([{ type: 'tool_use', id: 't', name: 'web_search', input: {} }], 'tool_use')
    const { api } = fakeApi([{ message: tu }, { message: tu }])
    const events = await run(
      withKey(api),
      {
        maxTurns: 2,
        tools: [{ id: 'web_search', name: 'Web search', description: '', inputSchema: {} }]
      },
      async () => ({ ok: true, content: 'r' })
    )
    expect(events.at(-1)).toMatchObject({
      type: 'error',
      message: expect.stringMatching(/2 turns/)
    })
  })

  it('leaves fallbacks off for models without them and passes aliases through', async () => {
    const { api, requests } = fakeApi([
      { message: msg([{ type: 'text', text: 'x' }], 'end_turn', 'claude-haiku-5-5') }
    ])
    await run(withKey(api), { model: 'haiku' })
    expect(requests[0]!.model).toBe('claude-haiku-5-5')
    expect(requests[0]).not.toHaveProperty('fallbacks')
  })

  it('needs a key', async () => {
    const p = new AnthropicProvider({ getKey: async () => null })
    expect(await p.detect()).toMatchObject({
      available: false,
      reason: expect.stringMatching(/No Anthropic API key/)
    })
    expect((await run(p, {}))[0]).toMatchObject({ type: 'error' })
    expect((await p.test()).ok).toBe(false)
  })

  it('test() lists models and explains a bad key', async () => {
    expect(await withKey(fakeApi([]).api).test()).toEqual({
      ok: true,
      message: 'Your API key works.'
    })
    const bad = new Anthropic.AuthenticationError(
      401,
      { type: 'error' },
      'invalid x-api-key',
      new Headers()
    )
    const res = await withKey(fakeApi([], { listError: bad }).api).test()
    expect(res).toEqual({
      ok: false,
      message: 'The Anthropic API key was rejected. Check it in Settings.'
    })
  })

  it('lists models from the API, default first, with a built-in fallback', async () => {
    const live = await withKey(fakeApi([]).api).models()
    expect(live.map((m) => m.id)).toEqual([
      'claude-opus-5-6',
      'claude-sonnet-5-6',
      'claude-new-model'
    ])
    expect(live[2]).toEqual({ id: 'claude-new-model', label: 'Claude New' })
    const offline = await withKey(fakeApi([], { listError: new Error('offline') }).api).models()
    expect(offline[0]?.id).toBe('claude-opus-5-6')
    expect(
      (await new AnthropicProvider({ getKey: async () => null }).models()).length
    ).toBeGreaterThan(1)
  })

  it('marks rate limits with when to retry, and inlines skills', async () => {
    const limited = new Anthropic.RateLimitError(
      429,
      { type: 'error' },
      'rate limited',
      new Headers({ 'retry-after': '30' })
    )
    const api: AnthropicApi = {
      stream() {
        throw limited
      },
      listModels: async () => []
    }
    const end = (await run(withKey(api), {})).at(-1)
    expect(end).toMatchObject({ type: 'error', code: 'rate_limit', retryAt: expect.any(String) })

    const { api: ok, requests } = fakeApi([
      { message: msg([{ type: 'text', text: 'x' }], 'end_turn') }
    ])
    await run(withKey(ok), {
      system: 'Be brief.',
      skills: [{ id: 's', name: 'Hooks', description: '', instructions: 'Write hooks.' }]
    })
    expect(requests[0]!.system).toBe('Be brief.\n\n# Skills\n\n## Hooks\n\nWrite hooks.')
  })

  it('turns stream failures into an error event', async () => {
    const api: AnthropicApi = {
      stream() {
        throw new Anthropic.APIConnectionError({ message: 'offline' })
      },
      listModels: async () => []
    }
    expect((await run(withKey(api), {})).at(-1)).toEqual({
      type: 'error',
      code: 'other',
      message: 'Couldn’t reach the Anthropic API. Check your internet connection.'
    })
  })
})

describe('helpers', () => {
  it('makes tool names the API accepts, without clashes', () => {
    const m = toolNames(['mcp:a:b', 'mcp_a_b', 'web_search'])
    expect([...m.keys()]).toEqual(['mcp_a_b', 'mcp_a_b_2', 'web_search'])
    expect(m.get('mcp_a_b')).toBe('mcp:a:b')
  })

  it('resolves models and estimates cost', () => {
    expect(resolveModel()).toBe('claude-opus-5-6')
    expect(resolveModel('Sonnet')).toBe('claude-sonnet-5-6')
    expect(resolveModel('claude-opus-5-5')).toBe('claude-opus-5-5')
    expect(estimateCost('claude-sonnet-5-6', 1_000_000, 100_000)).toBeCloseTo(3)
    expect(estimateCost('unknown', 1, 1)).toBeUndefined()
  })
})
