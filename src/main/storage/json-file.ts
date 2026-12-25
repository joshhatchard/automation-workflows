import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** Per-path write queue so two writes to one file never interleave. */
const queues = new Map<string, Promise<void>>()
let tmpCounter = 0

/**
 * Atomic JSON write: write to a unique temp file, then rename over the target.
 * Writes to the same path are serialised in call order.
 */
export function writeJson(path: string, value: unknown): Promise<void> {
  // Serialise now so later mutations of `value` don't leak into an earlier write.
  const body = JSON.stringify(value, null, 2)
  const prev = queues.get(path) ?? Promise.resolve()
  const next = prev
    .catch(() => {})
    .then(async () => {
      await mkdir(dirname(path), { recursive: true })
      const tmp = `${path}.${process.pid}.${Date.now()}.${tmpCounter++}.tmp`
      await writeFile(tmp, body, 'utf8')
      await rename(tmp, path)
    })
  queues.set(path, next)
  void next
    .finally(() => {
      if (queues.get(path) === next) queues.delete(path)
    })
    .catch(() => {})
  return next
}

/** Resolves once every queued write has finished (used by tests and on quit). */
export async function settleWrites(): Promise<void> {
  await Promise.allSettled([...queues.values()])
}

export interface ReadJsonOptions {
  /** Called when the file exists but is not valid JSON; it has been moved aside already. */
  onCorrupt?(path: string, movedTo: string | null, error: Error): void
}

/**
 * Read a JSON file. Missing → null. Unreadable JSON (a crash mid-write on an
 * old version, a hand edit) is moved aside to `<file>.corrupt-<time>` and
 * treated as missing, so one bad file never breaks the whole app.
 */
export async function readJson<T>(path: string, opts: ReadJsonOptions = {}): Promise<T | null> {
  let raw: string
  try {
    raw = await readFile(path, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
  try {
    if (!raw.trim()) throw new SyntaxError('File is empty')
    return JSON.parse(raw) as T
  } catch (e) {
    const movedTo = `${path}.corrupt-${Date.now()}`
    const moved = await rename(path, movedTo).then(
      () => movedTo,
      () => null
    )
    const err = e as Error
    if (opts.onCorrupt) opts.onCorrupt(path, moved, err)
    else console.warn(`[storage] ${path} was not valid JSON (${err.message}); moved to ${moved}`)
    return null
  }
}

/** Turn any id into a safe single path segment (no dots, slashes or spaces). */
export function safeSegment(id: string): string {
  const s = id.replace(/[^A-Za-z0-9_-]/g, '_')
  return s || '_'
}
