import type { ArtifactRef, NewArtifact } from './artifact'
import type { IsoDate, McpServerId, NodeId, RunId, SkillId, ToolId, WorkflowId } from './ids'

export type ToolCategory =
  'web' | 'files' | 'media' | 'voice' | 'data' | 'social' | 'custom' | 'mcp'

export type ToolSource = 'builtin' | 'custom' | 'mcp'

/** What the renderer and AI see about a tool. Serialisable. */
export interface ToolDefinition {
  id: ToolId
  name: string
  description: string
  category: ToolCategory
  source: ToolSource
  /** JSON Schema for the tool's input. */
  inputSchema: Record<string, unknown>
  /** Plain words: what comes back. */
  outputDescription?: string
  /** False when a dependency is missing (e.g. ffmpeg); reason says why. */
  available: boolean
  reason?: string
  /** True for stubs that return placeholder output (e.g. TTS in v1). */
  stub?: boolean
  mcpServerId?: McpServerId
}

export interface ToolResult {
  ok: boolean
  /** Human-readable result; also what an agent sees. */
  text: string
  json?: unknown
  artifacts?: ArtifactRef[]
  error?: string
}

/** Passed to tool handlers in main. */
export interface ToolContext {
  workflowId: WorkflowId
  runId: RunId
  nodeId: NodeId
  /** Scratch folder for this run (absolute path). */
  workDir: string
  signal: AbortSignal
  /** A dry run: tools that spend money, take long or save lasting state should pretend. */
  dryRun?: boolean
  log(message: string, level?: 'info' | 'warn' | 'error'): void
  saveArtifact(artifact: NewArtifact): Promise<ArtifactRef>
}

/** Main-process implementation of a tool. */
export interface ToolHandler {
  definition: ToolDefinition
  execute(input: unknown, ctx: ToolContext): Promise<ToolResult>
}

/** User-defined tools, stored as data. */
export type CustomToolSpec =
  | {
      kind: 'command'
      id: ToolId
      name: string
      description: string
      /** Executable, e.g. "python3". */
      command: string
      /** Args; may contain {{input.<field>}} placeholders. */
      args: string[]
      inputSchema: Record<string, unknown>
      cwd?: string
      timeoutMs?: number
    }
  | {
      kind: 'http'
      id: ToolId
      name: string
      description: string
      method: 'GET' | 'POST'
      /** May contain {{input.<field>}} placeholders. */
      url: string
      headers?: Record<string, string>
      bodyTemplate?: string
      inputSchema: Record<string, unknown>
    }

export interface McpServerConfig {
  id: McpServerId
  name: string
  transport: 'stdio' | 'http'
  command?: string
  args?: string[]
  env?: Record<string, string>
  url?: string
  /** HTTP headers for 'http' servers (e.g. Authorization). ${VAR} is expanded from the environment. */
  headers?: Record<string, string>
  enabled: boolean
}

/** What "Test" on the Tools page gets back after running a tool once with sample input. */
export interface ToolTestResult {
  result: ToolResult
  /** Lines the tool logged while it ran. */
  logs: string[]
  durationMs: number
  /** Scratch folder the test ran in, so files it made can be found. */
  workDir: string
}

export interface McpServerStatus {
  id: McpServerId
  connected: boolean
  toolCount: number
  error?: string
}

/**
 * A skill is reusable know-how an agent can be given: markdown instructions,
 * optionally with resource files. Compatible with Claude Code skills (SKILL.md).
 */
export interface Skill {
  id: SkillId
  name: string
  description: string
  /** Markdown body inlined into the agent's system prompt. */
  instructions: string
  source: 'builtin' | 'user' | 'claude-code'
  /** Folder on disk for imported skills. */
  path?: string
  /** Tools this skill expects the agent to have. */
  suggestedTools?: ToolId[]
  updatedAt: IsoDate
}
