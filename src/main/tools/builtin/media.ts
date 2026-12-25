import { readdir, stat } from 'node:fs/promises'
import { extname, isAbsolute, join, relative } from 'node:path'
import type { ArtifactRef, ToolContext, ToolHandler, ToolResult } from '@shared/types'
import { tail } from '../exec'
import { kindForFile, readRoot, resolveInside } from '../files'
import { asObject, linksFrom, num, str } from '../input'
import { BUILTIN_TOOL_DEFS } from './definitions'
import { slug, toolDir, type BuiltinDeps } from './deps'

const PLATFORM_NOTE =
  'Only download videos you have the right to use; some sites don’t allow downloading in their terms.'

export function installHint(name: 'ffmpeg' | 'yt-dlp', platform: NodeJS.Platform): string {
  if (platform === 'darwin')
    return `Needs ${name}. Install it with Homebrew (brew install ${name}), then press Check again on the Tools page.`
  if (platform === 'win32')
    return `Needs ${name}. Install it (winget install ${name === 'ffmpeg' ? 'Gyan.FFmpeg' : 'yt-dlp.yt-dlp'}), then press Check again on the Tools page.`
  return `Needs ${name}. Install it with your package manager, then press Check again on the Tools page.`
}

const DIRECT_MEDIA = /\.(mp4|m4v|mov|webm|mkv|avi|mp3|m4a|wav)(\?|#|$)/i

/** Download one link with yt-dlp into dir; returns the saved file path. */
async function ytDlpDownload(
  deps: BuiltinDeps,
  url: string,
  dir: string,
  ctx: ToolContext
): Promise<string> {
  if (!deps.bins.ytDlp) throw new Error(installHint('yt-dlp', deps.platform))
  const res = await deps.run(
    deps.bins.ytDlp,
    [
      '--no-playlist',
      '--no-progress',
      '--restrict-filenames',
      '-f',
      'mp4/bestvideo[ext=mp4]+bestaudio[ext=m4a]/best',
      '--max-filesize',
      '500M',
      '-o',
      join(dir, '%(extractor)s-%(id)s.%(ext)s'),
      '--print',
      'after_move:filepath',
      url
    ],
    { signal: ctx.signal, timeoutMs: 10 * 60_000 }
  )
  const path = res.stdout.trim().split(/\r?\n/).filter(Boolean).at(-1)
  if (res.code !== 0 || !path) {
    throw new Error(
      res.timedOut
        ? 'The download took too long and was stopped.'
        : `Couldn’t download ${url}: ${tail(res.stderr, 3) || 'yt-dlp failed'}`
    )
  }
  return path
}

async function saveCopy(ctx: ToolContext, abs: string, name: string): Promise<ArtifactRef> {
  const { kind, mimeType } = kindForFile(name)
  return ctx.saveArtifact({ name, kind, mimeType, sourcePath: abs })
}

export function videoDownloadTool(deps: BuiltinDeps): ToolHandler {
  const available = !!deps.bins.ytDlp
  return {
    definition: {
      ...BUILTIN_TOOL_DEFS.video_download,
      description: `${BUILTIN_TOOL_DEFS.video_download.description} ${PLATFORM_NOTE}`,
      available,
      reason: available ? undefined : installHint('yt-dlp', deps.platform),
      outputDescription: 'The saved video file (also in the Library).'
    },
    async execute(input, ctx): Promise<ToolResult> {
      const o = asObject(input)
      const urls = linksFrom([o.urls, o.url]).filter((u) => /^https?:\/\//i.test(u))
      if (!urls.length) return { ok: false, text: '', error: 'Give a video link.' }
      const dir = await toolDir(ctx, 'downloads')
      const artifacts: ArtifactRef[] = []
      const files: { url: string; path: string }[] = []
      const errors: string[] = []
      for (const url of urls) {
        try {
          ctx.log(`Downloading ${url}`)
          const path = await ytDlpDownload(deps, url, dir, ctx)
          const name = path.split(/[\\/]/).at(-1) ?? 'video.mp4'
          artifacts.push(await saveCopy(ctx, path, name))
          files.push({ url, path: relative(readRoot(ctx), path) })
        } catch (e) {
          if (ctx.signal.aborted) throw e
          errors.push((e as Error).message)
        }
      }
      if (!files.length) return { ok: false, text: '', error: errors.join('\n') }
      const text = [
        `Downloaded ${files.length} video${files.length === 1 ? '' : 's'}:`,
        ...files.map((f) => `- ${f.path} (from ${f.url})`),
        ...errors.map((e) => `Couldn’t download one: ${e}`)
      ].join('\n')
      return { ok: true, text, json: { files, errors }, artifacts }
    }
  }
}

export interface FrameOptions {
  mode: 'interval' | 'scene'
  everySeconds: number
  sceneThreshold: number
  maxFrames: number
  width: number
}

/** ffmpeg arguments for pulling frames. Exported for tests. */
export function ffmpegFrameArgs(source: string, outPattern: string, o: FrameOptions): string[] {
  const scale = `scale='min(${o.width},iw)':-2`
  const vf =
    o.mode === 'scene'
      ? `select='eq(n\\,0)+gt(scene\\,${o.sceneThreshold})',${scale}`
      : `fps=1/${o.everySeconds},${scale}`
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-y',
    '-i',
    source,
    '-vf',
    vf,
    '-fps_mode',
    'vfr',
    '-frames:v',
    String(o.maxFrames),
    '-q:v',
    '3',
    outPattern
  ]
}

export function videoFramesTool(deps: BuiltinDeps): ToolHandler {
  const available = !!deps.bins.ffmpeg
  const def = BUILTIN_TOOL_DEFS.video_frames
  return {
    definition: {
      ...def,
      available,
      reason: available ? undefined : installHint('ffmpeg', deps.platform),
      outputDescription:
        'Still images from each video (also in the Library), with their paths so an agent can look at them.'
    },
    async execute(input, ctx): Promise<ToolResult> {
      if (!deps.bins.ffmpeg)
        return { ok: false, text: '', error: installHint('ffmpeg', deps.platform) }
      const o = asObject(input)
      const sources = linksFrom([o.urls, o.paths, o.url], true)
      if (!sources.length)
        return { ok: false, text: '', error: 'Give at least one video link or file.' }
      const opts: FrameOptions = {
        mode: str(o, 'mode') === 'scene' ? 'scene' : 'interval',
        everySeconds: Math.min(Math.max(num(o, 'everySeconds') ?? 2, 0.1), 600),
        sceneThreshold: Math.min(Math.max(num(o, 'sceneThreshold') ?? 0.3, 0.05), 0.9),
        maxFrames: Math.min(Math.max(Math.round(num(o, 'maxFrames') ?? 30), 1), 300),
        width: Math.min(Math.max(Math.round(num(o, 'width') ?? 720), 64), 1920)
      }
      const root = readRoot(ctx)
      const videos: {
        source: string
        frames: { path: string; artifactId: string; timeSeconds?: number }[]
        error?: string
      }[] = []
      const artifacts: ArtifactRef[] = []
      let index = 0
      for (const source of sources) {
        index++
        const label = `${String(index).padStart(2, '0')}-${slug(source.split(/[\\/]/).at(-1) || source, 30)}`
        try {
          let input: string
          if (/^https?:\/\//i.test(source)) {
            if (DIRECT_MEDIA.test(source) || !deps.bins.ytDlp) input = source
            else {
              ctx.log(`Downloading ${source}`)
              input = await ytDlpDownload(deps, source, await toolDir(ctx, 'downloads'), ctx)
            }
          } else {
            input = isAbsolute(source) ? source : await resolveInside(root, source)
            await stat(input).catch(() => {
              throw new Error(`Can’t find the file ${source}`)
            })
          }
          const out = await toolDir(ctx, 'frames', label)
          ctx.log(`Pulling frames from ${source}`)
          const res = await deps.run(
            deps.bins.ffmpeg,
            ffmpegFrameArgs(input, join(out, 'frame_%04d.jpg'), opts),
            {
              signal: ctx.signal,
              timeoutMs: 10 * 60_000
            }
          )
          const files = (await readdir(out)).filter((f) => extname(f) === '.jpg').sort()
          if (res.code !== 0 && !files.length)
            throw new Error(
              res.timedOut
                ? 'ffmpeg took too long.'
                : tail(res.stderr, 3) || 'ffmpeg couldn’t read that video'
            )
          if (!files.length) throw new Error('No frames came out of that video.')
          const frames = []
          for (const [i, f] of files.entries()) {
            const abs = join(out, f)
            const ref = await saveCopy(ctx, abs, `${label}-${f}`)
            artifacts.push(ref)
            frames.push({
              path: relative(root, abs),
              artifactId: ref.id,
              timeSeconds:
                opts.mode === 'interval' ? Math.round(i * opts.everySeconds * 100) / 100 : undefined
            })
          }
          videos.push({ source, frames })
        } catch (e) {
          if (ctx.signal.aborted) throw e
          videos.push({ source, frames: [], error: (e as Error).message })
        }
      }
      const total = videos.reduce((n, v) => n + v.frames.length, 0)
      if (!total)
        return {
          ok: false,
          text: '',
          json: { videos },
          error: videos.map((v) => `${v.source}: ${v.error}`).join('\n')
        }
      const text = [
        `Pulled ${total} frame${total === 1 ? '' : 's'} from ${videos.filter((v) => v.frames.length).length} video(s).`,
        ...videos.map((v) =>
          v.error
            ? `\n${v.source}: couldn’t read it (${v.error})`
            : `\n${v.source}:\n${v.frames.map((f) => `- ${f.path}${f.timeSeconds !== undefined ? ` (at ${f.timeSeconds}s)` : ''}`).join('\n')}`
        )
      ].join('\n')
      return { ok: true, text, json: { videos }, artifacts }
    }
  }
}
