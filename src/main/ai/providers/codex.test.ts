import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { AiEvent, AiRequest, AiSettings } from '@shared/types'
import { fakeFind, fakeSpawner, fixtureLines } from '../fixtures/fake-spawner'
import {
  buildCodexArgs,
  codexPrompt,
  CodexProvider,
  CodexStreamParser,
  stripNullOptionals,
  toStrictSchema
} from './codex'

const settings = async (): Promise<AiSettings> => ({
  defaultProvider: 'codex',
  anthropicKeySet: false
})
const tool = (id: string) => ({ id, name: id, description: '', inputSchema: {} })

function parse(file: string, req: Partial<AiRequest> = {}): AiEvent[] {
  const p = new CodexStreamParser({ outputFormat: 'text', ...req })
  const out = fixtureLines(file).flatMap((l) => p.push(l))
  return [...out, ...p.finish({ code: 0, aborted: false, stderr: '' })]
}

async function collect(it: AsyncIterable<AiEvent>): Promise<AiEvent[]> {
  const out: AiEvent[] = []
  for await (const e of it) out.push(e)
  return out
}

const schema = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    subtitle: { type: 'string' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: { url: { type: 'string' }, note: { type: 'string' } },
        required: ['url']
      }
    }
  },
  required: ['title', 'items']
}

describe('buildCodexArgs', () => {
  it('runs exec with JSON events in the work folder and reads the prompt from stdin', () => {
    const args = buildCodexArgs(
      { prompt: 'x', outputFormat: 'json', model: 'gpt-5-codex', tools: [tool('web_search')] },
      { cwd: '/work/r/n', schemaFile: '/tmp/s.json' }
    )
    expect(args.slice(0, 2)).toEqual(['exec', '--json'])
    const flag = (f: string) => args[args.indexOf(f) + 1]
    expect(flag('--sandbox')).toBe('workspace-write')
    expect(flag('-C')).toBe('/work/r/n')
    expect(flag('-m')).toBe('gpt-5-codex')
    expect(flag('-c')).toBe('web_search="live"')
    expect(flag('--output-schema')).toBe('/tmp/s.json')
    expect(args).toContain('--skip-git-repo-check')
    expect(args.at(-1)).toBe('-')
  })

  it('inlines instructions and skills into the prompt', () => {
    expect(codexPrompt({ prompt: 'Input', system: 'Skill: hooks', outputFormat: 'text' })).toBe(
      '<instructions>\nSkill: hooks\n</instructions>\n\nInput'
    )
    expect(codexPrompt({ prompt: 'Input', outputFormat: 'text' })).toBe('Input')
  })
})

describe('strict schemas', () => {
  it('makes every property required and optional ones nullable', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const strict = toStrictSchema(schema) as Record<string, any>
    expect(strict.additionalProperties).toBe(false)
    expect(strict.required).toEqual(['title', 'subtitle', 'items'])
    expect(strict.properties.subtitle.type).toEqual(['string', 'null'])
    expect(strict.properties.title.type).toBe('string')
    const item = strict.properties.items.items
    expect(item.required).toEqual(['url', 'note'])
    expect(item.additionalProperties).toBe(false)
    expect(item.properties.note.type).toEqual(['string', 'null'])
  })

  it('drops the nulls again from the answer', () => {
    expect(
      stripNullOptionals({ title: 'T', subtitle: null, items: [{ url: 'u', note: null }] }, schema)
    ).toEqual({ title: 'T', items: [{ url: 'u' }] })
  })
})

