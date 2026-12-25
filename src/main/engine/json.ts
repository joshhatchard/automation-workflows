/**
 * JSON helpers for agent steps with outputFormat 'json': pull a JSON value out
 * of a model's answer and check it against the step's JSON Schema.
 *
 * The schema check is deliberately small (type, required, properties, items,
 * enum). It catches the mistakes models actually make without a dependency.
 */

/** Parse a model answer as JSON. Accepts bare JSON or JSON inside a ``` fence. */
export function parseJsonAnswer(text: string): { ok: true; value: unknown } | { ok: false } {
  const candidates: string[] = []
  const trimmed = text.trim()
  if (trimmed) candidates.push(trimmed)
  const fence = trimmed.match(/```(?:json|JSON)?\s*\n([\s\S]*?)\n?```/)
  if (fence?.[1]) candidates.push(fence[1].trim())
  // Last resort: the outermost {...} or [...] in the text.
  for (const [open, close] of [
    ['{', '}'],
    ['[', ']']
  ] as const) {
    const a = trimmed.indexOf(open)
    const b = trimmed.lastIndexOf(close)
    if (a !== -1 && b > a) candidates.push(trimmed.slice(a, b + 1))
  }
  for (const c of candidates) {
    try {
      return { ok: true, value: JSON.parse(c) }
    } catch {
      // try the next candidate
    }
  }
  return { ok: false }
}

type Schema = Record<string, unknown>

function typeOf(v: unknown): string {
  if (v === null) return 'null'
  if (Array.isArray(v)) return 'array'
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number'
  return typeof v
}

function matchesType(v: unknown, t: string): boolean {
  const actual = typeOf(v)
  if (t === 'number') return actual === 'number' || actual === 'integer'
  return actual === t
}

/** Returns plain-words problems; empty when the value fits the schema. */
export function checkJsonSchema(value: unknown, schema: Schema | undefined, path = ''): string[] {
  if (!schema || typeof schema !== 'object') return []
  const where = path || 'The answer'
  const problems: string[] = []
  const types = schema.type
  const typeList = Array.isArray(types) ? (types as string[]) : types ? [String(types)] : []
  if (typeList.length && !typeList.some((t) => matchesType(value, t))) {
    return [`${where} should be ${typeList.join(' or ')}, not ${typeOf(value)}.`]
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((e) => e === value)) {
    problems.push(
      `${where} should be one of ${schema.enum.map((e) => JSON.stringify(e)).join(', ')}.`
    )
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>
    const required = Array.isArray(schema.required) ? (schema.required as string[]) : []
    for (const k of required) {
      if (obj[k] === undefined) problems.push(`${path ? `${path}.` : ''}${k} is missing.`)
    }
    const props = (schema.properties ?? {}) as Record<string, Schema>
    for (const [k, sub] of Object.entries(props)) {
      if (obj[k] !== undefined)
        problems.push(...checkJsonSchema(obj[k], sub, path ? `${path}.${k}` : k))
    }
  }
  if (Array.isArray(value) && schema.items && typeof schema.items === 'object') {
    value.forEach((item, i) => {
      problems.push(...checkJsonSchema(item, schema.items as Schema, `${path || 'item'}.${i}`))
    })
  }
  return problems
}
