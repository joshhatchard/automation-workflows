import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ToolContext, ToolHandler, ToolResult } from '@shared/types'
import { toolDir } from '../builtin/deps'
import { BUILTIN_TOOL_DEFS } from '../builtin/definitions'
import { tail } from '../exec'
import { asObject } from '../input'
import { pause, type HonixDeps } from './deps'

const VIDEOS_PER_ACCOUNT = 30
const OUTLIER_MULTIPLE = 10
const MIN_RESULTS = 5
const MAX_RESULTS = 30
const WITH_OPENINGS = 5
const PAUSE_MS = 2000

export interface OutlierVideo {
  account: string
  title: string
  url: string
  views: number
  median: number
  multiple: number
  belowTenTimes: boolean
  /** The words the video really starts with (top videos only). */
  opening?: string
  openingSource?: 'subtitles' | 'title'
}

export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

/** Videos at 10x their account's median or more; if under 5, topped up with the next best. */
export function pickOutliers(videos: Omit<OutlierVideo, 'belowTenTimes'>[]): OutlierVideo[] {
  const ranked = [...videos]
    .sort((a, b) => b.multiple - a.multiple)
    .map((v) => ({ ...v, belowTenTimes: v.multiple < OUTLIER_MULTIPLE }))
  const real = ranked.filter((v) => !v.belowTenTimes).length
  return ranked.slice(0, Math.min(Math.max(real, MIN_RESULTS), MAX_RESULTS))
}

