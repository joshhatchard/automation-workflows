import Anthropic from '@anthropic-ai/sdk'
import type {
  BetaContentBlock,
  BetaMessage,
  BetaMessageParam,
  BetaMessageStreamParams,
  BetaRawMessageStreamEvent,
  BetaTool,
  BetaToolResultBlockParam,
  BetaToolUseBlock
} from '@anthropic-ai/sdk/resources/beta/messages/messages'
import type {
  AiEvent,
  AiProvider,
  AiRequest,
  AiUsage,
  ModelOption,
  ProviderStatus,
  ProviderTestResult,
  ToolCallExecutor
} from '@shared/types'
import { inlineSkills, parseJsonAnswer, toolNames } from '../shared'

/**
 * Anthropic API with the user's own key (kept by main in safeStorage).
 * Messages API through the official SDK, streamed, with our own tool loop that
 * calls `executeTool` for every tool the step allows.
 *
 * Defaults follow the claude-api skill (Dec 2026): Claude Opus 5.6, adaptive
 * thinking with summarized display, explicit effort, structured outputs via
 * `output_config.format`, and server-side refusal fallbacks on models that
 * support them.
 */

export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-6'
const FALLBACK_BETA = 'server-side-fallback-2026-07-01'
const DEFAULT_MAX_TURNS = 20
const MAX_TOKENS = 64_000

/** Models that accept `fallbacks: "default"` (claude-api skill, Dec 2026). */
const FALLBACK_MODELS = new Set([
  'claude-fable-5-2',
  'claude-fable-5-1',
  'claude-opus-5-6',
  'claude-opus-5-5',
  'claude-opus-5',
  'claude-sonnet-5-6',
  'claude-sonnet-5-5'
])

/** $ per million tokens (input, output), first-party API list prices, for cost estimates only. */
const PRICES: Record<string, [number, number]> = {
  'claude-fable-5-2': [8, 40],
  'claude-fable-5-1': [10, 50],
  'claude-fable-5': [10, 50],
  'claude-opus-5-6': [4, 20],
  'claude-opus-5-5': [4, 20],
  'claude-opus-5': [5, 25],
  'claude-opus-4-8': [5, 25],
  'claude-opus-4-7': [5, 25],
  'claude-opus-4-6': [5, 25],
  'claude-sonnet-5-6': [2, 10],
  'claude-sonnet-5-5': [2, 10],
  'claude-sonnet-5': [2, 10],
  'claude-sonnet-4-6': [3, 15],
  'claude-haiku-5-5': [0.1, 0.5],
  'claude-haiku-4-5': [1, 5]
}

/** Friendly aliases people type in the model box. */
const ALIASES: Record<string, string> = {
  opus: 'claude-opus-5-6',
  sonnet: 'claude-sonnet-5-6',
  haiku: 'claude-haiku-5-5',
  fable: 'claude-fable-5-2'
}

/** Offered when the key can't list models (no key yet, offline). Ids from the claude-api skill, Dec 2026. */
export const ANTHROPIC_MODELS: ModelOption[] = [
  { id: 'claude-opus-5-6', label: 'Claude Opus 5.6', description: 'Default: strong all-rounder' },
  { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6', description: 'Half the price of Opus' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', description: 'Cheapest and quickest' },
  { id: 'claude-fable-5-2', label: 'Claude Fable 5.2', description: 'Most capable, costs the most' }
]

export function resolveModel(model?: string): string {
  const m = model?.trim()
  if (!m) return DEFAULT_ANTHROPIC_MODEL
  return ALIASES[m.toLowerCase()] ?? m
}

/** What the provider needs from the SDK. Tests pass a fake. */
export interface AnthropicApi {
  stream(
    params: BetaMessageStreamParams,
    signal: AbortSignal
  ): AsyncIterable<BetaRawMessageStreamEvent> & { finalMessage(): Promise<BetaMessage> }
  listModels(): Promise<{ id: string; label: string }[]>
}

export function sdkApi(apiKey: string): AnthropicApi {
  // Explicit key only: never fall back to environment variables or CLI profiles.
  const client = new Anthropic({ apiKey, authToken: null })
  return {
    stream: (params, signal) => client.beta.messages.stream(params, { signal }),
    listModels: async () => {
      const page = await client.models.list({ limit: 20 })
      return page.data.map((m) => ({ id: m.id, label: m.display_name }))
    }
  }
}

export interface AnthropicDeps {
  getKey: () => Promise<string | null>
  api?: (apiKey: string) => AnthropicApi
}

const NO_KEY = 'No Anthropic API key saved. Add one in Settings.'

export function estimateCost(
  model: string,
  inputTokens: number,
  outputTokens: number
): number | undefined {
  const p = PRICES[model]
  if (!p) return undefined
  return (inputTokens * p[0] + outputTokens * p[1]) / 1_000_000
}

