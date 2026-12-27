import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { makeCtx } from '../test-utils'
import {
  checkHonixScriptsTool,
  failHonixScript,
  finishHonixBuildTool,
  hookBankTool,
  isTopicUsed,
  loadHonixScripts,
  markTopicUsed,
  nextHonixScriptTool,
  prepareHonixReviewTool,
  recoverHonixScripts,
  releaseHonixScript,
  resumeHonixScript,
  saveHonixChoices,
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

describe('build claims', () => {
  const choices = [
    { id: 'old', status: 'approved', topic: 'Same topic', hook: 'h', script: 'old', note: '' },
    { id: 'new', status: 'approved', topic: 'Same topic', hook: 'h', script: 'new', note: '' }
  ]

  it('makes approved duplicate topics unique before Reel Engine sees them', async () => {
    const deps = await fakeDeps()
    const saved = await saveHonixChoices(deps.dataDir, choices)
    expect(saved.map((entry) => entry.topic)).toEqual(['Same topic', 'Same topic (2)'])
  })

  it('claims the oldest once, returns it to its run, and blocks other runs', async () => {
    const deps = await fakeDeps()
    await saveHonixChoices(deps.dataDir, choices)
    const first = await nextHonixScriptTool(deps).execute(
      {},
      (await makeCtx({ runId: 'run-a' })).ctx
    )
    expect(first).toMatchObject({
      ok: true,
      json: { id: 'old', status: 'building', runId: 'run-a' }
    })
    const retry = await nextHonixScriptTool(deps).execute(
      {},
      (await makeCtx({ runId: 'run-a' })).ctx
    )
    expect(retry).toMatchObject({ ok: true, json: { id: 'old', status: 'building' } })
    const other = await nextHonixScriptTool(deps).execute(
      {},
      (await makeCtx({ runId: 'run-b' })).ctx
    )
    expect(other).toMatchObject({
      ok: false,
      error: 'Another reel is being built. Wait for it to finish.'
    })
  })

  it('does not claim in a dry run and says when the list is empty', async () => {
    const deps = await fakeDeps()
    await saveHonixChoices(deps.dataDir, choices)
    const dry = await nextHonixScriptTool(deps).execute({}, (await makeCtx({ dryRun: true })).ctx)
    expect(dry).toMatchObject({ ok: true, json: { id: 'old', dryRun: true } })
    expect((await loadHonixScripts(deps.dataDir))[0]).toMatchObject({ status: 'approved' })
    const emptyDeps = await fakeDeps()
    await expect(
      nextHonixScriptTool(emptyDeps).execute({}, (await makeCtx()).ctx)
    ).resolves.toMatchObject({
      ok: true,
      text: 'No approved scripts. Run Honix scripts first.',
      json: { empty: true }
    })
  })

  it('only changes the owning build across fail, release, resume, and recovery', async () => {
    const deps = await fakeDeps()
    await saveHonixChoices(deps.dataDir, choices)
    await nextHonixScriptTool(deps).execute({}, (await makeCtx({ runId: 'run-a' })).ctx)
    expect(await failHonixScript(deps.dataDir, 'run-b', 'no')).toBeUndefined()
    expect(await failHonixScript(deps.dataDir, 'run-a', 'render failed')).toMatchObject({
      status: 'failed',
      reason: 'render failed'
    })
    expect(await resumeHonixScript(deps.dataDir, 'run-a')).toMatchObject({ status: 'building' })
    const released = await releaseHonixScript(deps.dataDir, 'run-a')
    expect(released).toMatchObject({ status: 'approved' })
    expect(released?.runId).toBeUndefined()
    await nextHonixScriptTool(deps).execute({}, (await makeCtx({ runId: 'run-a' })).ctx)
    await recoverHonixScripts(deps.dataDir)
    expect((await loadHonixScripts(deps.dataDir))[0]).toMatchObject({
      status: 'failed',
      reason:
        'Flowboard closed while this was being built. Open that run and press Run again from here.'
    })
  })

  it('finishes idempotently, preserving a reel saved before a retry', async () => {
    const deps = await fakeDeps()
    await saveHonixChoices(deps.dataDir, choices)
    await nextHonixScriptTool(deps).execute({}, (await makeCtx({ runId: 'run-a' })).ctx)
    await failHonixScript(deps.dataDir, 'run-a', 'interrupted')
    const finish = finishHonixBuildTool(deps)
    const ctx = (await makeCtx()).ctx
    await finish.execute({ id: 'old', folder: '/reels/old' }, ctx)
    await saveHonixChoices(deps.dataDir, choices)
    await finish.execute({ id: 'old', folder: '/reels/old' }, ctx)
    const built = (await loadHonixScripts(deps.dataDir))[0]!
    expect(built).toMatchObject({
      status: 'built',
      folder: '/reels/old'
    })
    expect(built.reason).toBeUndefined()
  })
})
