import type { AiProvider, AiSettings, ProviderId, ProviderStatus } from '@shared/types'
import type { KeyValueStore, ProviderRegistry } from '../services'
import { MockProvider } from './providers/mock'
import { StubProvider } from './providers/stub'

export const DEFAULT_AI_SETTINGS: AiSettings = {
  defaultProvider: 'claude-code',
  anthropicKeySet: false
}

/**
 * TODO(ai workstream): replace the stubs with
 *  - ClaudeCodeProvider: user's own `claude` binary (Agent SDK or `claude -p --output-format stream-json`)
 *  - CodexProvider: `codex exec --json` / @openai/codex-sdk
 *  - AnthropicProvider: API key (stored with safeStorage), tool loop via executeTool
 */
export class DefaultProviderRegistry implements ProviderRegistry {
  private readonly providers: Map<ProviderId, AiProvider>

  constructor(
    readonly settings: KeyValueStore<AiSettings>,
    private readonly secrets: {
      get(): Promise<string | null>
      set(v: string | null): Promise<void>
    },
    providers?: AiProvider[]
  ) {
    const list = providers ?? [
      new StubProvider('claude-code', 'Claude Code'),
      new StubProvider('codex', 'Codex'),
      new StubProvider('anthropic', 'Anthropic API'),
      new MockProvider(60)
    ]
    this.providers = new Map(list.map((p) => [p.id, p]))
  }

  get(id: ProviderId): AiProvider {
    const p = this.providers.get(id)
    if (!p) throw new Error(`Unknown AI provider: ${id}`)
    return p
  }

  list(): AiProvider[] {
    return [...this.providers.values()]
  }

  async statuses(): Promise<ProviderStatus[]> {
    return Promise.all(
      this.list().map((p) =>
        p.detect().catch((e) => ({ id: p.id, label: p.label, available: false, reason: String(e) }))
      )
    )
  }

  async setAnthropicKey(key: string | null): Promise<void> {
    await this.secrets.set(key)
    await this.settings.set({ anthropicKeySet: !!key })
  }

  getAnthropicKey(): Promise<string | null> {
    return this.secrets.get()
  }
}
