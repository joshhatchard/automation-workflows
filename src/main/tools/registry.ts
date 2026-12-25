import { BUILTIN_TOOL_IDS } from '@shared/builtin-ids'
import type {
  CustomToolSpec,
  McpServerConfig,
  McpServerStatus,
  ToolContext,
  ToolDefinition,
  ToolHandler,
  ToolId,
  ToolResult
} from '@shared/types'
import { NotImplementedError, type ToolRegistry } from '../services'
import { BUILTIN_TOOL_DEFS } from './builtin/definitions'

/**
 * TODO(tools workstream): real handlers for built-ins, custom command/http
 * tools, and MCP servers (@modelcontextprotocol/sdk client).
 */
export class DefaultToolRegistry implements ToolRegistry {
  private readonly handlers = new Map<ToolId, ToolHandler>()

  constructor(handlers: ToolHandler[] = []) {
    for (const id of BUILTIN_TOOL_IDS) {
      this.handlers.set(id, {
        definition: { ...BUILTIN_TOOL_DEFS[id], available: false, reason: 'Not built yet' },
        execute: async () => ({
          ok: false,
          text: '',
          error: `${BUILTIN_TOOL_DEFS[id].name} isn't built yet.`
        })
      })
    }
    for (const h of handlers) this.handlers.set(h.definition.id, h)
  }

  async list(): Promise<ToolDefinition[]> {
    return [...this.handlers.values()].map((h) => h.definition)
  }
  async get(id: ToolId): Promise<ToolHandler | undefined> {
    return this.handlers.get(id)
  }
  async execute(id: ToolId, input: unknown, ctx: ToolContext): Promise<ToolResult> {
    const h = this.handlers.get(id)
    if (!h) return { ok: false, text: '', error: `Unknown tool: ${id}` }
    return h.execute(input, ctx)
  }
  async saveCustom(_spec: CustomToolSpec): Promise<ToolDefinition> {
    throw new NotImplementedError('Custom tools')
  }
  async deleteCustom(_id: ToolId): Promise<void> {
    throw new NotImplementedError('Custom tools')
  }
  async mcpServers(): Promise<{ config: McpServerConfig; status: McpServerStatus }[]> {
    return []
  }
  async saveMcpServer(_config: McpServerConfig): Promise<McpServerStatus> {
    throw new NotImplementedError('MCP servers')
  }
  async deleteMcpServer(_id: string): Promise<void> {
    throw new NotImplementedError('MCP servers')
  }
  async dispose(): Promise<void> {}
}
