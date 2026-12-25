import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AiEvent, AiRequest, AiSettings } from '@shared/types'
import { fakeFind, fakeSpawner, fixtureLines } from '../fixtures/fake-spawner'
import {
  buildClaudeArgs,
  ClaudeCodeProvider,
  ClaudeStreamParser,
  parseAuthStatus
} from './claude-code'

const settings = async (): Promise<AiSettings> => ({
  defaultProvider: 'claude-code',
  anthropicKeySet: false
})

function parse(file: string, req: Partial<AiRequest> = {}): AiEvent[] {
  const p = new ClaudeStreamParser({ outputFormat: 'text', ...req })
  const out = fixtureLines(file).flatMap((l) => p.push(l))
  return [...out, ...p.finish({ code: 0, aborted: false, stderr: '' })]
}

async function collect(it: AsyncIterable<AiEvent>): Promise<AiEvent[]> {
  const out: AiEvent[] = []
  for await (const e of it) out.push(e)
  return out
}

const tool = (id: string) => ({ id, name: id, description: '', inputSchema: {} })

describe('buildClaudeArgs', () => {
  it('builds a locked-down print-mode command', () => {
    const args = buildClaudeArgs({
      prompt: 'hi',
      outputFormat: 'json',
      system: 'Be brief.',
      model: 'sonnet',
      maxTurns: 4,
      jsonSchema: { type: 'object', properties: { a: { type: 'string' } } },
      tools: [tool('web_search'), tool('web_fetch'), tool('video_frames')]
    })
    expect(args.slice(0, 5)).toEqual([
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages'
    ])
    const flag = (f: string) => args[args.indexOf(f) + 1]
    expect(flag('--permission-mode')).toBe('dontAsk')
    expect(flag('--tools')).toBe('WebSearch,WebFetch')
    expect(flag('--allowedTools')).toBe('WebSearch,WebFetch')
    expect(flag('--model')).toBe('sonnet')
    expect(flag('--max-turns')).toBe('4')
    expect(flag('--append-system-prompt')).toBe('Be brief.')
    expect(JSON.parse(flag('--json-schema') ?? '')).toEqual({
      type: 'object',
      properties: { a: { type: 'string' } }
    })
    expect(args).toContain('--no-session-persistence')
    expect(args).toContain('--strict-mcp-config')
    // The prompt goes on stdin, never on the command line.
    expect(args).not.toContain('hi')
  })

  it('turns off every built-in tool when the step has none', () => {
    const args = buildClaudeArgs({ prompt: 'x', outputFormat: 'text' })
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(args).not.toContain('--allowedTools')
    expect(args).not.toContain('--append-system-prompt')
  })
})

describe('ClaudeStreamParser', () => {
  it('streams text and thinking once, maps tools, skips subagents, reports cost', () => {
    const events = parse('claude-code-text.jsonl')
    const text = events.filter((e) => e.type === 'text').map((e) => (e as { delta: string }).delta)
    expect(text.join('')).toBe('Let me search.Hook: Stop scrolling if you study design.')
    expect(events).toContainEqual({ type: 'thinking', delta: 'Need fresh hooks.' })
    expect(events).toContainEqual({
      type: 'tool_call',
      callId: 'toolu_1',
      toolId: 'web_search',
      input: { query: 'viral reel hooks 2026' }
    })
    const result = events.find((e) => e.type === 'tool_result')
    expect(result).toMatchObject({ callId: 'toolu_1', ok: true })
    expect(JSON.stringify(events)).not.toContain('subagent chatter')
    const done = events.at(-1)
    expect(done).toEqual({
      type: 'done',
      text: 'Hook: Stop scrolling if you study design.',
      usage: { inputTokens: 1500, outputTokens: 85, costUsd: 0.0123 }
    })
  })

  it('returns structured_output as json', () => {
    const events = parse('claude-code-json.jsonl', {
      outputFormat: 'json',
      jsonSchema: { type: 'object' }
    })
    expect(events.some((e) => e.type === 'tool_call')).toBe(false)
    expect(events.at(-1)).toMatchObject({ type: 'done', json: { hooks: ['A', 'B'] } })
  })

  it('explains the turn limit', () => {
    const end = parse('claude-code-max-turns.jsonl').at(-1)
    expect(end?.type).toBe('error')
    expect((end as { message: string }).message).toMatch(/turn limit/)
  })

  it('tells the user to sign in to Claude Code (recorded from a real CLI)', () => {
    const events = parse('claude-code-not-signed-in.jsonl')
    expect(events.some((e) => e.type === 'text')).toBe(false)
    const end = events.at(-1)
    expect(end?.type).toBe('error')
    expect((end as { message: string }).message).toMatch(/not signed in/)
  })

  it('reports a crash with the stderr tail', () => {
    const p = new ClaudeStreamParser({ outputFormat: 'text' })
    const [e] = p.finish({ code: 1, aborted: false, stderr: 'boom\nerror: unknown option' })
    expect(e).toEqual({
      type: 'error',
      code: 'other',
      message: 'Claude Code stopped without an answer (exit code 1): boom error: unknown option'
    })
  })

  it('ignores lines that are not JSON', () => {
    const p = new ClaudeStreamParser({ outputFormat: 'text' })
    expect(p.push('Waiting for background work to finish')).toEqual([])
    expect(p.push('{broken')).toEqual([])
  })
})

