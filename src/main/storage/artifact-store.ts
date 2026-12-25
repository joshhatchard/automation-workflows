import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join, normalize, relative, sep } from 'node:path'
import { newId, nowIso } from '@shared/ids'
import type { Artifact, ArtifactKind, ArtifactQuery, NewArtifact, RunId } from '@shared/types'
import type { ArtifactOwner, ArtifactStore } from '../services'
import { readJson, safeSegment, writeJson } from './json-file'

const MIME: Record<string, string> = {
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.txt': 'text/plain',
  '.srt': 'text/plain',
  '.vtt': 'text/vtt',
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.aiff': 'audio/aiff',
  '.aif': 'audio/aiff',
  '.pdf': 'application/pdf'
}

export function guessMime(name: string, kind: ArtifactKind): string {
  return (
    MIME[extname(name).toLowerCase()] ??
    (kind === 'json'
      ? 'application/json'
      : kind === 'markdown'
        ? 'text/markdown'
        : kind === 'text'
          ? 'text/plain'
          : 'application/octet-stream')
  )
}

/** Best guess at an artifact kind from a file name (used when rebuilding an index). */
export function guessKind(name: string): ArtifactKind {
  const ext = extname(name).toLowerCase()
  if (ext === '.md' || ext === '.markdown') return 'markdown'
  if (ext === '.json') return 'json'
  const mime = MIME[ext] ?? ''
  if (mime.startsWith('text/')) return 'text'
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  return 'file'
}

const TEXT_KINDS: ArtifactKind[] = ['text', 'markdown', 'json']
const INDEX_FILE = 'artifacts.json'
const LEGACY_INDEX = 'index.json'

export function safeFileName(name: string): string {
  const cleaned = basename(name)
    .replace(/[^A-Za-z0-9._ -]/g, '_')
    .replace(/^\.+/, '')
    .trim()
  return cleaned || 'file'
}

export interface FsArtifactStoreOptions {
  /** Largest file accepted, in bytes. Default 4 GB. */
  maxBytes?: number
}

/**
 * Files live under <root>/<workflowId>/<runId>/<nodeId>/<name>; each workflow
 * keeps its own index at <root>/<workflowId>/artifacts.json.
 *
 * - Changes are serialised, so parallel steps saving files can't race.
 * - A missing or corrupted index is rebuilt from the files on disk (links and
 *   original ids can't be recovered that way, but every file comes back with its
 *   run and step).
 * - The old single <root>/index.json from the scaffold is split up on first load.
 */
export class FsArtifactStore implements ArtifactStore {
  private byWorkflow: Map<string, Artifact[]> | null = null
  private loading: Promise<Map<string, Artifact[]>> | null = null
  private chain: Promise<unknown> = Promise.resolve()
  private readonly maxBytes: number

  constructor(
    private readonly root: string,
    opts: FsArtifactStoreOptions = {}
  ) {
    this.maxBytes = opts.maxBytes ?? 4 * 1024 ** 3
  }

