/** Shared fakes for builder tests (no network, no AI). */
import type {
  AiEvent,
  AiProvider,
  AiRequest,
  AiSettings,
  ProviderId,
  Skill,
  ToolDefinition
} from '@shared/types'
import { MockProvider } from '../ai/providers/mock'
import type { ProviderRegistry, SkillStore, ToolRegistry } from '../services'
import { BUILTIN_TOOL_DEFS } from '../tools/builtin/definitions'
import { AiWorkflowBuilder } from './builder'
import type { DraftPatch } from './draft'

/** Provider that answers with canned replies, one per call, and records what it was asked. */
export class ScriptedProvider implements AiProvider {
  readonly id = 'claude-code' as const
  readonly label = 'Scripted'
  readonly requests: AiRequest[] = []
  constructor(private readonly replies: (DraftPatch | string | { error: string } | object)[]) {}
  async detect() {
    return { id: this.id, label: this.label, available: true }
  }
  async *run(req: AiRequest): AsyncIterable<AiEvent> {
    this.requests.push(req)
    const reply = this.replies[this.requests.length - 1]
    if (reply === undefined) throw new Error('No more scripted replies')
    if (typeof reply === 'string') {
      yield { type: 'text', delta: reply }
      yield { type: 'done', text: reply }
    } else if ('error' in reply) {
      yield { type: 'error', message: reply.error }
    } else {
      yield { type: 'done', text: JSON.stringify(reply), json: reply }
    }
  }
}

export function setup(
  provider: AiProvider,
  settings: Partial<AiSettings> = {},
  extraSkills: { id: string; name: string }[] = []
) {
  const providers = new Map<ProviderId, AiProvider>([
    [provider.id, provider],
    ['mock', new MockProvider()]
  ])
  const registry: ProviderRegistry = {
    get: (id) => providers.get(id)!,
    list: () => [...providers.values()],
    statuses: async () => [],
    settings: {
      get: async () => ({ defaultProvider: 'claude-code', anthropicKeySet: false, ...settings }),
      set: async () => ({ defaultProvider: 'claude-code', anthropicKeySet: false })
    },
    setAnthropicKey: async () => {},
    getAnthropicKey: async () => null
  }
  const toolDefs: ToolDefinition[] = Object.values(BUILTIN_TOOL_DEFS).map((d) => ({
    ...d,
    available: true
  }))
  const tools = { list: async () => toolDefs } as unknown as ToolRegistry
  const skillList: Skill[] = [
    {
      id: 'hook-writing',
      name: 'Hook writing',
      description: 'Write scroll-stopping hooks',
      instructions: '...',
      source: 'builtin',
      updatedAt: '2026-01-01T00:00:00.000Z'
    },
    ...extraSkills.map((k) => ({
      ...k,
      description: '',
      instructions: '...',
      source: 'user' as const,
      updatedAt: '2026-01-01T00:00:00.000Z'
    }))
  ]
  const skills = { list: async () => skillList } as unknown as SkillStore
  return new AiWorkflowBuilder({ providers: registry, tools, skills })
}
