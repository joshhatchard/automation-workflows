import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { makeCtx } from '../test-utils'
import {
  checkHonixScriptsTool,
  hookBankTool,
  isTopicUsed,
  markTopicUsed,
  prepareHonixReviewTool,
  saveHonixChoicesTool
} from './bank'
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

describe('script checkpoints', () => {
  const plans = [
    { id: 'one', title: 'One', premise: 'p1', topic: 't1', hook: 'h1' },
    { id: 'two', title: 'Two', premise: 'p2', topic: 't2', hook: 'h2' }
  ]
  const cast = { narrator: 'Main', others: ['Maya', 'Sam'] }
  const good = (id: string, script = 'Main: "Hello."') => ({ id, script, twistLine: '"Hello."' })

  it('canonicalises the first agent output and drops damaged or repeated scripts', async () => {
    const { ctx, logs } = await makeCtx({ runId: 'abcdefgh-1234' })
    const result = await checkHonixScriptsTool().execute(
      {
        scripts: [
          good('one'),
          good('one'),
          good('unknown'),
          { id: 'two', script: 'a — b', twistLine: 'a — b' }
        ],
        previous: plans,
        cast
      },
      ctx
    )
    expect(result.json).toEqual({
      scripts: [
        { ...plans[0], id: 'abcdefgh-one', script: 'Main: "Hello."', twistLine: 'Main: "Hello."' }
      ],
      forReader: [{ id: 'abcdefgh-one', script: 'Main: "Hello."' }]
    })
    expect(logs.join(' ')).toContain('Two: The script has an em dash.')
  })

  it('keeps prior checked scripts when a rewrite loses or damages them', async () => {
    const prior = [
      { id: 'abcdefgh-one', ...plans[0], script: 'Main: "Hello."', twistLine: 'Main: "Hello."' }
    ]
    const { ctx, logs } = await makeCtx({ runId: 'abcdefgh-1234' })
    const result = await checkHonixScriptsTool().execute(
      {
        scripts: [{ id: 'abcdefgh-one', script: 'Priya: "No."', twistLine: '"No."' }],
        previous: prior,
        cast
      },
      ctx
    )
    expect(result.json).toMatchObject({ scripts: prior })
    expect(logs.join(' ')).toContain('keeping the previous checked script')
  })

  it('parses string review counts and reports approval outcomes', async () => {
    const ctx = (await makeCtx()).ctx
    const review = await prepareHonixReviewTool().execute(
      { picks: [{ id: 'a' }, { id: 'b' }], scripts: [{ id: 'a' }, { id: 'b' }], count: '1' },
      ctx
    )
    expect((review.json as { scripts: unknown[] }).scripts).toHaveLength(1)
    const deps = await fakeDeps()
    const rejected = await saveHonixChoicesTool(deps).execute(
      { choices: [{ id: 'a', status: 'rejected', topic: 't', script: 's' }] },
      ctx
    )
    expect(rejected.text).toBe('Nothing was added. You rejected all 1.')
  })
})
