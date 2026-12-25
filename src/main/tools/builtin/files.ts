import { readFile, stat, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import type { ToolHandler, ToolResult } from '@shared/types'
import { kindForFile, readRoot, resolveInside, safeFileName } from '../files'
import { asObject, str } from '../input'
import { BUILTIN_TOOL_DEFS } from './definitions'
import { toolDir } from './deps'

const MAX_READ = 1024 * 1024
const MAX_WRITE = 10 * 1024 * 1024

export function fileReadTool(): ToolHandler {
  return {
    definition: {
      ...BUILTIN_TOOL_DEFS.file_read,
      description: 'Read a text file from this run’s folder (files earlier steps made).',
      available: true,
      outputDescription: 'The file’s text.'
    },
    async execute(input, ctx): Promise<ToolResult> {
      const p = str(asObject(input), 'path')
      if (!p) return { ok: false, text: '', error: 'Give the file’s path.' }
      const root = readRoot(ctx)
      const abs = await resolveInside(root, p)
      let info
      try {
        info = await stat(abs)
      } catch {
        return { ok: false, text: '', error: `There’s no file called ${p} in this run.` }
      }
      if (!info.isFile()) return { ok: false, text: '', error: `${p} is a folder, not a file.` }
      if (info.size > MAX_READ)
        return { ok: false, text: '', error: `${p} is too big to read as text (over 1 MB).` }
      const buf = await readFile(abs)
      if (buf.includes(0)) return { ok: false, text: '', error: `${p} isn’t a text file.` }
      return {
        ok: true,
        text: buf.toString('utf8'),
        json: { path: relative(root, abs), bytes: info.size }
      }
    }
  }
}

export function fileWriteTool(): ToolHandler {
  return {
    definition: {
      ...BUILTIN_TOOL_DEFS.file_write,
      available: true,
      outputDescription: 'Where the file was saved. It also shows up in the Library.'
    },
    async execute(input, ctx): Promise<ToolResult> {
      const o = asObject(input)
      const rawName = str(o, 'name')
      const content =
        typeof o.content === 'string'
          ? o.content
          : o.content === undefined
            ? undefined
            : JSON.stringify(o.content, null, 2)
      if (!rawName) return { ok: false, text: '', error: 'Give the file a name.' }
      if (content === undefined) return { ok: false, text: '', error: 'Give the text to save.' }
      if (Buffer.byteLength(content) > MAX_WRITE)
        return { ok: false, text: '', error: 'That’s too much text for one file (over 10 MB).' }
      const name = safeFileName(rawName)
      const dir = await toolDir(ctx, 'files')
      const abs = join(dir, name)
      await writeFile(abs, content, 'utf8')
      const { kind, mimeType } = kindForFile(name)
      const ref = await ctx.saveArtifact({
        name,
        kind: kind === 'file' ? 'text' : kind,
        mimeType: kind === 'file' ? 'text/plain' : mimeType,
        content
      })
      const rel = relative(readRoot(ctx), abs)
      return {
        ok: true,
        text: `Saved ${name} (${rel}).`,
        json: { path: rel, name },
        artifacts: [ref]
      }
    }
  }
}
