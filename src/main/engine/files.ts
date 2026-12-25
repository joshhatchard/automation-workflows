import { readdir, stat } from 'node:fs/promises'
import { extname, join, relative } from 'node:path'
import type { AiOutputFormat, ArtifactKind } from '@shared/types'

const KIND_BY_EXT: Record<string, ArtifactKind> = {
  '.md': 'markdown',
  '.markdown': 'markdown',
  '.txt': 'text',
  '.json': 'json',
  '.png': 'image',
  '.jpg': 'image',
  '.jpeg': 'image',
  '.webp': 'image',
  '.gif': 'image',
  '.svg': 'image',
  '.mp4': 'video',
  '.mov': 'video',
  '.webm': 'video',
  '.mkv': 'video',
  '.mp3': 'audio',
  '.wav': 'audio',
  '.m4a': 'audio',
  '.aiff': 'audio',
  '.aac': 'audio',
  '.ogg': 'audio'
}

/** Artifact kind from a file name; falls back to the step's output format, then 'file'. */
export function artifactKindFor(name: string, format?: AiOutputFormat | 'text'): ArtifactKind {
  const k = KIND_BY_EXT[extname(name).toLowerCase()]
  if (k) return k
  if (format === 'json') return 'json'
  if (format === 'markdown') return 'markdown'
  if (format === 'text') return 'text'
  return 'file'
}

export type DirSnapshot = Map<string, string>

// _tools: files tools already saved as artifacts (see TOOL_FILES_DIR in src/main/tools).
const SKIP_DIRS = new Set(['node_modules', '.git', '.venv', '__pycache__', '_tools'])
const MAX_FILES = 200

/** Relative path -> "size:mtime" for every file under dir (missing dir = empty). */
export async function snapshotDir(dir: string): Promise<DirSnapshot> {
  const out: DirSnapshot = new Map()
  const walk = async (d: string): Promise<void> => {
    let entries
    try {
      entries = await readdir(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (out.size >= MAX_FILES) return
      if (e.name.startsWith('.')) continue
      const abs = join(d, e.name)
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) await walk(abs)
      } else if (e.isFile()) {
        const s = await stat(abs).catch(() => null)
        if (s) out.set(relative(dir, abs), `${s.size}:${s.mtimeMs}`)
      }
    }
  }
  await walk(dir)
  return out
}

/** Files that are new or changed since `before`, sorted by path. */
export function changedFiles(before: DirSnapshot, after: DirSnapshot): string[] {
  return [...after.entries()]
    .filter(([p, sig]) => before.get(p) !== sig)
    .map(([p]) => p)
    .sort()
}
