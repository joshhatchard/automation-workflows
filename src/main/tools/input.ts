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
