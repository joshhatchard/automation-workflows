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
import { CLAUDE_CODE_TOOL_MAP, parseJsonAnswer, partitionTools, summarize } from '../shared'
import { classifyLimit, friendlyTime, parseResetTime } from '../limits'
import { skillsInstruction, stageSkills } from '../skills'

/**
 * Runs the user's own installed Claude Code CLI in print mode:
 *
 *   claude -p --output-format stream-json --verbose --include-partial-messages …
 *
 * The prompt goes in on stdin. Flags checked against Claude Code 2.1.358 and
 * https://code.claude.com/docs/en/headless (Dec 2026).
 *
 * Flowboard never reads, stores or passes on the user's Claude login: the CLI
 * uses whatever sign-in it already has. `detect()` only asks the CLI whether
 * it is signed in (`claude auth status`, reading `loggedIn` and `authMethod`).
 */

export interface ClaudeCodeDeps {
  getSettings: () => Promise<AiSettings>
  /** Serves the app's own tools to the CLI over MCP (tools it has no built-in for). */
  bridge?: ToolBridge
  spawner?: Spawner
  findBinary?: typeof findBinary
}

const NOT_INSTALLED =
  'Claude Code isn’t installed, or Flowboard can’t find it. Install it, or set its path in Settings.'
const NOT_SIGNED_IN =
  'Claude Code is installed but not signed in. Open Terminal, run `claude` once and sign in, then try again.'

/** Our built-in tool names, keyed by the Claude Code tool that stands in for them. */
const REVERSE_TOOL_MAP: Record<string, string> = Object.fromEntries(
  Object.entries(CLAUDE_CODE_TOOL_MAP).flatMap(([ours, theirs]) => theirs.map((t) => [t, ours]))
)

/** Aliases from `claude --help` (--model): each tracks the latest model of its family. */
export const CLAUDE_CODE_MODELS: ModelOption[] = [
  { id: '', label: 'Default', description: 'Whatever Claude Code is set to use' },
  { id: 'opus', label: 'Opus', description: 'Latest Opus: strong all-rounder' },
  { id: 'sonnet', label: 'Sonnet', description: 'Latest Sonnet: faster, lighter on usage' },
  { id: 'haiku', label: 'Haiku', description: 'Latest Haiku: quickest for simple steps' },
  { id: 'fable', label: 'Fable', description: 'Most capable, uses the most' }
]

const BRIDGE_TOOL_PREFIX = `mcp__${BRIDGE_SERVER_NAME}__`

/** Claude Code's --mcp-config JSON for a bridge session. */
export function bridgeMcpConfig(session: Pick<BridgeSession, 'url' | 'token'>): string {
  return JSON.stringify({
    mcpServers: {
      [BRIDGE_SERVER_NAME]: {
        type: 'http',
        url: session.url,
        headers: { Authorization: `Bearer ${session.token}` },
        // Video and voice tools can take minutes.
        timeout: 30 * 60_000
      }
    }
  })
}

export function buildClaudeArgs(
  req: AiRequest,
  extra: {
    mcpConfigPath?: string
    /** Folder whose .claude/skills holds this step's skills (see stageSkills). */
    skillsRoot?: string
    skills?: { name: string; slug: string }[]
  } = {}
): string[] {
  const { native: mapped } = partitionTools(req.tools, CLAUDE_CODE_TOOL_MAP)
  const native = extra.skillsRoot ? [...mapped, 'Skill'] : mapped
  const allowed = extra.mcpConfigPath ? [...native, `mcp__${BRIDGE_SERVER_NAME}`] : native
  const args = [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    // Nobody can answer a permission prompt mid-run: anything not allowed below is denied.
    '--permission-mode',
    'dontAsk',
    '--no-session-persistence',
    // Only the work folder's own settings, and only our MCP bridge, so a run
    // behaves the same on every machine. The CLI's sign-in is unaffected.
    '--setting-sources',
    'project',
    '--strict-mcp-config',
    // Built-in tools this step may use; '' means none.
    '--tools',
    native.join(',')
  ]
  if (allowed.length) args.push('--allowedTools', allowed.join(','))
  if (extra.mcpConfigPath) args.push('--mcp-config', extra.mcpConfigPath)
  if (extra.skillsRoot) args.push('--add-dir', extra.skillsRoot)
  if (req.model) args.push('--model', req.model)
  if (req.maxTurns && req.maxTurns > 0) args.push('--max-turns', String(req.maxTurns))
  const system = systemFor(req, extra.skills)
  if (system) args.push('--append-system-prompt', system)
  if (req.outputFormat === 'json' && req.jsonSchema)
    args.push('--json-schema', JSON.stringify(req.jsonSchema))
  return args
}

