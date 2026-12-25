/**
 * Fakes for engine tests. Nothing here touches the network or real AI.
 * Not imported by app code.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  AiEvent,
  AiProvider,
  AiRequest,
  AiSettings,
  CustomToolSpec,
  McpServerConfig,
  McpServerStatus,
  ProviderId,
  ProviderStatus,
  Run,
  RunId,
  RunSummary,
  Skill,
  SkillId,
  ToolCallExecutor,
  ToolContext,
  ToolDefinition,
  ToolHandler,
  ToolId,
  ToolResult,
  ToolTestResult,
  WorkflowId
} from '@shared/types'
import { DefaultProviderRegistry } from '../ai/registry'
import { MockProvider } from '../ai/providers/mock'
import type { RunEngineDeps, RunStore, SkillStore, ToolRegistry } from '../services'
import { FsArtifactStore } from '../storage/artifact-store'

export class MemoryRunStore implements RunStore {
  readonly runs = new Map<RunId, Run>()
  saves = 0
  async save(run: Run): Promise<void> {
    this.saves++
    this.runs.set(run.id, structuredClone(run))
  }
  async get(id: RunId): Promise<Run | null> {
    const r = this.runs.get(id)
    return r ? structuredClone(r) : null
  }
  async list(workflowId: WorkflowId): Promise<RunSummary[]> {
    return [...this.runs.values()]
      .filter((r) => r.workflowId === workflowId)
      .map((r) => ({
        id: r.id,
        workflowId: r.workflowId,
        status: r.status,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt,
        artifactCount: 0
      }))
  }
  async delete(id: RunId): Promise<void> {
    this.runs.delete(id)
  }
  async listUnfinished(): Promise<Run[]> {
    return [...this.runs.values()]
      .filter((r) => ['queued', 'running', 'waiting'].includes(r.status))
      .map((r) => structuredClone(r))
  }
  async flush(): Promise<void> {}
}

export class FakeSkillStore implements SkillStore {
  constructor(private readonly skills: Skill[] = []) {}
  async list(): Promise<Skill[]> {
    return this.skills
  }
  async get(id: SkillId): Promise<Skill | null> {
    return this.skills.find((s) => s.id === id) ?? null
  }
  async save(skill: Skill): Promise<Skill> {
    this.skills.push(skill)
    return skill
  }
  async delete(): Promise<void> {}
  async importClaudeSkills(): Promise<Skill[]> {
    return []
  }
}

export function fakeTool(
  id: ToolId,
  execute: (input: unknown, ctx: ToolContext) => Promise<ToolResult> | ToolResult,
  extra: Partial<ToolDefinition> = {}
): ToolHandler {
  return {
    definition: {
      id,
      name: extra.name ?? id,
      description: `Fake ${id}`,
      category: 'custom',
      source: 'custom',
      inputSchema: { type: 'object' },
      available: true,
      ...extra
    },
    execute: async (input, ctx) => execute(input, ctx)
  }
}

export class FakeToolRegistry implements ToolRegistry {
  readonly calls: { id: ToolId; input: unknown }[] = []
  private readonly handlers: Map<ToolId, ToolHandler>
  constructor(handlers: ToolHandler[] = []) {
    this.handlers = new Map(handlers.map((h) => [h.definition.id, h]))
  }
  async list(): Promise<ToolDefinition[]> {
    return [...this.handlers.values()].map((h) => h.definition)
  }
  async get(id: ToolId): Promise<ToolHandler | undefined> {
    return this.handlers.get(id)
  }
  async execute(id: ToolId, input: unknown, ctx: ToolContext): Promise<ToolResult> {
    this.calls.push({ id, input })
    const h = this.handlers.get(id)
    if (!h) return { ok: false, text: '', error: `Unknown tool: ${id}` }
    return h.execute(input, ctx)
  }
  async saveCustom(_spec: CustomToolSpec): Promise<ToolDefinition> {
    throw new Error('not in fake')
  }
  async getCustom(): Promise<CustomToolSpec | null> {
    return null
  }
  async deleteCustom(): Promise<void> {}
  async test(): Promise<ToolTestResult> {
    throw new Error('not in fake')
  }
  async rescan(): Promise<ToolDefinition[]> {
    return this.list()
  }
  async mcpServers(): Promise<{ config: McpServerConfig; status: McpServerStatus }[]> {
    return []
  }
  async saveMcpServer(): Promise<McpServerStatus> {
    throw new Error('not in fake')
  }
  async deleteMcpServer(): Promise<void> {}
  async dispose(): Promise<void> {}
}

export type ScriptFn = (
  req: AiRequest,
  opts: { signal: AbortSignal; executeTool?: ToolCallExecutor },
  call: number
) => AsyncIterable<AiEvent>

/** A provider whose answers come from a test-supplied script. Registered under a real id. */
export class ScriptedProvider implements AiProvider {
  readonly label = 'Scripted'
  readonly requests: AiRequest[] = []
  active = 0
  maxActive = 0
  constructor(
    readonly id: ProviderId,
    public script: ScriptFn
  ) {}
  async detect(): Promise<ProviderStatus> {
    return { id: this.id, label: this.label, available: true }
  }
  async *run(
    req: AiRequest,
    opts: { signal: AbortSignal; executeTool?: ToolCallExecutor }
  ): AsyncIterable<AiEvent> {
    this.requests.push(req)
    this.active++
    this.maxActive = Math.max(this.maxActive, this.active)
    try {
      yield* this.script(req, opts, this.requests.length)
    } finally {
      this.active--
    }
  }
}

