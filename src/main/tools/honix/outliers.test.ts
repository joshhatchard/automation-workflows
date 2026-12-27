import { describe, expect, it } from 'vitest'
import { makeCtx, NO_BINS } from '../test-utils'
import { median, openingFromVtt, parseAccounts, pickOutliers, tiktokOutliersTool } from './outliers'
import type { OutlierVideo } from './outliers'
import { fakeDeps, fakeRun, url } from './test-fakes'

const video = (multiple: number) => ({
  account: 'a',
  title: 't',
  url: `u${multiple}`,
  views: multiple * 100,
  median: 100,
  multiple
})

const VTT = `WEBVTT

00:00:00.000 --> 00:00:01.500
I can't believe people

00:00:01.600 --> 00:00:03.000
don't know this. And then

00:00:09.000 --> 00:00:10.000
much later
`

describe('outlier maths', () => {
  it('uses the median, not the average', () => {
    expect(median([1, 100, 3])).toBe(3)
    expect(median([1, 3, 5, 1000])).toBe(4)
  })

  it('keeps everything at 10x or more', () => {
    const out = pickOutliers([10, 11, 12, 13, 14, 15, 9].map(video))
    expect(out.map((v) => v.multiple)).toEqual([15, 14, 13, 12, 11, 10])
    expect(out.every((v) => !v.belowTenTimes)).toBe(true)
  })

  it('tops up to five and labels the ones below 10x', () => {
    const out = pickOutliers([2, 30, 3, 4, 5, 1].map(video))
    expect(out.map((v) => [v.multiple, v.belowTenTimes])).toEqual([
      [30, false],
      [5, true],
      [4, true],
      [3, true],
      [2, true]
    ])
  })

  it('reads account names and links', () => {
    expect(parseAccounts('@one\nhttps://www.tiktok.com/@two?lang=en\none, three.x\n--bad')).toEqual(
      ['one', 'two', 'three.x']
    )
  })

  it('takes the first spoken sentence from subtitles', () => {
    expect(openingFromVtt(VTT)).toBe("I can't believe people don't know this.")
  })
})

describe('tiktok_outliers', () => {
  const tiktok = {
    accounts: { one: [100, 100, 100, 2000, 100], two: [10, 10, 50] },
    subtitles: { [url('one', 3)]: VTT }
  }

  it('skips a failing account and says where each opening came from', async () => {
    const run = fakeRun(tiktok)
    const tool = tiktokOutliersTool(await fakeDeps({ run: run.run }))
    const { ctx } = await makeCtx()
    const r = await tool.execute({ accounts: 'one\ngone\ntwo' }, ctx)
    expect(r.ok).toBe(true)
    const json = r.json as { videos: OutlierVideo[]; top: OutlierVideo[]; skipped: string[] }
    expect(json.skipped).toEqual(['@gone: ERROR: gone: This account does not exist'])
    expect(json.top[0]).toMatchObject({
      url: url('one', 3),
      multiple: 20,
      openingSource: 'subtitles',
      opening: "I can't believe people don't know this."
    })
    expect(json.top[1]).toMatchObject({ openingSource: 'title', opening: 'two video 2' })
    expect(json.videos).toHaveLength(5)
    expect(run.calls.filter((c) => c.includes('--write-subs'))).toHaveLength(5)
  })

  it('fails when no account can be read', async () => {
    const tool = tiktokOutliersTool(await fakeDeps({ run: fakeRun().run }))
    const r = await tool.execute({ accounts: 'gone' }, (await makeCtx()).ctx)
    expect(r).toMatchObject({ ok: false })
    expect(r.error).toContain('@gone')
  })

  it('runs yt-dlp through uvx when it is not installed', async () => {
    const run = fakeRun(tiktok)
    const bins = { ...NO_BINS, uvx: '/bin/uvx' }
    const tool = tiktokOutliersTool(await fakeDeps({ bins, run: run.run }))
    expect((await tool.execute({ accounts: 'one' }, (await makeCtx()).ctx)).ok).toBe(true)
    expect(run.calls[0]!.slice(0, 4)).toEqual([
      '/bin/uvx',
      '--from',
      'yt-dlp[default,curl-cffi]',
      'yt-dlp'
    ])
  })

  it('is unavailable without yt-dlp or uvx', async () => {
    const tool = tiktokOutliersTool(await fakeDeps({ bins: NO_BINS }))
    expect(tool.definition.available).toBe(false)
    expect(tool.definition.reason).toContain('yt-dlp')
  })

  it('stops when the run is stopped', async () => {
    const stop = new AbortController()
    const tool = tiktokOutliersTool(
      await fakeDeps({
        run: async () => {
          stop.abort()
          throw new Error('Stopped')
        }
      })
    )
    const { ctx } = await makeCtx({ signal: stop.signal })
    await expect(tool.execute({ accounts: 'one two' }, ctx)).rejects.toThrow('Stopped')
  })
})
