import { copyFile, mkdir, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { ToolContext, ToolHandler, ToolResult } from '@shared/types'
import { BUILTIN_TOOL_DEFS } from '../builtin/definitions'
import { slug, toolDir } from '../builtin/deps'
import { asObject, str } from '../input'
import { readJsonFile, writeJsonFile } from '../json'
import { isTopicUsed, markTopicUsed } from './bank'
import { EngineError, jobError, reelEngine, type Job, type ReelEngine } from './client'
import type { HonixDeps } from './deps'

const MAX_WORDS = 130
const MAX_LINES = 14

interface Shot {
  id: number | string
  text: string
  camera: string
  start: number
  duration: number
}

interface Storyboard {
  needs_plan: boolean
  approved: boolean
  stale: boolean
  plan_status: Job
  shots: Shot[]
}

interface Voice {
  built: boolean
  approved: boolean
  stale: boolean
}

interface Candidate {
  id: string
  t: number
  url: string
}

interface Export {
  cover: { candidates: Candidate[] }
  end_card: { state: string; message?: string }
}

export interface Frame {
  path: string
  /** 1-based, in video order. */
  shot: number
  text: string
  /** Set when this frame can be chosen as the cover. */
  coverId?: string
}

/** Plain-words problems with a script, or an empty string. */
export function scriptProblem(script: string): string {
  const lines = script.split('\n').filter((l) => l.trim())
  const words = lines.join(' ').split(/\s+/).filter(Boolean)
  if (!words.length) return 'The script is empty.'
  if (lines.length > MAX_LINES) return `The script has ${lines.length} lines (most ${MAX_LINES}).`
  if (words.length > MAX_WORDS) return `The script has ${words.length} words (most ${MAX_WORDS}).`
  if (script.includes('\u2014')) return 'The script has an em dash.'
  return ''
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false
  )
}

interface Character {
  scene_id: number
  name: string
  builtin: boolean
  locked: boolean
}

async function characters(engine: ReelEngine): Promise<Character[]> {
  return (await engine.json<{ characters: Character[] }>('GET', '/api/characters')).characters
}

const friendIn = (all: Character[], sceneId: number): Character | undefined =>
  all.find((c) => c.scene_id === sceneId && !c.builtin && c.locked)

/** A new reel, in a scene whose narrator and one other character both have a locked voice. */
async function createReel(engine: ReelEngine, topic: string): Promise<number | string> {
  const all = await characters(engine)
  const scene = all.find((c) => c.builtin && c.locked && friendIn(all, c.scene_id))?.scene_id
  const reel = await engine.json<{ id: number | string }>('POST', '/api/reels', {
    title: topic.slice(0, 200),
    ...(scene === undefined ? {} : { scene_id: scene })
  })
  return reel.id
}

/** The reel this step already made (so a retry continues it), or a new one. */
async function openReel(
  engine: ReelEngine,
  ctx: ToolContext,
  topic: string
): Promise<number | string> {
  const file = join(await toolDir(ctx), 'reel.json')
  const saved = await readJsonFile<{ reelId: number | string }>(file)
  if (saved) {
    try {
      await engine.json('GET', `/api/reels/${saved.reelId}`)
      ctx.log('Carrying on with the reel from last time')
      return saved.reelId
    } catch (e) {
      if (!(e instanceof EngineError) || e.status !== 404) throw e
    }
  }
  const reelId = await createReel(engine, topic)
  await writeJsonFile(file, { reelId })
  return reelId
}

/** Have a second locked voice read the friend's quoted words. */
async function castFriend(engine: ReelEngine, ctx: ToolContext, path: string): Promise<void> {
  const reel = await engine.json<{ scene_id: number; quote_character: string | null }>('GET', path)
  if (reel.quote_character) return
  const friend = friendIn(await characters(engine), reel.scene_id)
  if (friend) await engine.json('PATCH', path, { quote_character: friend.name })
  else ctx.log('No second locked voice was found for the friend', 'warn')
}

