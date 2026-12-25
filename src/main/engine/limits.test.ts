import { afterEach, describe, expect, it } from 'vitest'
import { createEdge, createNode, createWorkflow } from '@shared/factory'
import type { AgentConfig, Workflow } from '@shared/types'
import { DagRunEngine, rateLimitDelay } from './engine'
import { makeHarness, sleep, type Harness, type ScriptFn } from './testing'

let h: Harness
let engine: DagRunEngine
afterEach(async () => {
  await engine?.dispose()
  await h?.cleanup()
})

async function setup(script: ScriptFn, resumeGraceMs = 0): Promise<void> {
  h = await makeHarness({ script })
  engine = new DagRunEngine(h.deps, { saveThrottleMs: 5, resumeGraceMs })
}

function oneAgent(config: Partial<AgentConfig> = {}): { wf: Workflow; id: string; outId: string } {
  const wf = createWorkflow('Limits')
  const start = wf.nodes[0]!
  const a = createNode('agent', {
    label: 'Writer',
    takenKeys: [start.key],
    position: { x: 100, y: 0 },
    config: { instructions: 'Write.', model: { provider: 'anthropic' }, ...config }
  })
  const out = createNode('output', {
    label: 'Out',
    takenKeys: ['writer'],
    position: { x: 200, y: 0 }
  })
  wf.nodes.push(a, out)
  wf.edges.push(createEdge(start.id, a.id), createEdge(a.id, out.id))
  return { wf, id: a.id, outId: out.id }
}

const limitThenOk = (retryAt?: () => string): ScriptFn =>
  async function* (_req, _opts, call) {
    if (call === 1) {
      yield { type: 'text', delta: 'Starting…' }
      yield {
        type: 'error',
        message: "You've hit your session limit.",
        code: 'usage_limit',
        retryAt: retryAt?.()
      }
      return
    }
    yield { type: 'done', text: 'Done after the reset' }
  }

