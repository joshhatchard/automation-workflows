import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BUILTIN_TOOL_IDS } from '@shared/builtin-ids'
import type { CustomToolSpec, ToolHandler } from '@shared/types'
import { fillPlaceholders } from './custom'
import { DefaultToolRegistry, toAiToolSpecs } from './registry'
import { fakeFetch, makeCtx } from './test-utils'

const noBinaries = async () => null

describe('DefaultToolRegistry', () => {
  it('lists every built-in, marking missing binaries unavailable', async () => {
    const reg = new DefaultToolRegistry({ locate: noBinaries, platform: 'darwin' })
    const defs = await reg.list()
    expect(defs.map((d) => d.id)).toEqual(expect.arrayContaining([...BUILTIN_TOOL_IDS]))
    const byId = Object.fromEntries(defs.map((d) => [d.id, d]))
    expect(byId.web_search?.available).toBe(true)
    expect(byId.video_frames?.available).toBe(false)
    expect(byId.video_download?.available).toBe(false)
    expect(byId.text_to_speech).toMatchObject({ available: true, stub: true })
    expect(toAiToolSpecs(defs).some((t) => t.id === 'video_frames')).toBe(false)
    expect(toAiToolSpecs(defs, ['web_fetch']).map((t) => t.id)).toEqual(['web_fetch'])
  })

  it('checks availability and required input before running', async () => {
    const reg = new DefaultToolRegistry({ locate: noBinaries })
    const { ctx } = await makeCtx()
    expect((await reg.execute('video_frames', { urls: ['x'] }, ctx)).error).toMatch(/ffmpeg/)
    expect((await reg.execute('web_fetch', {}, ctx)).error).toMatch(/needs “url”/)
    expect((await reg.execute('nope', {}, ctx)).error).toMatch(/no tool/)
  })

  it('turns thrown errors into failed results and honours overrides (fakes)', async () => {
    const fake: ToolHandler = {
      definition: {
        id: 'web_fetch',
        name: 'Fake fetch',
        description: '',
        category: 'web',
        source: 'builtin',
        inputSchema: {},
        available: true
      },
      execute: async () => {
        throw new Error('boom')
      }
    }
    const reg = new DefaultToolRegistry([fake])
    const { ctx } = await makeCtx()
    expect(await reg.execute('web_fetch', {}, ctx)).toEqual({ ok: false, text: '', error: 'boom' })
  })
})

