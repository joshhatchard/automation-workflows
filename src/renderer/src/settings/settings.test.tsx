// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Skill, ToolDefinition } from '@shared/types'

const api = {
  tools: {
    list: vi.fn(),
    saveCustom: vi.fn(),
    getCustom: vi.fn(),
    deleteCustom: vi.fn(),
    test: vi.fn(),
    rescan: vi.fn(),
    mcpServers: vi.fn(),
    saveMcpServer: vi.fn(),
    deleteMcpServer: vi.fn()
  },
  skills: { list: vi.fn(), save: vi.fn(), delete: vi.fn(), importClaudeSkills: vi.fn() },
  ai: {
    providers: vi.fn(),
    getSettings: vi.fn(),
    setSettings: vi.fn(),
    setAnthropicKey: vi.fn(),
    testProvider: vi.fn()
  },
  reelEngine: { hasKey: vi.fn(async () => false), setKey: vi.fn(async () => true) }
}
vi.mock('@/lib/api', () => ({ api }))
const { SettingsView } = await import('./SettingsView')
const { parsePastedMcpJson, splitCommandLine, joinCommandLine } = await import('./mcp-json')
const { schemaFields, inputFromForm } = await import('./ToolTestPanel')

const tool = (over: Partial<ToolDefinition>): ToolDefinition => ({
  id: 'web_search',
  name: 'Web search',
  description: 'Search the web',
  category: 'web',
  source: 'builtin',
  inputSchema: {},
  available: true,
  ...over
})

const skill = (over: Partial<Skill>): Skill => ({
  id: 'hook-writing',
  name: 'Hook writing',
  description: 'Write hooks',
  instructions: '# Hooks',
  source: 'builtin',
  updatedAt: '2026-12-25T00:00:00Z',
  ...over
})

beforeEach(() => {
  vi.clearAllMocks()
  api.tools.list.mockResolvedValue([
    tool({}),
    tool({
      id: 'video_frames',
      name: 'Extract frames',
      category: 'media',
      available: false,
      reason: 'Needs ffmpeg.'
    }),
    tool({ id: 'custom:echo', name: 'Echo', source: 'custom', category: 'custom' }),
    tool({
      id: 'mcp:echo:shout',
      name: 'Shout',
      source: 'mcp',
      category: 'mcp',
      mcpServerId: 'echo'
    })
  ])
  api.tools.mcpServers.mockResolvedValue([
    {
      config: {
        id: 'echo',
        name: 'Echo server',
        transport: 'stdio',
        command: 'node',
        args: ['s.js'],
        enabled: true
      },
      status: { id: 'echo', connected: true, toolCount: 1 }
    }
  ])
  api.skills.list.mockResolvedValue([
    skill({}),
    skill({ id: 'mine', name: 'Mine', source: 'user', instructions: 'Be kind.' })
  ])
  api.ai.providers.mockResolvedValue([
    { id: 'claude-code', label: 'Claude Code', available: true, detail: 'v2.1' },
    { id: 'codex', label: 'Codex', available: false, reason: 'Codex not found' }
  ])
  api.ai.getSettings.mockResolvedValue({ defaultProvider: 'claude-code', anthropicKeySet: false })
})
afterEach(cleanup)

describe('Tools page', () => {
  it('shows availability, reasons, your tools and MCP servers with their tools', async () => {
    render(<SettingsView page="tools" />)
    expect(await screen.findByText('Needs ffmpeg.')).toBeTruthy()
    expect(screen.getByText('Needs setup')).toBeTruthy()
    expect(screen.getByText('Echo')).toBeTruthy()
    expect(screen.getByText('Connected · 1 tool')).toBeTruthy()
    expect(screen.getByText('Shout')).toBeTruthy()
  })

  it('adds a command tool with its inputs', async () => {
    api.tools.saveCustom.mockResolvedValue(tool({ id: 'custom:transcribe' }))
    render(<SettingsView page="tools" />)
    fireEvent.click(await screen.findByText('Add tool'))
    fireEvent.change(screen.getByPlaceholderText('Transcribe audio'), {
      target: { value: 'Transcribe' }
    })
    fireEvent.change(screen.getByPlaceholderText(/whisper/), {
      target: { value: 'whisper "{{input.input}}" --model base' }
    })
    fireEvent.click(screen.getByText('Save tool'))
    await waitFor(() => expect(api.tools.saveCustom).toHaveBeenCalled())
    expect(api.tools.saveCustom.mock.calls[0]![0]).toMatchObject({
      kind: 'command',
      name: 'Transcribe',
      command: 'whisper',
      args: ['{{input.input}}', '--model', 'base'],
      inputSchema: {
        type: 'object',
        properties: { input: { type: 'string' } },
        required: ['input']
      }
    })
  })

  it('turns an MCP server off and removes a custom tool', async () => {
    render(<SettingsView page="tools" />)
    fireEvent.click(await screen.findByLabelText('Turn off Echo server'))
    await waitFor(() =>
      expect(api.tools.saveMcpServer).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'echo', enabled: false })
      )
    )
    fireEvent.click(screen.getByLabelText('Remove Echo'))
    await waitFor(() => expect(api.tools.deleteCustom).toHaveBeenCalledWith('custom:echo'))
  })
})

