import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  configToEntry,
  entryToConfig,
  expandEnv,
  parseMcpJson,
  parseMcpToolId,
  toToolResult
} from './mcp'
import { DefaultToolRegistry } from './registry'
import { makeCtx } from './test-utils'

const server = join(import.meta.dirname, 'fixtures', 'echo-mcp-server.mjs')
const noBinaries = async () => null
const registries: DefaultToolRegistry[] = []
const make = (dir?: string) => {
  const r = new DefaultToolRegistry({ dir, locate: noBinaries })
  registries.push(r)
  return r
}
afterEach(async () => {
  await Promise.all(registries.splice(0).map((r) => r.dispose()))
})

describe('mcp.json shape', () => {
  it('maps Claude Code .mcp.json entries both ways and keeps extras', () => {
    const http = entryToConfig('notion', {
      type: 'http',
      url: 'https://mcp.notion.com/mcp',
      headers: { a: 'b' }
    })
    expect(http).toMatchObject({ id: 'notion', name: 'notion', transport: 'http', enabled: true })
    expect(
      configToEntry({ ...http, enabled: false }, { type: 'http', url: 'x', headers: { a: 'b' } })
    ).toEqual({
      type: 'http',
      url: 'https://mcp.notion.com/mcp',
      headers: { a: 'b' },
      disabled: true
    })
    expect(http.headers).toEqual({ a: 'b' })
    expect(
      configToEntry(
        { ...http, headers: { Authorization: 'Bearer ${TOKEN}' } },
        { type: 'http', url: 'x', headers: { a: 'b' } }
      ).headers
    ).toEqual({
      Authorization: 'Bearer ${TOKEN}'
    })
    expect(
      configToEntry({ ...http, headers: {} }, { type: 'http', url: 'x', headers: { a: 'b' } })
        .headers
    ).toBeUndefined()
    const stdio = entryToConfig('fs', { command: 'npx', args: ['-y', 'server'] })
    expect(stdio.transport).toBe('stdio')
    expect(configToEntry({ ...stdio, name: 'Files' })).toEqual({
      command: 'npx',
      args: ['-y', 'server'],
      name: 'Files'
    })
  })

  it('parses a pasted file or a bare map, and expands env vars', () => {
    expect(Object.keys(parseMcpJson('{"mcpServers":{"a":{"command":"x"},"bad":{}}}'))).toEqual([
      'a'
    ])
    expect(Object.keys(parseMcpJson('{"b":{"url":"https://x"}}'))).toEqual(['b'])
    expect(expandEnv('${HOME_X}/${MISSING:-def}', { HOME_X: '/h' })).toBe('/h/def')
    expect(parseMcpToolId('mcp:srv:ns:tool')).toEqual({ server: 'srv', tool: 'ns:tool' })
    expect(parseMcpToolId('web_fetch')).toBeNull()
  })
})

describe('MCP servers in the registry', () => {
  it('connects a stdio server, lists its tools as mcp:<server>:<tool>, and calls them', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'flowboard-mcp-'))
    const reg = make(dir)
    const status = await reg.saveMcpServer({
      id: 'echo',
      name: 'Echo',
      transport: 'stdio',
      command: process.execPath,
      args: [server],
      enabled: true
    })
    expect(status).toMatchObject({ connected: true, toolCount: 3 })
    const defs = await reg.list()
    const shout = defs.find((d) => d.id === 'mcp:echo:shout')
    expect(shout).toMatchObject({
      name: 'Shout',
      source: 'mcp',
      category: 'mcp',
      mcpServerId: 'echo',
      available: true
    })

    const { ctx, saved } = await makeCtx()
    const res = await reg.execute('mcp:echo:shout', { text: 'hi' }, ctx)
    expect(res).toMatchObject({ ok: true, text: 'HI', json: { loud: 'HI' } })
    const px = await reg.execute('mcp:echo:pixel', {}, ctx)
    expect(px.ok).toBe(true)
    expect(saved[0]).toMatchObject({ kind: 'image', mimeType: 'image/png', name: 'pixel-1.png' })
    expect(await reg.execute('mcp:echo:fail', {}, ctx)).toMatchObject({ ok: false, error: 'nope' })

    const file = JSON.parse(await readFile(join(dir, 'mcp.json'), 'utf8'))
    expect(file.mcpServers.echo).toEqual({
      command: process.execPath,
      args: [server],
      name: 'Echo'
    })
  }, 20_000)

  it('reconnects saved servers on start and reports failures in plain words', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'flowboard-mcp-'))
    await writeFile(
      join(dir, 'mcp.json'),
      JSON.stringify({
        mcpServers: {
          echo: { command: process.execPath, args: [server] },
          broken: {
            command: process.execPath,
            args: ['-e', 'console.error("missing token"); process.exit(1)']
          },
          off: { command: 'nothing', disabled: true }
        }
      })
    )
    const reg = make(dir)
    const servers = await reg.mcpServers()
    const byId = Object.fromEntries(servers.map((s) => [s.config.id, s]))
    expect(byId.echo?.status.connected).toBe(true)
    expect(byId.broken?.status.connected).toBe(false)
    expect(byId.broken?.status.error).toBeTruthy()
    expect(byId.off?.config.enabled).toBe(false)
    expect((await reg.list()).filter((d) => d.source === 'mcp')).toHaveLength(3)

    await reg.deleteMcpServer('echo')
    expect((await reg.list()).some((d) => d.source === 'mcp')).toBe(false)
    const file = JSON.parse(await readFile(join(dir, 'mcp.json'), 'utf8'))
    expect(Object.keys(file.mcpServers)).toEqual(['broken', 'off'])
  }, 30_000)

  it('imports a pasted .mcp.json', async () => {
    const reg = make()
    const statuses = await reg.importMcpJson(
      JSON.stringify({ mcpServers: { 'my echo': { command: process.execPath, args: [server] } } })
    )
    expect(statuses[0]).toMatchObject({ id: 'my-echo', connected: true })
    expect((await reg.mcpServers())[0]?.config.name).toBe('my echo')
  }, 20_000)

  it('validates server settings', async () => {
    const reg = make()
    await expect(
      reg.saveMcpServer({ id: '', name: 'x', transport: 'http', url: 'ftp://x', enabled: true })
    ).rejects.toThrow(/http/)
    await expect(
      reg.saveMcpServer({ id: '', name: 'x', transport: 'stdio', enabled: true })
    ).rejects.toThrow(/command/)
  })
})

describe('toToolResult', () => {
  it('handles resources, links and structured output', async () => {
    const { ctx } = await makeCtx()
    const r = await toToolResult(
      {
        content: [
          { type: 'resource', resource: { uri: 'file:///a', text: 'inline' } },
          { type: 'resource_link', uri: 'https://x' }
        ],
        structuredContent: { a: 1 }
      },
      ctx,
      't'
    )
    expect(r).toEqual({
      ok: true,
      text: 'inline\n[link https://x]',
      json: { a: 1 },
      artifacts: undefined
    })
  })
})
