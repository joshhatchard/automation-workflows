import type { AiSkill, AiToolSpec } from '@shared/types'

/** Our built-in tool ids that a CLI agent can do with its own built-in tools. */
export const CLAUDE_CODE_TOOL_MAP: Record<string, string[]> = {
  web_search: ['WebSearch'],
  web_fetch: ['WebFetch'],
  file_read: ['Read', 'Glob', 'Grep'],
  file_write: ['Write', 'Edit']
}

/** Split requested tools into those the CLI covers natively and the rest. */
export function partitionTools(
  tools: AiToolSpec[] | undefined,
  map: Record<string, string[]>
): { native: string[]; unsupported: AiToolSpec[] } {
  const native = new Set<string>()
  const unsupported: AiToolSpec[] = []
  for (const t of tools ?? []) {
    const m = map[t.id]
    if (m) m.forEach((n) => native.add(n))
    else unsupported.push(t)
  }
  return { native: [...native], unsupported }
}

/** Parse a model's text answer as JSON: whole text, then a ```json fence, then the outermost {...}/[...]. */
export function parseJsonAnswer(text: string): { ok: true; value: unknown } | { ok: false } {
  const tryParse = (s: string): { ok: true; value: unknown } | null => {
    try {
      return { ok: true, value: JSON.parse(s) }
    } catch {
      return null
    }
  }
  const trimmed = text.trim()
  if (!trimmed) return { ok: false }
  const direct = tryParse(trimmed)
  if (direct) return direct
  const fence = /```(?:json)?\s*\n([\s\S]*?)```/i.exec(trimmed)
  if (fence) {
    const f = tryParse((fence[1] ?? '').trim())
    if (f) return f
  }
  for (const [open, close] of [
    ['{', '}'],
    ['[', ']']
  ] as const) {
    const start = trimmed.indexOf(open)
    const end = trimmed.lastIndexOf(close)
    if (start !== -1 && end > start) {
      const s = tryParse(trimmed.slice(start, end + 1))
      if (s) return s
    }
  }
  return { ok: false }
}

/** Short one-line summary of a tool result for the run log. */
export function summarize(content: unknown, max = 200): string {
  // MCP results look like { content: [{ type: 'text', text }] }.
  if (
    content &&
    typeof content === 'object' &&
    !Array.isArray(content) &&
    Array.isArray((content as { content?: unknown }).content)
  )
    return summarize((content as { content: unknown }).content, max)
  let s: string
  if (typeof content === 'string') s = content
  else if (Array.isArray(content))
    s = content
      .map((c) =>
        c && typeof c === 'object' && 'text' in c ? String((c as { text: unknown }).text) : ''
      )
      .join(' ')
  else s = content == null ? '' : JSON.stringify(content)
  s = s.replace(/\s+/g, ' ').trim()
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

/** Merge AI request pieces into one prompt for CLIs that take a single message. */
export function composePrompt(system: string | undefined, prompt: string): string {
  if (!system?.trim()) return prompt
  return `<instructions>\n${system.trim()}\n</instructions>\n\n${prompt}`
}

/**
 * Tool names that the Anthropic API and MCP clients accept (^[a-zA-Z0-9_-]+$,
 * short enough to fit behind a prefix like "mcp__flowboard__"). Our ids can
 * hold ':' (MCP tools). Returns name -> our tool id, without clashes.
 */
export function toolNames(ids: string[], maxLength = 60): Map<string, string> {
  const byName = new Map<string, string>()
  for (const id of ids) {
    const base = id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, maxLength - 3) || 'tool'
    let name = base
    for (let i = 2; byName.has(name); i++) name = `${base}_${i}`
    byName.set(name, id)
  }
  return byName
}

/** The skills block providers without native skills add to the system prompt (same shape the engine used). */
export function inlineSkills(
  system: string | undefined,
  skills: AiSkill[] | undefined
): string | undefined {
  if (!skills?.length) return system
  const block = `# Skills\n\n${skills.map((s) => `## ${s.name}\n\n${s.instructions.trim()}`).join('\n\n')}`
  return [system?.trim(), block].filter(Boolean).join('\n\n')
}

/** Folder/skill name Claude Code accepts: lowercase letters, digits and hyphens. */
export function skillSlug(name: string, taken: Set<string>): string {
  const base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50) || 'skill'
  let slug = base
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`
  taken.add(slug)
  return slug
}
