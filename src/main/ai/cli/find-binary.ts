import { access, constants, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, dirname, isAbsolute, join } from 'node:path'

export interface FindBinaryOptions {
  /** Path the user typed in settings. Wins when it points at a file. */
  configuredPath?: string
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  home?: string
  /** Injected for tests. Resolves true when the path is an executable file. */
  isExecutable?: (path: string) => Promise<boolean>
}

/**
 * Folders where CLIs usually live but that a GUI app's PATH leaves out.
 * macOS apps started from Finder get a short PATH (/usr/bin:/bin:/usr/sbin:/sbin).
 */
export function extraBinDirs(platform: NodeJS.Platform, home: string): string[] {
  if (platform === 'win32') {
    const appData = process.env.APPDATA
    const localAppData = process.env.LOCALAPPDATA
    return [
      join(home, '.local', 'bin'),
      ...(appData ? [join(appData, 'npm')] : []),
      ...(localAppData ? [join(localAppData, 'Programs', 'claude')] : [])
    ]
  }
  return [
    join(home, '.local', 'bin'),
    join(home, '.claude', 'local'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    join(home, '.npm-global', 'bin'),
    join(home, '.bun', 'bin'),
    join(home, '.volta', 'bin')
  ]
}

async function defaultIsExecutable(path: string): Promise<boolean> {
  try {
    const s = await stat(path)
    if (!s.isFile()) return false
    if (process.platform === 'win32') return true
    await access(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function candidateNames(name: string, platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
  if (platform !== 'win32') return [name]
  // Prefer real executables over .cmd shims.
  const exts = (env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';').filter(Boolean)
  const ordered = ['.EXE', ...exts.filter((e) => e.toUpperCase() !== '.EXE')]
  return ordered.map((e) => name + e.toLowerCase())
}

/** The PATH entries to search: the process PATH plus the usual install folders. */
export function searchDirs(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
  home: string
): string[] {
  const pathVar = env.PATH ?? env.Path ?? ''
  const dirs = pathVar.split(platform === 'win32' ? ';' : delimiter).filter(Boolean)
  for (const d of extraBinDirs(platform, home)) if (!dirs.includes(d)) dirs.push(d)
  return dirs
}

/**
 * Find a CLI such as `claude` or `codex`. Returns the absolute path, or null.
 * Never runs the binary; detection of the version happens separately.
 */
export async function findBinary(
  name: string,
  opts: FindBinaryOptions = {}
): Promise<string | null> {
  const env = opts.env ?? process.env
  const platform = opts.platform ?? process.platform
  const home = opts.home ?? homedir()
  const isExec = opts.isExecutable ?? defaultIsExecutable

  const configured = opts.configuredPath?.trim()
  if (configured) {
    const expanded = configured.startsWith('~') ? join(home, configured.slice(1)) : configured
    if (isAbsolute(expanded) && (await isExec(expanded))) return expanded
  }

  for (const dir of searchDirs(env, platform, home)) {
    for (const file of candidateNames(name, platform, env)) {
      const full = join(dir, file)
      if (await isExec(full)) return full
    }
  }
  return null
}

/**
 * Environment for a child CLI: same as ours, with the extra folders (and the
 * binary's own folder) on PATH, so an npm-installed `claude` can find `node`.
 */
export function childEnv(
  binaryPath: string,
  base: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = homedir()
): NodeJS.ProcessEnv {
  const dirs = [dirname(binaryPath), ...searchDirs(base, platform, home)]
  const unique = [...new Set(dirs)]
  const key =
    platform === 'win32' && base.Path !== undefined && base.PATH === undefined ? 'Path' : 'PATH'
  return { ...base, [key]: unique.join(platform === 'win32' ? ';' : delimiter) }
}