describe('parseAuthStatus', () => {
  it('reads only loggedIn and authMethod', () => {
    expect(parseAuthStatus('{"loggedIn":true,"authMethod":"claude.ai"}')).toBe(true)
    expect(parseAuthStatus('{"loggedIn":false,"authMethod":"none"}')).toBe(false)
    expect(parseAuthStatus('{"loggedIn":false,"authMethod":"third_party"}')).toBe(true)
    expect(parseAuthStatus('error: unknown command')).toBeNull()
  })
})

describe('ClaudeCodeProvider', () => {
  it('spawns the CLI in the work folder with the prompt on stdin', async () => {
    const spawner = fakeSpawner(() => ({ lines: fixtureLines('claude-code-text.jsonl') }))
    const p = new ClaudeCodeProvider({
      getSettings: settings,
      spawner,
      findBinary: fakeFind('/bin/claude')
    })
    const events = await collect(
      p.run(
        { prompt: 'Find hooks', outputFormat: 'text', cwd: '/work/r1/hooks' },
        { signal: new AbortController().signal }
      )
    )
    expect(events.at(-1)?.type).toBe('done')
    const call = spawner.calls[0]!
    expect(call.command).toBe('/bin/claude')
    expect(call.opts.cwd).toBe('/work/r1/hooks')
    expect(call.opts.stdin).toBe('Find hooks')
    expect(call.opts.env?.ANTHROPIC_API_KEY).toBe(process.env.ANTHROPIC_API_KEY)
  })

  it('reports Cancelled when aborted', async () => {
    const ctrl = new AbortController()
    ctrl.abort()
    const spawner = fakeSpawner(() => ({ lines: fixtureLines('claude-code-text.jsonl') }))
    const p = new ClaudeCodeProvider({
      getSettings: settings,
      spawner,
      findBinary: fakeFind('/bin/claude')
    })
    const events = await collect(
      p.run({ prompt: 'x', outputFormat: 'text', cwd: '/w' }, { signal: ctrl.signal })
    )
    expect(events).toEqual([{ type: 'error', message: 'Cancelled', code: 'cancelled' }])
  })

  it('says when Claude Code is missing', async () => {
    const p = new ClaudeCodeProvider({
      getSettings: settings,
      spawner: fakeSpawner(() => ({})),
      findBinary: fakeFind(null)
    })
    expect((await p.detect()).available).toBe(false)
    const events = await collect(
      p.run({ prompt: 'x', outputFormat: 'text' }, { signal: new AbortController().signal })
    )
    expect(events[0]).toMatchObject({ type: 'error' })
    expect((await p.test()).ok).toBe(false)
  })

  it('detects the version and sign-in state', async () => {
    let loggedIn = true
    const spawner = fakeSpawner(({ args }) =>
      args[0] === '--version'
        ? { lines: ['2.1.358 (Claude Code)'] }
        : {
            lines: [JSON.stringify({ loggedIn, authMethod: loggedIn ? 'claude.ai' : 'none' })],
            code: loggedIn ? 0 : 1
          }
    )
    const p = new ClaudeCodeProvider({
      getSettings: settings,
      spawner,
      findBinary: fakeFind('/bin/claude')
    })
    expect(await p.detect()).toEqual({
      id: 'claude-code',
      label: 'Claude Code',
      available: true,
      detail: 'Claude Code 2.1.358'
    })
    loggedIn = false
    const st = await p.detect()
    expect(st.available).toBe(false)
    expect(st.reason).toMatch(/not signed in/)
  })

  it('offers the model aliases with Default first', async () => {
    const p = new ClaudeCodeProvider({
      getSettings: settings,
      spawner: fakeSpawner(() => ({})),
      findBinary: fakeFind(null)
    })
    const ids = (await p.models()).map((m) => m.id)
    expect(ids[0]).toBe('')
    expect(ids).toEqual(expect.arrayContaining(['opus', 'sonnet']))
  })

  it('test() makes one tiny call and reads the result', async () => {
    const spawner = fakeSpawner(() => ({
      lines: [JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'OK' })]
    }))
    const p = new ClaudeCodeProvider({
      getSettings: settings,
      spawner,
      findBinary: fakeFind('/bin/claude')
    })
    expect(await p.test()).toEqual({ ok: true, message: 'Claude Code is connected and answered.' })
    const args = spawner.calls[0]!.args
    expect(args).toContain('--max-turns')
    expect(args[args.indexOf('--output-format') + 1]).toBe('json')
  })
})

