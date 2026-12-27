import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { makeCtx, NO_BINS } from '../test-utils'
import { isTopicUsed, markTopicUsed } from './bank'
import { reelEngineFixTool, reelEngineMakeTool, saveReelTool, scriptProblem } from './reel'
import type { Frame } from './reel'
import { fakeDeps, fakeEngine, KEY } from './test-fakes'

const input = { address: 'https://engine.test/', script: 'Line one\nLine two', topic: 'Socks' }
type Made = { reelId: number; video: string; frames: Frame[]; unseen: number[] }

async function setup(engine = fakeEngine()) {
  const deps = await fakeDeps({ fetch: engine.fetch })
  return { engine, deps, ...(await makeCtx()) }
}

describe('script check', () => {
  it('rejects long scripts and em dashes', () => {
    expect(scriptProblem('a\nb')).toBe('')
    expect(scriptProblem('word '.repeat(131))).toContain('131 words')
    expect(scriptProblem('a\n'.repeat(15))).toContain('15 lines')
    expect(scriptProblem('a \u2014 b')).toContain('em dash')
  })
})

describe('reel_engine_make', () => {
  it('makes the video and a frame for every shot', async () => {
    const { engine, deps, ctx, logs } = await setup()
    const r = await reelEngineMakeTool(deps).execute(input, ctx)
    const json = r.json as Made
    expect(await readFile(json.video, 'utf8')).toBe('mp4')
    expect(json.frames.map((f) => [f.shot, f.coverId])).toEqual([
      [1, 'hook'],
      [1, 'f1'],
      [2, undefined],
      [3, undefined]
    ])
    expect(json.unseen).toEqual([])
    for (const f of json.frames) expect(await readFile(f.path, 'utf8')).toBe('jpg')
    expect(engine.state.reelPatch).toEqual({ quote_character: 'Sam' })
    expect(engine.state.card).toBe(true)
    expect(logs).toContain('Rendering: Clips (1 of 3)')
    expect(JSON.stringify([r, logs])).not.toContain(KEY)
  })

  it('uses the engine’s frames without ffmpeg and says which shots it could not see', async () => {
    const engine = fakeEngine({ locked: false })
    const deps = await fakeDeps({ fetch: engine.fetch, bins: NO_BINS })
    const { ctx } = await makeCtx()
    const json = (await reelEngineMakeTool(deps).execute(input, ctx)).json as Made
    expect(json.unseen).toEqual([2, 3])
    expect(await readFile(json.frames[0]!.path, 'utf8')).toBe('small jpg')
    expect(engine.state.reelPatch).toEqual({})
  })

  it('carries on with the same reel after a failed render', async () => {
    const { engine, deps, ctx } = await setup()
    engine.state.failRender = true
    await expect(reelEngineMakeTool(deps).execute(input, ctx)).rejects.toThrow('The Mac is offline')
    expect((await reelEngineMakeTool(deps).execute(input, ctx)).ok).toBe(true)
    expect(engine.state.reels).toBe(1)
    expect(engine.calls.filter((c) => c.url.endsWith('/voice/build'))).toHaveLength(1)
  })

  it('explains a bad or missing key', async () => {
    const { deps, ctx } = await setup()
    const bad = { ...deps, reelEngineKey: async () => 'rek_wrong' }
    await expect(reelEngineMakeTool(bad).execute(input, ctx)).rejects.toThrow(
      'The key was not accepted. Add it in Settings'
    )
    const none = { ...deps, reelEngineKey: async () => null }
    await expect(reelEngineMakeTool(none).execute(input, ctx)).rejects.toThrow(
      'Add the Reel Engine key in Settings'
    )
  })

  it('says what is missing for the end card', async () => {
    const { deps, ctx } = await setup(fakeEngine({ endCard: 'needs_name' }))
    await expect(reelEngineMakeTool(deps).execute(input, ctx)).rejects.toThrow('startup name')
  })

  it('stops waiting when the run is stopped', async () => {
    const { engine, deps } = await setup()
    const stop = new AbortController()
    const { ctx } = await makeCtx({ signal: stop.signal })
    const tool = reelEngineMakeTool({
      ...deps,
      sleep: async () => {
        stop.abort()
        throw new Error('Stopped')
      }
    })
    await expect(tool.execute(input, ctx)).rejects.toThrow('Stopped')
    expect(engine.state.renders).toBe(0)
  })

  it('does not remake a used topic', async () => {
    const { engine, deps, ctx } = await setup()
    await markTopicUsed(deps.dataDir, { topic: 'socks', hook: '', date: 'd', folder: 'f' })
    const r = await reelEngineMakeTool(deps).execute(input, ctx)
    expect(r.error).toContain('already been made')
    expect(engine.calls).toHaveLength(0)
  })
})

