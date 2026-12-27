import type {
  AiSettings,
  BuildWorkflowRequest,
  BuildWorkflowResult,
  ModelOption,
  ProviderId,
  ProviderStatus
} from './ai'
import type { Artifact, ArtifactQuery } from './artifact'
import type { VersionId, WorkflowVersion, WorkflowVersionSummary } from './history'
import type { ArtifactId, McpServerId, NodeId, RunId, SkillId, ToolId, WorkflowId } from './ids'
import type { Run, RunEvent, RunSummary, StartRunOptions } from './run'
import type {
  CustomToolSpec,
  McpServerConfig,
  McpServerStatus,
  Skill,
  ToolDefinition,
  ToolTestResult
} from './tools'
import type { TriggerSettings, TriggerStatus } from './triggers'
import type { Workflow, WorkflowSummary } from './workflow'

/** Template info for the "New workflow" picker (build() stays in main/shared). */
export interface TemplateInfo {
  id: string
  name: string
  description: string
  icon?: string
  /** Gallery grouping, e.g. "Content", "Research". */
  category?: string
  /** Steps that run (notes left out). */
  stepCount?: number
  /** Built-in tool ids the template uses. */
  tools?: string[]
  /** True when a step pauses for you. */
  hasHumanStep?: boolean
}

/**
 * The whole renderer <-> main contract. Exposed as `window.api` by preload.
 * Every method maps to one ipcMain.handle channel named `${group}:${method}`.
 */
export interface AppApi {
  workflows: {
    list(): Promise<WorkflowSummary[]>
    get(id: WorkflowId): Promise<Workflow | null>
    save(workflow: Workflow): Promise<Workflow>
    create(input: { name?: string; templateId?: string }): Promise<Workflow>
    duplicate(id: WorkflowId): Promise<Workflow>
    delete(id: WorkflowId): Promise<void>
    exportJson(id: WorkflowId): Promise<string>
    importJson(json: string): Promise<Workflow>
    templates(): Promise<TemplateInfo[]>
  }
  runs: {
    start(workflowId: WorkflowId, opts?: StartRunOptions): Promise<RunId>
    cancel(runId: RunId): Promise<void>
    submitHumanInput(runId: RunId, nodeId: NodeId, values: Record<string, unknown>): Promise<void>
    retryNode(runId: RunId, nodeId: NodeId): Promise<void>
    get(runId: RunId): Promise<Run | null>
    list(workflowId: WorkflowId): Promise<RunSummary[]>
    delete(runId: RunId): Promise<void>
    /** Subscribe to live events for all runs. Returns an unsubscribe function. */
    onEvent(listener: (event: RunEvent) => void): () => void
  }
  artifacts: {
    list(query: ArtifactQuery): Promise<Artifact[]>
    /** Text content for text-like kinds; a file:// URL for media. */
    read(id: ArtifactId): Promise<{ text?: string; url?: string }>
    open(id: ArtifactId): Promise<void>
    reveal(id: ArtifactId): Promise<void>
    pin(id: ArtifactId, pinned: boolean): Promise<void>
    delete(id: ArtifactId): Promise<void>
  }
  tools: {
    list(): Promise<ToolDefinition[]>
    saveCustom(spec: CustomToolSpec): Promise<ToolDefinition>
    /** The saved spec of a custom tool, so it can be edited. */
    getCustom(id: ToolId): Promise<CustomToolSpec | null>
    deleteCustom(id: ToolId): Promise<void>
    /** Run a tool once with sample input in a scratch folder (Tools page "Test"). */
    test(id: ToolId, input: Record<string, unknown>): Promise<ToolTestResult>
    /** Look for ffmpeg, yt-dlp and voices again, e.g. after installing one. */
    rescan(): Promise<ToolDefinition[]>
    mcpServers(): Promise<{ config: McpServerConfig; status: McpServerStatus }[]>
    saveMcpServer(config: McpServerConfig): Promise<McpServerStatus>
    deleteMcpServer(id: McpServerId): Promise<void>
  }
  skills: {
    list(): Promise<Skill[]>
    save(skill: Skill): Promise<Skill>
    delete(id: SkillId): Promise<void>
    /** Import SKILL.md folders from ~/.claude/skills (and project .claude/skills). */
    importClaudeSkills(): Promise<Skill[]>
  }
  ai: {
    providers(): Promise<ProviderStatus[]>
    getSettings(): Promise<AiSettings>
    setSettings(patch: Partial<Omit<AiSettings, 'anthropicKeySet'>>): Promise<AiSettings>
    setAnthropicKey(key: string | null): Promise<AiSettings>
    /** Draft (or revise) a workflow with the connected AI. Not saved until the user saves it. */
    buildWorkflow(req: BuildWorkflowRequest): Promise<BuildWorkflowResult>
    testProvider(id: ProviderId): Promise<{ ok: boolean; message: string }>
    /** Models to offer in the inspector's dropdown for this provider. */
    models(id: ProviderId): Promise<ModelOption[]>
  }
  /** Schedules and webhooks. Settings take effect at once. */
  triggers: {
    status(): Promise<TriggerStatus>
    getSettings(): Promise<TriggerSettings>
    setSettings(patch: Partial<TriggerSettings>): Promise<TriggerSettings>
  }
  /** The key itself never reaches the renderer. */
  reelEngine: {
    hasKey(): Promise<boolean>
    /** Stored encrypted; null clears it. Returns whether a key is set now. */
    setKey(key: string | null): Promise<boolean>
  }
  versions: {
    /** Newest first. */
    list(workflowId: WorkflowId): Promise<WorkflowVersionSummary[]>
    get(workflowId: WorkflowId, versionId: VersionId): Promise<WorkflowVersion | null>
    /** Save the workflow as it is now as a named version. */
    save(workflowId: WorkflowId, label?: string): Promise<WorkflowVersionSummary>
    /** Make an older version the current workflow (saved as a new "restore" version). */
    restore(workflowId: WorkflowId, versionId: VersionId): Promise<Workflow>
  }
  app: {
    version(): Promise<string>
    dataDir(): Promise<string>
    openExternal(url: string): Promise<void>
    /**
     * Dock / taskbar badge: how many runs are waiting for the user. 0 clears it.
     * macOS and Linux show the number; Windows flashes the taskbar button instead.
     */
    setBadge(count: number): Promise<void>
  }
}

