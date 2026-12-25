import type {
  AiProvider,
  AiSettings,
  ModelOption,
  ProviderId,
  ProviderStatus,
  ProviderTestResult
} from '@shared/types'
import type { KeyValueStore, ProviderRegistry } from '../services'
import { LocalToolBridge, type ToolBridge } from './bridge/tool-bridge'
import { ApiKeyFallback } from './fallback'
import { AnthropicProvider } from './providers/anthropic'
import { ClaudeCodeProvider } from './providers/claude-code'
import { CodexProvider } from './providers/codex'
import { MockProvider } from './providers/mock'

export const DEFAULT_AI_SETTINGS: AiSettings = {
  defaultProvider: 'claude-code',
  anthropicKeySet: false
}

/**
 * The AI connections:
 *  - ClaudeCodeProvider: the user's own `claude` CLI (`claude -p --output-format stream-json`)
 *  - CodexProvider: the user's own `codex` CLI (`codex exec --json`)
 *  - AnthropicProvider: the user's API key (safeStorage), tool loop via executeTool
 *  - MockProvider: offline "Dry run"
 */
export class DefaultProviderRegistry implements ProviderRegistry {
  private readonly providers: Map<ProviderId, AiProvider>
  /** Lets Claude Code and Codex call the app's own tools; started on first use. */
  readonly bridge: ToolBridge = new LocalToolBridge()

  constructor(
    readonly settings: KeyValueStore<AiSettings>,
    private readonly secrets: {
      get(): Promise<string | null>
      set(v: string | null): Promise<void>
    },
    providers?: AiProvider[]
  ) {
    const getSettings = (): Promise<AiSettings> => this.settings.get()
    const bridge = this.bridge
    const anthropic = new AnthropicProvider({ getKey: () => this.getAnthropicKey() })
    const fallbackDeps = {
      getSettings,
      hasKey: async () => !!(await this.getAnthropicKey())
    }
    const list = providers ?? [
      new ApiKeyFallback(new ClaudeCodeProvider({ getSettings, bridge }), anthropic, fallbackDeps),
      new ApiKeyFallback(new CodexProvider({ getSettings, bridge }), anthropic, fallbackDeps),
      anthropic,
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

  async test(id: ProviderId): Promise<ProviderTestResult> {
    const p = this.get(id)
    if (p.test) return p.test()
    const st = await p.detect()
    return {
      ok: st.available,
      message: st.available ? (st.detail ?? 'Connected') : (st.reason ?? 'Not available')
    }
  }

  async models(id: ProviderId): Promise<ModelOption[]> {
    const p = this.get(id)
    return p.models ? p.models() : [{ id: '', label: 'Default' }]
  }

  /** Stops the local tool bridge (call on quit; it never keeps the app alive on its own). */
  async dispose(): Promise<void> {
    await this.bridge.dispose()
  }

  async setAnthropicKey(key: string | null): Promise<void> {
    await this.secrets.set(key)
    await this.settings.set({ anthropicKeySet: !!key })
  }

  getAnthropicKey(): Promise<string | null> {
    return this.secrets.get()
  }
}
