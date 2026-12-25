import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  AiEvent,
  AiProvider,
  AiRequest,
  AiSettings,
  ModelOption,
  ProviderStatus,
  ProviderTestResult,
  ToolCallExecutor
} from '@shared/types'
import { BRIDGE_SERVER_NAME, type BridgeSession, type ToolBridge } from '../bridge/tool-bridge'
import { childEnv, findBinary } from '../cli/find-binary'
import { runToEnd, spawnProcess, stderrTail, type Spawner } from '../cli/process'
import { composePrompt, inlineSkills, parseJsonAnswer, partitionTools, summarize } from '../shared'
import { classifyLimit, friendlyTime, parseResetTime } from '../limits'

/**
 * Runs the user's own installed Codex CLI non-interactively:
 *
 *   codex exec --json --skip-git-repo-check --ephemeral --sandbox workspace-write -C <dir> -
 *
 * The prompt (instructions, inlined skills, then the input) goes in on stdin.
 * Flags and JSONL event names from https://developers.openai.com/codex/noninteractive
 * and the CLI reference (Dec 2026). Codex has no separate system prompt in exec
 * mode, so instructions are wrapped into the prompt. Flowboard never reads the
 * user's Codex login; the CLI uses whatever sign-in it already has.
 */

export interface CodexDeps {
  getSettings: () => Promise<AiSettings>
  /** Serves the app's own tools to the CLI over MCP (tools it has no built-in for). */
  bridge?: ToolBridge
  spawner?: Spawner
  findBinary?: typeof findBinary
}

const NOT_INSTALLED =
  'Codex isn’t installed, or Flowboard can’t find it. Install it, or set its path in Settings.'
const NOT_SIGNED_IN =
  'Codex is installed but not signed in. Open Terminal, run `codex login`, then try again.'

/** Our tools Codex covers itself: live web search, and files through its sandboxed shell. */
export const CODEX_TOOL_MAP: Record<string, string[]> = {
  web_search: ['web_search'],
  web_fetch: ['web_search'],
  file_read: ['shell'],
  file_write: ['shell']
}

/** Env var that carries the bridge token, so it never appears on the command line. */
export const BRIDGE_TOKEN_ENV = 'FLOWBOARD_TOOLS_TOKEN'

export function buildCodexArgs(
  req: AiRequest,
  opts: { cwd: string; schemaFile?: string; bridgeUrl?: string }
): string[] {
  const args = [
    'exec',
    '--json',
    '--skip-git-repo-check',
    '--ephemeral',
    '--sandbox',
    'workspace-write',
    '-C',
    opts.cwd
  ]
  if (req.model) args.push('-m', req.model)
  const ids = new Set((req.tools ?? []).map((t) => t.id))
  if (ids.has('web_search') || ids.has('web_fetch')) args.push('-c', 'web_search="live"')
  if (opts.schemaFile) args.push('--output-schema', opts.schemaFile)
  if (opts.bridgeUrl) {
    const key = `mcp_servers.${BRIDGE_SERVER_NAME}`
    args.push(
      '-c',
      `${key}.url=${JSON.stringify(opts.bridgeUrl)}`,
      '-c',
      `${key}.bearer_token_env_var="${BRIDGE_TOKEN_ENV}"`,
      // Nobody is there to approve a call mid-run; the step's allow-list already decided.
      '-c',
      `${key}.default_tools_approval_mode="approve"`,
      '-c',
      `${key}.startup_timeout_sec=20`,
      // Video and voice tools can take minutes.
      '-c',
      `${key}.tool_timeout_sec=1800`
    )
  }
  args.push('-')
  return args
}

export function codexPrompt(req: AiRequest): string {
  const extra: string[] = []
  if (req.outputFormat === 'json' && !req.jsonSchema)
    extra.push('Reply with valid JSON only: no prose and no code fences.')
  const system = [inlineSkills(req.system, req.skills)?.trim(), ...extra]
    .filter(Boolean)
    .join('\n\n')
  return composePrompt(system || undefined, req.prompt)
}

type Schema = Record<string, unknown>

/**
 * Codex (OpenAI structured outputs) needs strict schemas: every object lists all
 * its properties as required and sets additionalProperties: false. Optional
 * properties become nullable so the meaning is kept; `stripNullOptionals`
 * removes those nulls from the answer again.
 */
