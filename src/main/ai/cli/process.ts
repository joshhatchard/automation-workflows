import spawn from 'cross-spawn'
import { createInterface } from 'node:readline'

export interface SpawnOptions {
  cwd?: string
  env?: NodeJS.ProcessEnv
  /** Written to stdin, then stdin is closed. */
  stdin?: string
  signal?: AbortSignal
  /** Kill the process after this many ms (SIGTERM). */
  timeoutMs?: number
}

/** A running child process as the providers see it. Tests supply fakes. */
export interface ChildRun {
  /** stdout split into lines, as they arrive. */
  lines: AsyncIterable<string>
  /** Resolves when the process has exited. */
  exit: Promise<{ code: number | null; signal: string | null }>
  /** Everything written to stderr so far (capped). */
  stderr(): string
}

export type Spawner = (command: string, args: string[], opts: SpawnOptions) => ChildRun

const STDERR_CAP = 16_000

/**
 * Real spawner. On abort it sends SIGINT first so a CLI can end its turn
 * cleanly, then SIGTERM after 5 s and SIGKILL after 10 s.
 */
export const spawnProcess: Spawner = (command, args, opts) => {
  const child = spawn(command, args, {
    cwd: opts.cwd,
    env: opts.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true
  })
  let stderr = ''
  child.stderr?.setEncoding('utf8')
  child.stderr?.on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-STDERR_CAP)
  })

  const timers: NodeJS.Timeout[] = []
  const exit = new Promise<{ code: number | null; signal: string | null }>((resolve) => {
    child.on('error', (err) => {
      stderr += `\n${err.message}`
      resolve({ code: -1, signal: null })
    })
    child.on('close', (code, signal) => resolve({ code, signal }))
  }).finally(() => {
    timers.forEach(clearTimeout)
    opts.signal?.removeEventListener('abort', onAbort)
  })

  function onAbort(): void {
    if (child.exitCode !== null) return
    child.kill('SIGINT')
    timers.push(setTimeout(() => child.exitCode === null && child.kill('SIGTERM'), 5_000))
    timers.push(setTimeout(() => child.exitCode === null && child.kill('SIGKILL'), 10_000))
  }
  if (opts.signal) {
    if (opts.signal.aborted) onAbort()
    else opts.signal.addEventListener('abort', onAbort, { once: true })
  }
  if (opts.timeoutMs) {
    timers.push(
      setTimeout(() => {
        if (child.exitCode === null) {
          stderr += '\nTimed out.'
          child.kill('SIGTERM')
        }
      }, opts.timeoutMs)
    )
  }

  child.stdin?.on('error', () => {
    /* the CLI may exit before reading stdin; ignore EPIPE */
  })
  if (opts.stdin !== undefined) child.stdin?.end(opts.stdin)
  else child.stdin?.end()

  const rl = createInterface({ input: child.stdout!, crlfDelay: Infinity })
  return { lines: rl, exit, stderr: () => stderr }
}

/** Run a short command and collect its output (for `--version`, `auth status`). */
export async function runToEnd(
  spawner: Spawner,
  command: string,
  args: string[],
  opts: SpawnOptions = {}
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const run = spawner(command, args, { timeoutMs: 15_000, ...opts })
  const out: string[] = []
  for await (const line of run.lines) out.push(line)
  const { code } = await run.exit
  return { code, stdout: out.join('\n'), stderr: run.stderr() }
}

/** Last non-empty lines of stderr, for error messages. */
export function stderrTail(stderr: string, lines = 4): string {
  return stderr
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(-lines)
    .join(' ')
}
