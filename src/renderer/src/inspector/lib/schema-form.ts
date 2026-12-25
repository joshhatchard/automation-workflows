/** Turns a tool's JSON Schema into simple form fields for the params editor. */
export type ParamKind = 'string' | 'number' | 'boolean' | 'json'

export interface ParamField {
  name: string
  kind: ParamKind
  required: boolean
  description?: string
  enumValues?: string[]
}

interface JsonSchemaProp {
  type?: string | string[]
  description?: string
  enum?: unknown[]
  title?: string
}

export function paramFields(schema: Record<string, unknown> | undefined): ParamField[] {
  const props = (schema?.properties ?? {}) as Record<string, JsonSchemaProp>
  const required = new Set((schema?.required as string[] | undefined) ?? [])
  return Object.entries(props).map(([name, p]) => {
    const t = Array.isArray(p.type) ? p.type.find((x) => x !== 'null') : p.type
    const kind: ParamKind =
      t === 'string'
        ? 'string'
        : t === 'number' || t === 'integer'
          ? 'number'
          : t === 'boolean'
            ? 'boolean'
            : t === undefined && !p.enum
              ? 'string'
              : 'json'
    return {
      name,
      kind: p.enum ? 'string' : kind,
      required: required.has(name),
      description: p.description ?? p.title,
      enumValues: p.enum?.map(String)
    }
  })
}

/** What to show in the input for a stored value. */
export function formatParam(field: ParamField, value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value
  if (field.kind === 'json' || typeof value === 'object') return JSON.stringify(value, null, 2)
  return String(value)
}

/**
 * Turn what the user typed into the stored value. Templates stay strings (the
 * engine resolves them); numbers and JSON are parsed when they are plain values.
 * Returns undefined for an empty input so the param is dropped.
 */
export function parseParam(field: ParamField, raw: string): unknown {
  const s = raw.trim()
  if (s === '') return undefined
  if (s.includes('{{')) return raw
  if (field.kind === 'number') {
    const n = Number(s)
    return Number.isFinite(n) ? n : raw
  }
  if (field.kind === 'json') {
    try {
      return JSON.parse(s)
    } catch {
      return raw
    }
  }
  return raw
}

/** Keep params that still exist on a newly picked tool. */
export function carryParams(
  params: Record<string, unknown>,
  schema: Record<string, unknown> | undefined
): Record<string, unknown> {
  const names = new Set(paramFields(schema).map((f) => f.name))
  return Object.fromEntries(Object.entries(params).filter(([k]) => names.has(k)))
}
