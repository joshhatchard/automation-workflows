import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { WebhookRequest, WebhookResponse } from './manager'

/**
 * A small local HTTP server for webhook triggers:
 *   POST http://127.0.0.1:<port>/hooks/<path>   body: JSON object (becomes {{trigger.*}}) or text
 *   GET  http://127.0.0.1:<port>/health
 *
 * Safety:
 * - Binds to 127.0.0.1 by default, so only this computer can reach it.
 * - Refuses requests that carry an Origin header (any web page in a browser sends one), so a
 *   site you visit can't start your workflows behind your back.
 * - When bound to loopback, refuses requests whose Host isn't localhost/127.0.0.1 (blocks DNS
 *   rebinding tricks).
 * - Bodies over 1 MB are refused.
 */

export const HOOKS_PREFIX = '/hooks'
const MAX_BODY = 1024 * 1024

export interface WebhookServerOptions {
  host: string
  port: number
  handle(req: WebhookRequest): Promise<WebhookResponse>
}

function isLoopback(host: string): boolean {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1'
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store'
  })
  res.end(text)
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let tooBig = false
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_BODY) {
        // Keep draining (so the client gets our 413) but stop collecting.
        if (!tooBig) reject(new Error('too-large'))
        tooBig = true
        chunks.length = 0
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      if (!tooBig) resolve(Buffer.concat(chunks).toString('utf8'))
    })
    req.on('error', reject)
  })
}

export class WebhookServer {
  private server: Server | null = null
  private boundPort: number | null = null

  constructor(private readonly opts: WebhookServerOptions) {}

  get listening(): boolean {
    return !!this.server && this.boundPort !== null
  }

  /** Base URL, e.g. http://127.0.0.1:47474 (null until listening). */
  get url(): string | null {
    if (this.boundPort === null) return null
    const host =
      this.opts.host === '0.0.0.0' || this.opts.host === '::' ? '127.0.0.1' : this.opts.host
    return `http://${host.includes(':') ? `[${host}]` : host}:${this.boundPort}`
  }

  async start(): Promise<void> {
    if (this.server) return
    const server = createServer((req, res) => {
      void this.onRequest(req, res).catch(() =>
        send(res, 500, { ok: false, message: 'Something went wrong.' })
      )
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(this.opts.port, this.opts.host, () => {
        server.off('error', reject)
        resolve()
      })
    })
    this.server = server
    this.boundPort = (server.address() as AddressInfo).port
  }

  async stop(): Promise<void> {
    const s = this.server
    this.server = null
    this.boundPort = null
    if (s) await new Promise<void>((r) => s.close(() => r()))
  }

  private async onRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.headers.origin) {
      send(res, 403, { ok: false, message: 'Webhooks from web pages are not allowed.' })
      return
    }
    if (isLoopback(this.opts.host)) {
      const hostHeader = String(req.headers.host ?? '')
        .replace(/:\d+$/, '')
        .replace(/^\[|\]$/g, '')
      if (!isLoopback(hostHeader)) {
        send(res, 403, { ok: false, message: 'Only this computer can call these webhooks.' })
        return
      }
    }
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (url.pathname === '/health') {
      send(res, 200, { ok: true, message: 'Flowboard is listening.' })
      return
    }
    if (url.pathname !== HOOKS_PREFIX && !url.pathname.startsWith(`${HOOKS_PREFIX}/`)) {
      send(res, 404, { ok: false, message: `Webhooks live under ${HOOKS_PREFIX}/.` })
      return
    }
    if (req.method !== 'POST') {
      res.setHeader('allow', 'POST')
      send(res, 405, { ok: false, message: 'Use POST to call a webhook.' })
      return
    }
    let raw: string
    try {
      raw = await readBody(req)
    } catch {
      res.setHeader('connection', 'close')
      send(res, 413, { ok: false, message: 'The body is too big (1 MB at most).' })
      return
    }
    let body: unknown = raw
    if (String(req.headers['content-type'] ?? '').includes('application/json') && raw.trim()) {
      try {
        body = JSON.parse(raw)
      } catch {
        send(res, 400, { ok: false, message: "The body isn't valid JSON." })
        return
      }
    }
    const query: Record<string, string> = {}
    url.searchParams.forEach((v, k) => (query[k] = v))
    const headers: Record<string, string | string[] | undefined> = { ...req.headers }
    const result = await this.opts.handle({
      path: url.pathname.slice(HOOKS_PREFIX.length) || '/',
      headers,
      query,
      body
    })
    send(res, result.status, result.body)
  }
}