/** Account names from lines like "@name", "name" or a profile link. */
export function parseAccounts(value: unknown): string[] {
  const names = String(value ?? '')
    .split(/[\s,]+/)
    .map((s) =>
      s
        .replace(/^https?:\/\/(www\.)?tiktok\.com\//i, '')
        .replace(/^@/, '')
        .replace(/[/?].*$/, '')
    )
    .filter((s) => /^[A-Za-z0-9._]+$/.test(s))
  return [...new Set(names)]
}

/** The first spoken sentence from a WebVTT file (cues starting in the first 6 seconds). */
export function openingFromVtt(vtt: string): string {
  const words: string[] = []
  for (const block of vtt.replace(/\r/g, '').split('\n\n')) {
    const lines = block.split('\n')
    const at = lines.findIndex((l) => l.includes('-->'))
    if (at === -1) continue
    const start = lines[at]!.split('-->')[0]!.trim().split(':').map(Number)
    if (start.reduce((total, part) => total * 60 + part, 0) >= 6) break
    const text = lines.slice(at + 1).join(' ')
    words.push(
      ...text
        .replace(/<[^>]*>/g, '')
        .split(/\s+/)
        .filter(Boolean)
    )
  }
  const end = words.findIndex((w, i) => i >= 3 && /[.?!]$/.test(w))
  return words.slice(0, end === -1 ? 30 : Math.min(end + 1, 30)).join(' ')
}

export function tiktokOutliersTool(deps: HonixDeps): ToolHandler {
  const { ytDlp, uvx } = deps.bins
  // TikTok needs yt-dlp's browser impersonation, hence the extra when running through uvx.
  const command: [string, string[]] | null = ytDlp
    ? [ytDlp, []]
    : uvx
      ? [uvx, ['--from', 'yt-dlp[default,curl-cffi]', 'yt-dlp']]
      : null
  const missing =
    'Needs yt-dlp. Install it with Homebrew (brew install yt-dlp), then press Check again on the Tools page.'

  const ytdlp = (args: string[], ctx: ToolContext) =>
    deps.run(command![0], [...command![1], ...args], {
      signal: ctx.signal,
      timeoutMs: 3 * 60_000,
      maxOutput: 20 * 1024 * 1024
    })

  async function accountVideos(account: string, ctx: ToolContext) {
    const res = await ytdlp(
      [
        '--flat-playlist',
        '--playlist-end',
        String(VIDEOS_PER_ACCOUNT),
        '-J',
        `https://www.tiktok.com/@${account}`
      ],
      ctx
    )
    if (res.code !== 0) throw new Error(tail(res.stderr, 1) || 'yt-dlp failed')
    const list = (JSON.parse(res.stdout) as { entries?: Record<string, unknown>[] }).entries ?? []
    const videos = list.slice(0, VIDEOS_PER_ACCOUNT).flatMap((e) =>
      typeof e.url === 'string' && typeof e.view_count === 'number'
        ? [
            {
              // TikTok cuts `title` short; the description is the whole caption.
              title: String(e.description || e.title || '')
                .trim()
                .slice(0, 200),
              url: e.url,
              views: e.view_count
            }
          ]
        : []
    )
    const middle = videos.length ? median(videos.map((v) => v.views)) : 0
    if (!middle) throw new Error('no videos with view counts')
    return videos.map((v) => ({
      ...v,
      account,
      median: middle,
      multiple: Math.round((v.views / middle) * 10) / 10
    }))
  }

  /** Real opening words from TikTok's own subtitles, else the title. */
  async function addOpening(v: OutlierVideo, index: number, ctx: ToolContext): Promise<void> {
    const dir = await toolDir(ctx, 'subtitles', String(index))
    let opening = ''
    try {
      await ytdlp(
        [
          '--skip-download',
          '--write-subs',
          '--sub-langs',
          'eng.*,en.*',
          '-o',
          join(dir, 'video'),
          v.url
        ],
        ctx
      )
      const file = (await readdir(dir)).find((f) => f.endsWith('.vtt'))
      if (file) opening = openingFromVtt(await readFile(join(dir, file), 'utf8'))
    } catch (e) {
      if (ctx.signal.aborted) throw e
      ctx.log(`Couldn’t get subtitles for ${v.url}: ${(e as Error).message}`, 'warn')
    }
    v.opening = opening || v.title
    v.openingSource = opening ? 'subtitles' : 'title'
  }

  return {
    definition: {
      ...BUILTIN_TOOL_DEFS.tiktok_outliers,
      available: !!command,
      reason: command ? undefined : missing,
      outputDescription: 'Outlier videos, and the real opening words of the top five.'
    },
    async execute(input, ctx): Promise<ToolResult> {
      if (ctx.dryRun) return dryResult()
      if (!command) return { ok: false, text: '', error: missing }
      const accounts = parseAccounts(asObject(input).accounts)
      if (!accounts.length)
        return { ok: false, text: '', error: 'Add at least one TikTok account.' }
      const all: Omit<OutlierVideo, 'belowTenTimes'>[] = []
      const skipped: string[] = []
      for (const [i, account] of accounts.entries()) {
        if (i) await pause(deps, PAUSE_MS, ctx.signal)
        ctx.log(`Checking @${account} (${i + 1} of ${accounts.length})`)
        try {
          all.push(...(await accountVideos(account, ctx)))
        } catch (e) {
          if (ctx.signal.aborted) throw e
          skipped.push(`@${account}: ${(e as Error).message}`)
          ctx.log(`Skipped @${account}: ${(e as Error).message}`, 'warn')
        }
      }
      if (!all.length)
        return { ok: false, text: '', error: `No account could be read.\n${skipped.join('\n')}` }
      const videos = pickOutliers(all)
      const top = videos.slice(0, WITH_OPENINGS)
      for (const [i, v] of top.entries()) {
        await pause(deps, PAUSE_MS, ctx.signal)
        ctx.log(`Getting the opening words (${i + 1} of ${top.length})`)
        await addOpening(v, i, ctx)
      }
      const text = [
        ...videos.map(
          (v) =>
            `- ${v.multiple}x${v.belowTenTimes ? ' (below 10x)' : ''} @${v.account}: ${v.title || 'no title'} (${v.views} views, usual ${v.median}) ${v.url}`
        ),
        ...skipped.map((s) => `Skipped ${s}`)
      ].join('\n')
      return { ok: true, text, json: { videos, top, skipped } }
    }
  }
}

function dryResult(): ToolResult {
  const video: OutlierVideo = {
    account: 'example',
    title: 'Example video',
    url: 'https://www.tiktok.com/@example/video/1',
    views: 1000,
    median: 100,
    multiple: 10,
    belowTenTimes: false,
    opening: 'Example opening.',
    openingSource: 'title'
  }
  return {
    ok: true,
    text: 'Dry run: TikTok was not read.',
    json: { videos: [video], top: [video], skipped: [] }
  }
}
