export type DiffKind = 'same' | 'added' | 'removed'

export interface DiffLine {
  kind: DiffKind
  text: string
}

/** Above this many line pairs the LCS table gets too big; fall back to "all removed, all added". */
const MAX_CELLS = 2_000_000

function splitLines(s: string): string[] {
  if (!s) return []
  const lines = s.replace(/\r\n/g, '\n').split('\n')
  if (lines.at(-1) === '') lines.pop()
  return lines
}

/**
 * Line diff of two texts (longest common subsequence), oldest text first.
 * Shared leading and trailing lines are trimmed before the table is built,
 * so long, mostly-equal outputs stay cheap.
 */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = splitLines(before)
  const b = splitLines(after)
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }
  const head = a.slice(0, start).map((text) => ({ kind: 'same' as const, text }))
  const tail = a.slice(endA).map((text) => ({ kind: 'same' as const, text }))
  const midA = a.slice(start, endA)
  const midB = b.slice(start, endB)

  let middle: DiffLine[]
  if (midA.length * midB.length > MAX_CELLS) {
    middle = [
      ...midA.map((text) => ({ kind: 'removed' as const, text })),
      ...midB.map((text) => ({ kind: 'added' as const, text }))
    ]
  } else {
    const n = midA.length
    const m = midB.length
    // lcs[i][j] = LCS length of midA[i..] and midB[j..], flattened
    const lcs = new Uint32Array((n + 1) * (m + 1))
    const at = (i: number, j: number): number => i * (m + 1) + j
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        lcs[at(i, j)] =
          midA[i] === midB[j]
            ? lcs[at(i + 1, j + 1)]! + 1
            : Math.max(lcs[at(i + 1, j)]!, lcs[at(i, j + 1)]!)
    middle = []
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        middle.push({ kind: 'same', text: midA[i]! })
        i++
        j++
      } else if (lcs[at(i + 1, j)]! >= lcs[at(i, j + 1)]!) {
        middle.push({ kind: 'removed', text: midA[i++]! })
      } else {
        middle.push({ kind: 'added', text: midB[j++]! })
      }
    }
    while (i < n) middle.push({ kind: 'removed', text: midA[i++]! })
    while (j < m) middle.push({ kind: 'added', text: midB[j++]! })
  }
  return [...head, ...middle, ...tail]
}

export function diffCounts(lines: DiffLine[]): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const l of lines) {
    if (l.kind === 'added') added++
    else if (l.kind === 'removed') removed++
  }
  return { added, removed }
}

export type DiffChunk =
  { kind: 'lines'; lines: DiffLine[] } | { kind: 'gap'; count: number; lines: DiffLine[] }

/**
 * Groups a diff for display: changed lines with `context` unchanged lines
 * around them, and long unchanged stretches folded into a gap.
 */
export function chunkDiff(lines: DiffLine[], context = 2): DiffChunk[] {
  const keep = new Array<boolean>(lines.length).fill(false)
  lines.forEach((l, i) => {
    if (l.kind === 'same') return
    for (let k = Math.max(0, i - context); k <= Math.min(lines.length - 1, i + context); k++)
      keep[k] = true
  })
  const chunks: DiffChunk[] = []
  let i = 0
  while (i < lines.length) {
    const kept = keep[i]
    let j = i
    while (j < lines.length && keep[j] === kept) j++
    const part = lines.slice(i, j)
    // fold only stretches long enough to be worth it
    if (!kept && part.length > 3) chunks.push({ kind: 'gap', count: part.length, lines: part })
    else {
      const last = chunks.at(-1)
      if (last?.kind === 'lines') last.lines.push(...part)
      else chunks.push({ kind: 'lines', lines: part })
    }
    i = j
  }
  return chunks
}
