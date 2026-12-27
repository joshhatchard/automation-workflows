import { z } from 'zod'
import { WORKFLOW_SCHEMA_VERSION, type Workflow } from './types'

/**
 * Runtime schema for workflows. Used to validate imports and anything an AI
 * builds before it touches the canvas. Keep in sync with types/workflow.ts
 * (the type test in schema.test.ts fails if they drift).
 */
const xy = z.object({ x: z.number(), y: z.number() })
const providerId = z.enum(['claude-code', 'codex', 'anthropic', 'mock'])
const jsonObject = z.record(z.string(), z.unknown())

export const humanFieldSchema = z.object({
  key: z.string().min(1),
  label: z.string(),
  type: z.enum(['text', 'longtext', 'url', 'number', 'choice', 'multichoice', 'file', 'confirm', 'review']),
  required: z.boolean().optional(),
  help: z.string().optional(),
  placeholder: z.string().optional(),
  options: z.array(z.string()).optional(),
  optionsFrom: z.string().optional(),
  reviewOptions: z.array(z.object({ id: z.string(), title: z.string(), premise: z.string(), script: z.string(), judge: z.string().optional() }).passthrough()).optional(),
  defaultValue: z.unknown().optional()
})

const base = {
  id: z.string().min(1),
  label: z.string(),
  key: z.string(),
  description: z.string().optional(),
  position: xy,
  size: z.object({ width: z.number(), height: z.number() }).optional(),
  color: z.string().optional(),
  disabled: z.boolean().optional(),
  continueOnError: z.boolean().optional()
}

export const triggerConfigSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('manual'), inputs: z.array(humanFieldSchema).optional() }),
  z.object({ type: z.literal('schedule'), cron: z.string(), timezone: z.string().optional() }),
  z.object({ type: z.literal('webhook'), path: z.string(), secret: z.string().optional() })
])

const modelRef = z.object({
  provider: providerId,
  model: z.string().optional(),
  inherit: z.boolean().optional()
})

export const agentConfigSchema = z.object({
  instructions: z.string(),
  inputTemplate: z.string().optional(),
  model: modelRef,
  skills: z.array(z.string()),
  tools: z.array(z.string()),
  outputFormat: z.enum(['text', 'markdown', 'json']),
  jsonSchema: jsonObject.optional(),
  maxTurns: z.number().int().positive().optional(),
  saveAs: z.string().optional()
})

export const humanConfigSchema = z.object({
  instructions: z.string(),
  fields: z.array(humanFieldSchema),
  showUpstream: z.boolean().optional()
})

export const toolNodeConfigSchema = z.object({
  toolId: z.string(),
  params: jsonObject,
  saveAs: z.string().optional()
})

export const outputConfigSchema = z.object({
  template: z.string().optional(),
  format: z.enum(['markdown', 'text', 'json']),
  fileName: z.string().min(1)
})

export const workflowNodeSchema = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('trigger'), config: triggerConfigSchema }),
  z.object({ ...base, kind: z.literal('agent'), config: agentConfigSchema }),
  z.object({ ...base, kind: z.literal('human'), config: humanConfigSchema }),
  z.object({ ...base, kind: z.literal('tool'), config: toolNodeConfigSchema }),
  z.object({ ...base, kind: z.literal('output'), config: outputConfigSchema }),
  z.object({
    ...base,
    kind: z.literal('note'),
    config: z.object({ text: z.string(), style: z.enum(['sticky', 'section']).optional() })
  })
])

export const workflowEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  condition: z.string().optional(),
  label: z.string().optional()
})

export const workflowSchema = z.object({
  schemaVersion: z.literal(WORKFLOW_SCHEMA_VERSION),
  id: z.string().min(1),
  name: z.string(),
  description: z.string().optional(),
  icon: z.string().optional(),
  nodes: z.array(workflowNodeSchema),
  edges: z.array(workflowEdgeSchema),
  viewport: z.object({ x: z.number(), y: z.number(), zoom: z.number() }).optional(),
  tags: z.array(z.string()).optional(),
  defaultModel: modelRef.optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  lastEditedBy: z.enum(['user', 'ai']).optional()
})

export function parseWorkflow(
  input: unknown
): { ok: true; workflow: Workflow } | { ok: false; error: string } {
  const r = workflowSchema.safeParse(input)
  if (r.success) return { ok: true, workflow: r.data as Workflow }
  return {
    ok: false,
    error: r.error.issues
      .slice(0, 8)
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ')
  }
}