export const RUN_EVENT_CHANNEL = 'runs:event'

/** Channel names, derived from AppApi so main and preload cannot drift. */
export type ApiGroup = keyof AppApi
export type ApiChannel = {
  [G in ApiGroup]: `${G & string}:${Exclude<keyof AppApi[G], 'onEvent'> & string}`
}[ApiGroup]

export const API_CHANNELS = {
  workflows: [
    'list',
    'get',
    'save',
    'create',
    'duplicate',
    'delete',
    'exportJson',
    'importJson',
    'templates'
  ],
  runs: ['start', 'cancel', 'submitHumanInput', 'retryNode', 'get', 'list', 'delete'],
  artifacts: ['list', 'read', 'open', 'reveal', 'pin', 'delete'],
  tools: [
    'list',
    'saveCustom',
    'getCustom',
    'deleteCustom',
    'test',
    'rescan',
    'mcpServers',
    'saveMcpServer',
    'deleteMcpServer'
  ],
  skills: ['list', 'save', 'delete', 'importClaudeSkills'],
  ai: [
    'providers',
    'getSettings',
    'setSettings',
    'setAnthropicKey',
    'buildWorkflow',
    'testProvider',
    'models'
  ],
  triggers: ['status', 'getSettings', 'setSettings'],
  reelEngine: ['hasKey', 'setKey'],
  versions: ['list', 'get', 'save', 'restore'],
  app: ['version', 'dataDir', 'openExternal', 'setBadge']
} as const satisfies { [G in ApiGroup]: readonly Exclude<keyof AppApi[G], 'onEvent'>[] }
