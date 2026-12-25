/** Small helpers for reading tool input, which comes from AI or user forms. */

export function asObject(input: unknown): Record<string, unknown> {
  if (input && typeof input === 'object' && !Array.isArray(input))
    return input as Record<string, unknown>
  if (typeof input === 'string') {
    try {
      const parsed: unknown = JSON.parse(input)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
        return parsed as Record<string, unknown>
    } catch {
      /* not JSON */
    }
  }
  return {}
}

export function str(o: Record<string, unknown>, key: string): string | undefined {
  const v = o[key]
  if (typeof v === 'string') return v.trim() === '' ? undefined : v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  return undefined
}

export function num(o: Record<string, unknown>, key: string): number | undefined {
  const v = o[key]
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? n : undefined
}

/** A list of strings from an array, or from text with one item per line / comma. */
export function strList(o: Record<string, unknown>, key: string): string[] {
  const v = o[key]
  if (Array.isArray(v))
    return v.map((x) => (typeof x === 'string' ? x.trim() : String(x))).filter(Boolean)
  if (typeof v === 'string')
    return v
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean)
  return []
}

/** Check required fields from a JSON Schema; returns the first missing one. */
export function missingRequired(
  schema: Record<string, unknown>,
  o: Record<string, unknown>
): string | undefined {
  const req = Array.isArray(schema.required) ? (schema.required as string[]) : []
  return req.find((k) => {
    const v = o[k]
    return (
      v === undefined ||
      v === null ||
      (typeof v === 'string' && v.trim() === '') ||
      (Array.isArray(v) && v.length === 0)
    )
  })
}

const URL_RE = /https?:\/\/[^\s<>"'`]+/gi
const URL_FIELDS = ['url', 'link', 'href', 'webpage_url', 'permalink', 'videoUrl', 'video_url']

function trimUrl(u: string): string {
  let s = u.replace(/[.,;:!?]+$/, '')
  // Drop closing brackets that weren't opened inside the link, e.g. "(see https://x.com)".
  for (const [open, close] of [
    ['(', ')'],
    ['[', ']'],
    ['{', '}']
  ] as const) {
    while (s.endsWith(close) && s.split(open).length < s.split(close).length) s = s.slice(0, -1)
  }
  return s
}

/** Every http(s) link in a piece of text, in order. */
export function extractUrls(text: string): string[] {
  return [...text.matchAll(URL_RE)].map((m) => trimUrl(m[0]))
}

/**
 * Links and file paths from whatever a step passed in: an array, JSON text of
 * one, objects with a url/link field, picked human options like
 * "Title — https://…", or text with one item per line. Strings with no link
 * are kept as file paths when `keepPaths` is set. Duplicates are dropped.
 */
export function linksFrom(value: unknown, keepPaths = false): string[] {
  const out: string[] = []
  const visit = (v: unknown, depth: number): void => {
    if (v === null || v === undefined || depth > 6) return
    if (Array.isArray(v)) return v.forEach((x) => visit(x, depth + 1))
    if (typeof v === 'object') {
      const o = v as Record<string, unknown>
      const field = URL_FIELDS.find((k) => typeof o[k] === 'string' && o[k])
      if (field) return visit(o[field], depth + 1)
      return Object.values(o).forEach((x) => visit(x, depth + 1))
    }
    if (typeof v !== 'string') return
    const s = v.trim()
    if (!s) return
    if (/^[[{"]/.test(s)) {
      try {
        const parsed: unknown = JSON.parse(s)
        if (typeof parsed !== 'string' || parsed !== s) return visit(parsed, depth + 1)
      } catch {
        /* not JSON */
      }
    }
    const urls = extractUrls(s)
    if (urls.length) return void out.push(...urls)
    if (keepPaths)
      for (const line of s.split(/\r?\n/)) {
        const p = line.trim().replace(/^[-•*]\s+/, '')
        if (p) out.push(p)
      }
  }
  visit(value, 0)
  return [...new Set(out)]
}