/** describeApiError plus a code and, for rate limits, when to retry. */
export function apiErrorEvent(
  e: unknown,
  now: Date = new Date()
): Extract<AiEvent, { type: 'error' }> {
  const message = describeApiError(e)
  if (e instanceof Anthropic.AuthenticationError)
    return { type: 'error', code: 'not_signed_in', message }
  if (e instanceof Anthropic.RateLimitError) {
    const after = Number(e.headers?.get?.('retry-after'))
    const retryAt =
      Number.isFinite(after) && after > 0
        ? new Date(now.getTime() + after * 1000).toISOString()
        : undefined
    return { type: 'error', code: 'rate_limit', ...(retryAt ? { retryAt } : {}), message }
  }
  return { type: 'error', code: 'other', message }
}

export function describeApiError(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError)
    return 'The Anthropic API key was rejected. Check it in Settings.'
  if (e instanceof Anthropic.PermissionDeniedError)
    return 'This API key isn’t allowed to use that model.'
  if (e instanceof Anthropic.NotFoundError)
    return 'That model wasn’t found. Check the model name on this step.'
  if (e instanceof Anthropic.RateLimitError)
    return 'The Anthropic API is rate limiting this key. Try again in a minute.'
  if (e instanceof Anthropic.APIConnectionError)
    return 'Couldn’t reach the Anthropic API. Check your internet connection.'
  if (e instanceof Anthropic.APIError)
    return `Anthropic API error${e.status ? ` ${e.status}` : ''}: ${e.message}`
  return `Anthropic API error: ${(e as Error)?.message ?? String(e)}`
}

function textOf(content: BetaContentBlock[]): string {
  return content
    .filter((b): b is Extract<BetaContentBlock, { type: 'text' }> => b.type === 'text')
    .map((b) => b.text)
    .join('')
}

export class AnthropicProvider implements AiProvider {
  readonly id = 'anthropic' as const
  readonly label = 'Anthropic API'
  private readonly makeApi: (key: string) => AnthropicApi

  constructor(private readonly deps: AnthropicDeps) {
    this.makeApi = deps.api ?? sdkApi
  }

  async detect(): Promise<ProviderStatus> {
    const key = await this.deps.getKey()
    const base = { id: this.id, label: this.label }
    if (!key) return { ...base, available: false, reason: NO_KEY }
    return { ...base, available: true, detail: 'API key saved' }
  }

  /**
   * The models this key can use, newest first, from the Models API (free).
   * Falls back to a built-in list without a key or a connection.
   */
  async models(): Promise<ModelOption[]> {
    const key = await this.deps.getKey()
    if (!key) return ANTHROPIC_MODELS
    try {
      const listed = await this.makeApi(key).listModels()
      if (!listed.length) return ANTHROPIC_MODELS
      const known = new Map(ANTHROPIC_MODELS.map((m) => [m.id, m]))
      const options = listed.map((m) => known.get(m.id) ?? { id: m.id, label: m.label || m.id })
      // Keep the default model first even if the API orders it later.
      const i = options.findIndex((o) => o.id === DEFAULT_ANTHROPIC_MODEL)
      if (i > 0) options.unshift(...options.splice(i, 1))
      return options
    } catch {
      return ANTHROPIC_MODELS
    }
  }

  /** Lists models with the key: free, and proves the key works. */
  async test(): Promise<ProviderTestResult> {
    const key = await this.deps.getKey()
    if (!key) return { ok: false, message: NO_KEY }
    try {
      await this.makeApi(key).listModels()
      return { ok: true, message: 'Your API key works.' }
    } catch (e) {
      return { ok: false, message: describeApiError(e) }
    }
  }