  /** Run fn after every earlier change has finished. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.catch(() => {}).then(fn)
    this.chain = next
    return next
  }

  private load(): Promise<Map<string, Artifact[]>> {
    if (this.byWorkflow) return Promise.resolve(this.byWorkflow)
    if (!this.loading) {
      this.loading = this.loadAll().then(
        (m) => {
          this.byWorkflow = m
          this.loading = null
          return m
        },
        (e) => {
          this.loading = null
          throw e
        }
      )
    }
    return this.loading
  }

  private async loadAll(): Promise<Map<string, Artifact[]>> {
    const map = new Map<string, Artifact[]>()
    let dirs: string[] = []
    try {
      dirs = (await readdir(this.root, { withFileTypes: true }))
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
    } catch {
      /* nothing saved yet */
    }
    for (const wf of dirs) {
      const list = await readJson<Artifact[]>(join(this.root, wf, INDEX_FILE))
      map.set(wf, Array.isArray(list) ? list : await this.rebuild(wf))
    }
    await this.migrateLegacy(map)
    return map
  }

  /** Split the scaffold's single index.json into per-workflow indexes. */
  private async migrateLegacy(map: Map<string, Artifact[]>): Promise<void> {
    const legacyPath = join(this.root, LEGACY_INDEX)
    const legacy = await readJson<Artifact[]>(legacyPath)
    if (!Array.isArray(legacy)) return
    const touched = new Set<string>()
    for (const a of legacy) {
      if (!a?.id || !a.workflowId) continue
      const key = safeSegment(a.workflowId)
      const list = map.get(key) ?? []
      // The rebuild may have found the same file already; keep the original record.
      const dup = list.findIndex((x) => x.id === a.id || (a.relPath && x.relPath === a.relPath))
      if (dup >= 0) list[dup] = a
      else list.push(a)
      map.set(key, list)
      touched.add(key)
    }
    for (const key of touched) await writeJson(join(this.root, key, INDEX_FILE), map.get(key))
    await rename(legacyPath, `${legacyPath}.migrated`).catch(() => {})
  }

  /** Recreate a workflow's index from the files under it. */
  private async rebuild(wfSegment: string): Promise<Artifact[]> {
    const out: Artifact[] = []
    const wfDir = join(this.root, wfSegment)
    const walk = async (dir: string): Promise<string[]> => {
      const found: string[] = []
      for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const p = join(dir, e.name)
        if (e.isDirectory()) found.push(...(await walk(p)))
        else if (e.isFile() && !e.name.startsWith(INDEX_FILE)) found.push(p)
      }
      return found
    }
    for (const abs of await walk(wfDir)) {
      const rel = relative(this.root, abs)
      const parts = rel.split(sep) // wf / run / node / name  (or wf / run / name from the scaffold)
      if (parts.length < 3) continue
      const name = parts[parts.length - 1]!
      const st = await stat(abs)
      const kind = guessKind(name)
      out.push({
        id: newId(),
        workflowId: parts[0]!,
        runId: parts[1]!,
        nodeId: parts.length >= 4 ? parts[2]! : '',
        name,
        kind,
        mimeType: guessMime(name, kind),
        relPath: rel,
        sizeBytes: st.size,
        createdAt: st.mtime.toISOString()
      })
    }
    if (out.length) await writeJson(join(wfDir, INDEX_FILE), out)
    return out
  }

  private async flush(workflowId: string): Promise<void> {
    const key = safeSegment(workflowId)
    const map = await this.load()
    await writeJson(join(this.root, key, INDEX_FILE), map.get(key) ?? [])
  }

  save(owner: ArtifactOwner, input: NewArtifact): Promise<Artifact> {
    return this.serial(async () => {
      const map = await this.load()
      const key = safeSegment(owner.workflowId)
      const list = map.get(key) ?? []
      const base: Artifact = {
        id: newId(),
        ...owner,
        name: input.name,
        kind: input.kind,
        mimeType:
          'mimeType' in input && input.mimeType
            ? input.mimeType
            : guessMime(input.name, input.kind),
        createdAt: nowIso()
      }
      if ('url' in input) {
        base.url = input.url
        base.preview = input.url
      } else {
        if ('sourcePath' in input) {
          const size = (await stat(input.sourcePath)).size
          if (size > this.maxBytes) throw new Error(`${input.name} is too big to keep`)
        } else if (input.content.length > this.maxBytes) {
          throw new Error(`${input.name} is too big to keep`)
        }
        const dir = join(key, safeSegment(owner.runId), safeSegment(owner.nodeId))
        await mkdir(join(this.root, dir), { recursive: true })
        const safe = safeFileName(input.name)
        const stem = basename(safe, extname(safe))
        const taken = new Set(list.map((a) => a.relPath))
        let fname = safe
        for (let i = 2; taken.has(join(dir, fname)); i++) fname = `${stem}-${i}${extname(safe)}`
        base.relPath = join(dir, fname)
        const abs = join(this.root, base.relPath)
        if ('content' in input) {
          await writeFile(abs, input.content)
          if (TEXT_KINDS.includes(input.kind) && typeof input.content === 'string')
            base.preview = input.content.slice(0, 500)
        } else {
          if (input.move) {
            await rename(input.sourcePath, abs).catch(async () => {
              await copyFile(input.sourcePath, abs)
              await rm(input.sourcePath, { force: true })
            })
          } else {
            await copyFile(input.sourcePath, abs)
          }
          if (TEXT_KINDS.includes(input.kind)) {
            base.preview = (await readFile(abs, 'utf8').catch(() => '')).slice(0, 500)
          }
        }
        base.sizeBytes = (await stat(abs)).size
      }
      list.push(base)
      map.set(key, list)
      await this.flush(owner.workflowId)
      return base
    })
  }

  async list(q: ArtifactQuery): Promise<Artifact[]> {
    const map = await this.load()
    const lists = q.workflowId ? [map.get(safeSegment(q.workflowId)) ?? []] : [...map.values()]
    return lists
      .flat()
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
    for (const list of (await this.load()).values()) {
      const a = list.find((x) => x.id === id)
      if (a) return a
    }
    return null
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
    return readFile(p, 'utf8').catch(() => null)
  }

  pin(id: string, pinned: boolean): Promise<void> {
    return this.serial(async () => {
      const a = await this.get(id)
      if (!a) return
      if (pinned) a.pinned = true
      else delete a.pinned
      await this.flush(a.workflowId)
    })
  }

  delete(id: string): Promise<void> {
    return this.serial(() => this.deleteNow(id))
  }

  private async deleteNow(id: string): Promise<void> {
    const map = await this.load()
    for (const [key, list] of map) {
      const a = list.find((x) => x.id === id)
      if (!a) continue
      const p = this.absPath(a)
      if (p) await rm(p, { force: true })
      map.set(
        key,
        list.filter((x) => x.id !== id)
      )
      await this.flush(a.workflowId)
      return
    }
  }

  async deleteForRun(runId: RunId, opts: { keepPinned?: boolean } = {}): Promise<void> {
    await this.deleteRunFiles(runId, opts)
  }

  /**
   * Remove a run's files. With keepPinned, pinned files (and their folders) stay.
   * Returns how many artifacts were removed.
   */
  deleteRunFiles(runId: RunId, opts: { keepPinned?: boolean } = {}): Promise<number> {
    return this.serial(async () => {
      const map = await this.load()
      let removed = 0
      for (const [key, list] of map) {
        const doomed = list.filter((a) => a.runId === runId && !(opts.keepPinned && a.pinned))
        if (!doomed.length && !list.some((a) => a.runId === runId)) continue
        for (const a of doomed) {
          const p = this.absPath(a)
          if (p) await rm(p, { force: true })
        }
        const kept = list.filter((a) => !doomed.includes(a))
        map.set(key, kept)
        removed += doomed.length
        if (!kept.some((a) => a.runId === runId)) {
          await rm(join(this.root, key, safeSegment(runId)), { recursive: true, force: true })
        }
        await writeJson(join(this.root, key, INDEX_FILE), kept)
      }
      return removed
    })
  }
}