async function makeVoice(engine: ReelEngine, path: string): Promise<void> {
  let voice = await engine.json<Voice>('GET', `${path}/voice`)
  if (!voice.built || voice.stale) {
    const job = await engine.json<Job>('GET', `${path}/voice/status`)
    if (job.status !== 'building') await engine.json('POST', `${path}/voice/build`)
    await engine.wait('Building the voice', async () => {
      const now = await engine.json<Job>('GET', `${path}/voice/status`)
      if (now.status === 'failed') throw jobError('The voice', now)
      return now.status === 'idle' ? { value: true } : { job: now }
    })
    voice = await engine.json<Voice>('GET', `${path}/voice`)
    if (!voice.built) throw new Error('The voice stopped before it finished. Retry this step.')
  }
  if (!voice.approved) await engine.json('POST', `${path}/voice/approve`)
}

async function approveStoryboard(engine: ReelEngine, path: string): Promise<void> {
  const board = await engine.json<Storyboard>('POST', `${path}/storyboard/approve`)
  if (!board.approved) throw new Error('Reel Engine did not accept the storyboard approval.')
}

async function makeStoryboard(engine: ReelEngine, path: string): Promise<void> {
  const get = () => engine.json<Storyboard>('GET', `${path}/storyboard`)
  const board = await get()
  const planning = board.plan_status.status === 'generating'
  if (board.approved && !board.stale && !board.needs_plan && !planning) return
  if (!planning && (board.needs_plan || board.plan_status.status === 'failed'))
    await engine.json('POST', `${path}/storyboard/generate`, {})
  await engine.wait('Planning the shots', async () => {
    const now = await get()
    if (now.plan_status.status === 'failed') throw jobError('The storyboard', now.plan_status)
    if (now.plan_status.status !== 'idle') return { job: now.plan_status }
    if (now.needs_plan)
      throw new Error('The storyboard stopped before it finished. Retry this step.')
    return { value: true }
  })
  await approveStoryboard(engine, path)
}

async function render(engine: ReelEngine, path: string): Promise<void> {
  const get = () => engine.json<{ fresh: boolean; status: Job }>('GET', `${path}/render`)
  if ((await get()).fresh) return
  const job = await engine.json<Job>('GET', `${path}/render/status`)
  if (job.status !== 'generating') await engine.json('POST', `${path}/render`, {})
  await engine.wait('Rendering', async () => {
    const now = await engine.json<Job>('GET', `${path}/render/status`)
    if (now.status === 'failed') throw jobError('The render', now)
    return now.status === 'idle' ? { value: true } : { job: now }
  })
  if (!(await get()).fresh)
    throw new Error('The render stopped before it finished. Retry this step.')
}

/** Turn the end card on, wait for it, and return the finished export. */
async function addEndCard(engine: ReelEngine, path: string): Promise<Export> {
  await engine.json('PUT', `${path}/export/end-card`, { on: true })
  let rebuilt = false
  return engine.wait<Export>('Adding the end card', async () => {
    const out = await engine.json<Export>('GET', `${path}/export`)
    const card = out.end_card
    if (card.state === 'ready') return { value: out }
    if (card.state === 'needs_name')
      throw new Error(
        'Reel Engine needs the startup name for the end card. Add it there, then retry.'
      )
    if (card.state === 'failed') {
      if (rebuilt) throw new Error(`The end card failed: ${card.message ?? 'no reason given'}`)
      rebuilt = true
      await engine.json('POST', `${path}/export/end-card/build`)
    }
    return { job: { status: card.state } }
  })
}

/**
 * Still images an agent can open: every cover choice, plus every shot none of them lands in.
 * Cut full size from the video with ffmpeg; without it, only Reel Engine's small cover frames.
 */
async function saveFrames(
  deps: HonixDeps,
  engine: ReelEngine,
  ctx: ToolContext,
  video: string,
  shots: Shot[],
  candidates: Candidate[]
): Promise<{ frames: Frame[]; unseen: number[] }> {
  const dir = await toolDir(ctx, 'frames')
  const shotAt = (t: number): number =>
    Math.max(
      0,
      shots.findLastIndex((s) => s.start <= t)
    )
  const wanted = candidates.map((c) => ({
    t: c.t,
    shot: shotAt(c.t),
    coverId: c.id as string | undefined,
    url: c.url
  }))
  const covered = new Set(wanted.map((w) => w.shot))
  if (deps.bins.ffmpeg)
    for (const [i, s] of shots.entries())
      if (!covered.has(i))
        wanted.push({ t: s.start + s.duration / 2, shot: i, coverId: undefined, url: '' })

  const frames: Frame[] = []
  for (const w of wanted.sort((a, b) => a.t - b.t)) {
    const path = join(dir, `shot-${w.shot + 1}-${w.coverId ?? 'mid'}.jpg`)
    if (deps.bins.ffmpeg) {
      const res = await deps.run(
        deps.bins.ffmpeg,
        [
          '-v',
          'error',
          '-nostdin',
          '-y',
          '-ss',
          w.t.toFixed(3),
          '-i',
          video,
          '-frames:v',
          '1',
          '-vf',
          "scale='min(540,iw)':-2",
          path
        ],
        { signal: ctx.signal, timeoutMs: 60_000 }
      )
      if (res.code !== 0 || !(await exists(path)))
        throw new Error('ffmpeg couldn’t cut a frame from the video.')
    } else await engine.download(w.url, path)
    frames.push({ path, shot: w.shot + 1, text: shots[w.shot]?.text ?? '', coverId: w.coverId })
  }
  const seen = new Set(frames.map((f) => f.shot))
  const unseen = shots.map((_, i) => i + 1).filter((n) => !seen.has(n))
  return { frames, unseen }
}

