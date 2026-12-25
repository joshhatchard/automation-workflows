import { mkdir, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fileReadTool, fileWriteTool } from './builtin/files'
import { readRoot, resolveInside, safeFileName } from './files'
import { makeCtx } from './test-utils'

describe('file tools', () => {
  it('writes a file in the run folder, saves it to the library, and reads it back', async () => {
    const { ctx, saved } = await makeCtx()
    const w = await fileWriteTool().execute({ name: 'script.md', content: '# Hook\nHi' }, ctx)
    expect(w.ok).toBe(true)
    expect(saved[0]).toMatchObject({ name: 'script.md', kind: 'markdown' })
    const path = (w.json as { path: string }).path
    expect(path).toBe(join('step', '_tools', 'files', 'script.md'))
    const r = await fileReadTool().execute({ path }, ctx)
    expect(r.text).toBe('# Hook\nHi')
  })

  it('reads files from an earlier step in the same run', async () => {
    const { ctx, root } = await makeCtx()
    await mkdir(join(root, 'run1', 'research'), { recursive: true })
    await writeFile(join(root, 'run1', 'research', 'notes.txt'), 'found it')
    expect(readRoot(ctx)).toBe(join(root, 'run1'))
    const r = await fileReadTool().execute({ path: 'research/notes.txt' }, ctx)
    expect(r.text).toBe('found it')
  })

  it('refuses paths outside the run, including through symlinks', async () => {
    const { ctx, root } = await makeCtx()
    await writeFile(join(root, 'secret.txt'), 'nope')
    await expect(fileReadTool().execute({ path: '../secret.txt' }, ctx)).rejects.toThrow(/outside/)
    await expect(fileReadTool().execute({ path: join(root, 'secret.txt') }, ctx)).rejects.toThrow(
      /outside/
    )
    await mkdir(ctx.workDir, { recursive: true })
    await symlink(join(root, 'secret.txt'), join(ctx.workDir, 'link.txt'))
    await expect(resolveInside(readRoot(ctx), 'step/link.txt')).rejects.toThrow(/outside/)
  })

  it('makes file names safe', () => {
    expect(safeFileName('../../etc/passwd')).toBe('passwd')
    expect(safeFileName('my hooks?.md')).toBe('my hooks_.md')
    expect(safeFileName('...')).toBe('file.txt')
  })
})
