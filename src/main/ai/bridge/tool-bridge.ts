import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import {
  createServer,
  type IncomingMessage,
  type Server as HttpServer,
  type ServerResponse
} from 'node:http'
import type { AddressInfo } from 'node:net'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import type { AiToolSpec, ToolCallExecutor } from '@shared/types'
import { toolNames } from '../shared'

/**
 * Local tool bridge: a small MCP server inside the app that lets Claude Code
 * and Codex call Flowboard's own tools (frames, voice, custom tools, MCP
 * servers the user added…).
 *
 * - One HTTP server on 127.0.0.1 with a random port, started on first use.
 * - One session per agent step: its own URL path and bearer token, listing only
 *   the tools that step may use, and running every call through the step's
 *   `executeTool`. The engine's executor already checks the step's allow-list
 *   and runs the tool with the step's ToolContext (the run's work folder), so a
 *   session can't reach other steps' tools or folders.
 * - The session closes when the step ends; its URL then answers 404.
 *
 * Requests need the session token, must name the loopback host (blocks DNS
 * rebinding) and must not come from a browser (no Origin header).
 */

/** Name the CLIs see; their tool names become mcp__flowboard__<tool>. */
export const BRIDGE_SERVER_NAME = 'flowboard'

export interface BridgeSession {
  url: string
  /** Sent by the CLI as `Authorization: Bearer <token>`. */
  token: string
  /** MCP tool name -> Flowboard tool id. */
  names: Map<string, string>
  close(): void
}

export interface ToolBridge {
  open(tools: AiToolSpec[], executeTool: ToolCallExecutor): Promise<BridgeSession>
  dispose(): Promise<void>
}

interface SessionState {
  token: Buffer
  tools: AiToolSpec[]
  names: Map<string, string>
  execute: ToolCallExecutor
}

/** Keeps a long tool call (video frames, voice) from looking stuck to the CLI. */
const PROGRESS_EVERY_MS = 20_000
/** Room for "mcp__flowboard__" in front within the 64-character tool name limit. */
const MAX_NAME = 45

export class LocalToolBridge implements ToolBridge {
  private server: HttpServer | null = null
  private starting: Promise<number> | null = null
  private port = 0
  private readonly sessions = new Map<string, SessionState>()

  constructor(private readonly opts: { version?: string; progressEveryMs?: number } = {}) {}

  private start(): Promise<number> {
    if (this.starting) return this.starting
    this.starting = new Promise<number>((resolve, reject) => {
      const server = createServer((req, res) => {
        this.handle(req, res).catch(() => {
          if (!res.headersSent) res.writeHead(500).end()
        })
      })
      server.on('error', reject)
      server.listen(0, '127.0.0.1', () => {
        this.port = (server.address() as AddressInfo).port
        // Never keep the app alive just for the bridge.
        server.unref()
        this.server = server
        resolve(this.port)
      })
    })
    return this.starting
  }

  async open(tools: AiToolSpec[], executeTool: ToolCallExecutor): Promise<BridgeSession> {
    const port = await this.start()
    const id = randomUUID()
    const token = randomBytes(32).toString('base64url')
    const names = toolNames(
      tools.map((t) => t.id),
      MAX_NAME
    )
    this.sessions.set(id, { token: Buffer.from(token), tools, names, execute: executeTool })
    return {
      url: `http://127.0.0.1:${port}/mcp/${id}`,
      token,
      names,
      close: () => {
        this.sessions.delete(id)
      }
    }
  }

  async dispose(): Promise<void> {
    this.sessions.clear()
    const server = this.server
    this.server = null
    this.starting = null
    if (server) await new Promise<void>((r) => server.close(() => r()))
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const match = /^\/mcp\/([0-9a-f-]{36})$/.exec((req.url ?? '').split('?')[0] ?? '')
    const session = match ? this.sessions.get(match[1]!) : undefined
    if (!session) return void res.writeHead(404).end()

    const host = req.headers.host ?? ''
    if (host !== `127.0.0.1:${this.port}` && host !== `localhost:${this.port}`)
      return void res.writeHead(403).end()
    if (req.headers.origin) return void res.writeHead(403).end()

    const auth = req.headers.authorization ?? ''
    const given = Buffer.from(auth.startsWith('Bearer ') ? auth.slice(7) : '')
    if (given.length !== session.token.length || !timingSafeEqual(given, session.token))
      return void res.writeHead(401).end()

    // Stateless: every POST gets a fresh MCP server bound to this session.
    if (req.method !== 'POST') return void res.writeHead(405, { Allow: 'POST' }).end()
    const server = this.mcpServer(session)
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    res.on('close', () => {
      void transport.close()
      void server.close()
    })
    await server.connect(transport)
    await transport.handleRequest(req, res)
  }

  private mcpServer(session: SessionState): Server {
    const server = new Server(
      { name: BRIDGE_SERVER_NAME, version: this.opts.version ?? '1.0.0' },
      { capabilities: { tools: {} } }
    )
    const specById = new Map(session.tools.map((t) => [t.id, t]))

    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [...session.names].map(([name, id]) => {
        const spec = specById.get(id)
        const schema = spec?.inputSchema ?? {}
        return {
          name,
          title: spec?.name,
          description: spec?.description ?? '',
          inputSchema: { ...schema, type: 'object' as const }
        }
      })
    }))

    server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
      const id = session.names.get(request.params.name)
      if (!id)
        return {
          content: [{ type: 'text' as const, text: `Unknown tool "${request.params.name}".` }],
          isError: true
        }
      // Still open? The step may have ended while the call was on its way.
      if (!this.isOpen(session))
        return { content: [{ type: 'text' as const, text: 'This step has ended.' }], isError: true }

      const progressToken = request.params._meta?.progressToken
      let ticks = 0
      const timer =
        progressToken !== undefined
          ? setInterval(() => {
              void extra
                .sendNotification({
                  method: 'notifications/progress',
                  params: { progressToken, progress: ++ticks, message: 'Still working…' }
                })
                .catch(() => {})
            }, this.opts.progressEveryMs ?? PROGRESS_EVERY_MS)
          : null
      try {
        const result = await session.execute(id, request.params.arguments ?? {})
        return { content: [{ type: 'text' as const, text: result.content }], isError: !result.ok }
      } catch (e) {
        return {
          content: [{ type: 'text' as const, text: `Tool failed: ${(e as Error).message}` }],
          isError: true
        }
      } finally {
        if (timer) clearInterval(timer)
      }
    })
    return server
  }

  private isOpen(session: SessionState): boolean {
    for (const s of this.sessions.values()) if (s === session) return true
    return false
  }
}