describe('ClaudeCodeProvider with the tool bridge', () => {
  it('serves app tools over MCP and maps their calls back', async () => {
    const opened: { tools: string[]; closed: boolean }[] = []
    const bridge = {
      async open(tools: { id: string }[]) {
        const rec = { tools: tools.map((t) => t.id), closed: false }
        opened.push(rec)
        return {
          url: 'http://127.0.0.1:5555/mcp/abc',
          token: 'tok',
          names: new Map([['video_frames', 'video_frames']]),
          close: () => void (rec.closed = true)
        }
      },
      dispose: async () => {}
    }
    let config: unknown = null
    const stream = [
      JSON.stringify({
        type: 'assistant',
        message: {
          id: 'm1',
          content: [
            {
              type: 'tool_use',
              id: 'tu',
              name: 'mcp__flowboard__video_frames',
              input: { url: 'x' }
            }
          ]
        },
        parent_tool_use_id: null
      }),
      JSON.stringify({
        type: 'user',
        message: {
          content: [{ type: 'tool_result', tool_use_id: 'tu', content: '12 frames saved' }]
        },
        parent_tool_use_id: null
      }),
      JSON.stringify({
        type: 'result',
        subtype: 'success',
        is_error: false,
        result: 'ok',
        usage: {}
      })
    ]
    const spawner = fakeSpawner(() => ({
      lines: stream,
      onSpawn: ({ args }) => {
        const path = args[args.indexOf('--mcp-config') + 1] ?? ''
        expect(path.startsWith('/work')).toBe(false)
        config = JSON.parse(readFileSync(path, 'utf8'))
        expect(statSync(path).mode & 0o077).toBe(0)
      }
    }))
    const p = new ClaudeCodeProvider({
      getSettings: settings,
      spawner,
      findBinary: fakeFind('/bin/claude'),
      bridge
    })
    const events = await collect(
      p.run(
        {
          prompt: 'x',
          outputFormat: 'text',
          cwd: '/work/r',
          tools: [tool('web_search'), tool('video_frames')]
        },
        {
          signal: new AbortController().signal,
          executeTool: async () => ({ ok: true, content: '' })
        }
      )
    )
    expect(opened).toEqual([{ tools: ['video_frames'], closed: true }])
    expect(config).toEqual({
      mcpServers: {
        flowboard: {
          type: 'http',
          url: 'http://127.0.0.1:5555/mcp/abc',
          headers: { Authorization: 'Bearer tok' },
          timeout: 1_800_000
        }
      }
    })
    const args = spawner.calls[0]!.args
    expect(args[args.indexOf('--allowedTools') + 1]).toBe('WebSearch,mcp__flowboard')
    expect(args).not.toContain('tok')
    expect(events).toContainEqual({
      type: 'tool_call',
      callId: 'tu',
      toolId: 'video_frames',
      input: { url: 'x' }
    })
    expect(events).toContainEqual({
      type: 'tool_result',
      callId: 'tu',
      ok: true,
      summary: '12 frames saved'
    })
  })

  it('skips the bridge when every tool is built in', async () => {
    let opened = false
    const bridge = {
      async open() {
        opened = true
        throw new Error('should not open')
      },
      dispose: async () => {}
    }
    const spawner = fakeSpawner(() => ({ lines: fixtureLines('claude-code-json.jsonl') }))
    const p = new ClaudeCodeProvider({
      getSettings: settings,
      spawner,
      findBinary: fakeFind('/bin/claude'),
      bridge
    })
    await collect(
      p.run(
        { prompt: 'x', outputFormat: 'text', cwd: '/w', tools: [tool('web_fetch')] },
        {
          signal: new AbortController().signal,
          executeTool: async () => ({ ok: true, content: '' })
        }
      )
    )
    expect(opened).toBe(false)
    expect(spawner.calls[0]!.args).not.toContain('--mcp-config')
  })
})