export function reelEngineMakeTool(deps: HonixDeps): ToolHandler {
  return {
    definition: {
      ...BUILTIN_TOOL_DEFS.reel_engine_make,
      available: true,
      outputDescription: 'The reel’s id, the video file and still frames to check.'
    },
    async execute(input, ctx): Promise<ToolResult> {
      if (ctx.dryRun)
        return {
          ok: true,
          text: 'Dry run: no video was made.',
          json: { reelId: 0, video: '', frames: [], unseen: [] }
        }
      const o = asObject(input)
      const script = (str(o, 'script') ?? '').trim()
      const topic = (str(o, 'topic') ?? '').trim()
      const problem = scriptProblem(script)
      if (problem) return { ok: false, text: '', error: problem }
      if (!topic) return { ok: false, text: '', error: 'The reel has no topic.' }
      if (await isTopicUsed(deps.dataDir, topic))
        return {
          ok: false,
          text: '',
          error: `“${topic}” has already been made. Retry the topic step.`
        }

      const engine = await reelEngine(deps, ctx, o.address)
      const reelId = await openReel(engine, ctx, topic)
      const path = `/api/reels/${reelId}`
      const current = await engine.json<{ text: string }>('GET', `${path}/script`)
      if (current.text.trim() !== script)
        await engine.json('PUT', `${path}/script`, { text: script })
      await castFriend(engine, ctx, path)
      await makeVoice(engine, path)
      await makeStoryboard(engine, path)
      await render(engine, path)
      const out = await addEndCard(engine, path)

      ctx.log('Downloading the video')
      const video = join(await toolDir(ctx, 'video'), 'reel.mp4')
      await engine.download(`${path}/export/video.mp4`, video)
      const { shots } = await engine.json<Storyboard>('GET', `${path}/storyboard`)
      const { frames, unseen } = await saveFrames(
        deps,
        engine,
        ctx,
        video,
        shots,
        out.cover.candidates
      )
      if (unseen.length) ctx.log(`No frame for shot ${unseen.join(', ')} (install ffmpeg)`, 'warn')
      const text = [
        `Made the video (reel ${reelId}). Frames:`,
        ...frames.map(
          (f) =>
            `- shot ${f.shot}${f.coverId ? `, cover choice ${f.coverId}` : ''}, says "${f.text}": ${f.path}`
        )
      ].join('\n')
      return { ok: true, text, json: { reelId, video, frames, unseen } }
    }
  }
}

