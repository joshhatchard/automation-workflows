import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findBinary } from './binaries'
import { ffmpegFrameArgs, videoDownloadTool, videoFramesTool } from './builtin/media'
import { textToSpeechTool } from './builtin/speech'
import { runProcess, type RunResult } from './exec'
import { makeCtx, NO_BINS } from './test-utils'

const ffmpeg = await findBinary('ffmpeg')

describe('video_frames', () => {
  it('builds interval and scene ffmpeg filters', () => {
    const base = { everySeconds: 2, sceneThreshold: 0.3, maxFrames: 10, width: 720 }
    const interval = ffmpegFrameArgs('in.mp4', 'out/%04d.jpg', { ...base, mode: 'interval' })
    expect(interval).toContain("fps=1/2,scale='min(720,iw)':-2")
    expect(interval.slice(-3)).toEqual(['-q:v', '3', 'out/%04d.jpg'])
    const scene = ffmpegFrameArgs('in.mp4', 'o.jpg', { ...base, mode: 'scene' })
    expect(scene.join(' ')).toContain('gt(scene\\,0.3)')
  })

  it('is unavailable without ffmpeg, with a plain reason', () => {
    const t = videoFramesTool({ bins: NO_BINS, fetch, run: runProcess, platform: 'darwin' })
    expect(t.definition.available).toBe(false)
    expect(t.definition.reason).toMatch(/brew install ffmpeg/)
    expect(
      videoDownloadTool({ bins: NO_BINS, fetch, run: runProcess, platform: 'linux' }).definition
        .reason
    ).toMatch(/yt-dlp/)
  })

  it.skipIf(!ffmpeg)('pulls real frames from a local video and saves them as images', async () => {
    const { ctx, saved } = await makeCtx()
    const video = join(ctx.workDir, '..', 'clip.mp4')
    await mkdir(ctx.workDir, { recursive: true })
    await runProcess(ffmpeg!, [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=4:size=320x240:rate=10',
      '-pix_fmt',
      'yuv420p',
      '-y',
      video
    ])
    const t = videoFramesTool({
      bins: { ...NO_BINS, ffmpeg },
      fetch,
      run: runProcess,
      platform: 'linux'
    })
    const res = await t.execute({ urls: '["clip.mp4"]', everySeconds: 1 }, ctx)
    expect(res.ok, res.error).toBe(true)
    expect(saved.length).toBe(4)
    expect(saved.every((a) => a.kind === 'image')).toBe(true)
    const v = (res.json as { videos: { frames: { path: string; timeSeconds: number }[] }[] })
      .videos[0]!
    expect(v.frames.map((f) => f.timeSeconds)).toEqual([0, 1, 2, 3])
    expect(v.frames[0]!.path).toMatch(/^step\/_tools\/frames\/01-clip-mp4\/frame_0001\.jpg$/)
  })

  it('downloads page links (from picked options) with yt-dlp before pulling frames', async () => {
    const calls: { cmd: string; args: string[] }[] = []
    const run = async (cmd: string, args: string[]): Promise<RunResult> => {
      calls.push({ cmd, args })
      return { code: 1, stdout: '', stderr: 'blocked', timedOut: false }
    }
    const t = videoFramesTool({
      bins: { ...NO_BINS, ffmpeg: '/bin/ffmpeg', ytDlp: '/bin/yt-dlp' },
      fetch,
      run: run as typeof runProcess,
      platform: 'linux'
    })
    const { ctx } = await makeCtx()
    const res = await t.execute({ urls: '["Reel one — https://www.instagram.com/reel/abc/"]' }, ctx)
    expect(res.ok).toBe(false)
    expect(calls[0]?.cmd).toBe('/bin/yt-dlp')
    expect(calls[0]?.args.at(-1)).toBe('https://www.instagram.com/reel/abc/')
  })

  it.skipIf(!ffmpeg)('reports a video it cannot read without failing the others', async () => {
    const { ctx } = await makeCtx()
    const t = videoFramesTool({
      bins: { ...NO_BINS, ffmpeg },
      fetch,
      run: runProcess,
      platform: 'linux'
    })
    const res = await t.execute({ urls: ['/does/not/exist.mp4'] }, ctx)
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/Can’t find/)
  })
})

describe('text_to_speech', () => {
  it('saves the script as text when no voice is installed', async () => {
    const t = textToSpeechTool({ bins: NO_BINS, fetch, run: runProcess, platform: 'linux' })
    expect(t.definition.stub).toBe(true)
    const { ctx, saved } = await makeCtx()
    const res = await t.execute({ text: 'Hello there' }, ctx)
    expect(res.ok).toBe(true)
    expect(res.json).toEqual({ stub: true })
    expect(saved[0]).toMatchObject({ kind: 'text', content: 'Hello there' })
  })

  it('uses the Mac say command and converts to m4a', async () => {
    const calls: { cmd: string; args: string[] }[] = []
    const run = async (cmd: string, args: string[]): Promise<RunResult> => {
      calls.push({ cmd, args })
      // Pretend to write the output file the command was asked for.
      const out = cmd === '/usr/bin/say' ? args[args.indexOf('-o') + 1]! : args.at(-1)!
      await writeFile(out, 'audio')
      return { code: 0, stdout: '', stderr: '', timedOut: false }
    }
    const t = textToSpeechTool({
      bins: { ...NO_BINS, say: '/usr/bin/say', afconvert: '/usr/bin/afconvert' },
      fetch,
      run: run as typeof runProcess,
      platform: 'darwin'
    })
    expect(t.definition.stub).toBe(false)
    const { ctx, saved } = await makeCtx()
    const res = await t.execute({ text: 'Hi', voice: 'Daniel' }, ctx)
    expect(res.ok, res.error).toBe(true)
    expect(calls[0]?.args.slice(0, 2)).toEqual(['-v', 'Daniel'])
    expect(calls[1]?.cmd).toBe('/usr/bin/afconvert')
    expect(saved[0]).toMatchObject({ kind: 'audio', mimeType: 'audio/mp4' })
  })

  it('rejects odd voice names', async () => {
    const t = textToSpeechTool({
      bins: { ...NO_BINS, say: '/usr/bin/say' },
      fetch,
      run: runProcess,
      platform: 'darwin'
    })
    const { ctx } = await makeCtx()
    const res = await t.execute({ text: 'Hi', voice: '-o /etc/x' }, ctx)
    expect(res.ok).toBe(false)
  })
})
