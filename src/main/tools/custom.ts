import { mkdir } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import type { CustomToolSpec, ToolDefinition, ToolHandler, ToolResult } from '@shared/types'
import type { BinaryLocator } from './binaries'
import { readCapped, slug, withTimeout } from './builtin/deps'
import { runProcess, tail } from './exec'
import { asObject, missingRequired } from './input'

const MAX_OUTPUT_CHARS = 40_000

const schemaObject = z.record(z.string(), z.unknown())

export const customToolSpecSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('command'),
    id: z.string().default(''),
    name: z.string().trim().min(1, 'Give the tool a name'),
    description: z.string().default(''),
    command: z.string().trim().min(1, 'Give the program to run'),
    args: z.array(z.string()).default([]),
    inputSchema: schemaObject.default({ type: 'object', properties: {} }),
    cwd: z.string().optional(),
    timeoutMs: z
      .number()
      .int()
      .positive()
      .max(60 * 60_000)
      .optional()
  }),
  z.object({
    kind: z.literal('http'),
    id: z.string().default(''),
    name: z.string().trim().min(1, 'Give the tool a name'),
    description: z.string().default(''),
    method: z.enum(['GET', 'POST']),
    url: z
      .string()
      .trim()
      .regex(/^https?:\/\//i, 'The address must start with http:// or https://'),
    headers: z.record(z.string(), z.string()).optional(),
    bodyTemplate: z.string().optional(),
    inputSchema: schemaObject.default({ type: 'object', properties: {} })
  })
])

/** Validate and normalise a spec from the UI. Custom ids always start with "custom:". */
export function normaliseCustomSpec(raw: unknown): CustomToolSpec {
  const parsed = customToolSpecSchema.safeParse(raw)
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join('; '))
  const spec = parsed.data as CustomToolSpec
  if (!spec.id || !spec.id.startsWith('custom:')) spec.id = `custom:${slug(spec.name, 48)}`
  if (spec.inputSchema.type === undefined)
    spec.inputSchema = { type: 'object', ...spec.inputSchema }
  return spec
}

type Escape = (v: string) => string

function valueToString(v: unknown): string {
  if (v === undefined || v === null) return ''
  return typeof v === 'string' ? v : JSON.stringify(v)
}

/**
 * Fill {{input}} and {{input.field}} (dots go deeper) from the tool input.
 * Missing fields become empty strings.
 */
export function fillPlaceholders(
  template: string,
  input: Record<string, unknown>,
  escape: Escape = (v) => v
): string {
  return template.replace(
    /\{\{\s*input(?:\.([\w.-]+))?\s*\}\}/g,
    (_m, path: string | undefined) => {
      if (!path) return escape(JSON.stringify(input))
      let cur: unknown = input
      for (const part of path.split('.')) {
        cur = cur && typeof cur === 'object' ? (cur as Record<string, unknown>)[part] : undefined
      }
      return escape(valueToString(cur))
    }
  )
}

const jsonEscape: Escape = (v) => JSON.stringify(v).slice(1, -1)

function asResult(text: string, okText = true): ToolResult {
  let body = text.trim()
  let json: unknown
  if (/^[[{]/.test(body)) {
    try {
      json = JSON.parse(body)
    } catch {
      /* plain text */
    }
  }
  if (body.length > MAX_OUTPUT_CHARS) body = body.slice(0, MAX_OUTPUT_CHARS) + '\n[…cut short]'
  return { ok: okText, text: body, json }
}

export interface CustomToolDeps {
  fetch: typeof fetch
  locate: BinaryLocator
}

/** Turn a saved spec into a handler. Checks once whether a command's program exists. */
export async function createCustomHandler(
  spec: CustomToolSpec,
  deps: CustomToolDeps
): Promise<ToolHandler> {
  let available = true
  let reason: string | undefined
  let program = spec.kind === 'command' ? spec.command : ''
  if (spec.kind === 'command' && !isAbsolute(spec.command) && !/[\\/]/.test(spec.command)) {
    const found = await deps.locate(spec.command)
    if (found) program = found
    else {
      available = false
      reason = `Can’t find the program “${spec.command}” on this computer.`
    }
  }
  const definition: ToolDefinition = {
    id: spec.id,
    name: spec.name,
    description:
      spec.description || (spec.kind === 'command' ? `Runs ${spec.command}` : `Calls ${spec.url}`),
    category: 'custom',
    source: 'custom',
    inputSchema: spec.inputSchema,
    outputDescription:
      spec.kind === 'command' ? 'What the program printed.' : 'What the web address answered.',
    available,
    reason
  }
  return {
    definition,
    async execute(raw, ctx): Promise<ToolResult> {
      const input = asObject(raw)
      const missing = missingRequired(spec.inputSchema, input)
      if (missing) return { ok: false, text: '', error: `Missing “${missing}”.` }
      if (spec.kind === 'command') {
        const cwd = spec.cwd ? fillPlaceholders(spec.cwd, input) : ctx.workDir
        await mkdir(cwd, { recursive: true }).catch(() => {})
        const args = spec.args.map((a) => fillPlaceholders(a, input))
        ctx.log(`Running ${spec.command} ${args.join(' ')}`.trim())
        const res = await runProcess(program, args, {
          cwd,
          signal: ctx.signal,
          timeoutMs: spec.timeoutMs ?? 120_000,
          env: { FLOWBOARD_WORK_DIR: ctx.workDir, FLOWBOARD_RUN_ID: ctx.runId }
        })
        if (res.timedOut)
          return {
            ok: false,
            text: res.stdout,
            error: 'The program took too long and was stopped.'
          }
        if (res.code !== 0)
          return {
            ok: false,
            text: res.stdout.trim(),
            error: tail(res.stderr) || `The program stopped with code ${res.code}.`
          }
        return asResult(res.stdout)
      }
      const url = fillPlaceholders(spec.url, input, encodeURIComponent)
      const headers: Record<string, string> = {}
      for (const [k, v] of Object.entries(spec.headers ?? {}))
        headers[k] = fillPlaceholders(v, input)
      let body: string | undefined
      if (spec.method === 'POST') {
        if (spec.bodyTemplate) {
          const looksJson = /^\s*[[{]/.test(spec.bodyTemplate)
          body = fillPlaceholders(spec.bodyTemplate, input, looksJson ? jsonEscape : undefined)
          if (looksJson && !Object.keys(headers).some((h) => h.toLowerCase() === 'content-type'))
            headers['content-type'] = 'application/json'
        } else {
          body = JSON.stringify(input)
          headers['content-type'] ??= 'application/json'
        }
      }
      ctx.log(`${spec.method} ${url}`)
      const res = await deps.fetch(url, {
        method: spec.method,
        headers,
        body,
        signal: withTimeout(ctx.signal, 60_000)
      })
      const { bytes } = await readCapped(res, 2 * 1024 * 1024)
      const text = new TextDecoder().decode(bytes)
      const out = asResult(text, res.ok)
      if (!res.ok) out.error = `The address answered ${res.status} ${res.statusText}`.trim()
      return out
    }
  }
}
