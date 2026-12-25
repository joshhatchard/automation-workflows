import type { SkillId, ToolId } from './ids'
import type { CustomToolSpec, Skill } from './tools'
import type { Workflow } from './workflow'

/**
 * AI provider adapter contract.
 *
 * Keep this shape in sync with the sibling app (design-varients-canvas) so the
 * adapters can be shared later. Providers run in the Electron main process.
 */
export type ProviderId = 'claude-code' | 'codex' | 'anthropic' | 'mock'

export interface ModelRef {
  provider: ProviderId
  /** Provider-specific model name, e.g. "sonnet", "opus", "gpt-5-codex". Empty = provider default. */
  model?: string
  /**
   * True: ignore provider/model here and use the workflow's default
   * (Workflow.defaultModel), else the app's (AiSettings). See resolveModelRef().
   */
  inherit?: boolean
}

export interface ProviderStatus {
  id: ProviderId
  label: string
  available: boolean
  /** CLI version or API reachability detail. */
  detail?: string
  /** Why it's unavailable, in plain words, e.g. "Claude Code not found on PATH". */
  reason?: string
}

export type AiOutputFormat = 'text' | 'markdown' | 'json'

export interface AiRequest {
  /** System / role instructions (the agent's prompt plus inlined skills). */
  system?: string
  /** The user turn: resolved input for this step. */
  prompt: string
  model?: string
  outputFormat: AiOutputFormat
  /** JSON Schema the answer must match when outputFormat is 'json'. */
  jsonSchema?: Record<string, unknown>
  /** Tools the agent may call. The adapter maps these to whatever the provider supports. */
  tools?: AiToolSpec[]
  /** Working directory for CLI providers (the run's scratch folder). */
  cwd?: string
  maxTurns?: number
  /**
   * Skills for this step. When the engine sends them here instead of inlining
   * them into `system`, each provider adds them itself: Claude Code as real
   * skill folders it can load, the others inlined into the system prompt.
   */
  skills?: AiSkill[]
}

export interface AiSkill {
  id: SkillId
  name: string
  description: string
  /** SKILL.md body (markdown, without front matter). */
  instructions: string
  /** Folder holding SKILL.md and any files it refers to (imported skills). */
  path?: string
}

/**
 * Why a provider stopped. `usage_limit`: the user's Claude/ChatGPT plan limit
 * is used up (the engine can pause the run until `retryAt`); `rate_limit`: too
 * many requests right now; `not_signed_in`: the CLI needs signing in or the key
 * was rejected.
 */
export type AiErrorCode = 'usage_limit' | 'rate_limit' | 'not_signed_in' | 'cancelled' | 'other'

export interface AiToolSpec {
  id: ToolId
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

export interface AiUsage {
  inputTokens?: number
  outputTokens?: number
  costUsd?: number
}

/** Streamed events from a provider. Ends with exactly one 'done' or 'error'. */
export type AiEvent =
  | { type: 'text'; delta: string }
  | { type: 'thinking'; delta: string }
  | { type: 'tool_call'; callId: string; toolId: string; input: unknown }
  | { type: 'tool_result'; callId: string; ok: boolean; summary: string }
  | { type: 'usage'; usage: AiUsage }
  | { type: 'done'; text: string; json?: unknown; usage?: AiUsage }
  | {
      type: 'error'
      message: string
      code?: AiErrorCode
      /** When it's worth trying again (ISO time), if known. */ retryAt?: string
    }

/**
 * Executes a tool call on behalf of a provider that does its own tool loop
 * (the Anthropic API adapter). CLI providers may ignore it.
 */
export type ToolCallExecutor = (
  toolId: ToolId,
  input: unknown
) => Promise<{ ok: boolean; content: string }>

/** A model the inspector can offer for a provider. */
export interface ModelOption {
  /** Passed as AiRequest.model. '' means the provider's own default. */
  id: string
  label: string
  description?: string
}

export interface ProviderTestResult {
  ok: boolean
  message: string
}

export interface AiProvider {
  readonly id: ProviderId
  readonly label: string
  detect(): Promise<ProviderStatus>
  /**
   * End-to-end check behind "Test connection": a tiny real call for CLIs, a
   * free API call for keys. Optional; the registry falls back to detect().
   */
  test?(): Promise<ProviderTestResult>
  /** Models to offer in a dropdown. Optional; users can still type any model name. */
  models?(): Promise<ModelOption[]>
  run(
    req: AiRequest,
    opts: { signal: AbortSignal; executeTool?: ToolCallExecutor }
  ): AsyncIterable<AiEvent>
}

export interface AiSettings {
  defaultProvider: ProviderId
  defaultModel?: string
  /** Stored by main in the OS keychain (safeStorage); the renderer only sees whether it is set. */
  anthropicKeySet: boolean
  claudeCodePath?: string
  codexPath?: string
  /**
   * When Claude Code or Codex reports a plan usage limit, run the step again on
   * the Anthropic API key (if one is saved) instead of stopping. Off by default
   * because it costs money.
   */
  fallbackToApiKey?: boolean
}

/** Request to have the connected AI draft a whole workflow. */
export interface BuildWorkflowRequest {
  prompt: string
  provider: ProviderId
  model?: string
  /** When set, the AI edits this workflow instead of starting fresh. */
  baseWorkflowId?: string
  /** Skills and tools the AI may reference in the workflow it designs. */
  availableSkillIds?: SkillId[]
  availableToolIds?: ToolId[]
}

/**
 * What "Build with AI" sends back. Nothing here is saved yet: the user sees it
 * as a preview and Apply saves the new skills and tools, then the workflow.
 */
export interface BuildWorkflowResult {
  workflow: Workflow
  /** Plain-words summary for the chat (first line), then anything that was fixed up. */
  notes: string
  /** Skills the change needs that don't exist yet. The workflow already refers to their ids. */
  newSkills?: Skill[]
  /** Custom tools the change needs that don't exist yet. The workflow already refers to their ids. */
  newTools?: CustomToolSpec[]
}