function systemFor(req: AiRequest, staged?: { name: string; slug: string }[]): string | undefined {
  const parts = [req.system?.trim()].filter(Boolean) as string[]
  if (staged?.length) parts.push(skillsInstruction(staged))
  if (req.outputFormat === 'json' && !req.jsonSchema)
    parts.push('Reply with valid JSON only: no prose and no code fences.')
  return parts.length ? parts.join('\n\n') : undefined
}

type Json = Record<string, unknown>

/** Turns stream-json lines into AiEvents. Pure, so it can be tested on recorded streams. */
export class ClaudeStreamParser {
  private readonly partialMessageIds = new Set<string>()
  private text = ''
  private result: Json | null = null
  private readonly toolCalls = new Map<string, string>()
  private resetsAt: string | undefined

  constructor(
    private readonly req: Pick<AiRequest, 'outputFormat' | 'jsonSchema'>,
    /** MCP tool name -> Flowboard tool id, for calls that went through the bridge. */
    private readonly bridgeNames?: Map<string, string>
  ) {}

  private toolIdFor(name: string): string {
    if (name.startsWith(BRIDGE_TOOL_PREFIX)) {
      const short = name.slice(BRIDGE_TOOL_PREFIX.length)
      return this.bridgeNames?.get(short) ?? short
    }
    return REVERSE_TOOL_MAP[name] ?? name
  }

  push(line: string): AiEvent[] {
    const trimmed = line.trim()
    if (!trimmed.startsWith('{')) return []
    let msg: Json
    try {
      msg = JSON.parse(trimmed) as Json
    } catch {
      return []
    }
    // Work done inside subagents is the CLI's business; only the main thread is reported.
    if (msg.parent_tool_use_id) return []
    switch (msg.type) {
      case 'stream_event':
        return this.onStreamEvent(msg.event as Json | undefined)
      case 'assistant':
        return this.onAssistant(msg.message as Json | undefined)
      case 'user':
        return this.onUser(msg.message as Json | undefined)
      case 'result':
        this.result = msg
        return []
      case 'system':
        // Waiting out a plan limit: remember when it resets for the error message.
        if (msg.subtype === 'api_retry') {
          const limit = msg.usage_limit as Json | undefined
          if (typeof limit?.resets_at === 'number')
            this.resetsAt = new Date(limit.resets_at * 1000).toISOString()
        }
        return []
      default:
        return []
    }
  }

  private onStreamEvent(ev: Json | undefined): AiEvent[] {
    if (!ev) return []
    if (ev.type === 'message_start') {
      const id = (ev.message as Json | undefined)?.id
      if (typeof id === 'string') this.partialMessageIds.add(id)
      return []
    }
    if (ev.type !== 'content_block_delta') return []
    const delta = ev.delta as Json | undefined
    if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
      this.text += delta.text
      return [{ type: 'text', delta: delta.text }]
    }
    if (delta?.type === 'thinking_delta' && typeof delta.thinking === 'string')
      return [{ type: 'thinking', delta: delta.thinking }]
    return []
  }

  private onAssistant(message: Json | undefined): AiEvent[] {
    if (!message) return []
    // '<synthetic>' messages are the CLI's own notices (e.g. sign-in errors); the result reports them.
    const streamed =
      message.model === '<synthetic>' ||
      (typeof message.id === 'string' && this.partialMessageIds.has(message.id))
    const out: AiEvent[] = []
    for (const block of (message.content as Json[] | undefined) ?? []) {
      if (block.type === 'text' && !streamed && typeof block.text === 'string' && block.text) {
        this.text += block.text
        out.push({ type: 'text', delta: block.text })
      } else if (block.type === 'thinking' && !streamed && typeof block.thinking === 'string') {
        if (block.thinking) out.push({ type: 'thinking', delta: block.thinking })
      } else if (block.type === 'tool_use' && typeof block.id === 'string') {
        const name = String(block.name ?? 'tool')
        // --json-schema answers arrive as a StructuredOutput tool call; that's the answer, not a tool.
        if (name === 'StructuredOutput') continue
        const toolId = this.toolIdFor(name)
        this.toolCalls.set(block.id, toolId)
        out.push({ type: 'tool_call', callId: block.id, toolId, input: block.input ?? {} })
      }
    }
    return out
  }

  private onUser(message: Json | undefined): AiEvent[] {
    const content = message?.content
    if (!Array.isArray(content)) return []
    const out: AiEvent[] = []
    for (const block of content as Json[]) {
      if (block.type !== 'tool_result' || typeof block.tool_use_id !== 'string') continue
      out.push({
        type: 'tool_result',
        callId: block.tool_use_id,
        ok: !block.is_error,
        summary: summarize(block.content)
      })
    }
    return out
  }

  /** Call once the process has exited. Emits the final usage + done, or an error. */
  finish(info: { code: number | null; aborted: boolean; stderr: string }): AiEvent[] {
    const r = this.result
    if (!r) {
      if (info.aborted) return [{ type: 'error', message: 'Cancelled', code: 'cancelled' }]
      const tail = stderrTail(info.stderr)
      const limit = tail ? claudeLimitError(tail, this.resetsAt) : null
      if (limit) return [limit]
      return [
        {
          type: 'error',
          code: 'other',
          message: `Claude Code stopped without an answer (exit code ${info.code ?? 'unknown'})${tail ? `: ${tail}` : '.'}`
        }
      ]
    }
    const resultText = typeof r.result === 'string' ? r.result : ''
    if (r.is_error || r.subtype !== 'success') {
      return [explainClaudeError(r, resultText, this.resetsAt)]
    }
    const usage = usageFrom(r)
    const text = resultText || this.text
    const events: AiEvent[] = [{ type: 'usage', usage }]
    if (this.req.outputFormat === 'json') {
      let json: unknown = r.structured_output
      if (json === undefined) {
        const parsed = parseJsonAnswer(text)
        if (!parsed.ok) {
          events.push({
            type: 'error',
            message: 'Claude Code’s answer didn’t match the JSON format this step asks for.'
          })
          return events
        }
        json = parsed.value
      }
      events.push({ type: 'done', text: text || JSON.stringify(json, null, 2), json, usage })
      return events
    }
    events.push({ type: 'done', text, usage })
    return events
  }
}

