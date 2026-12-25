import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Artifact } from '@shared/types'
import { FsArtifactStore, guessKind, safeFileName } from './artifact-store'
import { settleWrites } from './json-file'
import { tempDir } from './test-helpers'

let dir: string
let cleanup: () => Promise<void>
beforeEach(async () => ({ dir, cleanup } = await tempDir()))
afterEach(async () => {
  await settleWrites()
  await cleanup()
})

const owner = (over: Partial<{ workflowId: string; runId: string; nodeId: string }> = {}) => ({
  workflowId: 'wf1',
  runId: 'run1',
  nodeId: 'node1',
  ...over
})

describe('FsArtifactStore', () => {
  it('saves text under workflow/run/step with a preview and a per-workflow index', async () => {
    const s = new FsArtifactStore(dir)
    const a = await s.save(owner(), { name: 'script.md', kind: 'markdown', content: '# Hook' })
    expect(a.relPath).toBe(join('wf1', 'run1', 'node1', 'script.md'))
    expect(a.preview).toBe('# Hook')
    expect(a.mimeType).toBe('text/markdown')
    expect(await s.readText(a.id)).toBe('# Hook')
    const idx = JSON.parse(await readFile(join(dir, 'wf1', 'artifacts.json'), 'utf8')) as Artifact[]
    expect(idx.map((x) => x.id)).toEqual([a.id])
  })

  it('gives clashing names a number and keeps parallel saves apart', async () => {
    const s = new FsArtifactStore(dir)
    const saved = await Promise.all(
      Array.from({ length: 5 }, () =>
        s.save(owner(), { name: 'hooks.txt', kind: 'text', content: 'x' })
      )
    )
    const names = saved.map((a) => a.relPath!.split(/[\\/]/).pop()).sort()
    expect(names).toEqual(['hooks-2.txt', 'hooks-3.txt', 'hooks-4.txt', 'hooks-5.txt', 'hooks.txt'])
    expect(await s.list({ runId: 'run1' })).toHaveLength(5)
  })

  it('copies or moves source files, and stores links without a file', async () => {
    const s = new FsArtifactStore(dir)
    const src = join(dir, 'src.png')
    await writeFile(src, Buffer.from([1, 2, 3]))
    const img = await s.save(owner(), {
      name: 'frame.png',
      kind: 'image',
      sourcePath: src,
      move: true
    })
    expect(img.sizeBytes).toBe(3)
    expect(img.mimeType).toBe('image/png')
    expect(await readdir(dir)).not.toContain('src.png')

    const link = await s.save(owner(), { name: 'Reel', kind: 'link', url: 'https://example.com/r' })
    expect(link.relPath).toBeUndefined()
    expect(s.absPath(link)).toBeNull()
    expect(await s.readText(link.id)).toBe('https://example.com/r')
  })

  it('refuses files over the size limit', async () => {
    const s = new FsArtifactStore(dir, { maxBytes: 4 })
    await expect(
      s.save(owner(), { name: 'big.txt', kind: 'text', content: '12345' })
    ).rejects.toThrow(/too big/)
  })

  it('filters across workflows, newest first', async () => {
    const s = new FsArtifactStore(dir)
    const a = await s.save(owner(), { name: 'a.md', kind: 'markdown', content: 'a' })
    await new Promise((r) => setTimeout(r, 5))
    const b = await s.save(owner({ workflowId: 'wf2', runId: 'run2' }), {
      name: 'b.mp4',
      kind: 'video',
      content: new Uint8Array([0])
    })
    expect((await s.list({})).map((x) => x.id)).toEqual([b.id, a.id])
    expect((await s.list({ workflowId: 'wf2' })).map((x) => x.id)).toEqual([b.id])
    expect((await s.list({ kind: 'markdown' })).map((x) => x.id)).toEqual([a.id])
    expect(await s.get(b.id)).toMatchObject({ workflowId: 'wf2' })
  })

  it('pins survive a reload', async () => {
    const s = new FsArtifactStore(dir)
    const a = await s.save(owner(), { name: 'a.md', kind: 'markdown', content: 'a' })
    await s.pin(a.id, true)
    expect((await new FsArtifactStore(dir).get(a.id))?.pinned).toBe(true)
    await s.pin(a.id, false)
    expect((await new FsArtifactStore(dir).get(a.id))?.pinned).toBeUndefined()
  })

  it('deletes one file, or a run keeping pinned files', async () => {
    const s = new FsArtifactStore(dir)
    const a = await s.save(owner(), { name: 'a.md', kind: 'markdown', content: 'a' })
    const b = await s.save(owner(), { name: 'b.md', kind: 'markdown', content: 'b' })
    const c = await s.save(owner(), { name: 'c.md', kind: 'markdown', content: 'c' })
    await s.delete(a.id)
    expect(await s.get(a.id)).toBeNull()
    await s.pin(c.id, true)
    expect(await s.deleteRunFiles('run1', { keepPinned: true })).toBe(1)
    expect(await s.get(b.id)).toBeNull()
    expect(await s.readText(c.id)).toBe('c')
    await s.deleteForRun('run1')
    expect(await s.list({})).toEqual([])
    expect(await readdir(join(dir, 'wf1'))).not.toContain('run1')
  })

  it('rebuilds a corrupted index from the files on disk', async () => {
    const s = new FsArtifactStore(dir)
    await s.save(owner(), { name: 'script.md', kind: 'markdown', content: '# Hi' })
    await s.save(owner({ nodeId: 'node2' }), { name: 'voice.m4a', kind: 'audio', content: 'x' })
    await writeFile(join(dir, 'wf1', 'artifacts.json'), '[{"broken"')

    const fresh = new FsArtifactStore(dir)
    const list = await fresh.list({ workflowId: 'wf1' })
    expect(list.map((a) => [a.name, a.kind, a.runId, a.nodeId]).sort()).toEqual([
      ['script.md', 'markdown', 'run1', 'node1'],
      ['voice.m4a', 'audio', 'run1', 'node2']
    ])
  })

  it('migrates the old single index.json', async () => {
    await mkdir(join(dir, 'wf1', 'run1'), { recursive: true })
    await writeFile(join(dir, 'wf1', 'run1', 'old.txt'), 'old')
    const legacy: Artifact = {
      id: 'legacy-1',
      workflowId: 'wf1',
      runId: 'run1',
      nodeId: 'n1',
      name: 'old.txt',
      kind: 'text',
      mimeType: 'text/plain',
      relPath: join('wf1', 'run1', 'old.txt'),
      createdAt: '2026-01-01T00:00:00.000Z'
    }
    await writeFile(join(dir, 'index.json'), JSON.stringify([legacy]))
    const s = new FsArtifactStore(dir)
    const list = await s.list({})
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ id: 'legacy-1', nodeId: 'n1' })
    expect(await s.readText('legacy-1')).toBe('old')
    const names = await readdir(dir)
    expect(names).toContain('index.json.migrated')
    expect(names).not.toContain('index.json')
  })

  it('keeps every path inside the root', async () => {
    const s = new FsArtifactStore(dir)
    const a = await s.save(owner({ workflowId: '../x', runId: '..', nodeId: '/etc' }), {
      name: '../../passwd',
      kind: 'text',
      content: 'x'
    })
    expect(s.absPath(a)!.startsWith(dir)).toBe(true)
    expect(s.absPath({ ...a, relPath: '../outside.txt' })).toBeNull()
  })

  it('guesses kinds and cleans names', () => {
    expect(guessKind('a.MP4')).toBe('video')
    expect(guessKind('a.wav')).toBe('audio')
    expect(guessKind('a.jpeg')).toBe('image')
    expect(guessKind('a.srt')).toBe('text')
    expect(guessKind('a.zip')).toBe('file')
    expect(safeFileName('../.hidden')).toBe('hidden')
    expect(safeFileName('a:b?.md')).toBe('a_b_.md')
  })
})
