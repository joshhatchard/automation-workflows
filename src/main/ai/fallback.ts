import type {
  AiEvent,
  AiProvider,
  AiRequest,
  AiSettings,
  ModelOption,
  ProviderStatus,
  ProviderTestResult,
  ToolCallExecutor
} from '@shared/types'

/**
 * Wraps Claude Code or Codex: when the user's plan limit is used up and they
 * turned on `fallbackToApiKey`, the step runs again on the Anthropic API key.
 * Otherwise the limit error (with its code and reset time) goes to the engine,
 * which can pause the run.
 */
export class ApiKeyFallback implements AiProvider {
  readonly id: AiProvider['id']
  readonly label: string
  readonly test?: () => Promise<ProviderTestResult>
  readonly models?: () => Promise<ModelOption[]>

  constructor(
    private readonly primary: AiProvider,
    private readonly fallback: AiProvider,
    private readonly deps: {
      getSettings: () => Promise<AiSettings>
      hasKey: () => Promise<boolean>
    }
  ) {
    this.id = primary.id
    this.label = primary.label
    if (primary.test) this.test = () => primary.test!()
    if (primary.models) this.models = () => primary.models!()
  }

  detect(): Promise<ProviderStatus> {
    return this.primary.detect()
  }

  async *run(
    req: AiRequest,
    opts: { signal: AbortSignal; executeTool?: ToolCallExecutor }
  ): AsyncIterable<AiEvent> {
    let limit: Extract<AiEvent, { type: 'error' }> | null = null
    for await (const e of this.primary.run(req, opts)) {
      if (e.type === 'error' && e.code === 'usage_limit') {
        limit = e
        break
      }
      yield e
    }
    if (!limit) return
    const settings = await this.deps.getSettings()
    if (!settings.fallbackToApiKey || opts.signal.aborted || !(await this.deps.hasKey())) {
      yield limit
      return
    }
    yield {
      type: 'text',
      delta: `\n\n[${this.primary.label} reached your plan’s limit, so this step is running again on your Anthropic API key.]\n\n`
    }
    // Claude Code model names and aliases also work on the API; Codex's don't.
    const model = this.primary.id === 'claude-code' ? req.model : undefined
    yield* this.fallback.run({ ...req, model }, opts)
  }
}