function usageFrom(r: Json): { inputTokens?: number; outputTokens?: number; costUsd?: number } {
  const u = (r.usage as Json | undefined) ?? {}
  const n = (v: unknown): number => (typeof v === 'number' ? v : 0)
  return {
    inputTokens:
      n(u.input_tokens) + n(u.cache_read_input_tokens) + n(u.cache_creation_input_tokens),
    outputTokens: n(u.output_tokens),
    costUsd: typeof r.total_cost_usd === 'number' ? r.total_cost_usd : undefined
  }
}

type ErrorEvent = Extract<AiEvent, { type: 'error' }>

/** A plan-limit or rate-limit error in plain words, or null if the text isn't one. */
export function claudeLimitError(text: string, resetsAt?: string): ErrorEvent | null {
  const code = classifyLimit(text)
  if (!code) return null
  if (code === 'rate_limit')
    return {
      type: 'error',
      code,
      message:
        'Claude is busy or limiting requests right now. Try this step again in a few minutes.'
    }
  const retryAt = resetsAt ?? parseResetTime(text)
  const when = retryAt ? ` It resets at ${friendlyTime(retryAt)}.` : ''
  return {
    type: 'error',
    code,
    ...(retryAt ? { retryAt } : {}),
    message: `Claude Code has used up your plan’s limit (“${text.trim()}”).${when} You can carry on after that, or turn on using your API key when a plan runs out in Settings.`
  }
}

export function explainClaudeError(r: Json, text: string, resetsAt?: string): ErrorEvent {
  if (/not logged in|\/login|isn.t signed in|invalid api key|authentication/i.test(text))
    return { type: 'error', code: 'not_signed_in', message: NOT_SIGNED_IN }
  const limit = claudeLimitError(text, resetsAt)
  if (limit) return limit
  if (r.api_error_status === 429) return claudeLimitError('429', resetsAt) as ErrorEvent
  const other = (message: string): ErrorEvent => ({ type: 'error', code: 'other', message })
  switch (r.subtype) {
    case 'error_max_turns':
      return other(
        'Claude Code stopped after reaching this step’s turn limit. Raise “Max turns” and run it again.'
      )
    case 'error_max_structured_output_retries':
      return other('Claude Code couldn’t produce an answer that matches the JSON schema.')
    case 'error_max_budget_usd':
      return other('Claude Code stopped at its spending limit.')
  }
  return other(text ? `Claude Code: ${text}` : 'Claude Code reported an error.')
}

export class ClaudeCodeProvider implements AiProvider {
  readonly id = 'claude-code' as const
  readonly label = 'Claude Code'
  private readonly spawner: Spawner
  private readonly find: typeof findBinary

  constructor(private readonly deps: ClaudeCodeDeps) {
    this.spawner = deps.spawner ?? spawnProcess
    this.find = deps.findBinary ?? findBinary
  }

  private async binary(): Promise<string | null> {
    const s = await this.deps.getSettings()
    return this.find('claude', { configuredPath: s.claudeCodePath })
  }

