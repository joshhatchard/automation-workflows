// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Skill, ToolDefinition } from '@shared/types'

const api = {
  tools: {
    list: vi.fn(),
    saveCustom: vi.fn(),
    deleteCustom: vi.fn(),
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
  }
}
vi.mock('@/lib/api', () => ({ api }))
const { SettingsView } = await import('./SettingsView')
const { parsePastedMcpJson, splitCommandLine } = await import('./mcp-json')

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
    const { servers, skippedHeaders } = parsePastedMcpJson(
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
        enabled: true
      }
    ])
    expect(skippedHeaders).toEqual(['notion'])
    expect(() => parsePastedMcpJson('nope')).toThrow(/JSON/)
    expect(splitCommandLine(`python3 "my script.py" --name 'a b' x`)).toEqual([
      'python3',
      'my script.py',
      '--name',
      'a b',
      'x'
    ])
  })
})
