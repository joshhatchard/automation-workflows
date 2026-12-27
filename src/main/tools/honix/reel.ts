import { copyFile, mkdir, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { ToolContext, ToolHandler, ToolResult } from '@shared/types'
import { BUILTIN_TOOL_DEFS } from '../builtin/definitions'
import { slug, toolDir } from '../builtin/deps'
import { asObject, str } from '../input'
import { readJsonFile, writeJsonFile } from '../json'
import { isTopicUsed, markTopicUsed } from './bank'
import { loadCast, speakerProblem } from './cast'
import { EngineError, jobError, reelEngine, type Job, type ReelEngine } from './client'
import type { HonixDeps } from './deps'

const MAX_WORDS = 130
const MAX_LINES = 14
/** Reel Engine's DIRECTION_MAX (storyboard.py); it cuts off anything longer. */
const MAX_DIRECTION = 2000

interface Shot {
  id: number | string
  text: string
  character: string
  set: string
  setting: string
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
  /** What a shot can be changed to. */
  cast: string[]
  sets: { id: string; label: string }[]
  props_library: { id: string }[]
  expressions: Record<string, string>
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

interface Pronunciation {
  word: string
  sound: string
}

/** The "word = sound" lines whose word the script uses. */
export function pronunciations(sayAs: string, script: string): Pronunciation[] {
  const used = new Set(script.toLowerCase().match(/[a-z0-9]+(?:['’][a-z0-9]+)*/g))
  return sayAs
    .split('\n')
    .filter((l) => l.trim())
    .map((line) => {
      const [, word, sound] = /^\s*([A-Za-z0-9'’]+)\s*=\s*(\S.*?)\s*$/.exec(line) ?? []
      if (!word || !sound)
        throw new Error(`Write each pronunciation as word = sound, not “${line.trim()}”.`)
      return { word, sound }
    })
    .filter((p) => used.has(p.word.toLowerCase()))
}

/** The direction on one line each, within the engine's limit. Whole lines are dropped, not words. */
function fitDirection(direction: string, ctx: ToolContext): string {
  const lines = direction
    .split('\n')
    .map((l) => l.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
  const all = lines.length
  while (lines.join('\n').length > MAX_DIRECTION) lines.pop()
  if (lines.length < all)
    ctx.log(
      `The scene plan was too long, so its last ${all - lines.length} lines are left out`,
      'warn'
    )
  return lines.join('\n')
}

/** The reel this step already made (so a retry continues it), or a new one. */
async function openReel(
  engine: ReelEngine,
  ctx: ToolContext,
  topic: string,
  sceneId: number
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
  const { id: reelId } = await engine.json<{ id: number | string }>('POST', '/api/reels', {
    title: topic.slice(0, 200),
    scene_id: sceneId
  })
  await writeJsonFile(file, { reelId })
  return reelId
}

async function makeVoice(engine: ReelEngine, path: string, say: Pronunciation[]): Promise<void> {
  const settled = () =>
    engine.wait('Building the voice', async () => {
      const now = await engine.json<Job>('GET', `${path}/voice/status`)
      if (now.status === 'failed') throw jobError('The voice', now)
      return now.status === 'idle' ? { value: true } : { job: now }
    })
  const get = () => engine.json<Voice>('GET', `${path}/voice`)
  // A build that failed last time is tried again below, so only wait for one that is running.
  const job = await engine.json<Job>('GET', `${path}/voice/status`)
  if (job.status === 'building') await settled()
  // Adding a pronunciation starts a build by itself, and the engine refuses anything else mid-build.
  for (const p of say) {
    await engine.json('POST', `${path}/voice/pronunciations`, { ...p, scope: 'reel' })
    await settled()
  }
  let voice = await get()
  if (!voice.built || voice.stale) {
    await engine.json('POST', `${path}/voice/build`)
    await settled()
    voice = await get()
    if (!voice.built) throw new Error('The voice stopped before it finished. Retry this step.')
  }
  if (!voice.approved) await engine.json('POST', `${path}/voice/approve`)
}

async function approveStoryboard(engine: ReelEngine, path: string): Promise<void> {
  const board = await engine.json<Storyboard>('POST', `${path}/storyboard/approve`)
  if (!board.approved) throw new Error('Reel Engine did not accept the storyboard approval.')
}

async function makeStoryboard(engine: ReelEngine, path: string, direction: string): Promise<void> {
  const get = () => engine.json<Storyboard>('GET', `${path}/storyboard`)
  const board = await get()
  const planning = board.plan_status.status === 'generating'
  if (board.approved && !board.stale && !board.needs_plan && !planning) return
  if (!planning && (board.needs_plan || board.plan_status.status === 'failed'))
    await engine.json('POST', `${path}/storyboard/generate`, direction ? { direction } : {})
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
      const say = pronunciations(str(o, 'sayAs') ?? '', script)
      const direction = fitDirection(str(o, 'direction') ?? '', ctx)
      if (await isTopicUsed(deps.dataDir, topic))
        return {
          ok: false,
          text: '',
          error: `“${topic}” has already been made. Retry the topic step.`
        }

      const engine = await reelEngine(deps, ctx, o.address)
      const cast = await loadCast(engine)
      const speakers = speakerProblem(script, cast)
      if (speakers) return { ok: false, text: '', error: speakers }
      const reelId = await openReel(engine, ctx, topic, cast.sceneId)
      const path = `/api/reels/${reelId}`
      const current = await engine.json<{ text: string }>('GET', `${path}/script`)
      if (current.text.trim() !== script)
        await engine.json('PUT', `${path}/script`, { text: script })
      await makeVoice(engine, path, say)
      await makeStoryboard(engine, path, direction)
      await render(engine, path)
      const out = await addEndCard(engine, path)

      ctx.log('Downloading the video')
      const video = join(await toolDir(ctx, 'video'), 'reel.mp4')
      await engine.download(`${path}/export/video.mp4`, video)
      const board = await engine.json<Storyboard>('GET', `${path}/storyboard`)
      const { shots } = board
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
        `Made the video (reel ${reelId}). A shot can be changed to:`,
        `- character: ${board.cast.join(', ')}`,
        `- set: ${board.sets.map((x) => `${x.id} (${x.label})`).join(', ')}`,
        `- props: ${board.props_library.map((x) => x.id).join(', ')}`,
        `- expression: ${Object.keys(board.expressions).join(', ')}`,
        'Frames:',
        ...frames.map((f) => {
          const shot = shots[f.shot - 1]!
          const cover = f.coverId ? `, cover choice ${f.coverId}` : ''
          return `- shot ${f.shot}${cover}, shows ${shot.character} in ${shot.setting}, says "${f.text}": ${f.path}`
        })
      ].join('\n')
      return { ok: true, text, json: { reelId, video, frames, unseen } }
    }
  }
}

interface Redo {
  reelId: unknown
  changes: { shot: number; body: Record<string, unknown> }[]
  done: boolean
}

/** What the check says should be seen, keeping only values the engine accepts. */
function shouldShow(show: unknown, board: Storyboard): Record<string, unknown> {
  const o = asObject(show)
  const body: Record<string, unknown> = {}
  for (const key of ['pose', 'screen_text', 'subject']) {
    const words = (str(o, key) ?? '').trim()
    if (words) body[key] = words
  }
  const character = board.cast.find((c) => c.toLowerCase() === str(o, 'character')?.toLowerCase())
  if (character) body.character = character
  const set = str(o, 'set') ?? ''
  if (board.sets.some((x) => x.id === set)) body.set = set
  const expression = str(o, 'expression') ?? ''
  if (Object.hasOwn(board.expressions, expression)) body.expression = expression
  const props = (Array.isArray(o.props) ? o.props : []).filter((p) =>
    board.props_library.some((x) => x.id === p)
  )
  if (props.length) body.props = props
  return body
}

/** One change per flagged shot: what should be seen, or a simpler shot when the picture is broken. */
function shotChanges(bad: unknown[], board: Storyboard): Redo['changes'] {
  const changes = new Map<number, Record<string, unknown>>()
  for (const flag of bad.map(asObject)) {
    const n = Number(flag.shot)
    const shot = board.shots[n - 1]
    if (!shot) continue
    const show = shouldShow(flag.show, board)
    changes.set(
      n,
      Object.keys(show).length
        ? show
        : { camera: shot.camera === 'Medium' ? 'Wide' : 'Medium', pose: 'standing' }
    )
  }
  return [...changes].map(([shot, body]) => ({ shot, body }))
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
      const earlier = await readJsonFile<Redo>(file)
      let redo = earlier?.reelId === reelId ? earlier : null
      if (!redo) {
        const board = await engine.json<Storyboard>('GET', `${path}/storyboard`)
        const changes = shotChanges(Array.isArray(check.bad) ? check.bad : [], board)
        if (changes.length) redo = { reelId, changes, done: false }
      }
      if (redo && !redo.done) {
        await writeJsonFile(file, redo)
        const { shots } = await engine.json<Storyboard>('GET', `${path}/storyboard`)
        for (const { shot, body } of redo.changes) {
          ctx.log(`Changing shot ${shot}`)
          await engine.json('PATCH', `${path}/storyboard/shots/${shots[shot - 1]!.id}`, body)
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
      const redone = redo?.changes.map((c) => c.shot) ?? []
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