export function toStrictSchema(schema: Schema): Schema {
  const visit = (s: unknown): unknown => {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return s
    const node = { ...(s as Schema) }
    if (node.properties && typeof node.properties === 'object') {
      const props = node.properties as Record<string, Schema>
      const required = new Set(Array.isArray(node.required) ? (node.required as string[]) : [])
      const next: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(props)) {
        const child = visit(v) as Schema
        next[k] = required.has(k) ? child : makeNullable(child)
      }
      node.properties = next
      node.required = Object.keys(props)
      node.additionalProperties = false
      if (!node.type) node.type = 'object'
    }
    if (node.items) node.items = visit(node.items)
    for (const key of ['anyOf', 'oneOf', 'allOf'] as const)
      if (Array.isArray(node[key])) node[key] = (node[key] as unknown[]).map(visit)
    return node
  }
  return visit(schema) as Schema
}

function makeNullable(s: Schema): Schema {
  if (typeof s.type === 'string') return { ...s, type: [s.type, 'null'] }
  if (Array.isArray(s.type))
    return s.type.includes('null') ? s : { ...s, type: [...s.type, 'null'] }
  return { anyOf: [s, { type: 'null' }] }
}

/** Drop `null` values that only exist because toStrictSchema made a field nullable. */
export function stripNullOptionals(value: unknown, schema: Schema | undefined): unknown {
  if (!schema || value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) {
    const items = schema.items as Schema | undefined
    return value.map((v) => stripNullOptionals(v, items))
  }
  const props = schema.properties as Record<string, Schema> | undefined
  if (!props) return value
  const required = new Set(Array.isArray(schema.required) ? (schema.required as string[]) : [])
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v === null && !required.has(k) && props[k]) continue
    out[k] = stripNullOptionals(v, props[k])
  }
  return out
}

type Json = Record<string, unknown>

/** Turns `codex exec --json` lines into AiEvents. Pure, for tests on recorded streams. */
export class CodexStreamParser {
  private lastMessage = ''
  private messages = 0
  private fatal: string | null = null
  private usage: { inputTokens?: number; outputTokens?: number } | null = null
  private readonly announced = new Set<string>()

  constructor(
    private readonly req: Pick<AiRequest, 'outputFormat' | 'jsonSchema'>,
    /** MCP tool name -> Flowboard tool id, for calls that went through the bridge. */
    private readonly bridgeNames?: Map<string, string>
  ) {}

  push(line: string): AiEvent[] {
    const trimmed = line.trim()
    if (!trimmed.startsWith('{')) return []
    let ev: Json
    try {
      ev = JSON.parse(trimmed) as Json
    } catch {
      return []
    }
    switch (ev.type) {
      case 'item.started':
        return this.onItem(ev.item as Json | undefined, false)
      case 'item.completed':
        return this.onItem(ev.item as Json | undefined, true)
      case 'turn.completed': {
        const u = (ev.usage as Json | undefined) ?? {}
        const n = (v: unknown): number => (typeof v === 'number' ? v : 0)
        this.usage = {
          inputTokens: (this.usage?.inputTokens ?? 0) + n(u.input_tokens),
          outputTokens: (this.usage?.outputTokens ?? 0) + n(u.output_tokens)
        }
        return []
      }
      case 'turn.failed': {
        const err = ev.error as Json | undefined
        this.fatal = String(err?.message ?? 'Codex couldn’t finish this step.')
        return []
      }
      case 'error':
        this.fatal = String(ev.message ?? 'Codex reported an error.')
        return []
      default:
        return []
    }
  }

  private call(item: Json, toolId: string, input: unknown): AiEvent[] {
    const id = String(item.id)
    if (this.announced.has(id)) return []
    this.announced.add(id)
    return [{ type: 'tool_call', callId: id, toolId, input }]
  }