describe('CodexStreamParser', () => {
  it('maps commands, searches, file changes and MCP calls; answers with the last message', () => {
    const events = parse('codex-text.jsonl')
    expect(events).toContainEqual({
      type: 'thinking',
      delta: '**Planning** look at the folder first'
    })
    expect(events).toContainEqual({
      type: 'tool_call',
      callId: 'item_1',
      toolId: 'shell',
      input: { command: 'bash -lc ls' }
    })
    expect(events).toContainEqual({
      type: 'tool_result',
      callId: 'item_1',
      ok: true,
      summary: 'notes.md'
    })
    expect(events.filter((e) => e.type === 'tool_call' && e.callId === 'item_1')).toHaveLength(1)
    expect(events).toContainEqual({
      type: 'tool_call',
      callId: 'item_2',
      toolId: 'web_search',
      input: { query: 'reel hooks' }
    })
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'tool_call', callId: 'item_4', toolId: 'file_write' })
    )
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'tool_call', toolId: 'mcp:notion:search' })
    )
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'tool_result', callId: 'item_5', ok: true })
    )
    const text = events
      .filter((e) => e.type === 'text')
      .map((e) => (e as { delta: string }).delta)
      .join('')
    expect(text).toBe('Writing the script now.\n\nSaved the script to script.md.')
    expect(events.at(-1)).toEqual({
      type: 'done',
      text: 'Saved the script to script.md.',
      usage: { inputTokens: 24763, outputTokens: 122 }
    })
  })

  it('parses JSON answers and removes nulls from optional fields', () => {
    const end = parse('codex-json.jsonl', { outputFormat: 'json', jsonSchema: schema }).at(-1)
    expect(end).toMatchObject({
      type: 'done',
      json: { title: 'Hooks', items: [{ url: 'https://a' }] }
    })
  })

  it('surfaces a failed turn', () => {
    expect(parse('codex-failed.jsonl').at(-1)).toEqual({
      type: 'error',
      code: 'other',
      message: 'Codex: stream disconnected before completion'
    })
  })

  it('turns a login problem into plain words', () => {
    const p = new CodexStreamParser({ outputFormat: 'text' })
    p.push(JSON.stringify({ type: 'error', message: '401 Unauthorized' }))
    expect(
      (p.finish({ code: 1, aborted: false, stderr: '' })[0] as { message: string }).message
    ).toMatch(/codex login/)
  })
})

describe('CodexProvider', () => {
  it('writes the strict schema outside the work folder and cleans it up', async () => {
    let schemaPath = ''
    const spawner = fakeSpawner(() => ({
      lines: fixtureLines('codex-json.jsonl'),
      onSpawn: ({ args }) => {
        schemaPath = args[args.indexOf('--output-schema') + 1] ?? ''
        expect(existsSync(schemaPath)).toBe(true)
        expect(JSON.parse(readFileSync(schemaPath, 'utf8')).additionalProperties).toBe(false)
      }
    }))
    const p = new CodexProvider({
      getSettings: settings,
      spawner,
      findBinary: fakeFind('/bin/codex')
    })
    const events = await collect(
      p.run(
        { prompt: 'p', system: 's', outputFormat: 'json', jsonSchema: schema, cwd: '/work/r/n' },
        { signal: new AbortController().signal }
      )
    )
    expect(events.at(-1)?.type).toBe('done')
    expect(schemaPath.startsWith('/work')).toBe(false)
    expect(existsSync(schemaPath)).toBe(false)
    expect(spawner.calls[0]!.opts.stdin).toContain('<instructions>')
  })

  it('detects version and a missing login', async () => {
    let logged = true
    const spawner = fakeSpawner(({ args }) =>
      args[0] === '--version'
        ? { lines: ['codex-cli 0.180.0'] }
        : logged
          ? { lines: ['Logged in using ChatGPT'] }
          : { lines: ['Not logged in'], code: 1 }
    )
    const p = new CodexProvider({
      getSettings: settings,
      spawner,
      findBinary: fakeFind('/bin/codex')
    })
    expect(await p.detect()).toMatchObject({ available: true, detail: 'Codex 0.180.0' })
    logged = false
    expect(await p.detect()).toMatchObject({
      available: false,
      reason: expect.stringMatching(/codex login/)
    })
  })

  it('offers the default model', async () => {
    const p = new CodexProvider({
      getSettings: settings,
      spawner: fakeSpawner(() => ({})),
      findBinary: fakeFind(null)
    })
    expect(await p.models()).toEqual([expect.objectContaining({ id: '' })])
  })

  it('test() needs an answer from the CLI', async () => {
    const ok = new CodexProvider({
      getSettings: settings,
      spawner: fakeSpawner(() => ({ lines: fixtureLines('codex-text.jsonl') })),
      findBinary: fakeFind('/bin/codex')
    })
    expect(await ok.test()).toEqual({ ok: true, message: 'Codex is connected and answered.' })
    const bad = new CodexProvider({
      getSettings: settings,
      spawner: fakeSpawner(() => ({ lines: fixtureLines('codex-failed.jsonl'), code: 1 })),
      findBinary: fakeFind('/bin/codex')
    })
    expect((await bad.test()).ok).toBe(false)
  })
})