export function reelEngineFixTool(deps: HonixDeps): ToolHandler {
  return {
    definition: {
      ...BUILTIN_TOOL_DEFS.reel_engine_fix,
      available: true,
      outputDescription: 'The final video and cover files.'
    },
    async execute(input, ctx): Promise<ToolResult> {
      if (ctx.dryRun)
        return {
          ok: true,
          text: 'Dry run: nothing was redone.',
          // Not real files; later steps only need something in each field.
          json: { video: 'dry-run.mp4', cover: 'dry-run.png', redone: [] }
        }
      const o = asObject(input)
      const reelId = asObject(o.reel).reelId
      if (!reelId) return { ok: false, text: '', error: 'There is no reel to fix.' }
      const check = asObject(o.check)
      if (!check.framesSeen)
        return { ok: false, text: '', error: 'The frame check could not open any frames.' }

      const engine = await reelEngine(deps, ctx, o.address)
      const path = `/api/reels/${reelId}`
      // One redo round only, even if the frame check is run again.
      const file = join(await toolDir(ctx), 'redo.json')
      const earlier = await readJsonFile<{ reelId: unknown; shots: number[]; done: boolean }>(file)
      let redo = earlier?.reelId === reelId ? earlier : null
      if (!redo) {
        const flagged = (Array.isArray(check.bad) ? check.bad : []).map((b) =>
          Number(asObject(b).shot)
        )
        const { shots } = await engine.json<Storyboard>('GET', `${path}/storyboard`)
        const numbers = [...new Set(flagged)].filter((n) => shots[n - 1])
        if (numbers.length) redo = { reelId, shots: numbers, done: false }
      }
      if (redo && !redo.done) {
        await writeJsonFile(file, redo)
        const { shots } = await engine.json<Storyboard>('GET', `${path}/storyboard`)
        for (const n of redo.shots) {
          const shot = shots[n - 1]!
          ctx.log(`Making shot ${n} simpler`)
          await engine.json('PATCH', `${path}/storyboard/shots/${shot.id}`, {
            camera: shot.camera === 'Medium' ? 'Wide' : 'Medium',
            pose: 'standing'
          })
        }
        await approveStoryboard(engine, path)
        await render(engine, path)
        redo.done = true
        await writeJsonFile(file, redo)
      }

      const out = await addEndCard(engine, path)
      const cover = out.cover.candidates.find((c) => c.id === check.cover)
      if (cover) await engine.json('PUT', `${path}/export/cover`, { id: cover.id })
      else ctx.log('No cover frame was picked, so the hook frame is used', 'warn')
      ctx.log('Downloading the final video and cover')
      const dir = await toolDir(ctx, 'final')
      const final = { video: join(dir, 'reel.mp4'), cover: join(dir, 'cover.png') }
      await engine.download(`${path}/export/video.mp4`, final.video)
      await engine.download(`${path}/export/cover.png`, final.cover)
      const redone = redo?.shots ?? []
      const text = redone.length
        ? `Redid shot ${redone.join(', ')} and rendered again.`
        : 'No frames were flagged, so nothing was redone.'
      return { ok: true, text, json: { ...final, redone } }
    }
  }
}

export function saveReelTool(deps: HonixDeps): ToolHandler {
  return {
    definition: {
      ...BUILTIN_TOOL_DEFS.save_reel,
      available: true,
      outputDescription: 'The folder with the video, cover and caption (also in the Library).'
    },
    async execute(input, ctx): Promise<ToolResult> {
      if (ctx.dryRun) return { ok: true, text: 'Dry run: nothing was saved.', json: { folder: '' } }
      const o = asObject(input)
      const [video, cover, caption, topic, outputDir] = [
        'video',
        'cover',
        'caption',
        'topic',
        'outputDir'
      ].map((k) => (str(o, k) ?? '').trim())
      if (!video || !cover || !caption || !topic || !outputDir)
        return {
          ok: false,
          text: '',
          error: 'The video, cover, caption, topic and folder are all needed.'
        }
      const now = new Date()
      const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
        .map((n) => String(n).padStart(2, '0'))
        .join('-')
      const root = outputDir.replace(/^~(?=$|[\\/])/, homedir())
      const folder = join(root, `${day}-${slug(topic)}`)
      await mkdir(folder, { recursive: true })
      await copyFile(video, join(folder, 'reel.mp4'))
      await copyFile(cover, join(folder, 'cover.png'))
      await writeFile(join(folder, 'caption.txt'), `${caption}\n`, 'utf8')
      const artifacts = [
        await ctx.saveArtifact({
          name: 'reel.mp4',
          kind: 'video',
          mimeType: 'video/mp4',
          sourcePath: video
        }),
        await ctx.saveArtifact({
          name: 'cover.png',
          kind: 'image',
          mimeType: 'image/png',
          sourcePath: cover
        }),
        await ctx.saveArtifact({ name: 'caption.txt', kind: 'text', content: caption })
      ]
      // Last, so a run that fails anywhere earlier doesn't use up the topic.
      await markTopicUsed(deps.dataDir, {
        topic,
        hook: str(o, 'hook') ?? '',
        date: day,
        folder
      })
      return { ok: true, text: `Saved to ${folder}`, json: { folder }, artifacts }
    }
  }
}
