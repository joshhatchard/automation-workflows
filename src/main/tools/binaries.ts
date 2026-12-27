import { constants } from 'node:fs'
import { access } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

/** Finds an executable by name, or returns null. Injectable so tests never depend on the machine. */
export type BinaryLocator = (name: string) => Promise<string | null>

/**
 * GUI apps on macOS start with a short PATH, so also look where Homebrew,
 * MacPorts and user installs usually put things.
 */
export function extraBinDirs(): string[] {
  const home = homedir()
  return [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/opt/local/bin',
    '/usr/bin',
    join(home, '.local', 'bin'),
    join(home, 'bin')
  ]
}

async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path, process.platform === 'win32' ? constants.F_OK : constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** Search PATH plus the usual install folders. */
export const findBinary: BinaryLocator = async (name) => {
  const dirs = [...(process.env.PATH ?? '').split(delimiter).filter(Boolean), ...extraBinDirs()]
  const exts =
    process.platform === 'win32'
      ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';').map((e) => e.toLowerCase())
      : ['']
  for (const dir of [...new Set(dirs)]) {
    for (const ext of exts) {
      const candidate = join(dir, name + ext)
      if (await isExecutable(candidate)) return candidate
    }
  }
  return null
}

export interface Binaries {
  ffmpeg: string | null
  ytDlp: string | null
  /** Runs yt-dlp without installing it (used when yt-dlp itself is missing). */
  uvx: string | null
  /** macOS built-in voices. */
  say: string | null
  /** macOS audio converter, used to turn say's AIFF into M4A. */
  afconvert: string | null
  /** Linux fallback voice. */
  espeak: string | null
}

/** Look every binary up once. */
export async function detectBinaries(locate: BinaryLocator = findBinary): Promise<Binaries> {
  const [ffmpeg, ytDlp, uvx, say, afconvert, espeakNg, espeak] = await Promise.all([
    locate('ffmpeg'),
    locate('yt-dlp'),
    locate('uvx'),
    process.platform === 'darwin' ? locate('say') : Promise.resolve(null),
    process.platform === 'darwin' ? locate('afconvert') : Promise.resolve(null),
    locate('espeak-ng'),
    locate('espeak')
  ])
  return { ffmpeg, ytDlp, uvx, say, afconvert, espeak: espeakNg ?? espeak }
}
