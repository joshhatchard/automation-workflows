import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BUILTIN_TOOL_IDS } from '@shared/builtin-ids'
import type {
  AiToolSpec,
  CustomToolSpec,
  McpServerConfig,
  McpServerStatus,
  ToolContext,
  ToolDefinition,
  ToolHandler,
  ToolId,
  ToolResult,
  ToolTestResult
} from '@shared/types'
import type { ToolRegistry } from '../services'
import { detectBinaries, findBinary, type BinaryLocator, type Binaries } from './binaries'
import { createBuiltinHandlers } from './builtin'
import { createCustomHandler, normaliseCustomSpec } from './custom'
import { runProcess } from './exec'
import { safeFileName } from './files'
import { asObject, missingRequired } from './input'
import { readJsonFile, writeJsonFile } from './json'
import { McpManager, parseMcpToolId } from './mcp'

export interface ToolRegistryOptions {
  /** Folder for custom-tools.json and mcp.json. Omit to keep both in memory. */
  dir?: string
  /** Extra handlers; they replace built-ins with the same id (tests use this for fakes). */
  handlers?: ToolHandler[]
  locate?: BinaryLocator
  fetch?: typeof fetch
  platform?: NodeJS.Platform
  /** Where "Test" runs tools (default <dir>/test-runs). */
  testDir?: string
  reelEngineKey?: () => Promise<string | null>
}

interface CustomToolsFile {
  version: 1
  tools: CustomToolSpec[]
}

/** The tools an agent may call, in the shape providers want. Unavailable tools are left out. */
export function toAiToolSpecs(defs: ToolDefinition[], only?: ToolId[]): AiToolSpec[] {
  const wanted = only ? new Set(only) : null
  return defs
    .filter((d) => d.available && (!wanted || wanted.has(d.id)))
    .map(({ id, name, description, inputSchema }) => ({ id, name, description, inputSchema }))
}

/**
 * Built-in tools, the user’s own command/web tools, and MCP server
 * tools. Binaries are looked up once on first use; `rescan()` looks again.
 */
export class DefaultToolRegistry implements ToolRegistry {
  private readonly opts: ToolRegistryOptions
  private builtins = new Map<ToolId, ToolHandler>()
  private custom = new Map<ToolId, { spec: CustomToolSpec; handler: ToolHandler }>()
  private overrides = new Map<ToolId, ToolHandler>()
  private loading: Promise<void> | null = null
  private bins: Binaries | null = null
  private readonly mcp: McpManager
  /** Problems loading saved files, shown on the Tools page later. */
  readonly loadErrors: string[] = []

  constructor(opts: ToolRegistryOptions | ToolHandler[] = {}) {
    this.opts = Array.isArray(opts) ? { handlers: opts } : opts
    for (const h of this.opts.handlers ?? []) this.overrides.set(h.definition.id, h)
    this.mcp = new McpManager(this.opts.dir)
  }

  private get fetchImpl(): typeof fetch {
    return this.opts.fetch ?? globalThis.fetch
  }
  private get locate(): BinaryLocator {
    return this.opts.locate ?? findBinary
  }
  private get customFile(): string | null {
    return this.opts.dir ? join(this.opts.dir, 'custom-tools.json') : null
  }

  private ready(): Promise<void> {
    this.loading ??= this.load()
    return this.loading
  }

  private async load(): Promise<void> {
    const mcpStarted = this.mcp.start()
    this.bins = await detectBinaries(this.locate)
    this.builtins = new Map(
      createBuiltinHandlers({
        bins: this.bins,
        fetch: this.fetchImpl,
        run: runProcess,
        platform: this.opts.platform ?? process.platform,
        dataDir: join(this.opts.dir ?? join(tmpdir(), 'flowboard-tools'), 'reels'),
        reelEngineKey: this.opts.reelEngineKey ?? (async () => null)
      }).map((h) => [h.definition.id, h])
    )
    const file = this.customFile
    if (file) {
      const saved = await readJsonFile<CustomToolsFile>(file, (e) =>
        this.loadErrors.push(`Couldn’t read your custom tools: ${e.message}`)
      )
      for (const raw of saved?.tools ?? []) {
        try {
          const spec = normaliseCustomSpec(raw)
          this.custom.set(spec.id, { spec, handler: await this.customHandler(spec) })
        } catch (e) {
          this.loadErrors.push(`Skipped a custom tool: ${(e as Error).message}`)
        }
      }
    }
    await mcpStarted
  }

  private customHandler(spec: CustomToolSpec): Promise<ToolHandler> {
    return createCustomHandler(spec, { fetch: this.fetchImpl, locate: this.locate })
  }

  /** Look for ffmpeg, yt-dlp and voices again (e.g. after the user installs one). */
  async rescan(): Promise<ToolDefinition[]> {
    this.loading = null
    this.custom.clear()
    return this.list()
  }

  private all(): ToolHandler[] {
    const out = new Map<ToolId, ToolHandler>()
    for (const [id, h] of this.builtins) out.set(id, h)
    for (const [id, c] of this.custom) out.set(id, c.handler)
    for (const h of this.mcp.tools()) out.set(h.definition.id, h)
    for (const [id, h] of this.overrides) out.set(id, h)
    return [...out.values()]
  }

