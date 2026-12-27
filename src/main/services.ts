/**
 * Main-process service interfaces. Each workstream implements one of these in
 * its own folder; index.ts wires them together. Change an interface here only
 * in a PR that says so, because several workstreams depend on it.
 */
import type {
  AiProvider,
  AiSettings,
  Artifact,
  ArtifactQuery,
  ArtifactRef,
  BuildWorkflowRequest,
  BuildWorkflowResult,
  CustomToolSpec,
  McpServerConfig,
  McpServerStatus,
  ModelOption,
  NewArtifact,
  NodeId,
  ProviderId,
  ProviderStatus,
  ProviderTestResult,
  Run,
  RunEvent,
  RunId,
  RunSummary,
  Skill,
  SkillId,
  StartRunOptions,
  ToolContext,
  ToolDefinition,
  ToolHandler,
  ToolId,
  ToolResult,
  TriggerSettings,
  TriggerStatus,
  ToolTestResult,
  VersionId,
  VersionReason,
  Workflow,
  WorkflowId,
  WorkflowSummary,
  WorkflowVersion,
  WorkflowVersionSummary
} from '@shared/types'

/** One secret kept encrypted by the app shell. */
export interface SecretBox {
  get(): Promise<string | null>
  set(v: string | null): Promise<void>
}

// ---------- storage (src/main/storage) ----------
export interface WorkflowStore {
  list(): Promise<WorkflowSummary[]>
  get(id: WorkflowId): Promise<Workflow | null>
  save(wf: Workflow): Promise<Workflow>
  delete(id: WorkflowId): Promise<void>
}

export interface RunStore {
  /** Insert or replace. The engine calls this on every state change (debounce inside). */
  save(run: Run): Promise<void>
  get(id: RunId): Promise<Run | null>
  list(workflowId: WorkflowId): Promise<RunSummary[]>
  delete(id: RunId): Promise<void>
  /** Runs left 'running'/'waiting' by a crash or quit; the engine marks them on boot. */
  listUnfinished(): Promise<Run[]>
  /** Write any debounced saves now (called on quit). */
  flush(): Promise<void>
}

export interface ArtifactOwner {
  workflowId: WorkflowId
  runId: RunId
  nodeId: NodeId
}

export interface ArtifactStore {
  save(owner: ArtifactOwner, input: NewArtifact): Promise<Artifact>
  list(query: ArtifactQuery): Promise<Artifact[]>
  get(id: string): Promise<Artifact | null>
  /** Absolute path on disk, or null for links. */
  absPath(a: Artifact): string | null
  readText(id: string): Promise<string | null>
  pin(id: string, pinned: boolean): Promise<void>
  delete(id: string): Promise<void>
  deleteForRun(runId: RunId): Promise<void>
}

export interface RecordVersionOptions {
  reason: VersionReason
  label?: string
  runId?: RunId
  restoredFrom?: VersionId
  /** Save even when nothing changed since the last version (named versions). */
  force?: boolean
}

export interface VersionStore {
  /**
   * Save a snapshot. Returns null when nothing meaningful changed (positions and
   * viewport don't count). Close-together edits are merged into one version.
   */
  record(wf: Workflow, opts: RecordVersionOptions): Promise<WorkflowVersionSummary | null>
  /** Newest first. */
  list(workflowId: WorkflowId): Promise<WorkflowVersionSummary[]>
  get(workflowId: WorkflowId, versionId: VersionId): Promise<WorkflowVersion | null>
  deleteForWorkflow(workflowId: WorkflowId): Promise<void>
}

export interface KeyValueStore<T> {
  get(): Promise<T>
  set(patch: Partial<T>): Promise<T>
}

