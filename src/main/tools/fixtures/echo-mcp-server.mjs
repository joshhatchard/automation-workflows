// Tiny MCP server over stdio, used only by mcp.test.ts. No network.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'

const server = new McpServer({ name: 'echo', version: '1.0.0' })

server.registerTool(
  'shout',
  {
    title: 'Shout',
    description: 'Upper-cases the text',
    inputSchema: { text: z.string() }
  },
  async ({ text }) => ({
    content: [{ type: 'text', text: text.toUpperCase() }],
    structuredContent: { loud: text.toUpperCase() }
  })
)

server.registerTool('pixel', { description: 'Returns a 1x1 PNG', inputSchema: {} }, async () => ({
  content: [
    { type: 'text', text: 'here is a pixel' },
    {
      type: 'image',
      mimeType: 'image/png',
      data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    }
  ]
}))

server.registerTool('fail', { description: 'Always fails', inputSchema: {} }, async () => ({
  isError: true,
  content: [{ type: 'text', text: 'nope' }]
}))

await server.connect(new StdioServerTransport())
