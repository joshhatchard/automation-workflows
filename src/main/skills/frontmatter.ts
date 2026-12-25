/**
 * Minimal YAML front matter for SKILL.md files (Claude Code / Agent Skills
 * format). Handles what skills use: scalars, quoted strings, inline and
 * dashed lists, block scalars (| and >), and one level of nested maps.
 * Anything fancier is kept as raw text so it survives a round trip.
 */

export type FrontValue = string | number | boolean | string[] | Record<string, string>

export interface ParsedSkillFile {
  data: Record<string, FrontValue>
  body: string
}

function unquote(v: string): string {
  const s = v.trim()
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    try {
      return JSON.parse(s) as string
    } catch {
      return s.slice(1, -1)
    }
  }
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2)
    return s.slice(1, -1).replace(/''/g, "'")
  // Strip a trailing comment on unquoted values.
  return s.replace(/\s+#.*$/, '')
}

function scalar(v: string): FrontValue {
  const s = unquote(v)
  if (v.trim().startsWith('"') || v.trim().startsWith("'")) return s
  if (s === 'true') return true
  if (s === 'false') return false
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s)
  if (s.startsWith('[') && s.endsWith(']'))
    return s
      .slice(1, -1)
      .split(',')
      .map((x) => unquote(x))
      .filter(Boolean)
  return s
}

export function parseSkillFile(text: string): ParsedSkillFile {
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  const m = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(src)
  if (!m) return { data: {}, body: src.trim() }
  const lines = (m[1] ?? '').split('\n')
  const data: Record<string, FrontValue> = {}
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ''
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line)
    if (!kv) continue
    const key = kv[1]!
    const rest = kv[2] ?? ''
    const indented: string[] = []
    while (
      i + 1 < lines.length &&
      (/^\s+\S/.test(lines[i + 1] ?? '') || (lines[i + 1] ?? '') === '')
    ) {
      indented.push(lines[++i] ?? '')
    }
    while (indented.length && indented.at(-1)!.trim() === '') indented.pop()
    if (/^[|>][+-]?$/.test(rest.trim())) {
      const indent = Math.min(
        ...indented.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length)
      )
      const block = indented.map((l) => l.slice(Number.isFinite(indent) ? indent : 0))
      data[key] = rest.trim().startsWith('>')
        ? block
            .join('\n')
            .replace(/([^\n])\n(?=[^\n])/g, '$1 ')
            .trim()
        : block.join('\n').trim()
    } else if (rest.trim() === '' && indented.length) {
      if (indented.every((l) => !l.trim() || /^\s*-\s/.test(l))) {
        data[key] = indented.filter((l) => l.trim()).map((l) => unquote(l.replace(/^\s*-\s+/, '')))
      } else {
        const map: Record<string, string> = {}
        for (const l of indented) {
          const sub = /^\s+([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(l)
          if (sub) map[sub[1]!] = unquote(sub[2] ?? '')
        }
        data[key] = map
      }
    } else data[key] = scalar(rest)
  }
  return { data, body: src.slice(m[0].length).trim() }
}

function needsQuotes(s: string): boolean {
  return (
    s === '' ||
    /^[\s\-?:,[\]{}#&*!|>'"%@`]|: |\s#|\s$|\n/.test(s) ||
    /^(true|false|null|~|-?\d+(\.\d+)?)$/i.test(s)
  )
}

function emit(v: string): string {
  return needsQuotes(v) ? JSON.stringify(v) : v
}

export function stringifySkillFile(
  data: Record<string, FrontValue | undefined>,
  body: string
): string {
  const out: string[] = ['---']
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined || v === '') continue
    if (Array.isArray(v)) {
      if (!v.length) continue
      out.push(`${k}:`, ...v.map((x) => `  - ${emit(x)}`))
    } else if (typeof v === 'object') {
      out.push(`${k}:`, ...Object.entries(v).map(([sk, sv]) => `  ${sk}: ${emit(sv)}`))
    } else if (typeof v === 'string') out.push(`${k}: ${emit(v.replace(/\s*\n\s*/g, ' ').trim())}`)
    else out.push(`${k}: ${String(v)}`)
  }
  out.push('---', '', body.trim(), '')
  return out.join('\n')
}