describe('reel_engine_fix', () => {
  const check = (bad: number[], cover = 'f1') => ({
    framesSeen: 4,
    bad: bad.map((shot) => ({ shot, problem: 'cut off' })),
    cover
  })

  async function made() {
    const s = await setup()
    const reel = (await reelEngineMakeTool(s.deps).execute(input, s.ctx)).json
    const fix = await makeCtx()
    const run = (c: unknown) =>
      reelEngineFixTool(s.deps).execute({ address: input.address, reel, check: c }, fix.ctx)
    return { ...s, run }
  }

  it('redoes nothing when nothing was flagged, and sets the cover', async () => {
    const { engine, run } = await made()
    const r = await run(check([]))
    expect(r.text).toBe('No frames were flagged, so nothing was redone.')
    expect(engine.state.renders).toBe(1)
    expect(await readFile((r.json as { cover: string }).cover, 'utf8')).toBe('png f1')
  })

  it('simplifies flagged shots and renders once more, never twice', async () => {
    const { engine, run } = await made()
    expect((await run(check([2, 2, 99]))).json).toMatchObject({ redone: [2] })
    expect(engine.state.patches).toEqual([
      { shot: 's2', body: { camera: 'Medium', pose: 'standing' } }
    ])
    expect(engine.state.renders).toBe(2)
    await run(check([3]))
    expect(engine.state.patches).toHaveLength(1)
    expect(engine.state.renders).toBe(2)
  })

  it('finishes the same redo after a failed render', async () => {
    const { engine, run } = await made()
    engine.state.failRender = true
    await expect(run(check([1]))).rejects.toThrow('The Mac is offline')
    expect((await run(check([1]))).json).toMatchObject({ redone: [1] })
    expect(engine.state.fresh).toBe(true)
  })

  it('fails when the frames were never opened', async () => {
    const { run } = await made()
    expect((await run({ framesSeen: 0, bad: [], cover: '' })).ok).toBe(false)
  })
})

describe('save_reel', () => {
  it('writes the folder and library files, then marks the topic', async () => {
    const deps = await fakeDeps()
    const { ctx, saved, root } = await makeCtx()
    const video = join(root, 'v.mp4')
    await writeFile(video, 'mp4')
    const params = {
      video,
      cover: video,
      caption: 'Cap',
      topic: 'Sock tracker',
      outputDir: join(root, 'out')
    }
    const r = await saveReelTool(deps).execute(params, ctx)
    const folder = (r.json as { folder: string }).folder
    expect(folder).toMatch(/\d{4}-\d\d-\d\d-sock-tracker$/)
    expect((await readdir(folder)).sort()).toEqual(['caption.txt', 'cover.png', 'reel.mp4'])
    expect(saved.map((a) => a.name)).toEqual(['reel.mp4', 'cover.png', 'caption.txt'])
    expect(await isTopicUsed(deps.dataDir, 'Sock tracker')).toBe(true)
  })

  it('does not use up the topic when saving fails', async () => {
    const deps = await fakeDeps()
    const { ctx, root } = await makeCtx()
    const gone = join(root, 'gone.mp4')
    await expect(
      saveReelTool(deps).execute(
        { video: gone, cover: gone, caption: 'c', topic: 'T', outputDir: root },
        ctx
      )
    ).rejects.toThrow()
    expect(await isTopicUsed(deps.dataDir, 'T')).toBe(false)
  })
})
