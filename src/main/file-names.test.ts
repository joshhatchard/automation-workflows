import { readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * macOS (Josh's Mac) ignores letter case in file names, and import resolution
 * tries .ts before .tsx. So `thumbnail.ts` next to `Thumbnail.tsx` works on
 * Linux CI but breaks the app on a Mac. Fail on any two files in one folder
 * whose names differ only by case or extension.
 */
const ROOT = join(import.meta.dirname, '..')

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

describe('file names', () => {
  it('has no two files in a folder that differ only by case or extension', () => {
    const seen = new Map<string, string>()
    const clashes: string[] = []
    for (const file of walk(ROOT)) {
      const rel = relative(ROOT, file)
      const key = rel.replace(/\.[^./]*$/, '').toLowerCase()
      const other = seen.get(key)
      if (other) clashes.push(`${other} <-> ${rel}`)
      else seen.set(key, rel)
    }
    expect(clashes).toEqual([])
  })
})
