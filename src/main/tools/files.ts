import { realpath } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import type { ArtifactKind, ToolContext } from '@shared/types'

/**
 * The folder tools may read from. Engines give each step its own folder
 * (<work>/<runId>/<nodeKey>); when that's the layout, reading may reach the
 * whole run so a step can open files an earlier step made. Writes always go
 * to ctx.workDir.
 */
export function readRoot(ctx: Pick<ToolContext, 'workDir' | 'runId'>): string {
  const parent = dirname(ctx.workDir)
  return basename(parent) === ctx.runId ? parent : ctx.workDir
}

function inside(root: string, target: string): boolean {
  const rel = relative(root, target)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel) && !rel.startsWith(`..${sep}`))
}

/**
 * Resolve a user/agent-supplied path inside root, refusing anything that
 * escapes it (../, absolute paths elsewhere, or symlinks pointing out).
 */
export async function resolveInside(root: string, p: string): Promise<string> {
  const absRoot = resolve(root)
  const target = resolve(absRoot, p)
  if (!inside(absRoot, target)) throw new Error(`That path is outside this run's folder: ${p}`)
  let realRoot = absRoot
  try {
    realRoot = await realpath(absRoot)
  } catch {
    /* root may not exist yet */
  }
  try {
    const real = await realpath(target)
    if (!inside(realRoot, real)) throw new Error(`That path is outside this run's folder: ${p}`)
    return real
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return target
    throw e
  }
}

/** Make a safe single file name (no folders, no odd characters). */
export function safeFileName(name: string, fallback = 'file.txt'): string {
  const base = basename(name.replace(/\\/g, '/'))
    .replace(/[^\w.\- ()]+/g, '_')
    .replace(/^\.+/, '')
  return base.slice(0, 120) || fallback
}

const KINDS: Record<string, [ArtifactKind, string]> = {
  '.md': ['markdown', 'text/markdown'],
  '.markdown': ['markdown', 'text/markdown'],
  '.txt': ['text', 'text/plain'],
  '.csv': ['text', 'text/csv'],
  '.json': ['json', 'application/json'],
  '.html': ['text', 'text/html'],
  '.jpg': ['image', 'image/jpeg'],
  '.jpeg': ['image', 'image/jpeg'],
  '.png': ['image', 'image/png'],
  '.webp': ['image', 'image/webp'],
  '.gif': ['image', 'image/gif'],
  '.mp4': ['video', 'video/mp4'],
  '.mov': ['video', 'video/quicktime'],
  '.webm': ['video', 'video/webm'],
  '.mkv': ['video', 'video/x-matroska'],
  '.mp3': ['audio', 'audio/mpeg'],
  '.m4a': ['audio', 'audio/mp4'],
  '.wav': ['audio', 'audio/wav'],
  '.aiff': ['audio', 'audio/aiff'],
  '.aif': ['audio', 'audio/aiff']
}

export function kindForFile(name: string): { kind: ArtifactKind; mimeType: string } {
  const hit = KINDS[extname(name).toLowerCase()]
  return hit
    ? { kind: hit[0], mimeType: hit[1] }
    : { kind: 'file', mimeType: 'application/octet-stream' }
}
