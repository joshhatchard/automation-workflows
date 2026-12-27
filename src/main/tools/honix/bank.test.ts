import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { makeCtx } from '../test-utils'
import { hookBankTool, isTopicUsed, markTopicUsed } from './bank'
import { fakeDeps } from './test-fakes'

const videos = [
  { url: 'u1', account: 'a', opening: 'Real words.', openingSource: 'subtitles', multiple: 12 }
]

describe('hook bank and content map', () => {
  it('keeps the video’s own words, dedupes and survives between runs', async () => {
    const deps = await fakeDeps()
    const hooks = [
      { url: 'u1', pattern: 'shock', opening: 'Invented words.' },
      { url: 'not-a-video', pattern: 'x' }
    ]
    const first = await hookBankTool(deps).execute({ hooks, videos }, (await makeCtx()).ctx)
    expect(first.json).toMatchObject({ added: 1 })
    const again = await hookBankTool(deps).execute({ hooks, videos }, (await makeCtx()).ctx)
    expect(again.json).toMatchObject({ added: 0, hooks: [{ opening: 'Real words.' }] })
    expect(again.text).not.toContain('Invented')
  })

  it('remembers used topics, however they are written', async () => {
    const { dataDir } = await fakeDeps()
    await markTopicUsed(dataDir, { topic: 'Sock tracker', hook: '', date: 'd', folder: 'f' })
    expect(await isTopicUsed(dataDir, 'sock  tracker!')).toBe(true)
    expect(await isTopicUsed(dataDir, 'Spoon tracker')).toBe(false)
  })

  it('feeds approved voice examples and rejected notes back into the bank', async () => {
    const deps = await fakeDeps()
    const { text } = await hookBankTool(deps).execute({}, (await makeCtx()).ctx)
    expect(text).toContain('Approved voice examples')
    expect(text).toContain('Rejected scripts and notes')
    expect(text).not.toContain('Story shape')
  })

  it('refuses to overwrite a broken file', async () => {
    const deps = await fakeDeps()
    await writeFile(join(deps.dataDir, 'hook-bank.json'), '{nope')
    await expect(hookBankTool(deps).execute({ videos }, (await makeCtx()).ctx)).rejects.toThrow(
      'Couldn’t read'
    )
  })
})