  async *run(
    req: AiRequest,
    opts: { signal: AbortSignal; executeTool?: ToolCallExecutor }
  ): AsyncIterable<AiEvent> {
    const key = await this.deps.getKey()
    if (!key) {
      yield { type: 'error', message: NO_KEY }
      return
    }
    const api = this.makeApi(key)
    const model = resolveModel(req.model)
    const names = toolNames((req.tools ?? []).map((t) => t.id))
    const specById = new Map((req.tools ?? []).map((t) => [t.id, t]))
    const tools: BetaTool[] = [...names].map(([name, id]) => ({
      name,
      description: specById.get(id)?.description ?? '',
      input_schema: {
        type: 'object',
        ...(specById.get(id)?.inputSchema ?? {})
      } as BetaTool['input_schema']
    }))
    const wantsJson = req.outputFormat === 'json'
    const system = [
      inlineSkills(req.system, req.skills)?.trim(),
      wantsJson && !req.jsonSchema ? 'Reply with valid JSON only: no prose and no code fences.' : ''
    ]
      .filter(Boolean)
      .join('\n\n')

    const messages: BetaMessageParam[] = [{ role: 'user', content: req.prompt }]
    const maxTurns = req.maxTurns && req.maxTurns > 0 ? req.maxTurns : DEFAULT_MAX_TURNS
    const total = { input: 0, output: 0, cost: 0, costKnown: true }
    let schemaRetries = 0

    for (let turn = 1; ; turn++) {
      if (turn > maxTurns) {
        yield {
          type: 'error',
          message: `Stopped after ${maxTurns} turns. Raise “Max turns” on this step to allow more.`
        }
        return
      }
      const params: BetaMessageStreamParams = {
        model,
        max_tokens: MAX_TOKENS,
        messages,
        thinking: { type: 'adaptive', display: 'summarized' },
        output_config: {
          effort: 'medium',
          ...(wantsJson && req.jsonSchema
            ? { format: { type: 'json_schema', schema: req.jsonSchema } }
            : {})
        },
        ...(system ? { system } : {}),
        ...(tools.length ? { tools } : {}),
        ...(FALLBACK_MODELS.has(model)
          ? { betas: [FALLBACK_BETA], fallbacks: 'default' as const }
          : {})
      }

      let message: BetaMessage
      try {
        const stream = api.stream(params, opts.signal)
        for await (const ev of stream) {
          if (ev.type !== 'content_block_delta') continue
          if (ev.delta.type === 'text_delta') yield { type: 'text', delta: ev.delta.text }
          else if (ev.delta.type === 'thinking_delta')
            yield { type: 'thinking', delta: ev.delta.thinking }
        }
        message = await stream.finalMessage()
      } catch (e) {
        if (opts.signal.aborted) yield { type: 'error', message: 'Cancelled', code: 'cancelled' }
        else yield apiErrorEvent(e)
        return
      }

      const u = message.usage
      const inTok =
        (u?.input_tokens ?? 0) +
        (u?.cache_read_input_tokens ?? 0) +
        (u?.cache_creation_input_tokens ?? 0)
      const outTok = u?.output_tokens ?? 0
      total.input += inTok
      total.output += outTok
      const c = estimateCost(message.model || model, inTok, outTok)
      if (c === undefined) total.costKnown = false
      else total.cost += c
      const usage: AiUsage = {
        inputTokens: total.input,
        outputTokens: total.output,
        ...(total.costKnown ? { costUsd: Number(total.cost.toFixed(6)) } : {})
      }
      yield { type: 'usage', usage }

      const stop = message.stop_reason as string | null
      if (stop === 'refusal') {
        yield { type: 'error', message: 'The model declined this step.' }
        return
      }
      if (stop === 'schema_enforcement_failed') {
        // Discard the reply and its tool calls; resending can succeed.
        if (schemaRetries++ < 1) continue
        yield { type: 'error', message: 'The answer didn’t match this step’s JSON schema.' }
        return
      }
      if (stop === 'pause_turn') {
        messages.push({ role: 'assistant', content: message.content })
        continue
      }
      if (stop === 'tool_use') {
        messages.push({ role: 'assistant', content: message.content })
        const results: BetaToolResultBlockParam[] = []
        for (const block of message.content.filter(
          (b): b is BetaToolUseBlock => b.type === 'tool_use'
        )) {
          const toolId = names.get(block.name) ?? block.name
          yield { type: 'tool_call', callId: block.id, toolId, input: block.input }
          let res: { ok: boolean; content: string }
          if (!opts.executeTool || !names.has(block.name)) {
            res = { ok: false, content: `The tool "${block.name}" isn't available in this step.` }
          } else {
            try {
              res = await opts.executeTool(toolId, block.input)
            } catch (e) {
              res = { ok: false, content: `Tool failed: ${(e as Error).message}` }
            }
          }
          yield {
            type: 'tool_result',
            callId: block.id,
            ok: res.ok,
            summary: res.content.replace(/\s+/g, ' ').slice(0, 200)
          }
          results.push({
            type: 'tool_result',
            tool_use_id: block.id,
            content: res.content,
            ...(res.ok ? {} : { is_error: true })
          })
        }
        if (opts.signal.aborted) {
          yield { type: 'error', message: 'Cancelled', code: 'cancelled' }
          return
        }
        messages.push({ role: 'user', content: results })
        continue
      }

      // end_turn, max_tokens, stop_sequence, …: this message holds the answer.
      const text = textOf(message.content)
      if (wantsJson) {
        if (stop === 'max_tokens') {
          yield { type: 'error', message: 'The answer was cut off before the JSON was complete.' }
          return
        }
        const parsed = parseJsonAnswer(text)
        if (!parsed.ok) {
          yield { type: 'error', message: 'The answer wasn’t valid JSON.' }
          return
        }
        yield { type: 'done', text, json: parsed.value, usage }
        return
      }
      yield { type: 'done', text, usage }
      return
    }
  }
}
