/** Fakes for the reel pipeline: yt-dlp, ffmpeg and a small in-memory Reel Engine. */
import { writeFile } from 'node:fs/promises'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RunResult } from '../exec'
import { fakeFetch, NO_BINS } from '../test-utils'
import type { HonixDeps } from './deps'

const ok = (stdout = ''): RunResult => ({ code: 0, stdout, stderr: '', timedOut: false })
const fail = (stderr: string): RunResult => ({ code: 1, stdout: '', stderr, timedOut: false })

export const url = (account: string, i: number): string =>
  `https://www.tiktok.com/@${account}/video/${i}`

export interface FakeTikTok {
  /** View counts per account; an account that isn't listed fails. */
  accounts: Record<string, number[]>
  subtitles?: Record<string, string>
}

export function fakeRun(tiktok: FakeTikTok = { accounts: {} }) {
  const calls: string[][] = []
  const run: HonixDeps['run'] = async (command, args) => {
    calls.push([command, ...args])
    const target = args.at(-1)!
    if (command.endsWith('ffmpeg')) {
      await writeFile(target, 'jpg')
      return ok()
    }
    if (args.includes('--write-subs')) {
      const vtt = tiktok.subtitles?.[target]
      const out = args[args.indexOf('-o') + 1]!
      if (vtt) await writeFile(`${out}.eng-US.vtt`, vtt)
      return ok()
    }
    const account = target.split('@')[1]!
    const views = tiktok.accounts[account]
    if (!views) return fail(`ERROR: ${account}: This account does not exist`)
    return ok(
      JSON.stringify({
        entries: views.map((view_count, i) => ({
          url: url(account, i),
          title: `${account} video ${i}`,
          view_count
        }))
      })
    )
  }
  return { run, calls }
}

export const KEY = 'rek_test_secret'

/**
 * Just enough of docs/AUTOMATION_API.md. Jobs finish after one "running" poll.
 * Set `failRender` to make the next render fail.
 */
