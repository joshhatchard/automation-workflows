import type { McpServerConfig } from '@shared/types'

/** Read a pasted Claude Code `.mcp.json` (or a bare map of servers) into server settings. */
export function parsePastedMcpJson(text: string): { servers: McpServerConfig[] } {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('That isn’t valid JSON.')
  }
  const root = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const map = (
    root.mcpServers && typeof root.mcpServers === 'object' ? root.mcpServers : root
  ) as Record<string, unknown>
  const servers: McpServerConfig[] = []
  for (const [name, v] of Object.entries(map)) {
    if (!v || typeof v !== 'object') continue
    const e = v as Record<string, unknown>
    const id = name.replace(/[^\w.-]+/g, '-')
    if (typeof e.command === 'string') {
      servers.push({
        id,
        name,
        transport: 'stdio',
        command: e.command,
        args: Array.isArray(e.args) ? e.args.map(String) : [],
        env:
          e.env && typeof e.env === 'object'
            ? Object.fromEntries(Object.entries(e.env).map(([k, x]) => [k, String(x)]))
            : undefined,
        enabled: e.disabled !== true
      })
    } else if (typeof e.url === 'string') {
      const headers =
        e.headers && typeof e.headers === 'object'
          ? Object.fromEntries(Object.entries(e.headers).map(([k, x]) => [k, String(x)]))
          : undefined
      servers.push({
        id,
        name,
        transport: 'http',
        url: e.url,
        headers,
        enabled: e.disabled !== true
      })
    }
  }
  if (!servers.length) throw new Error('No servers found. Paste a .mcp.json with "mcpServers".')
  return { servers }
}

/** "KEY=value" lines ⇄ env map. */
export function parseEnvLines(text: string): Record<string, string> | undefined {
  const out: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line)
    if (m) out[m[1]!] = m[2]!.trim()
  }
  return Object.keys(out).length ? out : undefined
}

/** Split a command line typed by the user into program and args (handles quotes). */
export function splitCommandLine(line: string): string[] {
  const out: string[] = []
  const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g
  for (const m of line.matchAll(re))
    out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : (m[2] ?? m[3] ?? ''))
  return out
}

/** "Name: value" lines ⇄ header map. */
export function parseHeaderLines(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const i = line.indexOf(':')
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim()
  }
  return out
}

export function headerLines(h: Record<string, string> | undefined): string {
  return Object.entries(h ?? {})
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n')
}

export function envLines(env: Record<string, string> | undefined): string {
  return Object.entries(env ?? {})
    .map(([k, v]) => `${k}=${v}`)
    .join('\n')
}

/** Program and args back into one line the user can edit (quotes where needed). */
export function joinCommandLine(parts: string[]): string {
  return parts
    .map((p) => (p === '' || /[\s"']/.test(p) ? `"${p.replace(/(["\\])/g, '\\$1')}"` : p))
    .join(' ')
}
