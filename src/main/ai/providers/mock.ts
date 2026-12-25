import type { AiEvent, AiProvider, AiRequest, ProviderStatus } from '@shared/types'

/** Build a small example value that matches a JSON Schema (enough for demos and tests). */
export function exampleFromSchema(schema: Record<string, unknown> | undefined, depth = 0): unknown {
  if (!schema || depth > 6) return null
  const type = schema.type
  if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0]
  if (type === 'object' || schema.properties) {
    const props = (schema.properties ?? {}) as Record<string, Record<string, unknown>>
    return Object.fromEntries(
      Object.entries(props).map(([k, v]) => [k, exampleFromSchema(v, depth + 1)])
    )
  }
  if (type === 'array') {
    const item = schema.items as Record<string, unknown> | undefined
    return [exampleFromSchema(item, depth + 1), exampleFromSchema(item, depth + 1)]
  }
  if (type === 'number' || type === 'integer') return 1
  if (type === 'boolean') return true
  return 'example'
}

/**
 * Offline provider: no network, no cost. Streams a short canned answer.
 * Used by tests and by "Dry run" in the UI.
 */
export class MockProvider implements AiProvider {
  readonly id = 'mock' as const
  readonly label = 'Dry run (no AI)'
  constructor(private readonly delayMs = 0) {}

  async detect(): Promise<ProviderStatus> {
    return { id: this.id, label: this.label, available: true, detail: 'Built in' }
  }

  async *run(req: AiRequest, opts: { signal: AbortSignal }): AsyncIterable<AiEvent> {
    const firstLine = req.prompt.split('\n').find((l) => l.trim()) ?? ''
    if (req.outputFormat === 'json') {
      const json = exampleFromSchema(req.jsonSchema) ?? { result: 'example' }
      const text = JSON.stringify(json, null, 2)
      yield { type: 'text', delta: text }
      yield { type: 'done', text, json, usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 } }
      return
    }
    const words = `Dry run answer. Input started with: "${firstLine.slice(0, 80)}"`.split(' ')
    let text = ''
    for (const w of words) {
      if (opts.signal.aborted) {
        yield { type: 'error', message: 'Cancelled' }
        return
      }
      const delta = (text ? ' ' : '') + w
      text += delta
      yield { type: 'text', delta }
      if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs))
    }
    yield { type: 'done', text, usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 } }
  }
}