describe('custom tools', () => {
  it('fills placeholders, escaping per destination', () => {
    const input = { q: 'a b&c', n: 3, deep: { x: 'y' } }
    expect(
      fillPlaceholders('{{input.q}}|{{ input.n }}|{{input.deep.x}}|{{input.missing}}', input)
    ).toBe('a b&c|3|y|')
    expect(fillPlaceholders('?q={{input.q}}', input, encodeURIComponent)).toBe('?q=a%20b%26c')
  })

  it('runs a command tool without a shell and persists it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'flowboard-reg-'))
    const reg = new DefaultToolRegistry({ dir, locate: noBinaries })
    const spec: CustomToolSpec = {
      kind: 'command',
      id: '',
      name: 'Echo JSON',
      description: 'Echo the topic back',
      command: process.execPath,
      args: ['-e', 'console.log(JSON.stringify({topic: process.argv[1]}))', '{{input.topic}}'],
      inputSchema: {
        type: 'object',
        properties: { topic: { type: 'string' } },
        required: ['topic']
      }
    }
    const def = await reg.saveCustom(spec)
    expect(def).toMatchObject({ id: 'custom:echo-json', source: 'custom', available: true })
    const { ctx } = await makeCtx()
    const res = await reg.execute('custom:echo-json', { topic: 'hooks; rm -rf /' }, ctx)
    expect(res.ok, res.error).toBe(true)
    expect(res.json).toEqual({ topic: 'hooks; rm -rf /' })

    const saved = JSON.parse(await readFile(join(dir, 'custom-tools.json'), 'utf8'))
    expect(saved.tools[0].name).toBe('Echo JSON')
    const again = new DefaultToolRegistry({ dir, locate: noBinaries })
    expect((await again.list()).some((d) => d.id === 'custom:echo-json')).toBe(true)
    await again.deleteCustom('custom:echo-json')
    expect(
      (await new DefaultToolRegistry({ dir, locate: noBinaries }).list()).some(
        (d) => d.source === 'custom'
      )
    ).toBe(false)
  })

  it('marks a command tool unavailable when its program is missing, and refuses built-in names', async () => {
    const reg = new DefaultToolRegistry({ locate: noBinaries })
    const def = await reg.saveCustom({
      kind: 'command',
      id: '',
      name: 'Whisper',
      description: '',
      command: 'whisper',
      args: [],
      inputSchema: {}
    })
    expect(def.available).toBe(false)
    expect(def.reason).toMatch(/whisper/)
    await expect(
      reg.saveCustom({
        kind: 'command',
        id: '',
        name: '',
        description: '',
        command: 'x',
        args: [],
        inputSchema: {}
      })
    ).rejects.toThrow(/name/)
  })

  it('calls an http tool with the input filled in', async () => {
    const { fetch, calls } = fakeFetch(
      () => new Response('{"answer":42}', { headers: { 'content-type': 'application/json' } })
    )
    const reg = new DefaultToolRegistry({ locate: noBinaries, fetch })
    await reg.saveCustom({
      kind: 'http',
      id: '',
      name: 'Ask API',
      description: '',
      method: 'POST',
      url: 'https://api.example.com/ask?topic={{input.topic}}',
      headers: { authorization: 'Bearer {{input.token}}' },
      bodyTemplate: '{"q": "{{input.question}}"}',
      inputSchema: { type: 'object', properties: {} }
    })
    const { ctx } = await makeCtx()
    const res = await reg.execute(
      'custom:ask-api',
      { topic: 'a b', token: 't', question: 'say "hi"' },
      ctx
    )
    expect(res.json).toEqual({ answer: 42 })
    expect(calls[0]?.url).toBe('https://api.example.com/ask?topic=a%20b')
    expect(calls[0]?.init?.body).toBe('{"q": "say \\"hi\\""}')
    expect((calls[0]?.init?.headers as Record<string, string>)['content-type']).toBe(
      'application/json'
    )
  })
})

describe('testing a tool and editing a custom one', () => {
  it('runs a tool in a scratch folder, keeps its logs and saved files, and prunes old runs', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'flowboard-test-'))
    const reg = new DefaultToolRegistry({ dir, locate: noBinaries })
    const out = await reg.test('file_write', { name: 'note.md', content: '# hi' })
    expect(out.result.ok).toBe(true)
    expect(out.workDir.startsWith(join(dir, 'test-runs'))).toBe(true)
    expect(await readFile(join(out.workDir, 'saved', 'note.md'), 'utf8')).toBe('# hi')
    const failed = await reg.test('web_fetch', {})
    expect(failed.result.error).toMatch(/needs “url”/)
    for (let i = 0; i < 12; i++) await reg.test('file_read', { path: 'x' })
    const { readdir } = await import('node:fs/promises')
    expect((await readdir(join(dir, 'test-runs'))).length).toBeLessThanOrEqual(11)
  })

  it('returns a saved spec for editing and keeps the id when renamed', async () => {
    const reg = new DefaultToolRegistry({ locate: noBinaries })
    const def = await reg.saveCustom({
      kind: 'command',
      id: '',
      name: 'Echo',
      description: '',
      command: process.execPath,
      args: [],
      inputSchema: {}
    })
    const spec = await reg.getCustom(def.id)
    expect(spec?.name).toBe('Echo')
    const renamed = await reg.saveCustom({ ...spec!, name: 'Echo loud' })
    expect(renamed.id).toBe(def.id)
    expect((await reg.list()).filter((d) => d.source === 'custom').map((d) => d.name)).toEqual([
      'Echo loud'
    ])
    expect(await reg.getCustom('custom:nope')).toBeNull()
  })
})