export function fakeEngine(o: { locked?: boolean; endCard?: string } = {}) {
  const s = {
    reels: 0,
    script: '',
    building: false,
    built: false,
    voiceOk: false,
    planning: false,
    planned: false,
    boardOk: false,
    rendering: false,
    renders: 0,
    fresh: false,
    failRender: false,
    card: false,
    cover: 'hook',
    reel: {} as Record<string, unknown>,
    direction: undefined as unknown,
    said: [] as Record<string, unknown>[],
    patches: [] as { shot: string; body: Record<string, unknown> }[]
  }
  const shots = [0, 1, 2].map((i) => ({
    id: `s${i + 1}`,
    text: `Line ${i + 1}`,
    camera: 'Close up',
    character: 'Main',
    set: 'dorm',
    setting: 'Dorm room',
    start: i * 4,
    duration: 4
  }))
  const candidates = ['hook', 'f1'].map((id, i) => ({ id, t: i + 0.5, url: `/frames/${id}.jpg` }))
  const board = () => ({
    needs_plan: !s.planned,
    approved: s.boardOk,
    stale: false,
    plan_status: { status: s.planning ? 'generating' : 'idle' },
    cast: ['Main', 'Maya', 'Sam'],
    sets: [
      { id: 'dorm', label: 'Dorm room' },
      { id: 'library', label: 'Library' }
    ],
    props_library: [{ id: 'laptop' }],
    expressions: { tired: 'heavy lids' },
    shots
  })
  const json = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), { status })

  const { fetch, calls } = fakeFetch((address, init) => {
    const method = init?.method ?? 'GET'
    const path = new URL(address).pathname
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
    if (new Headers(init?.headers).get('Authorization') !== `Bearer ${KEY}`)
      return json({ error: 'wrong key' }, 401)
    if (path === '/api/characters')
      return json({
        characters: [
          { scene_id: 1, name: 'Solo', builtin: true, locked: true },
          { scene_id: 2, name: 'Main', builtin: true, locked: true },
          { scene_id: 2, name: 'Maya', description: 'glasses', builtin: false, locked: true },
          { scene_id: 2, name: 'Sam', builtin: false, locked: o.locked ?? true }
        ]
      })
    if (path === '/api/reels') {
      s.reels++
      s.reel = body
      return json({ id: 7 }, 201)
    }
    const at = path.replace('/api/reels/7', '')
    const call = `${method} ${at}`
    switch (call) {
      case 'GET ':
        return s.reels ? json({ id: 7, scene_id: 2 }) : json({ error: 'no reel' }, 404)
      case 'GET /script':
        return json({ text: s.script })
      case 'PUT /script':
        s.script = String(body.text)
        s.built = s.voiceOk = s.planned = s.boardOk = s.fresh = false
        return json({})
      case 'GET /voice':
        return json({ built: s.built, approved: s.voiceOk, stale: false })
      case 'POST /voice/pronunciations':
        if (s.building) return json({ error: 'wait for the voice to finish building' }, 409)
        s.said.push(body)
        // Like the real engine: missing takes start building straight away.
        if (!s.built) s.building = true
        return json({})
      case 'POST /voice/build':
        if (s.building) return json({ error: 'voice is already being built for this reel' }, 409)
        s.building = true
        return json({ status: 'building' }, 202)
      case 'GET /voice/status':
        if (!s.building) return json({ status: 'idle' })
        s.building = false
        s.built = true
        return json({ status: 'building', done: 1, total: 3 })
      case 'POST /voice/approve':
        s.voiceOk = true
        return json({})
      case 'GET /storyboard': {
        const now = board()
        if (s.planning) {
          s.planning = false
          s.planned = true
        }
        return json(now)
      }
      case 'POST /storyboard/generate':
        s.planning = true
        s.direction = body.direction
        return json({}, 202)
      case 'POST /storyboard/approve':
        s.boardOk = true
        return json(board())
      case 'GET /render':
        return json({ fresh: s.fresh, status: { status: 'idle' } })
      case 'POST /render':
        s.rendering = true
        s.renders++
        return json({}, 202)
      case 'GET /render/status': {
        if (!s.rendering) return json({ status: 'idle' })
        s.rendering = false
        if (s.failRender) {
          s.failRender = false
          return json({ status: 'failed', kind: 'offline', message: 'ssh failed' })
        }
        s.fresh = true
        return json({
          status: 'generating',
          step: 'clips',
          steps: [{ id: 'clips', label: 'Clips', state: 'running', done: 1, total: 3 }]
        })
      }
      case 'PUT /export/end-card':
        s.card = true
        return json({})
      case 'GET /export':
        return json({
          cover: { candidates },
          end_card: { state: s.card ? (o.endCard ?? 'ready') : 'off' }
        })
      case 'PUT /export/cover':
        s.cover = String(body.id)
        return json({})
      case 'GET /export/video.mp4':
        return new Response('mp4')
      case 'GET /export/cover.png':
        return new Response(`png ${s.cover}`)
    }
    if (at.startsWith('/storyboard/shots/')) {
      s.patches.push({ shot: at.split('/').at(-1)!, body })
      s.boardOk = s.fresh = false
      return json(board())
    }
    if (path.startsWith('/frames/')) return new Response('small jpg')
    return json({ error: `unexpected ${call}` }, 404)
  })
  return { state: s, fetch, calls }
}

export async function fakeDeps(over: Partial<HonixDeps> = {}): Promise<HonixDeps> {
  return {
    bins: { ...NO_BINS, ytDlp: '/bin/yt-dlp', ffmpeg: '/bin/ffmpeg' },
    fetch: fakeEngine().fetch,
    run: fakeRun().run,
    platform: 'darwin',
    dataDir: await mkdtemp(join(tmpdir(), 'flowboard-reels-')),
    reelEngineKey: async () => KEY,
    sleep: async () => {},
    ...over
  }
}
