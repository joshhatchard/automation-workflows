import { z } from 'zod'

/**
 * What the AI writes back. It's a key-based version of `WorkflowPatch`
 * (src/shared/patch.ts): the AI refers to steps by their template key, never
 * by id, and can leave out config fields it doesn't care about. `convert.ts`
 * turns it into a real `WorkflowPatch` with ids and full configs.
 */
const NODE_KINDS = ['trigger', 'agent', 'human', 'tool', 'output', 'note'] as const

const config = z.record(z.string(), z.unknown())

export const draftOpSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('addNode'),
    kind: z.enum(NODE_KINDS),
    key: z.string().optional(),
    label: z.string().min(1),
    description: z.string().optional(),
    /** Key of the step this one comes after (adds the connection). */
    after: z.string().optional(),
    config: config.optional()
  }),
  z.object({
    op: z.literal('updateNode'),
    key: z.string().min(1),
    label: z.string().optional(),
    description: z.string().optional(),
    disabled: z.boolean().optional(),
    config: config.optional()
  }),
  z.object({ op: z.literal('removeNode'), key: z.string().min(1) }),
  z.object({ op: z.literal('connect'), from: z.string().min(1), to: z.string().min(1) }),
  z.object({ op: z.literal('disconnect'), from: z.string().min(1), to: z.string().min(1) }),
  z.object({
    op: z.literal('addSkill'),
    name: z.string().min(1),
    description: z.string().default(''),
    instructions: z.string().min(1)
  }),
  z.object({
    op: z.literal('addTool'),
    toolKind: z.enum(['http', 'command']),
    name: z.string().min(1),
    description: z.string().default(''),
    method: z.enum(['GET', 'POST']).optional(),
    url: z.string().optional(),
    headers: z.record(z.string(), z.string()).optional(),
    bodyTemplate: z.string().optional(),
    command: z.string().optional(),
    args: z.array(z.string()).optional(),
    inputSchema: config.optional()
  }),
  z.object({
    op: z.literal('setMeta'),
    name: z.string().optional(),
    description: z.string().optional(),
    icon: z.string().optional()
  })
])

export const draftPatchSchema = z.object({
  summary: z.string(),
  ops: z.array(draftOpSchema)
})

export type DraftOp = z.infer<typeof draftOpSchema>
export type DraftPatch = z.infer<typeof draftPatchSchema>

/**
 * JSON Schema handed to the provider (Claude Code --json-schema, Codex
 * --output-schema, tool forcing on the API). Deliberately loose (one flat op
 * shape, config is any object) because strict unions trip up some providers;
 * zod above does the real checking.
 */
export const DRAFT_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  required: ['summary', 'ops'],
  properties: {
    summary: {
      type: 'string',
      description: 'One or two plain sentences to the user about what changed.'
    },
    ops: {
      type: 'array',
      items: {
        type: 'object',
        required: ['op'],
        properties: {
          op: {
            type: 'string',
            enum: [
              'addNode',
              'updateNode',
              'removeNode',
              'connect',
              'disconnect',
              'addSkill',
              'addTool',
              'setMeta'
            ]
          },
          kind: { type: 'string', enum: [...NODE_KINDS] },
          key: { type: 'string' },
          label: { type: 'string' },
          description: { type: 'string' },
          after: { type: 'string' },
          from: { type: 'string' },
          to: { type: 'string' },
          disabled: { type: 'boolean' },
          name: { type: 'string' },
          icon: { type: 'string' },
          config: { type: 'object' },
          instructions: { type: 'string' },
          toolKind: { type: 'string', enum: ['http', 'command'] },
          method: { type: 'string', enum: ['GET', 'POST'] },
          url: { type: 'string' },
          headers: { type: 'object' },
          bodyTemplate: { type: 'string' },
          command: { type: 'string' },
          args: { type: 'array', items: { type: 'string' } },
          inputSchema: { type: 'object' }
        }
      }
    }
  }
}

/** Some providers send null for "not set". Drop those so optional fields parse. */
export function stripNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripNulls)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== null)
        .map(([k, v]) => [k, stripNulls(v)])
    )
  }
  return value
}

/** Pull a JSON object out of a model's text answer (handles ``` fences and chatter around it). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  const candidate = (fenced?.[1] ?? text).trim()
  try {
    return JSON.parse(candidate)
  } catch {
    const start = candidate.indexOf('{')
    const end = candidate.lastIndexOf('}')
    if (start >= 0 && end > start) return JSON.parse(candidate.slice(start, end + 1))
    throw new Error('The AI didn’t send back a workflow change it could read.')
  }
}

export function parseDraft(
  raw: unknown
): { ok: true; draft: DraftPatch } | { ok: false; error: string } {
  const r = draftPatchSchema.safeParse(stripNulls(raw))
  if (r.success) return { ok: true, draft: r.data }
  return {
    ok: false,
    error: r.error.issues
      .slice(0, 8)
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ')
  }
}
