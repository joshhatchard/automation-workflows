import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createEdge, createNode, createWorkflow } from '@shared/factory'
import { buildReelsWorkflow } from '@shared/templates/reels'
import { buildHonixBuild } from '@shared/templates/honix'
import type { AgentConfig, Run, RunEvent, Workflow, WorkflowNode } from '@shared/types'
import { DagRunEngine } from './engine'
import { answer, fakeTool, makeHarness, sleep, type Harness, type ScriptFn } from './testing'

let h: Harness
let engine: DagRunEngine
afterEach(async () => {
  await engine?.dispose()
  await h?.cleanup()
})

async function setup(opts: Parameters<typeof makeHarness>[0] = {}): Promise<void> {
  h = await makeHarness(opts)
  engine = new DagRunEngine(h.deps, { saveThrottleMs: 5 })
}

function agent(label: string, config: Partial<AgentConfig> = {}, taken: string[] = []) {
  return createNode('agent', {
    label,
    takenKeys: taken,
    config: {
      instructions: `You are ${label}.`,
      model: { provider: 'anthropic' },
      ...config
    }
  })
}

/** Linear chain: start -> ...nodes, returns the workflow and the start node. */
function chain(...nodes: WorkflowNode[]): { wf: Workflow; start: WorkflowNode } {
  const wf = createWorkflow('Test')
  const start = wf.nodes[0]!
  let prev = start
  nodes.forEach((n, i) => {
    n.position = { x: (i + 1) * 100, y: 0 }
    wf.nodes.push(n)
    wf.edges.push(createEdge(prev.id, n.id))
    prev = n
  })
  return { wf, start }
}

async function settle(runId: string): Promise<Run> {
  const run = await engine.whenSettled(runId)
  if (!run) throw new Error('run vanished')
  return run
}

function record(): RunEvent[] {
  const events: RunEvent[] = []
  engine.onEvent((e) => events.push(e))
  return events
}

