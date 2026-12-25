/** Turn a label into a template key: "Find viral reels" -> "find_viral_reels". */
export function slugifyKey(label: string): string {
  const s = label
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
  if (!s) return 'step'
  return /^[0-9]/.test(s) ? `step_${s}` : s
}

/** Make `base` unique against `taken` by adding _2, _3 ... */
export function uniqueKey(base: string, taken: Iterable<string>): string {
  const set = new Set(taken)
  if (!set.has(base)) return base
  let i = 2
  while (set.has(`${base}_${i}`)) i++
  return `${base}_${i}`
}

export const KEY_PATTERN = /^[a-z][a-z0-9_]*$/
