import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readJson, safeSegment, settleWrites, writeJson } from './json-file'
import { tempDir } from './test-helpers'

let dir: string
let cleanup: () => Promise<void>
beforeEach(async () => ({ dir, cleanup } = await tempDir()))
afterEach(() => cleanup())

describe('json-file', () => {
  it('returns null for a missing file', async () => {
    expect(await readJson(join(dir, 'nope.json'))).toBeNull()
  })

  it('keeps the last of many parallel writes and leaves no temp files', async () => {
    const p = join(dir, 'a', 'b.json')
    await Promise.all(Array.from({ length: 25 }, (_, i) => writeJson(p, { i })))
    expect(await readJson(p)).toEqual({ i: 24 })
    expect((await readdir(join(dir, 'a'))).filter((n) => n.endsWith('.tmp'))).toEqual([])
  })

  it('snapshots the value at call time', async () => {
    const p = join(dir, 'snap.json')
    const v = { n: 1 }
    const w = writeJson(p, v)
    v.n = 2
    await w
    expect(await readJson(p)).toEqual({ n: 1 })
  })

  it('moves a corrupted file aside and reads it as missing', async () => {
    const p = join(dir, 'bad.json')
    await writeFile(p, '{"half": ')
    const onCorrupt = vi.fn()
    expect(await readJson(p, { onCorrupt })).toBeNull()
    expect(onCorrupt).toHaveBeenCalledOnce()
    const names = await readdir(dir)
    expect(names.some((n) => n.startsWith('bad.json.corrupt-'))).toBe(true)
    expect(names).not.toContain('bad.json')
    const moved = names.find((n) => n.startsWith('bad.json.corrupt-'))!
    expect(await readFile(join(dir, moved), 'utf8')).toBe('{"half": ')
  })

  it('treats an empty file as corrupted', async () => {
    const p = join(dir, 'empty.json')
    await writeFile(p, '')
    expect(await readJson(p, { onCorrupt: () => {} })).toBeNull()
  })

  it('settleWrites waits for queued writes', async () => {
    const p = join(dir, 's.json')
    void writeJson(p, { ok: true })
    await settleWrites()
    expect(await readJson(p)).toEqual({ ok: true })
  })

  it('safeSegment strips anything that could escape a folder', () => {
    expect(safeSegment('../../etc')).toBe('______etc')
    expect(safeSegment('a/b')).toBe('a_b')
    expect(safeSegment('')).toBe('_')
    expect(safeSegment('3f2a-UUID_ok')).toBe('3f2a-UUID_ok')
  })
})
