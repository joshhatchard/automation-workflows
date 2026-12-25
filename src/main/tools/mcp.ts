import { delimiter, join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import {
  StdioClientTransport,
  getDefaultEnvironment
} from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import { ToolListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js'
import type {
  ArtifactRef,
  McpServerConfig,
  McpServerStatus,
  ToolContext,
  ToolDefinition,
  ToolHandler,
  ToolResult
} from '@shared/types'
import { extraBinDirs } from './binaries'
import { slug } from './builtin/deps'
import { asObject } from './input'
import { readJsonFile, writeJsonFile } from './json'

/**
 * One server entry in Claude Code's `.mcp.json` shape, so users can paste
 * theirs straight in. `disabled` and `name` are our additions.
 */
export interface McpJsonEntry {
  type?: 'stdio' | 'http' | 'sse'
  command?: string
  args?: string[]
  env?: Record<string, string>
  url?: string
  headers?: Record<string, string>
  disabled?: boolean
  name?: string
  [extra: string]: unknown
}

export interface McpJsonFile {
  mcpServers: Record<string, McpJsonEntry>
}

export const MCP_TOOL_PREFIX = 'mcp:'
export const mcpToolId = (server: string, tool: string) => `${MCP_TOOL_PREFIX}${server}:${tool}`

/** Split `mcp:<server>:<tool>` (tool names may contain colons). */
export function parseMcpToolId(id: string): { server: string; tool: string } | null {
  if (!id.startsWith(MCP_TOOL_PREFIX)) return null
  const rest = id.slice(MCP_TOOL_PREFIX.length)
  const i = rest.indexOf(':')
  return i > 0 ? { server: rest.slice(0, i), tool: rest.slice(i + 1) } : null
}

/** Expand ${VAR} and ${VAR:-default} like Claude Code does in .mcp.json. */
export function expandEnv(s: string, env: NodeJS.ProcessEnv = process.env): string {
  return s.replace(
    /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g,
    (_m, name: string, def?: string) => env[name] ?? def ?? ''
  )
}

export function entryToConfig(id: string, e: McpJsonEntry): McpServerConfig {
  const http = e.type === 'http' || e.type === 'sse' || (!e.command && !!e.url)
  return {
    id,
    name: e.name ?? id,
    transport: http ? 'http' : 'stdio',
    command: e.command,
    args: e.args,
    env: e.env,
    url: e.url,
    headers: e.headers,
    enabled: !e.disabled
  }
}

export function configToEntry(c: McpServerConfig, previous?: McpJsonEntry): McpJsonEntry {
  // Keep fields we don't model (headers, sse type, anything else) from the old entry.
  const {
    command: _c,
    args: _a,
    env: _e,
    url: _u,
    disabled: _d,
    name: _n,
    ...kept
  } = previous ?? {}
  const entry: McpJsonEntry = { ...kept }
  if (c.transport === 'http') {
    entry.type = previous?.type === 'sse' ? 'sse' : 'http'
    entry.url = c.url
    // Headers from the form win; leaving them out keeps the saved ones.
    if (c.headers !== undefined) {
      if (Object.keys(c.headers).length) entry.headers = c.headers
      else delete entry.headers
    }
  } else {
    delete entry.type
    delete entry.headers
    entry.command = c.command
    if (c.args?.length) entry.args = c.args
    if (c.env && Object.keys(c.env).length) entry.env = c.env
  }
  if (c.name && c.name !== c.id) entry.name = c.name
  if (!c.enabled) entry.disabled = true
  return entry
}

/** Accepts either a full `{ mcpServers: {...} }` file or a bare map of servers. */
export function parseMcpJson(text: string): Record<string, McpJsonEntry> {
  const raw: unknown = JSON.parse(text)
  const o = asObject(raw)
  const servers = asObject(o.mcpServers ?? o)
  const out: Record<string, McpJsonEntry> = {}
  for (const [k, v] of Object.entries(servers)) {
    const e = asObject(v) as McpJsonEntry
    if (typeof e.command === 'string' || typeof e.url === 'string') out[k] = e
  }
  return out
}

interface Connection {
  client: Client
  tools: ToolHandler[]
  stderr: string[]
}

const CONNECT_TIMEOUT_MS = 15_000
const CALL_TIMEOUT_MS = 10 * 60_000

function shortPathFix(env: Record<string, string>): Record<string, string> {
  const parts = (env.PATH ?? '').split(delimiter).filter(Boolean)
  return { ...env, PATH: [...new Set([...parts, ...extraBinDirs()])].join(delimiter) }
}

/** Run MCP servers (stdio or http) and expose their tools as `mcp:<server>:<tool>`. */
export class McpManager {
  private entries: Record<string, McpJsonEntry> = {}
  private conns = new Map<string, Connection>()
  private errors = new Map<string, string>()
  private pending = new Map<string, Promise<void>>()
  private loaded: Promise<void> | null = null
  readonly loadErrors: string[] = []

  constructor(private readonly dir?: string) {}

  private get file(): string | null {
    return this.dir ? join(this.dir, 'mcp.json') : null
  }

  /** Read mcp.json and connect every enabled server (in parallel). */
  start(): Promise<void> {
    this.loaded ??= (async () => {
      const f = this.file
      if (f) {
        const data = await readJsonFile<McpJsonFile>(f, (e) =>
          this.loadErrors.push(`Couldn’t read mcp.json: ${e.message}`)
        )
        this.entries =
          data?.mcpServers && typeof data.mcpServers === 'object' ? data.mcpServers : {}
      }
      await Promise.all(
        Object.keys(this.entries)
          .filter((id) => !this.entries[id]?.disabled)
          .map((id) => this.connect(id))
      )
    })()
    return this.loaded
  }

  private persist(): Promise<void> {
    const f = this.file
    return f
      ? writeJsonFile(f, { mcpServers: this.entries } satisfies McpJsonFile)
      : Promise.resolve()
  }

  private transportFor(id: string, e: McpJsonEntry, stderr: string[]): Transport {
    if (e.command) {
      const env = shortPathFix({
        ...getDefaultEnvironment(),
        ...Object.fromEntries(
          Object.entries(e.env ?? {}).map(([k, v]) => [k, expandEnv(String(v))])
        )
      })
      const t = new StdioClientTransport({
        command: expandEnv(e.command),
        args: (e.args ?? []).map((a) => expandEnv(String(a))),
        env,
        stderr: 'pipe'
      })
      t.stderr?.on('data', (c: Buffer) => {
        stderr.push(...c.toString('utf8').split(/\r?\n/).filter(Boolean))
        if (stderr.length > 40) stderr.splice(0, stderr.length - 40)
      })
      return t
    }
    if (!e.url) throw new Error(`Server “${id}” needs a command or a URL.`)
    const url = new URL(expandEnv(e.url))
    const headers = Object.fromEntries(
      Object.entries(e.headers ?? {}).map(([k, v]) => [k, expandEnv(String(v))])
    )
    const requestInit: RequestInit = { headers }
    return e.type === 'sse'
      ? new SSEClientTransport(url, { requestInit })
      : new StreamableHTTPClientTransport(url, { requestInit })
  }

  private connect(id: string): Promise<void> {
    const existing = this.pending.get(id)
    if (existing) return existing
    const p = this.doConnect(id).finally(() => this.pending.delete(id))
    this.pending.set(id, p)
    return p
  }

  private async doConnect(id: string): Promise<void> {
    await this.close(id)
    const e = this.entries[id]
    if (!e || e.disabled) return
    const stderr: string[] = []
    const client = new Client({ name: 'flowboard', version: '0.1.0' })
    try {
      const transport = this.transportFor(id, e, stderr)
      let timer: NodeJS.Timeout | undefined
      const timeout = new Promise<never>((_r, reject) => {
        timer = setTimeout(
          () => reject(new Error('It didn’t answer within 15 seconds.')),
          CONNECT_TIMEOUT_MS
        )
      })
      try {
        await Promise.race([client.connect(transport), timeout])
      } finally {
        clearTimeout(timer)
      }
      const conn: Connection = { client, tools: [], stderr }
      conn.tools = await this.loadTools(id, client)
      client.setNotificationHandler(ToolListChangedNotificationSchema, async () => {
        conn.tools = await this.loadTools(id, client).catch(() => conn.tools)
      })
      client.onclose = () => {
        if (this.conns.get(id) === conn) {
          this.conns.delete(id)
          this.errors.set(
            id,
            `Disconnected${stderr.length ? `: ${stderr.slice(-2).join(' ')}` : ''}`
          )
        }
      }
      this.conns.set(id, conn)
      this.errors.delete(id)
    } catch (err) {
      await client.close().catch(() => {})
      const hint = stderr.length ? ` (${stderr.slice(-3).join(' ')})` : ''
      this.errors.set(id, `${(err as Error).message || String(err)}${hint}`)
    }
  }

  private async loadTools(server: string, client: Client): Promise<ToolHandler[]> {
    const out: ToolHandler[] = []
    let cursor: string | undefined
    do {
      const page = await client.listTools(cursor ? { cursor } : undefined)
      for (const t of page.tools) out.push(this.handlerFor(server, client, t))
      cursor = page.nextCursor
    } while (cursor)
    return out
  }

  private handlerFor(
    server: string,
    client: Client,
    t: { name: string; title?: string; description?: string; inputSchema: Record<string, unknown> }
  ): ToolHandler {
    const definition: ToolDefinition = {
      id: mcpToolId(server, t.name),
      name: t.title || t.name,
      description: t.description ?? '',
      category: 'mcp',
      source: 'mcp',
      inputSchema: t.inputSchema,
      outputDescription: `From the ${this.entries[server]?.name ?? server} server.`,
      available: true,
      mcpServerId: server
    }
    return {
      definition,
      execute: async (input, ctx) => {
        const res = await client.callTool({ name: t.name, arguments: asObject(input) }, undefined, {
          signal: ctx.signal,
          timeout: CALL_TIMEOUT_MS,
          resetTimeoutOnProgress: true
        })
        return toToolResult(res as McpCallResult, ctx, t.name)
      }
    }
  }

  private async close(id: string): Promise<void> {
    const c = this.conns.get(id)
    if (!c) return
    this.conns.delete(id)
    await c.client.close().catch(() => {})
  }

  tools(): ToolHandler[] {
    return [...this.conns.values()].flatMap((c) => c.tools)
  }

  async tool(id: string): Promise<ToolHandler | undefined> {
    const parsed = parseMcpToolId(id)
    if (!parsed) return undefined
    if (
      !this.conns.has(parsed.server) &&
      this.entries[parsed.server] &&
      !this.entries[parsed.server]?.disabled
    )
      await this.connect(parsed.server)
    return this.conns.get(parsed.server)?.tools.find((t) => t.definition.id === id)
  }

  status(id: string): McpServerStatus {
    const c = this.conns.get(id)
    return { id, connected: !!c, toolCount: c?.tools.length ?? 0, error: this.errors.get(id) }
  }

  list(): { config: McpServerConfig; status: McpServerStatus }[] {
    return Object.entries(this.entries).map(([id, e]) => ({
      config: entryToConfig(id, e),
      status: this.status(id)
    }))
  }

  async save(config: McpServerConfig): Promise<McpServerStatus> {
    await this.start()
    const id = config.id?.trim() || slug(config.name || 'server', 40)
    if (!/^[\w.-]+$/.test(id))
      throw new Error('Server names can use letters, numbers, dots, dashes and underscores.')
    if (config.transport === 'stdio' && !config.command?.trim())
      throw new Error('Give the command that starts the server.')
    if (config.transport === 'http' && !/^https?:\/\//i.test(config.url ?? ''))
      throw new Error('The server address must start with http:// or https://')
    this.entries[id] = configToEntry({ ...config, id }, this.entries[id])
    await this.persist()
    await this.close(id)
    this.errors.delete(id)
    if (config.enabled) await this.connect(id)
    return this.status(id)
  }

  /** Add every server from a pasted `.mcp.json`. Existing ones with the same name are replaced. */
  async importJson(text: string): Promise<McpServerStatus[]> {
    await this.start()
    const servers = parseMcpJson(text)
    if (!Object.keys(servers).length)
      throw new Error('No servers found. Paste a .mcp.json with "mcpServers".')
    const ids: string[] = []
    for (const [name, e] of Object.entries(servers)) {
      const id = name.replace(/[^\w.-]+/g, '-')
      this.entries[id] = id === name ? e : { ...e, name }
      ids.push(id)
    }
    await this.persist()
    await Promise.all(ids.map((id) => this.connect(id)))
    return ids.map((id) => this.status(id))
  }

  async delete(id: string): Promise<void> {
    await this.start()
    await this.close(id)
    delete this.entries[id]
    this.errors.delete(id)
    await this.persist()
  }

  async reconnect(id: string): Promise<McpServerStatus> {
    await this.start()
    await this.connect(id)
    return this.status(id)
  }

  async dispose(): Promise<void> {
    await Promise.all([...this.conns.keys()].map((id) => this.close(id)))
  }
}

type McpContent =
  | { type: 'text'; text: string }
  | { type: 'image' | 'audio'; data: string; mimeType: string }
  | { type: 'resource'; resource: { uri: string; text?: string; blob?: string; mimeType?: string } }
  | { type: 'resource_link'; uri: string; name?: string }
  | { type: string; [k: string]: unknown }

interface McpCallResult {
  content?: McpContent[]
  structuredContent?: unknown
  isError?: boolean
  toolResult?: unknown
}

const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/mp4': 'm4a'
}

/** Turn an MCP tool result into ours; images and audio become artifacts. */
export async function toToolResult(
  res: McpCallResult,
  ctx: ToolContext,
  toolName: string
): Promise<ToolResult> {
  const texts: string[] = []
  const artifacts: ArtifactRef[] = []
  let n = 0
  for (const c of res.content ?? []) {
    if (c.type === 'text' && typeof c.text === 'string') texts.push(c.text)
    else if ((c.type === 'image' || c.type === 'audio') && typeof c.data === 'string') {
      const mimeType = String(c.mimeType ?? 'application/octet-stream')
      const name = `${slug(toolName, 30)}-${++n}.${EXT[mimeType] ?? 'bin'}`
      const ref = await ctx.saveArtifact({
        name,
        kind: c.type,
        mimeType,
        content: new Uint8Array(Buffer.from(c.data, 'base64'))
      })
      artifacts.push(ref)
      texts.push(`[${c.type} saved as ${name}]`)
    } else if (c.type === 'resource' && c.resource && typeof c.resource === 'object') {
      const r = c.resource as { uri: string; text?: string }
      texts.push(r.text ?? `[resource ${r.uri}]`)
    } else if (c.type === 'resource_link' && typeof c.uri === 'string')
      texts.push(`[link ${c.uri}]`)
  }
  if (!res.content && res.toolResult !== undefined) texts.push(JSON.stringify(res.toolResult))
  const text = texts.join('\n')
  if (res.isError) return { ok: false, text: '', error: text || 'The tool reported an error.' }
  return {
    ok: true,
    text,
    json: res.structuredContent,
    artifacts: artifacts.length ? artifacts : undefined
  }
}