/** Script helper: stream `text` in words, then finish. */
export function answer(text: string, delayMs = 0): ScriptFn {
  return async function* (_req, opts) {
    for (const w of text.split(' ')) {
      if (opts.signal.aborted) {
        yield { type: 'error', message: 'Cancelled' }
        return
      }
      yield { type: 'text', delta: w + ' ' }
      if (delayMs) await sleep(delayMs)
    }
    yield { type: 'done', text, usage: { inputTokens: 1, outputTokens: 2, costUsd: 0.01 } }
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

class MemoryKv<T> {
  constructor(private value: T) {}
  async get(): Promise<T> {
    return this.value
  }
  async set(patch: Partial<T>): Promise<T> {
    this.value = { ...this.value, ...patch }
    return this.value
  }
}

export interface Harness {
  deps: RunEngineDeps
  runs: MemoryRunStore
  artifacts: FsArtifactStore
  tools: FakeToolRegistry
  scripted: ScriptedProvider
  root: string
  cleanup(): Promise<void>
}

export async function makeHarness(
  opts: { tools?: ToolHandler[]; skills?: Skill[]; script?: ScriptFn; runs?: MemoryRunStore } = {}
): Promise<Harness> {
  const root = await mkdtemp(join(tmpdir(), 'flowboard-engine-'))
  const runs = opts.runs ?? new MemoryRunStore()
  const artifacts = new FsArtifactStore(join(root, 'artifacts'))
  const tools = new FakeToolRegistry(opts.tools)
  const scripted = new ScriptedProvider('anthropic', opts.script ?? answer('Scripted answer'))
  const settings = new MemoryKv<AiSettings>({ defaultProvider: 'mock', anthropicKeySet: false })
  const providers = new DefaultProviderRegistry(
    settings,
    { get: async () => null, set: async () => {} },
    [new MockProvider(), scripted]
  )
  return {
    deps: {
      runs,
      artifacts,
      tools,
      skills: new FakeSkillStore(opts.skills),
      providers,
      workRoot: join(root, 'work')
    },
    runs,
    artifacts,
    tools,
    scripted,
    root,
    cleanup: () => rm(root, { recursive: true, force: true })
  }
}
