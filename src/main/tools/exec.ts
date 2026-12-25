import { spawn } from 'node:child_process'

export interface RunResult {
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
}

export interface RunOptions {
  cwd?: string
  signal?: AbortSignal
  timeoutMs?: number
  env?: Record<string, string>
  /** Bytes kept from each stream; the rest is dropped (default 1 MB). */
  maxOutput?: number
  stdin?: string
}

/**
 * Run a program without a shell (arguments are passed as-is, so user input
 * can't inject shell syntax). Resolves even on a non-zero exit; rejects only
 * if the program can't start or the signal aborts.
 */
export function runProcess(
  command: string,
  args: string[],
  opts: RunOptions = {}
): Promise<RunResult> {
  const max = opts.maxOutput ?? 1024 * 1024
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) return reject(new Error('Stopped'))
    const child = spawn(command, args, {
      cwd: opts.cwd,
      env: opts.env ? { ...process.env, ...opts.env } : process.env,
      shell: false,
      windowsHide: true
    })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const take = (cur: string, chunk: Buffer) =>
      cur.length >= max ? cur : (cur + chunk.toString('utf8')).slice(0, max)
    child.stdout.on('data', (c: Buffer) => (stdout = take(stdout, c)))
    child.stderr.on('data', (c: Buffer) => (stderr = take(stderr, c)))
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true
          child.kill('SIGTERM')
        }, opts.timeoutMs)
      : undefined
    const onAbort = () => child.kill('SIGTERM')
    opts.signal?.addEventListener('abort', onAbort, { once: true })
    const done = () => {
      if (timer) clearTimeout(timer)
      opts.signal?.removeEventListener('abort', onAbort)
    }
    child.on('error', (e) => {
      done()
      reject(e)
    })
    child.on('close', (code) => {
      done()
      if (opts.signal?.aborted) return reject(new Error('Stopped'))
      resolve({ code, stdout, stderr, timedOut })
    })
    if (opts.stdin !== undefined) child.stdin.end(opts.stdin)
    else child.stdin.end()
  })
}

/** Last few lines of stderr, for error messages. */
export function tail(text: string, lines = 6): string {
  return text.trim().split(/\r?\n/).slice(-lines).join('\n')
}
