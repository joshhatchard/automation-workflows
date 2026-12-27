import type { ModelRef, AiOutputFormat } from './ai'
import type { EdgeId, IsoDate, NodeId, SkillId, ToolId, WorkflowId } from './ids'

export const WORKFLOW_SCHEMA_VERSION = 1

/**
 * Node kinds. Everything a user sees on the canvas is one of these.
 * - trigger: how a run starts (manual now; schedule and webhook later)
 * - agent:   an AI step with its own prompt, model, skills and tools
 * - human:   pauses the run until the user fills in a form
 * - tool:    calls one tool directly, no AI (fetch a URL, extract frames...)
 * - output:  collects results and saves them as named artifacts
 * - note:    a sticky note on the canvas; never executed
 */
export type NodeKind = 'trigger' | 'agent' | 'human' | 'tool' | 'output' | 'note'

/** Canvas position, in flow coordinates. */
export interface XY {
  x: number
  y: number
}

interface NodeBase<K extends NodeKind, C> {
  id: NodeId
  kind: K
  /** Display name, shown on the node. */
  label: string
  /**
   * Stable slug used in templates, e.g. {{steps.find_reels.text}}.
   * Unique within a workflow; lowercase letters, digits and underscores.
   */
  key: string
  description?: string
  position: XY
  /** Optional explicit size (notes, resized nodes). */
  size?: { width: number; height: number }
  /** User colour tag. */
  color?: string
  /** Disabled nodes are skipped during runs (their dependants still run). */
  disabled?: boolean
  /**
   * If this step fails (or its tool isn't installed), carry on: dependants run
   * with this step's output empty instead of being skipped. For nice-to-have
   * steps like frame extraction or a preview voiceover.
   */
  continueOnError?: boolean
  config: C
}

// ---------- trigger ----------
export type TriggerConfig =
  | { type: 'manual'; inputs?: HumanField[] }
  | { type: 'schedule'; cron: string; timezone?: string } // not executed in v1
  | { type: 'webhook'; path: string; secret?: string } // not executed in v1

// ---------- agent ----------
export interface AgentConfig {
  /** The agent's role and instructions (system prompt). Templates allowed. */
  instructions: string
  /**
   * What the agent receives as its user turn. Templates allowed.
   * Default: "{{input}}" (all upstream outputs, labelled).
   */
  inputTemplate?: string
  model: ModelRef
  skills: SkillId[]
  tools: ToolId[]
  outputFormat: AiOutputFormat
  jsonSchema?: Record<string, unknown>
  maxTurns?: number
  /** Save the final answer as an artifact with this file name (e.g. "hooks.md"). */
  saveAs?: string
}

// ---------- human ----------
export type HumanFieldType =
  'text' | 'longtext' | 'url' | 'number' | 'choice' | 'multichoice' | 'file' | 'confirm' | 'review'

/** A script shown in a review field. Kept structured so edits are not lost in display labels. */
export interface ReviewOption {
  id: string
  title: string
  premise: string
  script: string
  judge?: string
  maxWords?: number
  maxLines?: number
  [key: string]: unknown
}

export interface HumanField {
  key: string
  label: string
  type: HumanFieldType
  required?: boolean
  help?: string
  placeholder?: string
  /** Static options for choice / multichoice. */
  options?: string[]
  /**
   * Template that resolves to a JSON array (or newline list) of options,
   * e.g. "{{steps.find_reels.json.reels}}". Lets the user pick from upstream results.
   */
  optionsFrom?: string
  /** Structured options for a review field, normally filled from optionsFrom at run time. */
  reviewOptions?: ReviewOption[]
  /** Limits for edited scripts in a review field. */
  maxWords?: number
  maxLines?: number
  defaultValue?: unknown
}

export interface HumanConfig {
  /** What the user should do, shown at the top of the form. Templates allowed. */
  instructions: string
  fields: HumanField[]
  /** Show upstream outputs next to the form. Default true. */
  showUpstream?: boolean
}

// ---------- tool ----------
export interface ToolNodeConfig {
  toolId: ToolId
  /** Tool input; string values may contain templates. */
  params: Record<string, unknown>
  saveAs?: string
}

// ---------- output ----------
export interface OutputConfig {
  /** Template for the output body. Default "{{input}}". */
  template?: string
  format: 'markdown' | 'text' | 'json'
  /** File name for the saved artifact, e.g. "scripts.md". */
  fileName: string
}

// ---------- note ----------
export interface NoteConfig {
  text: string
  /**
   * 'sticky' (default): a sticky note. 'section': a labelled frame drawn behind
   * a group of steps; `text` is its label and moving it moves the steps inside.
   * Canvas-only either way; never executed.
   */
  style?: 'sticky' | 'section'
}

export type TriggerNode = NodeBase<'trigger', TriggerConfig>
export type AgentNode = NodeBase<'agent', AgentConfig>
export type HumanNode = NodeBase<'human', HumanConfig>
export type ToolNode = NodeBase<'tool', ToolNodeConfig>
export type OutputNode = NodeBase<'output', OutputConfig>
export type NoteNode = NodeBase<'note', NoteConfig>

export type WorkflowNode = TriggerNode | AgentNode | HumanNode | ToolNode | OutputNode | NoteNode

export type NodeOfKind<K extends NodeKind> = Extract<WorkflowNode, { kind: K }>

export interface WorkflowEdge {
  id: EdgeId
  source: NodeId
  target: NodeId
  /** Reserved for branching (v2): only follow this edge when the expression is truthy. */
  condition?: string
  label?: string
}

export interface Viewport {
  x: number
  y: number
  zoom: number
}

export interface Workflow {
  schemaVersion: typeof WORKFLOW_SCHEMA_VERSION
  id: WorkflowId
  name: string
  description?: string
  /** Emoji or short icon name for the sidebar. */
  icon?: string
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
  viewport?: Viewport
  /** Free-form tags, e.g. "reels", "research". */
  tags?: string[]
  /** Model for agent steps whose model is set to inherit (ModelRef.inherit). */
  defaultModel?: ModelRef
  createdAt: IsoDate
  updatedAt: IsoDate
  /** Who made the last structural change: the user or an AI build. */
  lastEditedBy?: 'user' | 'ai'
}

/** Lightweight row for lists. */
export interface WorkflowSummary {
  id: WorkflowId
  name: string
  icon?: string
  description?: string
  nodeCount: number
  updatedAt: IsoDate
  lastRunStatus?: import('./run').RunStatus
}

/** A starter workflow shipped with the app. */
export interface WorkflowTemplate {
  id: string
  name: string
  description: string
  icon?: string
  /** Gallery grouping, e.g. "Content", "Research". */
  category?: string
  /** Returns a fresh workflow with new ids each time. */
  build(): Workflow
}