describe('Tools page: edit, test, headers', () => {
  it('opens a custom tool for editing and saves it under the same id', async () => {
    api.tools.getCustom.mockResolvedValue({
      kind: 'command',
      id: 'custom:echo',
      name: 'Echo',
      description: 'Says it back',
      command: 'python3',
      args: ['my script.py', '{{input.text}}'],
      inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }
    })
    api.tools.saveCustom.mockResolvedValue(tool({ id: 'custom:echo' }))
    render(<SettingsView page="tools" />)
    fireEvent.click(await screen.findByLabelText('Edit Echo'))
    const name = (await screen.findByDisplayValue('Echo')) as HTMLInputElement
    expect(screen.getByDisplayValue('python3 "my script.py" {{input.text}}')).toBeTruthy()
    fireEvent.change(name, { target: { value: 'Echo back' } })
    fireEvent.click(screen.getByText('Save changes'))
    await waitFor(() => expect(api.tools.saveCustom).toHaveBeenCalled())
    expect(api.tools.saveCustom.mock.calls[0]![0]).toMatchObject({
      id: 'custom:echo',
      name: 'Echo back',
      command: 'python3',
      args: ['my script.py', '{{input.text}}'],
      inputSchema: { required: ['text'] }
    })
  })

  it('tests a tool with a form built from its inputs and shows the output', async () => {
    api.tools.list.mockResolvedValue([
      tool({
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' }, limit: { type: 'number' } },
          required: ['query']
        }
      })
    ])
    api.tools.test.mockResolvedValue({
      result: { ok: true, text: '1. A result' },
      logs: ['Searching'],
      durationMs: 1200,
      workDir: '/data/tools/test-runs/test-1'
    })
    render(<SettingsView page="tools" />)
    fireEvent.click(await screen.findByLabelText('Test Web search'))
    const run = screen.getByText('Run test').closest('button')!
    expect(run.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('query'), { target: { value: 'reel hooks' } })
    fireEvent.change(screen.getByLabelText('limit'), { target: { value: '3' } })
    fireEvent.click(run)
    await waitFor(() =>
      expect(api.tools.test).toHaveBeenCalledWith('web_search', { query: 'reel hooks', limit: 3 })
    )
    expect(await screen.findByText('Worked')).toBeTruthy()
    expect(screen.getByText('1. A result')).toBeTruthy()
  })

  it('checks again for installed programs', async () => {
    api.tools.rescan.mockResolvedValue([tool({ id: 'video_frames', name: 'Extract frames' })])
    render(<SettingsView page="tools" />)
    fireEvent.click(await screen.findByText('Check again'))
    await waitFor(() => expect(api.tools.rescan).toHaveBeenCalled())
  })

  it('saves headers on an http MCP server', async () => {
    api.tools.saveMcpServer.mockResolvedValue({ id: 'notion', connected: true, toolCount: 2 })
    render(<SettingsView page="tools" />)
    fireEvent.click(await screen.findByText('Add server'))
    fireEvent.click(screen.getByText('Web address'))
    fireEvent.change(screen.getByPlaceholderText('elevenlabs'), { target: { value: 'notion' } })
    fireEvent.change(screen.getByPlaceholderText('https://mcp.example.com/mcp'), {
      target: { value: 'https://mcp.notion.com/mcp' }
    })
    fireEvent.change(screen.getByText('Headers').parentElement!.querySelector('textarea')!, {
      target: { value: 'Authorization: Bearer ${NOTION_TOKEN}' }
    })
    fireEvent.click(screen.getAllByText('Add server').at(-1)!)
    await waitFor(() =>
      expect(api.tools.saveMcpServer).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'notion',
          transport: 'http',
          headers: { Authorization: 'Bearer ${NOTION_TOKEN}' }
        })
      )
    )
  })
})