describe('CodexProvider with the tool bridge', () => {
  it('points Codex at the bridge with the token in an env var, and maps calls back', async () => {
    let closed = false
    const bridge = {
      async open(tools: { id: string }[]) {
        expect(tools.map((t) => t.id)).toEqual(['text_to_speech'])
        return {
          url: 'http://127.0.0.1:5555/mcp/abc',
          token: 'tok',
          names: new Map([['text_to_speech', 'text_to_speech']]),
          close: () => void (closed = true)
        }
      },
      dispose: async () => {}
    }
    const stream = [
      JSON.stringify({
        type: 'item.started',
        item: {
          id: 'i1',
          type: 'mcp_tool_call',
          server: 'flowboard',
          tool: 'text_to_speech',
          arguments: { text: 'hi' },
          status: 'in_progress'
        }
      }),
      JSON.stringify({
        type: 'item.completed',
        item: {
          id: 'i1',
          type: 'mcp_tool_call',
          server: 'flowboard',
          tool: 'text_to_speech',
          status: 'completed',
          result: { content: [{ type: 'text', text: 'voice.m4a' }] }
        }
      }),
      JSON.stringify({
        type: 'item.completed',
        item: { id: 'i2', type: 'agent_message', text: 'Done.' }
      })
    ]
    const spawner = fakeSpawner(() => ({ lines: stream }))
    const p = new CodexProvider({
      getSettings: settings,
      spawner,
      findBinary: fakeFind('/bin/codex'),
      bridge
    })
    const events = await collect(
      p.run(
        {
          prompt: 'x',
          outputFormat: 'text',
          cwd: '/w',
          tools: [tool('file_read'), tool('text_to_speech')]
        },
        {
          signal: new AbortController().signal,
          executeTool: async () => ({ ok: true, content: '' })
        }
      )
    )
    const call = spawner.calls[0]!
    const configs = call.args.filter((_, i) => call.args[i - 1] === '-c')
    expect(configs).toEqual([
      'mcp_servers.flowboard.url="http://127.0.0.1:5555/mcp/abc"',
      'mcp_servers.flowboard.bearer_token_env_var="FLOWBOARD_TOOLS_TOKEN"',
      'mcp_servers.flowboard.default_tools_approval_mode="approve"',
      'mcp_servers.flowboard.startup_timeout_sec=20',
      'mcp_servers.flowboard.tool_timeout_sec=1800'
    ])
    expect(call.opts.env?.FLOWBOARD_TOOLS_TOKEN).toBe('tok')
    expect(call.args).not.toContain('tok')
    expect(events).toContainEqual({
      type: 'tool_call',
      callId: 'i1',
      toolId: 'text_to_speech',
      input: { text: 'hi' }
    })
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'tool_result', callId: 'i1', ok: true, summary: 'voice.m4a' })
    )
    expect(closed).toBe(true)
  })
})

describe('Codex limits and skills', () => {
  it('turns a plan limit into a usage_limit error with when to retry', () => {
    const p = new CodexStreamParser({ outputFormat: 'text' })
    p.push(
      JSON.stringify({
        type: 'error',
        message: "You've hit your usage limit. Upgrade to Pro, or try again in 3 hours 10 minutes."
      })
    )
    const [e] = p.finish({ code: 1, aborted: false, stderr: '' })
    expect(e).toMatchObject({ type: 'error', code: 'usage_limit', retryAt: expect.any(String) })
    const minutes = (new Date((e as { retryAt: string }).retryAt).getTime() - Date.now()) / 60_000
    expect(Math.round(minutes)).toBe(190)
  })

  it('inlines skills into the prompt', () => {
    expect(
      codexPrompt({
        prompt: 'Input',
        outputFormat: 'text',
        skills: [{ id: 's', name: 'Hooks', description: '', instructions: 'Write hooks.' }]
      })
    ).toContain('## Hooks\n\nWrite hooks.')
  })
})