// ---------- AI (src/main/ai) ----------
export interface ProviderRegistry {
  get(id: ProviderId): AiProvider
  list(): AiProvider[]
  statuses(): Promise<ProviderStatus[]>
  settings: KeyValueStore<AiSettings>
  /** "Test connection": provider.test() when it has one, else detect(). Optional so test fakes stay small. */
  test?(id: ProviderId): Promise<ProviderTestResult>
  /** Models to offer for a provider ('' = its default). Optional so test fakes stay small. */
  models?(id: ProviderId): Promise<ModelOption[]>
  /** Stored encrypted with safeStorage; null clears it. */
  setAnthropicKey(key: string | null): Promise<void>
  getAnthropicKey(): Promise<string | null>
}

// ---------- AI workflow builder (src/main/builder) ----------
export interface WorkflowBuilder {
  build(req: BuildWorkflowRequest, base?: Workflow): Promise<BuildWorkflowResult>
}

// ---------- tools (src/main/tools) ----------
export interface ToolRegistry {
  list(): Promise<ToolDefinition[]>
  get(id: ToolId): Promise<ToolHandler | undefined>
  execute(id: ToolId, input: unknown, ctx: ToolContext): Promise<ToolResult>
  saveCustom(spec: CustomToolSpec): Promise<ToolDefinition>
  getCustom(id: ToolId): Promise<CustomToolSpec | null>
  deleteCustom(id: ToolId): Promise<void>
  /** Run a tool once outside any workflow, in a scratch folder. */
  test(id: ToolId, input: Record<string, unknown>): Promise<ToolTestResult>
  /** Detect optional binaries again and return the updated list. */
  rescan(): Promise<ToolDefinition[]>
  mcpServers(): Promise<{ config: McpServerConfig; status: McpServerStatus }[]>
  saveMcpServer(config: McpServerConfig): Promise<McpServerStatus>
  deleteMcpServer(id: string): Promise<void>
  dispose(): Promise<void>
}

// ---------- skills (src/main/skills) ----------
export interface SkillStore {
  list(): Promise<Skill[]>
  get(id: SkillId): Promise<Skill | null>
  save(skill: Skill): Promise<Skill>
  delete(id: SkillId): Promise<void>
  importClaudeSkills(): Promise<Skill[]>
}

// ---------- engine (src/main/engine) ----------
export interface RunEngineDeps {
  runs: RunStore
  artifacts: ArtifactStore
  tools: ToolRegistry
  skills: SkillStore
  providers: ProviderRegistry
  /** Root for per-run scratch folders. */
  workRoot: string
}

export interface RunEngine {
  start(workflow: Workflow, opts?: StartRunOptions): Promise<RunId>
  cancel(runId: RunId): Promise<void>
  submitHumanInput(runId: RunId, nodeId: NodeId, values: Record<string, unknown>): Promise<void>
  retryNode(runId: RunId, nodeId: NodeId): Promise<void>
  /** Live state for runs in memory; falls back to the store. */
  get(runId: RunId): Promise<Run | null>
  onEvent(listener: (e: RunEvent) => void): () => void
  /** Called once at boot: mark interrupted runs failed (waiting runs stay resumable). */
  recover(): Promise<void>
  dispose(): Promise<void>
}

// ---------- triggers (src/main/engine/triggers) ----------
export interface TriggerControl {
  status(): TriggerStatus
  getSettings(): Promise<TriggerSettings>
  updateSettings(patch: Partial<TriggerSettings>): Promise<TriggerSettings>
}

export type ArtifactSaver = (input: NewArtifact) => Promise<ArtifactRef>

export interface Services {
  dataDir: string
  workflows: WorkflowStore
  runs: RunStore
  artifacts: ArtifactStore
  versions: VersionStore
  providers: ProviderRegistry
  builder: WorkflowBuilder
  tools: ToolRegistry
  skills: SkillStore
  engine: RunEngine
  /** Schedules and webhooks. */
  triggers: TriggerControl
  /** The Reel Engine automation key. Stays in main. */
  reelEngineKey: SecretBox
}

export class NotImplementedError extends Error {
  constructor(what: string) {
    super(`${what} isn't built yet.`)
    this.name = 'NotImplementedError'
  }
}