describe('DagRunEngine', () => {
  it('succeeds when the Honix build queue is empty, skipping later steps by edge condition', async () => {
    await setup({
      tools: [
        fakeTool('honix_next_script', () => ({
          ok: true,
          text: 'No approved scripts. Run Honix scripts first.',
          json: { empty: true }
        }))
      ]
    })
    const workflow = buildHonixBuild()
    const run = await settle(
      await engine.start(workflow, {
        triggerInputs: { facts: 'facts', address: 'https://engine.test', folder: '/reels' }
      })
    )
    const next = workflow.nodes.find((node) => node.key === 'next_approved_script')!
    const cast = workflow.nodes.find((node) => node.key === 'get_the_cast')!
    expect(run.status).toBe('succeeded')
    expect(run.nodes[next.id]!.output?.text).toBe('No approved scripts. Run Honix scripts first.')
    expect(run.nodes[cast.id]!.status).toBe('skipped')
  })

  it('runs a linear workflow and saves the output', async () => {
    await setup({ script: answer('Ten great hooks') })
    const out = createNode('output', {
      label: 'Save',
      config: { template: '# Result\n\n{{steps.writer.text}}', fileName: 'result.md' }
    })
    const writer = agent('Writer', { inputTemplate: 'Topic: {{trigger.topic}}' })
    const { wf, start } = chain(writer, out)
    if (start.kind === 'trigger')
      start.config = {
        type: 'manual',
        inputs: [{ key: 'topic', label: 'Topic', type: 'text', required: true }]
      }
    const events = record()
    const runId = await engine.start(wf, { triggerInputs: { topic: 'design students' } })
    const run = await settle(runId)

    expect(run.status).toBe('succeeded')
    expect(run.nodes[start.id]!.output!.text).toBe('Topic: design students')
    expect(run.nodes[writer.id]!.resolvedInput).toEqual({
      system: 'You are Writer.',
      prompt: 'Topic: design students'
    })
    expect(run.nodes[writer.id]!.output!.text).toBe('Ten great hooks')
    expect(run.nodes[writer.id]!.usage?.costUsd).toBe(0.01)
    const art = run.nodes[out.id]!.output!.artifacts[0]!
    expect(art.name).toBe('result.md')
    expect(await h.artifacts.readText(art.id)).toBe('# Result\n\nTen great hooks')

    const types = events.filter((e) => 'nodeId' in e && e.nodeId === writer.id).map((e) => e.type)
    expect(types[0]).toBe('node.status')
    expect(types).toContain('node.input')
    expect(types).toContain('node.text')
    expect(types.slice(-2)).toEqual(['node.output', 'node.status'])
    expect(events.at(-1)).toMatchObject({ type: 'run.status', status: 'succeeded' })
    // The store has the final state too.
    await sleep(20)
    expect((await h.runs.get(runId))?.status).toBe('succeeded')
  })

  it('fails the start step when a required start input is missing', async () => {
    await setup()
    const { wf, start } = chain(agent('Writer'))
    if (start.kind === 'trigger')
      start.config = {
        type: 'manual',
        inputs: [{ key: 'niche', label: 'Your niche', type: 'text', required: true }]
      }
    const run = await settle(await engine.start(wf, {}))
    expect(run.status).toBe('failed')
    expect(run.nodes[start.id]!.error).toBe('Your niche is needed to start.')
  })

  it('fans in parent outputs as {{input}} and caps concurrency at 3', async () => {
    await setup({
      script: async function* (req) {
        await sleep(20)
        const text = `answer to ${req.system}`
        yield { type: 'done', text }
      }
    })
    const wf = createWorkflow('Fan')
    const start = wf.nodes[0]!
    const taken: string[] = [start.key]
    const branches = ['A', 'B', 'C', 'D'].map((l, i) => {
      const n = agent(l, {}, taken)
      taken.push(n.key)
      n.position = { x: 100, y: i * 100 }
      return n
    })
    const join_ = agent('Join', {}, taken)
    join_.position = { x: 200, y: 0 }
    wf.nodes.push(...branches, join_)
    for (const b of branches) wf.edges.push(createEdge(start.id, b.id), createEdge(b.id, join_.id))

    const run = await settle(await engine.start(wf))
    expect(run.status).toBe('succeeded')
    expect(h.scripted.maxActive).toBe(3)
    const prompt = run.nodes[join_.id]!.resolvedInput!.prompt!
    for (const l of ['A', 'B', 'C', 'D'])
      expect(prompt).toContain(`## ${l}\n\nanswer to You are ${l}.`)
  })

  it('pauses for a human step and carries on after the answer', async () => {
    await setup()
    const find = agent('Find', {
      model: { provider: 'mock' },
      outputFormat: 'json',
      jsonSchema: {
        type: 'object',
        properties: {
          reels: {
            type: 'array',
            items: { type: 'object', properties: { title: { type: 'string' } } }
          }
        }
      }
    })
    const pick = createNode('human', {
      label: 'Pick',
      config: {
        instructions: 'Pick from {{steps.find.json.reels.0.title}}',
        fields: [
          {
            key: 'picked',
            label: 'Picked',
            type: 'multichoice',
            required: true,
            optionsFrom: '{{steps.find.json.reels}}'
          },
          { key: 'count', label: 'How many', type: 'number' }
        ]
      }
    })
    const out = createNode('output', {
      label: 'Out',
      config: { template: '{{steps.pick.text}}', fileName: 'out.md' }
    })
    const { wf } = chain(find, pick, out)
    const events = record()
    const runId = await engine.start(wf)
    let run = await settle(runId)

    expect(run.status).toBe('waiting')
    const st = run.nodes[pick.id]!
    expect(st.status).toBe('waiting_input')
    expect(st.humanRequest?.instructions).toBe('Pick from example')
    expect(st.humanRequest?.fields[0]!.options).toEqual(['example'])
    expect(Object.keys(st.humanRequest!.upstream)).toEqual(['find'])
    expect(run.nodes[out.id]!.status).toBe('pending')
    expect(events.some((e) => e.type === 'node.waiting_input')).toBe(true)
    expect((await h.runs.get(runId))?.status).toBe('waiting')

    await expect(engine.submitHumanInput(runId, pick.id, {})).rejects.toThrow('Picked is required.')
    await engine.submitHumanInput(runId, pick.id, { picked: ['example'], count: '2' })
    run = await settle(runId)
    expect(run.status).toBe('succeeded')
    expect(run.nodes[pick.id]!.output).toMatchObject({
      text: 'Picked: example\nHow many: 2',
      json: { picked: ['example'], count: 2 }
    })
    expect(run.nodes[out.id]!.output!.text).toBe('Picked: example\nHow many: 2')
    await expect(engine.submitHumanInput(runId, pick.id, { picked: ['x'] })).rejects.toThrow(
      "isn't waiting"
    )
  })

  it('resumes a waiting run after the app restarts', async () => {
    await setup()
    const ask = createNode('human', { label: 'Ask' })
    const after = agent('After', { model: { provider: 'mock' } })
    const { wf } = chain(ask, after)
    const runId = await engine.start(wf)
    await settle(runId)
    await engine.dispose()

    engine = new DagRunEngine(h.deps, { saveThrottleMs: 5 })
    await engine.recover()
    expect((await engine.get(runId))?.status).toBe('waiting')
    await engine.submitHumanInput(runId, ask.id, { answer: 'Go' })
    const run = await settle(runId)
    expect(run.status).toBe('succeeded')
    expect(run.nodes[after.id]!.resolvedInput!.prompt).toContain('Your answer: Go')
  })

  it('skips steps after a failure but finishes other branches', async () => {
    await setup({
      script: async function* () {
        yield { type: 'error', message: 'Rate limited' }
      }
    })
    const wf = createWorkflow('Fail')
    const start = wf.nodes[0]!
    const bad = agent('Bad', {}, [start.key])
    const afterBad = createNode('output', { label: 'After bad', takenKeys: [bad.key] })
    const ok = createNode('output', {
      label: 'Fine',
      takenKeys: ['after_bad'],
      config: { fileName: 'fine.md' }
    })
    wf.nodes.push(bad, afterBad, ok)
    wf.edges.push(createEdge(start.id, bad.id), createEdge(bad.id, afterBad.id))
    wf.edges.push(createEdge(start.id, ok.id))

    const run = await settle(await engine.start(wf))
    expect(run.status).toBe('failed')
    expect(run.error).toBe('"Bad" failed: Rate limited')
    expect(run.nodes[bad.id]!.status).toBe('failed')
    expect(run.nodes[bad.id]!.logs.at(-1)).toMatchObject({
      level: 'error',
      message: 'Rate limited'
    })
    expect(run.nodes[afterBad.id]!.status).toBe('skipped')
    expect(run.nodes[ok.id]!.status).toBe('succeeded')
  })

  it('skips turned-off steps and still runs what comes after them', async () => {
    await setup()
    const off = agent('Off')
    off.disabled = true
    const out = createNode('output', { label: 'Out' })
    const { wf } = chain(off, out)
    const run = await settle(await engine.start(wf))
    expect(run.status).toBe('succeeded')
    expect(run.nodes[off.id]!.status).toBe('skipped')
    expect(run.nodes[out.id]!.status).toBe('succeeded')
    expect(h.scripted.requests).toHaveLength(0)
  })

  it('never runs notes and rejects loops', async () => {
    await setup()
    const a = agent('A')
    const b = agent('B', {}, ['a'])
    const { wf } = chain(a, b)
    wf.nodes.push(createNode('note', { label: 'Note', config: { text: 'hi' } }))
    wf.edges.push(createEdge(b.id, a.id))
    const run = await settle(await engine.start(wf))
    expect(run.status).toBe('failed')
    expect(run.error).toContain('loop back')
    expect(Object.keys(run.nodes)).toHaveLength(3) // start, a, b: no note
  })

  it('cancels a running run', async () => {
    await setup({
      script: async function* (_req, opts) {
        yield { type: 'text', delta: 'thinking...' }
        await new Promise<void>((r) => opts.signal.addEventListener('abort', () => r()))
        yield { type: 'error', message: 'Cancelled' }
      }
    })
    const slow = agent('Slow')
    const out = createNode('output', { label: 'Out' })
    const { wf } = chain(slow, out)
    const runId = await engine.start(wf)
    await sleep(10)
    expect((await engine.get(runId))?.nodes[slow.id]!.streamText).toBe('thinking...')
    await engine.cancel(runId)
    const run = await settle(runId)
    expect(run.status).toBe('cancelled')
    expect(run.nodes[slow.id]!.status).toBe('cancelled')
    expect(run.nodes[out.id]!.status).toBe('cancelled')
    await sleep(20)
    expect((await h.runs.get(runId))?.status).toBe('cancelled')
  })

  it('cancels a run that is waiting for the user', async () => {
    await setup()
    const ask = createNode('human', { label: 'Ask' })
    const { wf } = chain(ask)
    const runId = await engine.start(wf)
    await settle(runId)
    await engine.cancel(runId)
    const run = (await engine.get(runId))!
    expect(run.status).toBe('cancelled')
    expect(run.nodes[ask.id]!.humanRequest).toBeUndefined()
  })

  it('retries a failed step and everything after it', async () => {
    let fail = true
    await setup({
      script: async function* (req) {
        if (fail && req.system === 'You are Flaky.') {
          yield { type: 'error', message: 'Timed out' }
          return
        }
        yield { type: 'done', text: `ok: ${req.system}` }
      }
    })
    const flaky = agent('Flaky')
    const next = agent('Next', {}, ['flaky'])
    const { wf } = chain(flaky, next)
    const runId = await engine.start(wf)
    let run = await settle(runId)
    expect(run.status).toBe('failed')
    expect(run.nodes[next.id]!.status).toBe('skipped')

    fail = false
    await engine.retryNode(runId, flaky.id)
    run = await settle(runId)
    expect(run.status).toBe('succeeded')
    expect(run.error).toBeUndefined()
    expect(run.nodes[flaky.id]!.attempt).toBe(2)
    expect(run.nodes[flaky.id]!.logs.map((l) => l.message)).toContain('Retrying "Flaky".')
    expect(run.nodes[next.id]!.output!.text).toBe('ok: You are Next.')
    expect(h.scripted.requests).toHaveLength(3)
  })

  it('re-runs from a step, reusing earlier outputs', async () => {
    await setup({
      script: async function* (req) {
        yield { type: 'done', text: `v: ${req.prompt}` }
      }
    })
    const a = agent('A', { inputTemplate: 'first' })
    const b = agent('B', { inputTemplate: '{{steps.a.text}} then second' }, ['a'])
    const { wf } = chain(a, b)
    const first = await settle(await engine.start(wf))
    expect(first.status).toBe('succeeded')
    expect(h.scripted.requests).toHaveLength(2)

    const second = await settle(await engine.start(wf, { fromNodeId: b.id, reuseRunId: first.id }))
    expect(second.status).toBe('succeeded')
    expect(h.scripted.requests).toHaveLength(3) // only B ran again
    expect(second.nodes[a.id]!.output!.text).toBe('v: first')
    expect(second.nodes[a.id]!.logs.at(-1)!.message).toContain('earlier run')
    expect(second.nodes[b.id]!.output!.text).toBe('v: v: first then second')
  })

  it('runs tool steps with rendered params and saves the result', async () => {
    await setup({
      script: async function* () {
        yield { type: 'done', text: '{"urls":["https://a.example","https://b.example"]}' }
      },
      tools: [
        fakeTool('echo', async (input, ctx) => {
          const art = await ctx.saveArtifact({ name: 'frame.png', kind: 'image', content: 'png' })
          return { ok: true, text: `got ${JSON.stringify(input)}`, json: input, artifacts: [art] }
        }),
        fakeTool('broken', () => ({ ok: true, text: '' }), {
          available: false,
          reason: 'ffmpeg not found'
        })
      ]
    })
    const urls = agent('Urls', { outputFormat: 'json' })
    const tool = createNode('tool', {
      label: 'Echo',
      config: {
        toolId: 'echo',
        params: { urls: '{{steps.urls.json.urls}}', note: 'n={{steps.urls.json.urls.0}}' },
        saveAs: 'echo.txt'
      }
    })
    const { wf } = chain(urls, tool)
    const run = await settle(await engine.start(wf))
    expect(run.status).toBe('succeeded')
    expect(h.tools.calls[0]!.input).toEqual({
      urls: ['https://a.example', 'https://b.example'],
      note: 'n=https://a.example'
    })
    const out = run.nodes[tool.id]!.output!
    expect(out.artifacts.map((a) => a.name)).toEqual(['frame.png', 'echo.txt'])
    expect(run.nodes[tool.id]!.resolvedInput!.params!.note).toBe('n=https://a.example')

    const broken = createNode('tool', { label: 'Broken', config: { toolId: 'broken', params: {} } })
    const failed = await settle(await engine.start(chain(broken).wf))
    expect(failed.nodes[broken.id]!.error).toBe("broken isn't available: ffmpeg not found")
  })

  it('gives agents their tools and skills and records tool calls', async () => {
    const script: ScriptFn = async function* (_req, opts) {
      yield { type: 'tool_call', callId: 'c1', toolId: 'web_fetch', input: { url: 'x' } }
      const r = await opts.executeTool!('web_fetch', { url: 'x' })
      yield { type: 'tool_result', callId: 'c1', ok: r.ok, summary: r.content }
      const denied = await opts.executeTool!('file_write', {})
      yield { type: 'done', text: `${r.content} / ${denied.ok}` }
    }
    await setup({
      script,
      tools: [
        fakeTool('web_fetch', () => ({ ok: true, text: 'page text' }), { name: 'Fetch a page' }),
        fakeTool('file_write', () => ({ ok: true, text: 'wrote' }))
      ],
      skills: [
        {
          id: 'hooks',
          name: 'Hook writing',
          description: '',
          instructions: 'Open with a question.',
          source: 'builtin',
          updatedAt: ''
        }
      ]
    })
    const a = agent('Researcher', { tools: ['web_fetch', 'nope'], skills: ['hooks', 'missing'] })
    const run = await settle(await engine.start(chain(a).wf))
    const st = run.nodes[a.id]!
    expect(st.output!.text).toBe('page text / false')
    expect(h.scripted.requests[0]!.tools!.map((t) => t.id)).toEqual(['web_fetch'])
    expect(h.scripted.requests[0]!.system).toBe('You are Researcher.')
    expect(h.scripted.requests[0]!.skills).toEqual([
      {
        id: 'hooks',
        name: 'Hook writing',
        description: '',
        instructions: 'Open with a question.',
        path: undefined
      }
    ])
    expect(h.scripted.requests[0]!.cwd).toBe(join(h.deps.workRoot, run.id, 'researcher'))
    expect(st.toolCalls).toEqual([
      expect.objectContaining({ callId: 'c1', toolId: 'web_fetch', ok: true, summary: 'page text' })
    ])
    const warnings = st.logs.filter((l) => l.level === 'warn').map((l) => l.message)
    expect(warnings).toEqual([
      'The skill "missing" wasn\'t found, so it was left out.',
      'The tool "nope" wasn\'t found, so the agent can\'t use it.'
    ])
  })

  it('turns files an agent writes into artifacts', async () => {
    await setup({
      script: async function* (req) {
        await writeFile(join(req.cwd!, 'script.md'), '# Script')
        yield { type: 'done', text: 'Wrote it' }
      }
    })
    const a = agent('Writer', { saveAs: 'answer.md' })
    const run = await settle(await engine.start(chain(a).wf))
    const arts = run.nodes[a.id]!.output!.artifacts
    expect(arts.map((x) => [x.name, x.kind])).toEqual([
      ['answer.md', 'markdown'],
      ['script.md', 'markdown']
    ])
    const saved = await h.artifacts.get(arts[1]!.id)
    expect(await readFile(h.artifacts.absPath(saved!)!, 'utf8')).toBe('# Script')
  })

  it('checks JSON answers against the schema', async () => {
    await setup({
      script: async function* (_req, _o, call) {
        yield {
          type: 'done',
          text: call === 1 ? 'not json at all' : '```json\n{"reels": "nope"}\n```'
        }
      }
    })
    const schema = { type: 'object', properties: { reels: { type: 'array' } }, required: ['reels'] }
    const a = agent('Json', { outputFormat: 'json', jsonSchema: schema })
    const first = await settle(await engine.start(chain(a).wf))
    expect(first.nodes[a.id]!.error).toBe("The answer wasn't valid JSON.")
    const second = await settle(await engine.start(chain(a).wf))
    expect(second.nodes[a.id]!.error).toContain('reels should be array, not string.')
  })

  it('swaps every agent to the offline mock for a dry run', async () => {
    await setup()
    const a = agent('Real')
    const run = await settle(await engine.start(chain(a).wf, { dryRun: true }))
    expect(run.status).toBe('succeeded')
    expect(h.scripted.requests).toHaveLength(0)
    expect(run.workflow.nodes.find((n) => n.id === a.id)).toMatchObject({
      config: { model: { provider: 'mock' } }
    })
  })

  it('marks interrupted runs on recover and keeps waiting runs resumable', async () => {
    await setup()
    const { wf } = chain(agent('A'))
    const now = new Date().toISOString()
    const base = { workflowId: wf.id, workflow: wf, startedAt: now, trigger: 'manual' as const }
    const [s, a] = wf.nodes
    await h.runs.save({
      ...base,
      id: 'r1',
      status: 'running',
      nodes: {
        [s!.id]: { nodeId: s!.id, status: 'succeeded', toolCalls: [], logs: [], attempt: 1 },
        [a!.id]: { nodeId: a!.id, status: 'running', toolCalls: [], logs: [], attempt: 1 }
      }
    })
    await h.runs.save({
      ...base,
      id: 'r2',
      status: 'waiting',
      nodes: {
        [a!.id]: { nodeId: a!.id, status: 'waiting_input', toolCalls: [], logs: [], attempt: 1 }
      }
    })
    await engine.recover()
    const r1 = (await h.runs.get('r1'))!
    expect(r1.status).toBe('failed')
    expect(r1.error).toBe('App closed during the run.')
    expect(r1.nodes[a!.id]!.status).toBe('failed')
    expect((await h.runs.get('r2'))!.status).toBe('waiting')
  })

  it('follows only the connections whose condition is true', async () => {
    await setup({
      script: async function* () {
        yield { type: 'done', text: '{"approved": false, "score": 4}' }
      }
    })
    const wf = createWorkflow('Branch')
    const start = wf.nodes[0]!
    const judge = agent('Judge', { outputFormat: 'json' }, [start.key])
    const publish = createNode('output', {
      label: 'Publish',
      takenKeys: ['judge'],
      config: { template: 'publish {{input}}', fileName: 'publish.md' }
    })
    const afterPublish = createNode('output', {
      label: 'After publish',
      takenKeys: ['judge', 'publish'],
      config: { fileName: 'after.md' }
    })
    const rework = createNode('output', {
      label: 'Rework',
      takenKeys: ['judge', 'publish', 'after_publish'],
      config: { template: 'rework {{output}}', fileName: 'rework.md' }
    })
    const final = createNode('output', {
      label: 'Final',
      takenKeys: ['judge', 'publish', 'after_publish', 'rework'],
      config: { fileName: 'final.md' }
    })
    judge.position = { x: 100, y: 0 }
    publish.position = { x: 200, y: -100 }
    afterPublish.position = { x: 300, y: -100 }
    rework.position = { x: 200, y: 100 }
    final.position = { x: 400, y: 0 }
    wf.nodes.push(judge, publish, afterPublish, rework, final)
    wf.edges.push(
      createEdge(start.id, judge.id),
      { ...createEdge(judge.id, publish.id), condition: '{{output.json.approved}}' },
      createEdge(publish.id, afterPublish.id),
      {
        ...createEdge(judge.id, rework.id),
        condition: 'not {{output.json.approved}} and {{output.json.score}} < 5'
      },
      createEdge(afterPublish.id, final.id),
      createEdge(rework.id, final.id)
    )
    const run = await settle(await engine.start(wf))
    expect(run.status).toBe('succeeded')
    expect(run.nodes[publish.id]!.status).toBe('skipped')
    expect(run.nodes[publish.id]!.error).toBeUndefined()
    expect(run.nodes[publish.id]!.logs.at(-1)!.message).toContain('branch')
    expect(run.nodes[afterPublish.id]!.status).toBe('skipped')
    expect(run.nodes[rework.id]!.status).toBe('succeeded')
    // Final joins both branches but only gets the one that ran.
    expect(run.nodes[final.id]!.resolvedInput!.prompt).toBe('## Rework\n\nrework')
  })

  it('fails a step whose incoming condition is broken', async () => {
    await setup()
    const a = agent('A', { model: { provider: 'mock' } })
    const out = createNode('output', { label: 'Out', takenKeys: ['a'] })
    const { wf } = chain(a, out)
    wf.edges[1]!.condition = '{{output.json.x} > 2'
    const run = await settle(await engine.start(wf))
    expect(run.status).toBe('failed')
    expect(run.nodes[out.id]!.error).toBe(
      'The condition after "A" can\'t be read: A {{ has no closing }}.'
    )
  })

  it('logs time and cost when an agent finishes', async () => {
    await setup()
    const a = agent('Writer')
    const run = await settle(await engine.start(chain(a).wf))
    const last = run.nodes[a.id]!.logs.at(-1)!.message
    expect(last).toMatch(/^Took \d+(\.\d)?m?s · \$0\.010 · 1 in \/ 2 out tokens$/)
  })

  it('carries on past an optional step that fails', async () => {
    await setup({
      tools: [
        fakeTool('frames', () => ({ ok: true, text: '' }), {
          name: 'Frames',
          available: false,
          reason: 'ffmpeg not found'
        })
      ]
    })
    const wf = createWorkflow('Optional')
    const start = wf.nodes[0]!
    const frames = createNode('tool', {
      label: 'Frames',
      takenKeys: [start.key],
      config: { toolId: 'frames', params: {} }
    })
    frames.continueOnError = true
    const hooks = agent(
      'Hooks',
      { model: { provider: 'mock' }, inputTemplate: 'Frames: [{{steps.frames.text}}]' },
      ['frames']
    )
    const out = createNode('output', { label: 'Out', takenKeys: ['frames', 'hooks'] })
    frames.position = { x: 100, y: 0 }
    hooks.position = { x: 200, y: 0 }
    out.position = { x: 300, y: 0 }
    wf.nodes.push(frames, hooks, out)
    wf.edges.push(
      createEdge(start.id, frames.id),
      createEdge(frames.id, hooks.id),
      createEdge(frames.id, out.id),
      createEdge(hooks.id, out.id)
    )

    const run = await settle(await engine.start(wf))
    expect(run.status).toBe('succeeded')
    expect(run.error).toBeUndefined()
    const f = run.nodes[frames.id]!
    expect(f.status).toBe('failed')
    expect(f.error).toBe("Frames isn't available: ffmpeg not found")
    expect(f.output).toEqual({ text: '', artifacts: [] })
    expect(f.logs.at(-1)).toMatchObject({ level: 'warn' })
    expect(f.logs.at(-1)!.message).toContain('optional')
    const h = run.nodes[hooks.id]!
    expect(h.status).toBe('succeeded')
    expect(h.resolvedInput!.prompt).toBe('Frames: []')
    expect(h.logs.some((l) => l.message.includes('were empty'))).toBe(false)
    // {{input}} leaves the failed optional step out.
    expect(run.nodes[out.id]!.resolvedInput!.prompt).toMatch(/^## Hooks\n\n/)
  })

  it('runs the reels template end to end as a dry run', async () => {
    await setup({
      tools: [
        fakeTool('video_frames', () => ({ ok: true, text: '' }), {
          available: false,
          reason: 'ffmpeg not found'
        }),
        fakeTool('text_to_speech', () => ({ ok: true, text: 'voiceover.aiff' })),
        fakeTool('web_search', () => ({ ok: true, text: 'results' })),
        fakeTool('web_fetch', () => ({ ok: true, text: 'page' }))
      ]
    })
    const wf = buildReelsWorkflow()
    const key = (k: string): string => wf.nodes.find((n) => n.key === k)!.id
    const runId = await engine.start(wf, {
      dryRun: true,
      triggerInputs: { references: 'https://www.instagram.com/reel/abc', niche: 'design students' }
    })

    let run = await settle(runId)
    expect(run.status).toBe('waiting')
    const pick = run.nodes[key('pick_the_best_reels')]!
    expect(pick.humanRequest!.fields[0]!.options).toEqual(['example — example'])
    await engine.submitHumanInput(runId, pick.nodeId, { picked: ['example — example'] })

    run = await settle(runId)
    expect(run.status).toBe('waiting')
    // Frame extraction is optional in the template: without ffmpeg it fails and the run carries on.
    expect(run.nodes[key('extract_key_frames')]!.status).toBe('failed')
    expect(run.nodes[key('break_down_the_hooks')]!.status).toBe('succeeded')
    const choose = run.nodes[key('choose_hooks_to_film')]!
    expect(choose.status).toBe('waiting_input')
    await engine.submitHumanInput(runId, choose.nodeId, { hooks: 'Hook one\nHook two' })

    run = await settle(runId)
    expect(run.status).toBe('succeeded')
    const names = Object.values(run.nodes).flatMap(
      (n) => n.output?.artifacts.map((a) => a.name) ?? []
    )
    expect(names.sort()).toEqual(['content-pack.md', 'hook-breakdown.md', 'hooks.md', 'scripts.md'])
    const scripts = run.nodes[key('write_scripts')]!
    expect(scripts.resolvedInput!.prompt).toBe('Hook one\nHook two')
    const all = await h.artifacts.list({ runId })
    expect(all).toHaveLength(4)
  })
})
