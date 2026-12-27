import type { AiUsage } from './ai'
import type { ArtifactRef } from './artifact'
import type { IsoDate, NodeId, RunId, WorkflowId } from './ids'
import type { HumanField, Workflow } from './workflow'

export type RunStatus = 'queued' | 'running' | 'waiting' | 'succeeded' | 'failed' | 'cancelled'

export type NodeRunStatus =
  | 'idle'
  | 'pending' // waiting on upstream nodes
  | 'running'
  | 'waiting_input' // human node waiting for the user
  | 'succeeded'
  | 'failed'
  | 'skipped' // disabled, or upstream failed
  | 'cancelled'

/** What a finished node hands to its dependants. */
export interface NodeOutput {
  /** Main text result (agent answer, tool summary, human answers rendered as text). */
  text: string
  /** Structured result when available (json agents, tool results, human form values). */
  json?: unknown
  artifacts: ArtifactRef[]
}

export interface LogEntry {
  at: IsoDate
  level: 'info' | 'warn' | 'error' | 'debug'
  message: string
}

export interface ToolCallRecord {
  callId: string
  toolId: string
  input: unknown
  ok?: boolean
  summary?: string
  startedAt: IsoDate
  finishedAt?: IsoDate
}

export interface HumanInputRequest {
  nodeId: NodeId
  instructions: string
  /** Fields with optionsFrom already resolved into options. */
  fields: HumanField[]
  /** Upstream outputs to show beside the form, keyed by node key. */
  upstream: Record<string, NodeOutput>
}

export interface NodeRunState {
  nodeId: NodeId
  status: NodeRunStatus
  startedAt?: IsoDate
  finishedAt?: IsoDate
  /** The fully resolved prompt / params sent, for transparency. */
  resolvedInput?: { system?: string; prompt?: string; params?: Record<string, unknown> }
  /** Live streamed text while running; final text once done. */
  streamText?: string
  output?: NodeOutput
  error?: string
  toolCalls: ToolCallRecord[]
  logs: LogEntry[]
  usage?: AiUsage
  humanRequest?: HumanInputRequest
  /**
   * Set while a step is paused by a used-up AI plan: when the plan resets (ISO). The engine
   * tries the step again then, also after an app restart.
   */
  resumeAt?: IsoDate
  attempt: number
}

export interface Run {
  id: RunId
  workflowId: WorkflowId
  /** Frozen copy of the workflow as it was when the run started. */
  workflow: Workflow
  status: RunStatus
  /** Values entered on the trigger's input form, if any. */
  triggerInputs?: Record<string, unknown>
  startedAt: IsoDate
  finishedAt?: IsoDate
  nodes: Record<NodeId, NodeRunState>
  error?: string
  trigger: 'manual' | 'schedule' | 'webhook'
  /** Set when this run only tested one step (see StartRunOptions.testNodeId). */
  testNodeId?: NodeId
  /** Set for dry runs, so tools can pretend too (see ToolContext.dryRun). */
  dryRun?: boolean
}

export interface RunSummary {
  id: RunId
  workflowId: WorkflowId
  status: RunStatus
  startedAt: IsoDate
  finishedAt?: IsoDate
  artifactCount: number
}

export interface StartRunOptions {
  triggerInputs?: Record<string, unknown>
  /** Run only from this node onwards, reusing earlier outputs from `reuseRunId`. */
  fromNodeId?: NodeId
  reuseRunId?: RunId
  /** Swap every agent's provider for the offline mock: no AI calls, no cost. */
  dryRun?: boolean
  /**
   * Test one step on its own: only this step runs, every other step is skipped.
   * Its earlier steps are filled in from `sampleOutputs` (by step key), else from
   * `reuseRunId`'s outputs, else left empty. The run records `testNodeId`.
   */
  testNodeId?: NodeId
  /** Stand-in results for earlier steps when testing a step, keyed by step key. */
  sampleOutputs?: Record<string, NodeOutput>
}

/** Streamed from main to renderer on the runs:event channel. */
export type RunEvent =
  | { type: 'run.started'; runId: RunId; workflowId: WorkflowId; at: IsoDate }
  | { type: 'run.status'; runId: RunId; status: RunStatus; at: IsoDate; error?: string }
  | {
      type: 'node.status'
      runId: RunId
      nodeId: NodeId
      status: NodeRunStatus
      at: IsoDate
      error?: string
    }
  | {
      type: 'node.input'
      runId: RunId
      nodeId: NodeId
      resolvedInput: NonNullable<NodeRunState['resolvedInput']>
    }
  | { type: 'node.text'; runId: RunId; nodeId: NodeId; delta: string }
  | { type: 'node.log'; runId: RunId; nodeId: NodeId; entry: LogEntry }
  | { type: 'node.tool_call'; runId: RunId; nodeId: NodeId; call: ToolCallRecord }
  | { type: 'node.waiting_input'; runId: RunId; nodeId: NodeId; request: HumanInputRequest }
  | { type: 'node.output'; runId: RunId; nodeId: NodeId; output: NodeOutput; usage?: AiUsage }
  | { type: 'artifact.created'; runId: RunId; nodeId: NodeId; artifact: ArtifactRef }

export const TERMINAL_RUN_STATUSES: readonly RunStatus[] = ['succeeded', 'failed', 'cancelled']
export const TERMINAL_NODE_STATUSES: readonly NodeRunStatus[] = [
  'succeeded',
  'failed',
  'skipped',
  'cancelled'
]
