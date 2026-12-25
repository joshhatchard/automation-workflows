import { resolveRef, type TemplateContext } from '@shared/template'

/**
 * Conditions on connections (WorkflowEdge.condition): the next step only runs
 * along a connection whose condition is true.
 *
 *   {{output.json.approved}}                       truthy check
 *   {{output.json.score}} >= 7                     numbers compare as numbers
 *   {{steps.pick.json.format}} == "skit"           text compares as text
 *   {{output.text}} contains "error"               text (any case) or list contains
 *   not {{output.json.done}} or {{trigger.force}}  and / or / not, ( ) to group
 *
 * `{{output...}}` is the step the connection comes from; every other template
 * reference works as in prompts. Falsy: empty, 0, false, "false", "no", null,
 * empty list or object. Anything else is true.
 */

export type ConditionResult = { ok: true; value: boolean } | { ok: false; error: string }

type Token =
  | { t: 'ref'; ref: string }
  | { t: 'lit'; value: unknown }
  | { t: 'op'; op: string }
  | { t: 'word'; word: string }

const OPS = ['==', '!=', '>=', '<=', '&&', '||', '>', '<', '!', '(', ')', '=']
const KEYWORDS = new Set(['and', 'or', 'not', 'contains'])

function tokenize(src: string): Token[] {
  const out: Token[] = []
  let i = 0
  while (i < src.length) {
    const c = src[i]!
    if (/\s/.test(c)) {
      i++
      continue
    }
    if (src.startsWith('{{', i)) {
      const end = src.indexOf('}}', i)
      if (end === -1) throw new Error('A {{ has no closing }}.')
      const ref = src.slice(i + 2, end).trim()
      if (!/^[a-zA-Z0-9_.-]+$/.test(ref)) throw new Error(`"{{${ref}}}" isn't a valid reference.`)
      out.push({ t: 'ref', ref })
      i = end + 2
      continue
    }
    if (c === '"' || c === "'") {
      let j = i + 1
      let s = ''
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\' && j + 1 < src.length) j++
        s += src[j]
        j++
      }
      if (j >= src.length) throw new Error('A quote is never closed.')
      out.push({ t: 'lit', value: s })
      i = j + 1
      continue
    }
    const op = OPS.find((o) => src.startsWith(o, i))
    if (op) {
      out.push({ t: 'op', op: op === '=' ? '==' : op })
      i += op.length
      continue
    }
    const m = src.slice(i).match(/^[^\s(){}"'!=<>&|]+/)
    if (!m) throw new Error(`Unexpected "${c}".`)
    const w = m[0]
    const lower = w.toLowerCase()
    if (KEYWORDS.has(lower)) out.push({ t: 'word', word: lower })
    else if (lower === 'true' || lower === 'false') out.push({ t: 'lit', value: lower === 'true' })
    else if (lower === 'null' || lower === 'empty') out.push({ t: 'lit', value: null })
    else if (/^-?\d+(\.\d+)?$/.test(w)) out.push({ t: 'lit', value: Number(w) })
    else out.push({ t: 'lit', value: w })
    i += w.length
  }
  return out
}

type Node =
  | { k: 'or' | 'and'; a: Node; b: Node }
  | { k: 'not'; a: Node }
  | { k: 'cmp'; op: string; a: Token; b: Token }
  | { k: 'val'; a: Token }

function parse(tokens: Token[]): Node {
  let p = 0
  const peek = (): Token | undefined => tokens[p]
  const isOp = (op: string): boolean => {
    const t = peek()
    return !!t && t.t === 'op' && t.op === op
  }
  const isWord = (w: string): boolean => {
    const t = peek()
    return !!t && t.t === 'word' && t.word === w
  }
  const operand = (): Token => {
    const t = tokens[p++]
    if (!t || (t.t !== 'ref' && t.t !== 'lit')) throw new Error('Something to compare is missing.')
    return t
  }
  const primary = (): Node => {
    if (isOp('!') || isWord('not')) {
      p++
      return { k: 'not', a: primary() }
    }
    if (isOp('(')) {
      p++
      const inner = or()
      if (!isOp(')')) throw new Error('A ( is never closed.')
      p++
      return inner
    }
    const a = operand()
    const t = peek()
    if (t?.t === 'op' && ['==', '!=', '>=', '<=', '>', '<'].includes(t.op)) {
      p++
      return { k: 'cmp', op: t.op, a, b: operand() }
    }
    if (isWord('contains')) {
      p++
      return { k: 'cmp', op: 'contains', a, b: operand() }
    }
    if (
      isWord('not') &&
      tokens[p + 1]?.t === 'word' &&
      (tokens[p + 1] as { word: string }).word === 'contains'
    ) {
      p += 2
      return { k: 'not', a: { k: 'cmp', op: 'contains', a, b: operand() } }
    }
    return { k: 'val', a }
  }
  const and = (): Node => {
    let left = primary()
    while (isOp('&&') || isWord('and')) {
      p++
      left = { k: 'and', a: left, b: primary() }
    }
    return left
  }
  const or = (): Node => {
    let left = and()
    while (isOp('||') || isWord('or')) {
      p++
      left = { k: 'or', a: left, b: and() }
    }
    return left
  }
  const tree = or()
  if (p < tokens.length) throw new Error('There is something extra at the end.')
  return tree
}

export function isTruthy(v: unknown): boolean {
  if (v === undefined || v === null || v === false || v === 0) return false
  if (typeof v === 'number') return !Number.isNaN(v)
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase()
    return !(s === '' || s === 'false' || s === 'no' || s === '0' || s === 'null')
  }
  if (Array.isArray(v)) return v.length > 0
  if (typeof v === 'object') return Object.keys(v as object).length > 0
  return true
}

function asNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.trim())
    return Number.isFinite(n) ? n : null
  }
  return null
}

function asText(v: unknown): string {
  if (v === undefined || v === null) return ''
  if (typeof v === 'string') return v.trim()
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  return JSON.stringify(v)
}

function compare(op: string, a: unknown, b: unknown): boolean {
  if (op === 'contains') {
    if (Array.isArray(a)) return a.some((x) => asText(x).toLowerCase() === asText(b).toLowerCase())
    return asText(a).toLowerCase().includes(asText(b).toLowerCase())
  }
  if (b === null && (op === '==' || op === '!=')) return (op === '==') === !isTruthy(a)
  const na = asNumber(a)
  const nb = asNumber(b)
  if (na !== null && nb !== null) {
    switch (op) {
      case '==':
        return na === nb
      case '!=':
        return na !== nb
      case '>':
        return na > nb
      case '>=':
        return na >= nb
      case '<':
        return na < nb
      case '<=':
        return na <= nb
    }
  }
  if (typeof a === 'boolean' || typeof b === 'boolean') {
    const eq = isTruthy(a) === isTruthy(b)
    if (op === '==') return eq
    if (op === '!=') return !eq
  }
  const sa = asText(a)
  const sb = asText(b)
  switch (op) {
    case '==':
      return sa === sb
    case '!=':
      return sa !== sb
    case '>':
      return sa > sb
    case '>=':
      return sa >= sb
    case '<':
      return sa < sb
    case '<=':
      return sa <= sb
  }
  return false
}

/** Check a condition's syntax without running it (for the editor). */
export function checkCondition(expr: string): string | null {
  if (!expr.trim()) return null
  try {
    parse(tokenize(expr))
    return null
  } catch (e) {
    return (e as Error).message
  }
}

/**
 * Evaluate a condition. `sourceKey` is the key of the step the connection
 * comes from; `{{output...}}` refers to it. An empty condition is true.
 */
export function evaluateCondition(
  expr: string | undefined,
  ctx: TemplateContext,
  sourceKey?: string
): ConditionResult {
  if (!expr?.trim()) return { ok: true, value: true }
  let tree: Node
  try {
    tree = parse(tokenize(expr))
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
  const value = (t: Token): unknown => {
    if (t.t === 'lit') return t.value
    if (t.t !== 'ref') return undefined
    let ref = t.ref
    if (ref === 'output' || ref.startsWith('output.')) {
      if (!sourceKey) return undefined
      ref = `steps.${sourceKey}${ref.slice('output'.length)}`
    }
    return resolveRef(ref, ctx).value
  }
  const run = (n: Node): boolean => {
    switch (n.k) {
      case 'or':
        return run(n.a) || run(n.b)
      case 'and':
        return run(n.a) && run(n.b)
      case 'not':
        return !run(n.a)
      case 'val':
        return isTruthy(value(n.a))
      case 'cmp':
        return compare(n.op, value(n.a), value(n.b))
    }
  }
  return { ok: true, value: run(tree) }
}