  async detect(): Promise<ProviderStatus> {
    const base = { id: this.id, label: this.label }
    const bin = await this.binary()
    if (!bin) return { ...base, available: false, reason: NOT_INSTALLED }
    const env = childEnv(bin)
    const [ver, auth] = await Promise.all([
      runToEnd(this.spawner, bin, ['--version'], { env, timeoutMs: 10_000 }),
      runToEnd(this.spawner, bin, ['auth', 'status'], { env, timeoutMs: 10_000 })
    ])
    if (ver.code !== 0) {
      return {
        ...base,
        available: false,
        reason: `Found Claude Code at ${bin}, but it didn’t start${stderrTail(ver.stderr) ? `: ${stderrTail(ver.stderr)}` : '.'}`
      }
    }
    const version = /\d+\.\d+\.\d+/.exec(ver.stdout)?.[0] ?? ver.stdout.trim()
    const signedIn = parseAuthStatus(auth.stdout)
    if (signedIn === false)
      return { ...base, available: false, detail: `Claude Code ${version}`, reason: NOT_SIGNED_IN }
    return { ...base, available: true, detail: `Claude Code ${version}` }
  }

  /** Claude Code's model aliases always point at the latest model of each family. */
  async models(): Promise<ModelOption[]> {
    return CLAUDE_CODE_MODELS
  }

  /** A one-turn call that proves the CLI can answer. Uses a few tokens of the user's plan. */
  async test(): Promise<ProviderTestResult> {
    const bin = await this.binary()
    if (!bin) return { ok: false, message: NOT_INSTALLED }
    const dir = await mkdtemp(join(tmpdir(), 'flowboard-test-'))
    try {
      const res = await runToEnd(
        this.spawner,
        bin,
        [
          '-p',
          '--output-format',
          'json',
          '--max-turns',
          '1',
          '--tools',
          '',
          '--permission-mode',
          'dontAsk',
          '--no-session-persistence',
          '--setting-sources',
          'project',
          '--strict-mcp-config'
        ],
        {
          cwd: dir,
          env: childEnv(bin),
          stdin: 'Reply with the single word OK.',
          timeoutMs: 120_000
        }
      )
      const line = res.stdout
        .split('\n')
        .reverse()
        .find((l) => l.trim().startsWith('{'))
      if (!line)
        return {
          ok: false,
          message: `Claude Code didn’t answer${stderrTail(res.stderr) ? `: ${stderrTail(res.stderr)}` : '.'}`
        }
      const r = JSON.parse(line) as Json
      const text = typeof r.result === 'string' ? r.result : ''
      if (r.is_error || r.subtype !== 'success')
        return { ok: false, message: explainClaudeError(r, text).message }
      return { ok: true, message: 'Claude Code is connected and answered.' }
    } catch (e) {
      return { ok: false, message: `Claude Code test failed: ${(e as Error).message}` }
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
    // Scratch folder for the bridge config (kept out of the work folder so it
    // isn't picked up as an output), and the cwd for runs without a work folder.
    // CLI agents never run in a git repo or the app folder.
    const scratch = await mkdtemp(join(tmpdir(), 'flowboard-claude-'))
    let session: BridgeSession | null = null
    try {
      const { unsupported } = partitionTools(req.tools, CLAUDE_CODE_TOOL_MAP)
      let mcpConfigPath: string | undefined
      if (unsupported.length && this.deps.bridge && opts.executeTool) {
        session = await this.deps.bridge.open(unsupported, opts.executeTool)
        mcpConfigPath = join(scratch, 'mcp.json')
        await writeFile(mcpConfigPath, bridgeMcpConfig(session), { mode: 0o600 })
      }
      let skillsRoot: string | undefined
      let skills: { name: string; slug: string }[] | undefined
      if (req.skills?.length) {
        skillsRoot = join(scratch, 'skills')
        skills = await stageSkills(req.skills, skillsRoot)
      }
      const child = this.spawner(bin, buildClaudeArgs(req, { mcpConfigPath, skillsRoot, skills }), {
        cwd: req.cwd ?? scratch,
        env: childEnv(bin),
        stdin: req.prompt,
        signal: opts.signal
      })
      const parser = new ClaudeStreamParser(req, session?.names)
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

/** `claude auth status` prints JSON; true/false when it says, null when it can't tell. */
export function parseAuthStatus(stdout: string): boolean | null {
  const start = stdout.indexOf('{')
  if (start === -1) return null
  try {
    const j = JSON.parse(stdout.slice(start)) as Json
    if (j.loggedIn === true) return true
    // Bedrock/Vertex/API-key setups may not count as "logged in" but still work.
    if (j.authMethod && j.authMethod !== 'none') return true
    return typeof j.loggedIn === 'boolean' ? j.loggedIn : null
  } catch {
    return null
  }
}
