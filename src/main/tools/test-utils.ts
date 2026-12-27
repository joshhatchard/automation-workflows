import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { NewArtifact, ToolContext } from '@shared/types'
import type { Binaries } from './binaries'

/** A ToolContext over a temp folder laid out like the engine's: <root>/<runId>/<nodeKey>. */
export async function makeCtx(overrides: Partial<ToolContext> = {}) {
  const root = await mkdtemp(join(tmpdir(), 'flowboard-tools-'))
  const saved: NewArtifact[] = []
  const logs: string[] = []
  const ctx: ToolContext = {
    workflowId: 'wf1',
    runId: 'run1',
    nodeId: 'n1',
    workDir: join(root, 'run1', 'step'),
    signal: new AbortController().signal,
    log: (m) => logs.push(m),
    saveArtifact: async (a) => {
      saved.push(a)
      return { id: `a${saved.length}`, name: a.name, kind: a.kind }
    },
    ...overrides
  }
  return { ctx, root, saved, logs }
}

export const NO_BINS: Binaries = {
  ffmpeg: null,
  ytDlp: null,
  uvx: null,
  say: null,
  afconvert: null,
  espeak: null
}

/** A fetch that answers from a function, recording calls. */
export function fakeFetch(
  answer: (url: string, init?: RequestInit) => Response | Promise<Response>
) {
  const calls: { url: string; init?: RequestInit }[] = []
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    calls.push({ url, init })
    return answer(url, init)
  }) as typeof fetch
  return { fetch: f, calls }
}
