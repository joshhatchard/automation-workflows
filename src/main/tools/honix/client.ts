import { writeFile } from 'node:fs/promises'
import type { ToolContext } from '@shared/types'
import { withTimeout } from '../builtin/deps'
import { pause, type HonixDeps } from './deps'

const POLL_MS = 5000
/** A render takes many minutes and may wait for the Mac; this only catches a job that is stuck. */
const MAX_WAIT_MS = 3 * 60 * 60_000
/** Failed status checks in a row before a long wait gives up. */
const MAX_MISSES = 5

const BAD_KEY = 'The key was not accepted. Add it in Settings'
const OFFLINE = 'The Mac is offline'

export class EngineError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
  }
}

export interface Job {
  status: string
  kind?: string
  message?: string
  step?: string
  steps?: { id: string; label: string; state: string; done: number; total: number }[]
  done?: number
  total?: number
}

export function jobError(what: string, job: Job): Error {
  return new Error(
    job.kind === 'offline' ? OFFLINE : `${what} failed: ${job.message || 'no reason given'}`
  )
}

function progressLine(what: string, job: Job): string {
  const step = job.steps?.find((s) => s.id === job.step)
  const { done, total } = step ?? job
  const count = total ? ` (${done} of ${total})` : ''
  return `${what}${step ? `: ${step.label}` : ''}${count}`
}

/** The calls in Reel Engine's docs/AUTOMATION_API.md, made with an automation key. */
export async function reelEngine(deps: HonixDeps, ctx: ToolContext, address: unknown) {
  const base = String(address ?? '')
    .trim()
    .replace(/\/+$/, '')
  if (!/^https?:\/\/[^/]+/i.test(base))
    throw new Error('Give the Reel Engine address, like https://example.com')
  const key = await deps.reelEngineKey()
  if (!key) throw new Error('Add the Reel Engine key in Settings')

  async function request(method: string, path: string, body?: unknown): Promise<Response> {
    let res: Response
    try {
      res = await deps.fetch(`${base}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${key}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: withTimeout(ctx.signal, 10 * 60_000)
      })
    } catch (e) {
      if (ctx.signal.aborted) throw e
      throw new EngineError(`Couldn’t reach Reel Engine at ${base}`, 0)
    }
    if (res.ok) return res
    const reason = ((await res.json().catch(() => ({}))) as { error?: string }).error
    if (res.status === 401) throw new EngineError(BAD_KEY, 401)
    if (/offline/i.test(reason ?? '')) throw new EngineError(OFFLINE, res.status)
    throw new EngineError(`Reel Engine: ${reason || `error ${res.status}`}`, res.status)
  }

  const json = async <T>(method: string, path: string, body?: unknown): Promise<T> =>
    (await request(method, path, body)).json() as Promise<T>

  return {
    json,
    async download(path: string, file: string): Promise<void> {
      const res = await request('GET', path)
      await writeFile(file, new Uint8Array(await res.arrayBuffer()), { signal: ctx.signal })
    },
    /** Poll until `check` returns a value, logging each change in progress. */
    async wait<T>(what: string, check: () => Promise<{ value: T } | { job: Job }>): Promise<T> {
      let last = ''
      let misses = 0
      for (let waited = 0; waited < MAX_WAIT_MS; waited += POLL_MS) {
        try {
          const r = await check()
          misses = 0
          if ('value' in r) return r.value
          const line = progressLine(what, r.job)
          if (line !== last) ctx.log((last = line))
        } catch (e) {
          // A dropped connection or a restarting server shouldn't lose a long job.
          const passing = e instanceof EngineError && (e.status === 0 || e.status >= 500)
          if (!passing || ++misses >= MAX_MISSES) throw e
        }
        await pause(deps, POLL_MS, ctx.signal)
      }
      throw new Error(`${what} is taking too long. Check it in Reel Engine, then retry this step.`)
    }
  }
}

export type ReelEngine = Awaited<ReturnType<typeof reelEngine>>