describe('Skills page', () => {
  it('edits and saves a skill', async () => {
    api.skills.save.mockImplementation(async (s: Skill) => s)
    render(<SettingsView page="skills" />)
    const editor = (await screen.findByDisplayValue('# Hooks')) as HTMLTextAreaElement
    fireEvent.change(editor, { target: { value: '# Better hooks' } })
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() =>
      expect(api.skills.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'hook-writing', instructions: '# Better hooks' })
      )
    )
  })

  it('imports from Claude Code and says what happened', async () => {
    api.skills.importClaudeSkills.mockResolvedValue([
      skill({ id: 'brand', name: 'brand', source: 'claude-code' })
    ])
    render(<SettingsView page="skills" />)
    fireEvent.click(await screen.findByText('Import from Claude Code'))
    expect(await screen.findByText('Imported 1 skill from Claude Code.')).toBeTruthy()
  })
})

describe('Settings page', () => {
  it('shows provider status and saves the API key', async () => {
    api.ai.setAnthropicKey.mockResolvedValue({
      defaultProvider: 'claude-code',
      anthropicKeySet: true
    })
    render(<SettingsView page="settings" />)
    expect(await screen.findByText('Codex not found')).toBeTruthy()
    expect(screen.getByText('Default')).toBeTruthy()
    fireEvent.change(screen.getByPlaceholderText('sk-ant-…'), { target: { value: 'sk-ant-123' } })
    fireEvent.click(screen.getByText('Save key'))
    await waitFor(() => expect(api.ai.setAnthropicKey).toHaveBeenCalledWith('sk-ant-123'))
    expect(await screen.findByText('API key saved.')).toBeTruthy()
  })

  it('saves the Reel Engine key and never shows it again', async () => {
    render(<SettingsView page="settings" />)
    fireEvent.change(screen.getByPlaceholderText('rek_…'), { target: { value: 'rek_abc' } })
    fireEvent.click(screen.getByText('Save Reel Engine key'))
    expect(await screen.findByText('A Reel Engine key is saved.')).toBeTruthy()
    expect(api.reelEngine.setKey).toHaveBeenCalledWith('rek_abc')
    expect(screen.queryByDisplayValue('rek_abc')).toBeNull()
  })

  it('changes the default provider', async () => {
    api.ai.setSettings.mockResolvedValue({ defaultProvider: 'codex', anthropicKeySet: false })
    render(<SettingsView page="settings" />)
    fireEvent.click(await screen.findByText('Use by default'))
    await waitFor(() =>
      expect(api.ai.setSettings).toHaveBeenCalledWith({ defaultProvider: 'codex' })
    )
  })
})

describe('helpers', () => {
  it('parses a pasted .mcp.json and command lines', () => {
    const { servers } = parsePastedMcpJson(
      JSON.stringify({
        mcpServers: {
          'my fs': { command: 'npx', args: ['-y', 'fs'], env: { A: 1 } },
          notion: { type: 'http', url: 'https://mcp.notion.com/mcp', headers: { x: 'y' } }
        }
      })
    )
    expect(servers).toEqual([
      {
        id: 'my-fs',
        name: 'my fs',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', 'fs'],
        env: { A: '1' },
        enabled: true
      },
      {
        id: 'notion',
        name: 'notion',
        transport: 'http',
        url: 'https://mcp.notion.com/mcp',
        headers: { x: 'y' },
        enabled: true
      }
    ])
    expect(() => parsePastedMcpJson('nope')).toThrow(/JSON/)
    expect(splitCommandLine(joinCommandLine(['a b', 'c"d', 'e']))).toEqual(['a b', 'c"d', 'e'])
    const fields = schemaFields({
      type: 'object',
      properties: {
        urls: { type: 'array' },
        n: { type: 'integer' },
        on: { type: 'boolean' },
        mode: { type: 'string', enum: ['a', 'b'] }
      },
      required: ['urls']
    })
    expect(inputFromForm(fields, { urls: 'x\n\ny', n: '2', on: 'true', mode: '' })).toEqual({
      urls: ['x', 'y'],
      n: 2,
      on: true
    })
    expect(splitCommandLine(`python3 "my script.py" --name 'a b' x`)).toEqual([
      'python3',
      'my script.py',
      '--name',
      'a b',
      'x'
    ])
  })
})
