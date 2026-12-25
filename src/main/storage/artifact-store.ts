import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join, normalize, sep } from 'node:path'
import { newId, nowIso } from '@shared/ids'
import type { Artifact, ArtifactKind, ArtifactQuery, NewArtifact } from '@shared/types'
import type { ArtifactOwner, ArtifactStore } from '../services'
import { readJson, writeJson } from './json-file'

const MIME: Record<string, string> = {
  '.md': 'text/markdown',
  '.txt': 'text/plain',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aiff': 'audio/aiff'
}

export function guessMime(name: string, kind: ArtifactKind): string {
  return (
    MIME[extname(name).toLowerCase()] ??
    (kind === 'json'
      ? 'application/json'
      : kind === 'markdown'
        ? 'text/markdown'
        : 'application/octet-stream')
  )
}

const TEXT_KINDS: ArtifactKind[] = ['text', 'markdown', 'json']

export function safeFileName(name: string): string {
  const cleaned = basename(name)
    .replace(/[^A-Za-z0-9._ -]/g, '_')
    .trim()
  return cleaned || 'file'
}

/**
 * Files under <root>/<workflowId>/<runId>/, index in <root>/index.json.
 * TODO(storage workstream): per-workflow index files, size limits, cleanup of unpinned old runs.
 */
export class FsArtifactStore implements ArtifactStore {
  private index: Artifact[] | null = null
  constructor(private readonly root: string) {}

  private async load(): Promise<Artifact[]> {
    if (!this.index) this.index = (await readJson<Artifact[]>(join(this.root, 'index.json'))) ?? []
    return this.index
  }
  private async flush(): Promise<void> {
    await writeJson(join(this.root, 'index.json'), this.index ?? [])
  }

  async save(owner: ArtifactOwner, input: NewArtifact): Promise<Artifact> {
    const index = await this.load()
    const base: Artifact = {
      id: newId(),
      ...owner,
      name: input.name,
      kind: input.kind,
      mimeType:
        'mimeType' in input && input.mimeType ? input.mimeType : guessMime(input.name, input.kind),
      createdAt: nowIso()
    }
    if ('url' in input) {
      base.url = input.url
      base.preview = input.url
    } else {
      const dir = join(owner.workflowId, owner.runId)
      await mkdir(join(this.root, dir), { recursive: true })
      let fname = safeFileName(input.name)
      const taken = new Set(index.filter((a) => a.runId === owner.runId).map((a) => a.relPath))
      for (let i = 2; taken.has(join(dir, fname)); i++)
        fname = `${basename(input.name, extname(input.name))}-${i}${extname(input.name)}`
      base.relPath = join(dir, fname)
      const abs = join(this.root, base.relPath)
      if ('content' in input) {
        await writeFile(abs, input.content)
        if (TEXT_KINDS.includes(input.kind) && typeof input.content === 'string')
          base.preview = input.content.slice(0, 500)
      } else if (input.move) {
        await rename(input.sourcePath, abs).catch(async () => {
          await copyFile(input.sourcePath, abs)
          await rm(input.sourcePath, { force: true })
        })
      } else {
        await copyFile(input.sourcePath, abs)
      }
      base.sizeBytes = (await stat(abs)).size
    }
    index.push(base)
    await this.flush()
    return base
  }

  async list(q: ArtifactQuery): Promise<Artifact[]> {
    return (await this.load())
      .filter(
        (a) =>
          (!q.workflowId || a.workflowId === q.workflowId) &&
          (!q.runId || a.runId === q.runId) &&
          (!q.nodeId || a.nodeId === q.nodeId) &&
          (!q.kind || a.kind === q.kind)
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  async get(id: string): Promise<Artifact | null> {
    return (await this.load()).find((a) => a.id === id) ?? null
  }

  absPath(a: Artifact): string | null {
    if (!a.relPath) return null
    const abs = normalize(join(this.root, a.relPath))
    if (!abs.startsWith(normalize(this.root) + sep)) return null
    return abs
  }

  async readText(id: string): Promise<string | null> {
    const a = await this.get(id)
    if (!a) return null
    const p = this.absPath(a)
    if (!p) return a.url ?? null
    return readFile(p, 'utf8')
  }

  async pin(id: string, pinned: boolean): Promise<void> {
    const a = await this.get(id)
    if (a) {
      a.pinned = pinned
      await this.flush()
    }
  }

  async delete(id: string): Promise<void> {
    const index = await this.load()
    const a = index.find((x) => x.id === id)
    if (!a) return
    const p = this.absPath(a)
    if (p) await rm(p, { force: true })
    this.index = index.filter((x) => x.id !== id)
    await this.flush()
  }

  async deleteForRun(runId: string): Promise<void> {
    for (const a of (await this.load()).filter((x) => x.runId === runId)) await this.delete(a.id)
  }
}