  async list(): Promise<ToolDefinition[]> {
    await this.ready()
    return this.all().map((h) => h.definition)
  }

  async get(id: ToolId): Promise<ToolHandler | undefined> {
    await this.ready()
    const fixed = this.overrides.get(id) ?? this.custom.get(id)?.handler ?? this.builtins.get(id)
    if (fixed || !parseMcpToolId(id)) return fixed
    return this.mcp.tool(id)
  }

  async execute(id: ToolId, input: unknown, ctx: ToolContext): Promise<ToolResult> {
    const h = await this.get(id)
    if (!h) return { ok: false, text: '', error: `There’s no tool called ${id}.` }
    const def = h.definition
    if (!def.available)
      return { ok: false, text: '', error: def.reason ?? `${def.name} isn’t available.` }
    if (ctx.signal.aborted) return { ok: false, text: '', error: 'Stopped' }
    const missing = missingRequired(def.inputSchema, asObject(input))
    if (missing) return { ok: false, text: '', error: `${def.name} needs “${missing}”.` }
    try {
      await mkdir(ctx.workDir, { recursive: true })
      return await h.execute(input, ctx)
    } catch (e) {
      const err = e as Error
      const stopped = ctx.signal.aborted || err.name === 'AbortError'
      const timeout = err.name === 'TimeoutError'
      return {
        ok: false,
        text: '',
        error:
          stopped && !timeout
            ? 'Stopped'
            : timeout
              ? `${def.name} took too long.`
              : err.message || String(e)
      }
    }
  }

  async saveCustom(raw: CustomToolSpec): Promise<ToolDefinition> {
    await this.ready()
    const spec = normaliseCustomSpec(raw)
    if ((BUILTIN_TOOL_IDS as readonly string[]).includes(spec.id))
      throw new Error('That name is taken by a built-in tool.')
    const handler = await this.customHandler(spec)
    this.custom.set(spec.id, { spec, handler })
    await this.persistCustom()
    return handler.definition
  }

  async deleteCustom(id: ToolId): Promise<void> {
    await this.ready()
    if (!this.custom.delete(id)) return
    await this.persistCustom()
  }

  /** The saved spec, so the Tools page can edit it. */
  async getCustom(id: ToolId): Promise<CustomToolSpec | null> {
    await this.ready()
    return this.custom.get(id)?.spec ?? null
  }

  /**
   * Run a tool once with sample input, outside any workflow. Uses a fresh
   * scratch folder (the last 10 are kept), collects its log lines, and writes
   * any files it saves into that folder instead of the Library.
   */
  async test(id: ToolId, input: Record<string, unknown>): Promise<ToolTestResult> {
    const root =
      this.opts.testDir ??
      (this.opts.dir ? join(this.opts.dir, 'test-runs') : join(tmpdir(), 'flowboard-tool-tests'))
    const runId = `test-${Date.now().toString(36)}`
    const workDir = join(root, runId)
    await mkdir(workDir, { recursive: true })
    await this.pruneTests(root, 10)
    const logs: string[] = []
    let n = 0
    const started = Date.now()
    const result = await this.execute(id, input, {
      workflowId: 'tool-test',
      runId,
      nodeId: 'tool-test',
      workDir,
      signal: AbortSignal.timeout(5 * 60_000),
      log: (m, level) => logs.push(level && level !== 'info' ? `${level}: ${m}` : m),
      saveArtifact: async (a) => {
        const name = safeFileName(a.name, `file-${n + 1}`)
        if ('content' in a) {
          await mkdir(join(workDir, 'saved'), { recursive: true })
          await writeFile(join(workDir, 'saved', name), a.content)
        }
        return { id: `test-${++n}`, name, kind: a.kind }
      }
    })
    return { result, logs, durationMs: Date.now() - started, workDir }
  }

  private async pruneTests(root: string, keep: number): Promise<void> {
    const dirs = (await readdir(root).catch(() => [] as string[]))
      .filter((d) => d.startsWith('test-'))
      .sort()
    await Promise.all(
      dirs
        .slice(0, Math.max(0, dirs.length - keep))
        .map((d) => rm(join(root, d), { recursive: true, force: true }))
    )
  }

  private async persistCustom(): Promise<void> {
    const file = this.customFile
    if (!file) return
    const data: CustomToolsFile = {
      version: 1,
      tools: [...this.custom.values()].map((c) => c.spec)
    }
    await writeJsonFile(file, data)
  }

  async mcpServers(): Promise<{ config: McpServerConfig; status: McpServerStatus }[]> {
    await this.ready()
    return this.mcp.list()
  }
  async saveMcpServer(config: McpServerConfig): Promise<McpServerStatus> {
    await this.ready()
    return this.mcp.save(config)
  }
  async deleteMcpServer(id: string): Promise<void> {
    await this.ready()
    await this.mcp.delete(id)
  }
  /** Add every server from a pasted Claude Code `.mcp.json` (keeps headers and other extras). */
  async importMcpJson(text: string): Promise<McpServerStatus[]> {
    await this.ready()
    return this.mcp.importJson(text)
  }
  async reconnectMcpServer(id: string): Promise<McpServerStatus> {
    await this.ready()
    return this.mcp.reconnect(id)
  }
  async dispose(): Promise<void> {
    await this.mcp.dispose()
  }
}