  private onItem(item: Json | undefined, completed: boolean): AiEvent[] {
    if (!item || typeof item.id !== 'string') return []
    switch (item.type) {
      case 'agent_message': {
        if (!completed || typeof item.text !== 'string') return []
        const delta = (this.messages++ ? '\n\n' : '') + item.text
        this.lastMessage = item.text
        return [{ type: 'text', delta }]
      }
      case 'reasoning':
        return completed && typeof item.text === 'string' && item.text
          ? [{ type: 'thinking', delta: item.text }]
          : []
      case 'command_execution': {
        const out = this.call(item, 'shell', { command: item.command })
        if (completed)
          out.push({
            type: 'tool_result',
            callId: item.id,
            ok: item.exit_code === 0 || (item.exit_code == null && item.status === 'completed'),
            summary: summarize(item.aggregated_output)
          })
        return out
      }
      case 'mcp_tool_call': {
        const toolId =
          item.server === BRIDGE_SERVER_NAME
            ? (this.bridgeNames?.get(String(item.tool)) ?? String(item.tool))
            : `mcp:${item.server}:${item.tool}`
        const out = this.call(item, toolId, item.arguments ?? {})
        if (completed)
          out.push({
            type: 'tool_result',
            callId: item.id,
            ok: item.status === 'completed' && !item.error,
            summary: summarize(item.error ?? item.result)
          })
        return out
      }
      case 'web_search': {
        const out = this.call(item, 'web_search', { query: item.query })
        if (completed) out.push({ type: 'tool_result', callId: item.id, ok: true, summary: '' })
        return out
      }
      case 'file_change': {
        if (!completed) return []
        const changes = Array.isArray(item.changes) ? (item.changes as Json[]) : []
        const out = this.call(item, 'file_write', { changes })
        out.push({
          type: 'tool_result',
          callId: item.id,
          ok: item.status !== 'failed',
          summary: summarize(changes.map((c) => `${c.kind ?? 'change'} ${c.path ?? ''}`).join(', '))
        })
        return out
      }
      default:
        return []
    }
  }

  finish(info: { code: number | null; aborted: boolean; stderr: string }): AiEvent[] {
    if (info.aborted) return [{ type: 'error', message: 'Cancelled', code: 'cancelled' }]
    if (this.fatal) return [explainCodexError(this.fatal)]
    if (!this.messages) {
      const tail = stderrTail(info.stderr)
      return [
        tail
          ? explainCodexError(tail)
          : {
              type: 'error',
              code: 'other',
              message: `Codex stopped without an answer (exit code ${info.code ?? 'unknown'}).`
            }
      ]
    }
    const usage = this.usage ?? {}
    const events: AiEvent[] = [{ type: 'usage', usage }]
    const text = this.lastMessage
    if (this.req.outputFormat === 'json') {
      const parsed = parseJsonAnswer(text)
      if (!parsed.ok) {
        events.push({
          type: 'error',
          message: 'Codex’s answer didn’t match the JSON format this step asks for.'
        })
        return events
      }
      const json = stripNullOptionals(parsed.value, this.req.jsonSchema)
      events.push({ type: 'done', text, json, usage })
      return events
    }
    events.push({ type: 'done', text, usage })
    return events
  }
}

export function explainCodexError(message: string): Extract<AiEvent, { type: 'error' }> {
  if (/not logged in|unauthori[sz]ed|\b401\b|codex login|please (log|sign) in/i.test(message))
    return { type: 'error', code: 'not_signed_in', message: NOT_SIGNED_IN }
  const code = classifyLimit(message)
  if (code === 'usage_limit') {
    const retryAt = parseResetTime(message)
    return {
      type: 'error',
      code,
      ...(retryAt ? { retryAt } : {}),
      message: `Codex has used up your plan’s limit.${retryAt ? ` You can try again at ${friendlyTime(retryAt)}.` : ''} You can carry on after that, or turn on using your API key when a plan runs out in Settings.`
    }
  }
  if (code === 'rate_limit')
    return {
      type: 'error',
      code,
      message: 'Codex is limiting requests right now. Try this step again in a few minutes.'
    }
  return { type: 'error', code: 'other', message: `Codex: ${message}` }
}

export class CodexProvider implements AiProvider {
  readonly id = 'codex' as const
  readonly label = 'Codex'
  private readonly spawner: Spawner
  private readonly find: typeof findBinary

  constructor(private readonly deps: CodexDeps) {
    this.spawner = deps.spawner ?? spawnProcess
    this.find = deps.findBinary ?? findBinary
  }

  private async binary(): Promise<string | null> {
    const s = await this.deps.getSettings()
    return this.find('codex', { configuredPath: s.codexPath })
  }