describe('Claude Code limits and skills', () => {
  it('turns a session limit into a usage_limit error with the reset time', () => {
    const end = parse('claude-code-session-limit.jsonl').at(-1)
    expect(end).toMatchObject({ type: 'error', code: 'usage_limit', retryAt: expect.any(String) })
    expect((end as { message: string }).message).toMatch(/session limit/)
  })

  it('uses the reset time from an api_retry event when there is one', () => {
    const p = new ClaudeStreamParser({ outputFormat: 'text' })
    p.push(
      JSON.stringify({
        type: 'system',
        subtype: 'api_retry',
        attempt: 1,
        error: 'rate_limit',
        usage_limit: { resets_at: 1767225600 }
      })
    )
    p.push(
      JSON.stringify({
        type: 'result',
        subtype: 'success',
        is_error: true,
        result: 'Usage limit reached · wrapping up'
      })
    )
    expect(p.finish({ code: 1, aborted: false, stderr: '' })[0]).toMatchObject({
      code: 'usage_limit',
      retryAt: new Date(1767225600 * 1000).toISOString()
    })
  })

  it('calls a 429 a rate limit', () => {
    const p = new ClaudeStreamParser({ outputFormat: 'text' })
    p.push(
      JSON.stringify({
        type: 'result',
        subtype: 'success',
        is_error: true,
        result: 'API Error',
        api_error_status: 429
      })
    )
    expect(p.finish({ code: 1, aborted: false, stderr: '' })[0]).toMatchObject({
      code: 'rate_limit'
    })
  })

  it('gives skills as folders through --add-dir, outside the work folder', async () => {
    let skillFile = ''
    const spawner = fakeSpawner(() => ({
      lines: fixtureLines('claude-code-json.jsonl'),
      onSpawn: ({ args }) => {
        const root = args[args.indexOf('--add-dir') + 1] ?? ''
        expect(root.startsWith('/work')).toBe(false)
        skillFile = readFileSync(
          join(root, '.claude', 'skills', 'hook-writing', 'SKILL.md'),
          'utf8'
        )
      }
    }))
    const p = new ClaudeCodeProvider({
      getSettings: settings,
      spawner,
      findBinary: fakeFind('/bin/claude')
    })
    await collect(
      p.run(
        {
          prompt: 'x',
          outputFormat: 'text',
          cwd: '/work/r',
          system: 'Be brief.',
          skills: [
            { id: 'sk', name: 'Hook writing', description: 'Hooks', instructions: 'Write 3 hooks.' }
          ]
        },
        { signal: new AbortController().signal }
      )
    )
    expect(skillFile).toContain('Write 3 hooks.')
    const args = spawner.calls[0]!.args
    expect(args[args.indexOf('--tools') + 1]).toBe('Skill')
    expect(args[args.indexOf('--allowedTools') + 1]).toBe('Skill')
    const system = args[args.indexOf('--append-system-prompt') + 1] ?? ''
    expect(system.startsWith('Be brief.')).toBe(true)
    expect(system).toMatch(/hook-writing/)
    expect(system).not.toMatch(/Write 3 hooks/)
  })
})
