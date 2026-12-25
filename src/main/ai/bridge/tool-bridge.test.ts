import { afterEach, describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { AiToolSpec } from '@shared/types'
import { LocalToolBridge } from './tool-bridge'

const tools: AiToolSpec[] = [
  {
    id: 'video_frames',
    name: 'Video frames',
    description: 'Grab frames from a video',
    inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] }
  },
  { id: 'mcp:apify:search', name: 'Apify search', description: 'Search', inputSchema: {} }
]

let bridge: LocalToolBridge
afterEach(async () => {
  await bridge?.dispose()
})

async function connect(url: string, token: string): Promise<Client> {
  const client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } }
    })
  )
  return client
}

describe('LocalToolBridge', () => {
  it('lists only the step’s tools and runs calls through its executor', async () => {
    bridge = new LocalToolBridge()
    const calls: [string, unknown][] = []
    const session = await bridge.open(tools, async (id, input) => {
      calls.push([id, input])
      return { ok: true, content: `ran ${id}` }
    })
    expect(session.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp\/[0-9a-f-]{36}$/)

    const client = await connect(session.url, session.token)
    const listed = await client.listTools()
    expect(listed.tools.map((t) => t.name)).toEqual(['video_frames', 'mcp_apify_search'])
    expect(listed.tools[0]).toMatchObject({
      description: 'Grab frames from a video',
      inputSchema: { type: 'object', required: ['url'] }
    })
    expect(listed.tools[1]?.inputSchema).toEqual({ type: 'object' })

    const res = await client.callTool({ name: 'mcp_apify_search', arguments: { q: 'reels' } })
    expect(res.isError).toBe(false)
    expect(res.content).toEqual([{ type: 'text', text: 'ran mcp:apify:search' }])
    expect(calls).toEqual([['mcp:apify:search', { q: 'reels' }]])
    expect(session.names.get('mcp_apify_search')).toBe('mcp:apify:search')
    await client.close()
  })

  it('reports tool failures as errors, not crashes', async () => {
    bridge = new LocalToolBridge()
    const session = await bridge.open(tools, async () => {
      throw new Error('ffmpeg missing')
    })
    const client = await connect(session.url, session.token)
    const res = await client.callTool({ name: 'video_frames', arguments: { url: 'x' } })
    expect(res.isError).toBe(true)
    expect(res.content).toEqual([{ type: 'text', text: 'Tool failed: ffmpeg missing' }])
    const unknown = await client.callTool({ name: 'nope', arguments: {} })
    expect(unknown.isError).toBe(true)
    await client.close()
  })

  it('sends progress while a long tool runs', async () => {
    bridge = new LocalToolBridge({ progressEveryMs: 20 })
    const session = await bridge.open(tools, async () => {
      await new Promise((r) => setTimeout(r, 90))
      return { ok: true, content: 'done' }
    })
    const client = await connect(session.url, session.token)
    let progress = 0
    await client.callTool({ name: 'video_frames', arguments: { url: 'x' } }, undefined, {
      onprogress: () => progress++
    })
    expect(progress).toBeGreaterThan(0)
    await client.close()
  })

  it('refuses a wrong token, a wrong host, a browser origin and closed sessions', async () => {
    bridge = new LocalToolBridge()
    const session = await bridge.open(tools, async () => ({ ok: true, content: '' }))
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
    const headers = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream'
    }
    const post = (h: Record<string, string>, url = session.url) =>
      fetch(url, { method: 'POST', body, headers: { ...headers, ...h } })

    expect((await post({ Authorization: 'Bearer wrong' })).status).toBe(401)
    expect((await post({})).status).toBe(401)
    expect(
      (await post({ Authorization: `Bearer ${session.token}`, Origin: 'https://evil.example' }))
        .status
    ).toBe(403)
    const port = new URL(session.url).port
    expect(
      (
        await post(
          { Authorization: `Bearer ${session.token}` },
          session.url.replace('127.0.0.1', 'localhost')
        )
      ).status
    ).not.toBe(403)
    expect(
      (await post({ Authorization: `Bearer ${session.token}` }, `http://127.0.0.1:${port}/mcp/x`))
        .status
    ).toBe(404)
    const get = await fetch(session.url, { headers: { Authorization: `Bearer ${session.token}` } })
    expect(get.status).toBe(405)

    session.close()
    expect((await post({ Authorization: `Bearer ${session.token}` })).status).toBe(404)
  })

  it('keeps sessions apart', async () => {
    bridge = new LocalToolBridge()
    const a = await bridge.open([tools[0]!], async () => ({ ok: true, content: 'a' }))
    const b = await bridge.open([tools[1]!], async () => ({ ok: true, content: 'b' }))
    expect(new URL(a.url).port).toBe(new URL(b.url).port)
    // b's token doesn't open a's session.
    const res = await fetch(a.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${b.token}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream'
      },
      body: '{}'
    })
    expect(res.status).toBe(401)
    const client = await connect(b.url, b.token)
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(['mcp_apify_search'])
    await client.close()
  })
})