  async detect(): Promise<ProviderStatus> {
    const base = { id: this.id, label: this.label }
    const bin = await this.binary()
    if (!bin) return { ...base, available: false, reason: NOT_INSTALLED }
    const env = childEnv(bin)
    const [ver, login] = await Promise.all([
      runToEnd(this.spawner, bin, ['--version'], { env, timeoutMs: 10_000 }),
      runToEnd(this.spawner, bin, ['login', 'status'], { env, timeoutMs: 10_000 })
    ])
    if (ver.code !== 0) {
      return {
        ...base,
        available: false,
        reason: `Found Codex at ${bin}, but it didn’t start${stderrTail(ver.stderr) ? `: ${stderrTail(ver.stderr)}` : '.'}`
      }
    }
    const version = /\d+\.\d+\.\d+/.exec(ver.stdout)?.[0] ?? ver.stdout.trim()
    const loginText = `${login.stdout}\n${login.stderr}`
    if (login.code !== 0 && /not logged in/i.test(loginText))
      return { ...base, available: false, detail: `Codex ${version}`, reason: NOT_SIGNED_IN }
    return { ...base, available: true, detail: `Codex ${version}` }
  }

  /**
   * Codex model names change often and depend on the user's plan, so only the
   * default is offered; people can still type a model name such as one from
   * their Codex settings.
   */
  async models(): Promise<ModelOption[]> {
    return [{ id: '', label: 'Default', description: 'Whatever Codex is set to use' }]
  }

  /** A one-turn call that proves the CLI can answer. Uses a little of the user's plan. */
  async test(): Promise<ProviderTestResult> {
    const bin = await this.binary()
    if (!bin) return { ok: false, message: NOT_INSTALLED }
    const dir = await mkdtemp(join(tmpdir(), 'flowboard-test-'))
    try {
      const res = await runToEnd(
        this.spawner,
        bin,
        [
          'exec',
          '--json',
          '--skip-git-repo-check',
          '--ephemeral',
          '--sandbox',
          'read-only',
          '-C',
          dir,
          '-'
        ],
        {
          cwd: dir,
          env: childEnv(bin),
          stdin: 'Reply with the single word OK.',
          timeoutMs: 120_000
        }
      )
      const parser = new CodexStreamParser({ outputFormat: 'text' })
      res.stdout.split('\n').forEach((l) => parser.push(l))
      const end = parser.finish({ code: res.code, aborted: false, stderr: res.stderr }).at(-1)
      if (end?.type === 'done') return { ok: true, message: 'Codex is connected and answered.' }
      return { ok: false, message: end?.type === 'error' ? end.message : 'Codex didn’t answer.' }
    } catch (e) {
      return { ok: false, message: `Codex test failed: ${(e as Error).message}` }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }

  async *run(
    req: AiRequest,
    opts: { signal: AbortSignal; executeTool?: ToolCallExecutor }
  ): AsyncIterable<AiEvent> {
    const bin = await this.binary()
    if (!bin) {
      yield { type: 'error', message: NOT_INSTALLED }
      return
    }
    // Scratch folder for the schema file (kept out of the work dir so it isn't
    // picked up as an output) and for runs that came without a work dir.
    const scratch = await mkdtemp(join(tmpdir(), 'flowboard-codex-'))
    let session: BridgeSession | null = null
    try {
      let schemaFile: string | undefined
      if (req.outputFormat === 'json' && req.jsonSchema) {
        schemaFile = join(scratch, 'output-schema.json')
        await writeFile(schemaFile, JSON.stringify(toStrictSchema(req.jsonSchema)))
      }
      const { unsupported } = partitionTools(req.tools, CODEX_TOOL_MAP)
      if (unsupported.length && this.deps.bridge && opts.executeTool)
        session = await this.deps.bridge.open(unsupported, opts.executeTool)
      const cwd = req.cwd ?? scratch
      const env = childEnv(bin)
      if (session) env[BRIDGE_TOKEN_ENV] = session.token
      const child = this.spawner(
        bin,
        buildCodexArgs(req, { cwd, schemaFile, bridgeUrl: session?.url }),
        { cwd, env, stdin: codexPrompt(req), signal: opts.signal }
      )
      const parser = new CodexStreamParser(req, session?.names)
      for await (const line of child.lines) for (const e of parser.push(line)) yield e
      const exit = await child.exit
      for (const e of parser.finish({
        code: exit.code,
        aborted: opts.signal.aborted,
        stderr: child.stderr()
      }))
        yield e
    } finally {
      session?.close()
      await rm(scratch, { recursive: true, force: true })
    }
  }
}
