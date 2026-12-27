// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Run } from '@shared/types'
import { createWorkflow } from '@shared/factory'
import { createMockApi } from '@/lib/mock-api'

const mock = vi.hoisted(() => ({ api: null as unknown as ReturnType<typeof createMockApi> }))
vi.mock('@/lib/api', () => ({
  get api() {
    return mock.api
  }
}))
const { applyRunEvent, mergeHistory, setRunNotifier, useRunStore } = await import('./run-store')
const { eventsToWaiting, makeRun, makeWorkflow, stepId } = await import('@/run/test-fixtures')

const initial = useRunStore.getState()

beforeEach(() => {
  mock.api = createMockApi()
  useRunStore.setState({ ...initial, runs: {}, history: {}, dryRunIds: [], dryRun: false })
  setRunNotifier(() => {})
})

describe('applyRunEvent', () => {
  it('streams text and stores output', () => {
    const wf = createWorkflow()
    let run: Run = {
      id: 'r',
      workflowId: wf.id,
      workflow: wf,
      status: 'running',
      startedAt: 'x',
      nodes: {},
      trigger: 'manual'
    }
    run = applyRunEvent(run, {
      type: 'node.status',
      runId: 'r',
      nodeId: 'n',
      status: 'running',
      at: 't'
    })
    run = applyRunEvent(run, { type: 'node.text', runId: 'r', nodeId: 'n', delta: 'he' })
    run = applyRunEvent(run, { type: 'node.text', runId: 'r', nodeId: 'n', delta: 'llo' })
    expect(run.nodes.n?.streamText).toBe('hello')
    run = applyRunEvent(run, {
      type: 'node.output',
      runId: 'r',
      nodeId: 'n',
      output: { text: 'hello', artifacts: [] }
    })
    run = applyRunEvent(run, {
      type: 'node.status',
      runId: 'r',
      nodeId: 'n',
      status: 'succeeded',
      at: 't2'
    })
    expect(run.nodes.n?.status).toBe('succeeded')
    expect(run.nodes.n?.output?.text).toBe('hello')
  })

  it('pauses on a human step and clears the request once answered', () => {
    const wf = makeWorkflow()
    const human = stepId(wf, 'Pick ideas')
    let run = eventsToWaiting(wf).reduce(applyRunEvent, makeRun(wf))
    expect(run.status).toBe('waiting')
    expect(run.nodes[human]?.humanRequest?.fields[0]?.options).toHaveLength(3)
    run = applyRunEvent(run, {
      type: 'node.status',
      runId: run.id,
      nodeId: human,
      status: 'running',
      at: '2026-12-25T10:02:00Z'
    })
    expect(run.nodes[human]?.humanRequest).toBeUndefined()
  })

  it('starts a retried step clean, as a new attempt', () => {
    let run = makeRun()
    const at = (s: string): string => `2026-12-25T10:00:0${s}Z`
    const status = (s: 'running' | 'failed' | 'pending', t: string): void => {
      run = applyRunEvent(run, {
        type: 'node.status',
        runId: run.id,
        nodeId: 'n',
        status: s,
        at: at(t)
      })
    }
    status('running', '1')
    run = applyRunEvent(run, {
      type: 'node.log',
      runId: run.id,
      nodeId: 'n',
      entry: { at: at('1'), level: 'error', message: 'old' }
    })
    run = applyRunEvent(run, {
      type: 'node.output',
      runId: run.id,
      nodeId: 'n',
      output: { text: 'old answer', artifacts: [] }
    })
    status('failed', '2')
    status('pending', '3')
    expect(run.nodes.n).toMatchObject({ status: 'pending', attempt: 2, logs: [], toolCalls: [] })
    expect(run.nodes.n?.output).toBeUndefined()
    expect(run.nodes.n?.error).toBeUndefined()
    expect(run.nodes.n?.finishedAt).toBeUndefined()
    status('running', '4')
    expect(run.nodes.n).toMatchObject({ attempt: 2, startedAt: at('4'), status: 'running' })
    // a retry that skips pending is caught too
    status('failed', '5')
    status('running', '6')
    expect(run.nodes.n).toMatchObject({ attempt: 3, startedAt: at('6'), logs: [] })
  })

  it('records the run finish time and adds late artifacts to the output', () => {
    let run = makeRun()
    run = applyRunEvent(run, {
      type: 'node.output',
      runId: run.id,
      nodeId: 'n',
      output: { text: 'x', artifacts: [] }
    })
    const artifact = { id: 'a1', name: 'script.md', kind: 'markdown' as const }
    run = applyRunEvent(run, { type: 'artifact.created', runId: run.id, nodeId: 'n', artifact })
    run = applyRunEvent(run, { type: 'artifact.created', runId: run.id, nodeId: 'n', artifact })
    expect(run.nodes.n?.output?.artifacts).toEqual([artifact])
    run = applyRunEvent(run, { type: 'run.status', runId: run.id, status: 'succeeded', at: 'end' })
    expect(run.finishedAt).toBe('end')
  })
})

