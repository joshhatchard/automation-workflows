import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { ToolContext } from '@shared/types'
import type { Binaries } from '../binaries'
import { runProcess } from '../exec'

/** What built-in handlers need from the outside world; tests swap these out. */
export interface BuiltinDeps {
  bins: Binaries
  fetch: typeof fetch
  run: typeof runProcess
  platform: NodeJS.Platform
}

/**
 * Files that tools save as artifacts are written under <workDir>/_tools/ so the
 * engine can skip that folder when it scans a step's folder for new files.
 */
export const TOOL_FILES_DIR = '_tools'

export async function toolDir(ctx: ToolContext, ...parts: string[]): Promise<string> {
  const dir = join(ctx.workDir, TOOL_FILES_DIR, ...parts)
  await mkdir(dir, { recursive: true })
  return dir
}

/** Combine the run's stop signal with a timeout. */
export function withTimeout(signal: AbortSignal, ms: number): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(ms)])
}

/** Read at most maxBytes of a response body. */
export async function readCapped(
  res: Response,
  maxBytes: number
): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer())
    return { bytes: buf.slice(0, maxBytes), truncated: buf.length > maxBytes }
  }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  let truncated = false
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (total + value.length > maxBytes) {
      chunks.push(value.slice(0, maxBytes - total))
      total = maxBytes
      truncated = true
      await reader.cancel().catch(() => {})
      break
    }
    chunks.push(value)
    total += value.length
  }
  const out = new Uint8Array(total)
  let off = 0
  for (const c of chunks) {
    out.set(c, off)
    off += c.length
  }
  return { bytes: out, truncated }
}

export function slug(s: string, max = 40): string {
  return (
    s
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, max) || 'item'
  )
}

export const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Flowboard/0.1'