describe('plan and rate limits', () => {
  it('pauses a step on a plan limit and carries on when you press Continue', async () => {
    await setup(limitThenOk(() => new Date(Date.now() + 3 * 3600_000).toISOString()))
    const { wf, id, outId } = oneAgent()
    const runId = await engine.start(wf)
    let run = (await engine.whenSettled(runId))!
    expect(run.status).toBe('waiting')
    const st = run.nodes[id]!
    expect(st.status).toBe('waiting_input')
    expect(st.error).toBeUndefined()
    expect(st.humanRequest!.instructions).toContain("You've hit your session limit.")
    expect(st.humanRequest!.instructions).toContain('tries this step again by itself at')
    expect(st.humanRequest!.fields[0]).toMatchObject({ type: 'confirm', label: 'Try again now' })
    expect(run.nodes[outId]!.status).toBe('pending')

    await engine.submitHumanInput(runId, id, {})
    run = (await engine.whenSettled(runId))!
    expect(run.status).toBe('succeeded')
    expect(run.nodes[id]!.output!.text).toBe('Done after the reset')
    expect(run.nodes[id]!.logs.map((l) => l.message)).toContain('Trying again.')
    expect(h.scripted.requests).toHaveLength(2)
  })

  it('tries again by itself at the reset time', async () => {
    await setup(limitThenOk(() => new Date(Date.now() + 30).toISOString()))
    const { wf, id } = oneAgent()
    const runId = await engine.start(wf)
    expect((await engine.whenSettled(runId))!.status).toBe('waiting')
    await sleep(150)
    const run = (await engine.whenSettled(runId))!
    expect(run.status).toBe('succeeded')
    expect(run.nodes[id]!.logs.map((l) => l.message)).toContain(
      'Trying again now that the plan has reset.'
    )
  })

  it('still tries again at the reset time after the app restarts', async () => {
    await setup(limitThenOk(() => new Date(Date.now() + 200).toISOString()))
    const { wf, id } = oneAgent()
    const runId = await engine.start(wf)
    const paused = (await engine.whenSettled(runId))!
    expect(paused.nodes[id]!.resumeAt).toBeTruthy()
    await engine.dispose() // "quit" before the reset

    engine = new DagRunEngine(h.deps, { saveThrottleMs: 5, resumeGraceMs: 0 })
    await engine.recover()
    expect((await engine.get(runId))!.status).toBe('waiting')
    await sleep(400)
    const run = (await engine.whenSettled(runId))!
    expect(run.status).toBe('succeeded')
    expect(run.nodes[id]!.resumeAt).toBeUndefined()
    expect(h.scripted.requests).toHaveLength(2)
  })

  it('asks for Continue when the reset time is unknown, and stopping clears the wait', async () => {
    await setup(limitThenOk())
    const { wf, id } = oneAgent()
    const runId = await engine.start(wf)
    const run = (await engine.whenSettled(runId))!
    expect(run.nodes[id]!.humanRequest!.instructions).toContain(
      'Press Continue to try this step again once your plan has reset.'
    )
    await engine.cancel(runId)
    expect((await engine.get(runId))!.status).toBe('cancelled')
  })

  it('waits and retries when the AI is busy (rate limit)', async () => {
    // A retryAt in the past waits the 1 s minimum, which keeps the test quick.
    await setup(async function* (_req, _opts, call) {
      if (call === 1) {
        yield {
          type: 'error',
          message: 'Too many requests.',
          code: 'rate_limit',
          retryAt: new Date(0).toISOString()
        }
        return
      }
      yield { type: 'done', text: 'ok' }
    })
    const { wf, id } = oneAgent()
    const run = (await engine.whenSettled(await engine.start(wf)))!
    expect(run.status).toBe('succeeded')
    expect(run.nodes[id]!.logs.some((l) => l.message.startsWith('The AI is busy right now'))).toBe(
      true
    )
    expect(h.scripted.requests).toHaveLength(2)
  })

  it('works out the wait before retrying', () => {
    const now = Date.parse('2026-01-01T00:00:00Z')
    expect(rateLimitDelay('2026-01-01T00:00:30Z', 1, now)).toBe(30_000)
    expect(rateLimitDelay('2025-12-31T00:00:00Z', 1, now)).toBe(1000)
    expect(rateLimitDelay('2026-01-02T00:00:00Z', 1, now)).toBe(300_000)
    expect(rateLimitDelay(undefined, 1, now)).toBe(15_000)
    expect(rateLimitDelay(undefined, 2, now)).toBe(30_000)
  })
})

describe('workflow default model', () => {
  it('uses the workflow default for steps set to inherit it', async () => {
    await setup(async function* () {
      yield { type: 'done', text: 'from default' }
    })
    const { wf, id } = oneAgent({ model: { provider: 'mock', inherit: true } })
    wf.defaultModel = { provider: 'anthropic', model: 'sonnet' }
    const run = (await engine.whenSettled(await engine.start(wf)))!
    expect(run.nodes[id]!.output!.text).toBe('from default')
    expect(h.scripted.requests[0]!.model).toBe('sonnet')
    expect(run.nodes[id]!.logs.map((l) => l.message)).toContain(
      "Using the workflow's default model: anthropic · sonnet."
    )
  })

  it('falls back to the app default from settings, and dry run still wins', async () => {
    await setup(async function* () {
      yield { type: 'done', text: 'x' }
    })
    await h.deps.providers.settings.set({ defaultProvider: 'anthropic', defaultModel: 'opus' })
    const { wf } = oneAgent({ model: { provider: 'mock', inherit: true } })
    await engine.whenSettled(await engine.start(wf))
    expect(h.scripted.requests[0]!.model).toBe('opus')
    await engine.whenSettled(await engine.start(wf, { dryRun: true }))
    expect(h.scripted.requests).toHaveLength(1)
  })
})