describe('mergeHistory', () => {
  it('prefers the live copy and sorts newest first', () => {
    const old = makeRun(makeWorkflow(), { id: 'old', startedAt: '2026-12-24T10:00:00Z' })
    const live = makeRun(old.workflow, { id: 'new', startedAt: '2026-12-25T10:00:00Z' })
    const wid = old.workflowId
    const stored = [
      {
        id: 'old',
        workflowId: wid,
        status: 'succeeded' as const,
        startedAt: old.startedAt,
        artifactCount: 2
      },
      {
        id: 'new',
        workflowId: wid,
        status: 'queued' as const,
        startedAt: live.startedAt,
        artifactCount: 0
      }
    ]
    const merged = mergeHistory(wid, stored, { new: live })
    expect(merged.map((r) => [r.id, r.status])).toEqual([
      ['new', 'running'],
      ['old', 'succeeded']
    ])
  })
})

describe('useRunStore', () => {
  it('starts a dry run, makes it active and loads it', async () => {
    const wf = makeWorkflow()
    const run = makeRun(wf)
    mock.api = createMockApi({ runs: [run] })
    const start = vi.fn(async () => run.id)
    mock.api.runs.start = start
    useRunStore.getState().setDryRun(true)
    const id = await useRunStore.getState().start(wf.id, { niche: 'desk setups' })
    expect(start).toHaveBeenCalledWith(wf.id, {
      triggerInputs: { niche: 'desk setups' },
      dryRun: true
    })
    const s = useRunStore.getState()
    expect(id).toBe(run.id)
    expect(s.activeRunId).toBe(run.id)
    expect(s.runs[run.id]?.workflowId).toBe(wf.id)
    expect(s.dryRunIds).toEqual([run.id])
    await vi.waitFor(() => expect(useRunStore.getState().history[wf.id]).toHaveLength(1))
  })

  it('says so in plain words when a run cannot start', async () => {
    mock.api.runs.start = async () => {
      throw new Error('Workflow not found')
    }
    expect(await useRunStore.getState().start('nope')).toBeNull()
    expect(useRunStore.getState().error).toBe("Couldn't start the run: Workflow not found")
  })

  it('stops the active run', async () => {
    const cancel = vi.fn(async () => {})
    mock.api.runs.cancel = cancel
    useRunStore.setState({ activeRunId: 'run-1' })
    await useRunStore.getState().stop()
    expect(cancel).toHaveBeenCalledWith('run-1')
  })

  it('opens "Your turn" only for a waiting step, submits, and closes', async () => {
    const wf = makeWorkflow()
    const human = stepId(wf, 'Pick ideas')
    useRunStore.setState({ runs: { 'run-1': makeRun(wf) }, activeRunId: 'run-1' })
    for (const e of eventsToWaiting(wf)) useRunStore.getState().handle(e)
    expect(useRunStore.getState().openHumanInput(stepId(wf, 'Find ideas'))).toBe(false)
    expect(useRunStore.getState().openHumanInput(human)).toBe(true)
    expect(useRunStore.getState().humanInput).toEqual({ runId: 'run-1', nodeId: human })

    const submit = vi.fn(async () => {})
    mock.api.runs.submitHumanInput = submit
    await useRunStore.getState().submitHumanInput({ picks: ['Desk setup'] })
    expect(submit).toHaveBeenCalledWith('run-1', human, { picks: ['Desk setup'] })
    expect(useRunStore.getState().humanInput).toBeNull()
  })

  it('closes the panel when the step stops waiting', () => {
    const wf = makeWorkflow()
    const human = stepId(wf, 'Pick ideas')
    useRunStore.setState({ runs: { 'run-1': makeRun(wf) }, activeRunId: 'run-1' })
    for (const e of eventsToWaiting(wf)) useRunStore.getState().handle(e)
    useRunStore.getState().openHumanInput(human)
    useRunStore.getState().handle({
      type: 'node.status',
      runId: 'run-1',
      nodeId: human,
      status: 'cancelled',
      at: 'x'
    })
    expect(useRunStore.getState().humanInput).toBeNull()
  })

  it('notifies once when a step needs the user', () => {
    const wf = makeWorkflow()
    const notices: string[] = []
    setRunNotifier((n) => notices.push(n.title))
    useRunStore.setState({ runs: { 'run-1': makeRun(wf) } })
    for (const e of eventsToWaiting(wf)) useRunStore.getState().handle(e)
    expect(notices).toEqual(['Your turn: Pick ideas'])
  })

  it('loads an unknown run and replays events that arrived meanwhile', async () => {
    const wf = makeWorkflow()
    const agent = stepId(wf, 'Find ideas')
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    mock.api = createMockApi({ runs: [makeRun(wf)] })
    const get = mock.api.runs.get
    mock.api.runs.get = async (id) => {
      await gate
      return get(id)
    }
    const s = useRunStore.getState()
    s.handle({ type: 'run.started', runId: 'run-1', workflowId: wf.id, at: 'x' })
    s.handle({ type: 'node.status', runId: 'run-1', nodeId: agent, status: 'running', at: 'y' })
    s.handle({ type: 'node.text', runId: 'run-1', nodeId: agent, delta: 'dup' })
    release()
    await vi.waitFor(() => expect(useRunStore.getState().runs['run-1']).toBeDefined())
    const node = useRunStore.getState().runs['run-1']!.nodes[agent]
    expect(node?.status).toBe('running')
    expect(node?.streamText ?? '').toBe('')
  })

  it('follows a run started in main for the workflow open on the canvas', async () => {
    const wf = makeWorkflow()
    const older = makeRun(wf, { id: 'older' })
    const newest = makeRun(wf, { id: 'newest' })
    mock.api = createMockApi({ runs: [older, newest] })
    useRunStore.setState({ runs: { older }, activeRunId: older.id })

    useRunStore.getState().handle({
      type: 'run.started',
      runId: newest.id,
      workflowId: wf.id,
      at: newest.startedAt
    })

    await vi.waitFor(() => expect(useRunStore.getState().activeRunId).toBe(newest.id))
  })

  it('shows the newest run when a workflow opens, and none for a fresh one', async () => {
    const wf = makeWorkflow()
    const older = makeRun(wf, { id: 'a', startedAt: '2026-12-24T10:00:00Z', status: 'succeeded' })
    const newer = makeRun(wf, { id: 'b', startedAt: '2026-12-25T10:00:00Z', status: 'failed' })
    mock.api = createMockApi({ runs: [older, newer] })
    await useRunStore.getState().showLatest(wf.id)
    expect(useRunStore.getState().activeRunId).toBe('b')
    await useRunStore.getState().showLatest('another-workflow')
    expect(useRunStore.getState().activeRunId).toBeNull()
  })
})
