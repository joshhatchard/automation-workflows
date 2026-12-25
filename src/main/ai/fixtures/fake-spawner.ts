import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ChildRun, SpawnOptions, Spawner } from '../cli/process'

export function fixtureLines(name: string): string[] {
  return readFileSync(join(__dirname, name), 'utf8').split('\n').filter(Boolean)
}

export interface SpawnCall {
  command: string
  args: string[]
  opts: SpawnOptions
}

export interface FakeScript {
  lines?: string[]
  code?: number
  stderr?: string
  /** Runs when the process "starts", e.g. to check files that must exist then. */
  onSpawn?: (call: SpawnCall) => void
}

/** A Spawner that replays canned stdout. `pick` chooses the script per call. */
export function fakeSpawner(
  pick: (call: SpawnCall) => FakeScript
): Spawner & { calls: SpawnCall[] } {
  const calls: SpawnCall[] = []
  const spawner = ((command: string, args: string[], opts: SpawnOptions): ChildRun => {
    const call = { command, args, opts }
    calls.push(call)
    const script = pick(call)
    script.onSpawn?.(call)
    const lines = script.lines ?? []
    return {
      lines: (async function* () {
        for (const l of lines) {
          if (opts.signal?.aborted) return
          yield l
        }
      })(),
      exit: Promise.resolve({
        code: opts.signal?.aborted ? null : (script.code ?? 0),
        signal: opts.signal?.aborted ? 'SIGINT' : null
      }),
      stderr: () => script.stderr ?? ''
    }
  }) as Spawner & { calls: SpawnCall[] }
  spawner.calls = calls
  return spawner
}

/** findBinary stand-in that always finds the CLI at a fixed path (or never). */
export function fakeFind(path: string | null) {
  return async (): Promise<string | null> => path
}
