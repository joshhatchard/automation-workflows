import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { ancestors, descendants, topoSort, validateWorkflow } from '@shared/graph'
import { newId, nowIso } from '@shared/ids'
import { resolveModelRef } from '@shared/model-ref'
import { formatDuration, formatStats, stepStats } from '@shared/stats'
import { renderParams, renderTemplate, type TemplateContext } from '@shared/template'
import {
  TERMINAL_RUN_STATUSES,
  type AgentNode,
  type AiSettings,
  type AiSkill,
  type AiRequest,
  type AiToolSpec,
  type AiUsage,
  type ArtifactRef,
  type HumanInputRequest,
  type HumanNode,
  type LogEntry,
  type NewArtifact,
  type NodeId,
  type NodeOutput,
  type NodeRunState,
  type OutputNode,
  type Run,
  type RunEvent,
  type RunId,
  type RunStatus,
  type StartRunOptions,
  type ToolCallExecutor,
  type ToolCallRecord,
  type ToolContext,
  type ToolNode,
  type Workflow,
  type WorkflowNode
} from '@shared/types'
import type { RunEngine, RunEngineDeps } from '../services'
import {
  buildTemplateContext,
  fieldsAsText,
  normaliseHumanValues,
  resolveHumanFields,
  triggerOutput,
  upstreamOutputs
} from './context'
import { evaluateCondition } from './condition'
import { artifactKindFor, changedFiles, snapshotDir } from './files'
import { checkJsonSchema, parseJsonAnswer } from './json'

export interface DagRunEngineOptions {
  /** How many steps may run at the same time. Default 3. */
  concurrency?: number
  /** Delay before a streaming update is written to disk. Default 250 ms. */
  saveThrottleMs?: number
  /** Extra wait after a plan's reset time before trying again. Default 5 s. */
  resumeGraceMs?: number
}

interface LiveRun {
  run: Run
  abort: AbortController
  /** Which execution owns each running node. A stale execution (cancelled, retried) is ignored. */
  tokens: Map<NodeId, number>
  order: NodeId[]
  saveTimer?: ReturnType<typeof setTimeout>
  saving: Promise<void>
  /** Steps paused by a plan limit that try again by themselves at the reset time. */
  resumeTimers?: Map<NodeId, ReturnType<typeof setTimeout>>
}

/** StartRunOptions plus what the trigger manager passes (not part of AppApi yet). */
export type EngineStartOptions = StartRunOptions & { trigger?: Run['trigger'] }

type ReadyGate = { kind: 'ready'; active: NodeId[]; error?: string }
type Gate = { kind: 'wait' } | { kind: 'blocked' } | { kind: 'off-branch' } | ReadyGate

type StepResult = { kind: 'done'; output: NodeOutput; usage?: AiUsage } | { kind: 'waiting' }

class StepError extends Error {}

/** The AI said "not now": a used-up plan (usage_limit) or too many requests (rate_limit). */
class LimitError extends StepError {
  constructor(
    message: string,
    readonly code: 'usage_limit' | 'rate_limit',
    readonly retryAt?: string
  ) {
    super(message)
  }
}

/** How long to wait before retrying a rate-limited step (retryAt if given, else backoff). */
export function rateLimitDelay(
  retryAt: string | undefined,
  attempt: number,
  now = Date.now()
): number {
  const at = retryAt ? Date.parse(retryAt) : NaN
  if (!Number.isNaN(at)) return Math.min(Math.max(at - now, 1000), 5 * 60_000)
  return 15_000 * 2 ** (attempt - 1)
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve()
    const t = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(t)
      resolve()
    })
  })
}

const APP_CLOSED = 'App closed during the run.'
const UPSTREAM_FAILED = 'Skipped because an earlier step failed.'

function errorText(e: unknown): string {
  if (e instanceof Error) return e.message
  return typeof e === 'string' ? e : 'Something went wrong.'
}

function clone<T>(v: T): T {
  return structuredClone(v)
}

function freshState(nodeId: NodeId): NodeRunState {
  return { nodeId, status: 'pending', toolCalls: [], logs: [], attempt: 0 }
}

function isBlank(v: unknown): boolean {
  return (
    v === undefined ||
    v === null ||
    (typeof v === 'string' && !v.trim()) ||
    (Array.isArray(v) && v.length === 0)
  )
}

/**
 * Runs a workflow as a DAG in the main process.
 *
 * - The workflow is frozen into the Run when it starts; later edits don't change a running run.
 * - Ready steps run in parallel (concurrency 3). A step is ready when every parent has
 *   succeeded or is turned off. Steps after a failure are skipped; other branches carry on.
 * - Human steps park the run in `waiting` until `submitHumanInput`. The request is saved with
 *   the run, so it survives an app restart.
 * - Every change is saved through `runs.save` (streaming text is throttled) and announced as
 *   a RunEvent.
 */
export class DagRunEngine implements RunEngine {
  private readonly listeners = new Set<(e: RunEvent) => void>()
  private readonly live = new Map<RunId, LiveRun>()
  private readonly waiters = new Map<RunId, ((run: Run) => void)[]>()
  private readonly concurrency: number
  private readonly throttleMs: number
  private readonly resumeGraceMs: number
  private tokenSeq = 0
  private disposed = false

  constructor(
    readonly deps: RunEngineDeps,
    opts: DagRunEngineOptions = {}
  ) {
    this.concurrency = Math.max(1, opts.concurrency ?? 3)
    this.throttleMs = opts.saveThrottleMs ?? 250
    this.resumeGraceMs = opts.resumeGraceMs ?? 5_000
  }

  // ---------------------------------------------------------------- public API

  async start(workflow: Workflow, opts: EngineStartOptions = {}): Promise<RunId> {
    const snapshot = clone(workflow)
    if (opts.dryRun) {
      for (const n of snapshot.nodes) if (n.kind === 'agent') n.config.model = { provider: 'mock' }
    }
    const prev = opts.reuseRunId ? await this.get(opts.reuseRunId) : null
    const run: Run = {
      id: newId(),
      workflowId: workflow.id,
      workflow: snapshot,
      status: 'queued',
      triggerInputs: opts.triggerInputs ?? prev?.triggerInputs,
      startedAt: nowIso(),
      nodes: {},
      trigger: opts.trigger ?? 'manual',
      dryRun: opts.dryRun || undefined
    }

    const order = topoSort(snapshot)
    const problems = validateWorkflow(snapshot).filter((i) => i.level === 'error')
    const executable = snapshot.nodes.filter((n) => n.kind !== 'note')
    for (const n of executable) run.nodes[n.id] = freshState(n.id)

    const live: LiveRun = {
      run,
      abort: new AbortController(),
      tokens: new Map(),
      order: order ?? [],
      saving: Promise.resolve()
    }

    // Testing a step that isn't a runnable step here (a note, a deleted step) must not fall
    // back to running the whole workflow.
    if (opts.testNodeId && !run.nodes[opts.testNodeId]) {
      run.testNodeId = opts.testNodeId
      problems.push({ level: 'error', message: "The step to test isn't in this workflow." })
    }

    if (!order || problems.length) {
      for (const st of Object.values(run.nodes)) st.status = 'idle'
      run.status = 'failed'
      run.finishedAt = nowIso()
      run.error = order
        ? `This workflow can't run yet: ${problems.map((p) => p.message).join(' ')}`
        : "This workflow can't run because its steps loop back on themselves."
      this.live.set(run.id, live)
      await this.persist(live, true)
      this.emit({
        type: 'run.started',
        runId: run.id,
        workflowId: run.workflowId,
        at: run.startedAt
      })
      this.emit({
        type: 'run.status',
        runId: run.id,
        status: 'failed',
        at: run.finishedAt,
        error: run.error
      })
      this.release(live)
      return run.id
    }

    // "Run from here": keep earlier outputs for steps that aren't at or after fromNodeId.
    if (prev && opts.fromNodeId) {
      const rerun = new Set([opts.fromNodeId, ...descendants(snapshot, opts.fromNodeId)])
      for (const n of executable) {
        const old = prev.nodes[n.id]
        if (rerun.has(n.id) || n.kind === 'trigger' || old?.status !== 'succeeded') continue
        const kept = clone(old)
        kept.logs = [...kept.logs, this.entry('info', 'Kept the output from an earlier run.')]
        run.nodes[n.id] = kept
      }
    }

    // "Test this step": run only testNodeId. Its earlier steps are filled from the samples,
    // else an earlier run's outputs, else left empty; every other step is skipped.
    if (opts.testNodeId && run.nodes[opts.testNodeId]) {
      run.testNodeId = opts.testNodeId
      const before = new Set(ancestors(snapshot, opts.testNodeId))
      for (const n of executable) {
        if (n.id === opts.testNodeId) continue
        const st = run.nodes[n.id]!
        if (!before.has(n.id)) {
          st.status = 'skipped'
          st.logs.push(this.entry('info', 'Not part of this test.'))
          continue
        }
        const sample = opts.sampleOutputs?.[n.key]
        const old = prev?.nodes[n.id]
        // The start step's output is just its inputs, so build it instead of reusing or emptying it.
        const kept =
          n.kind === 'trigger'
            ? triggerOutput(n, run.triggerInputs)
            : old?.status === 'succeeded'
              ? old.output
              : undefined
        st.status = 'succeeded'
        st.output = sample
          ? { ...sample, artifacts: sample.artifacts ?? [] }
          : kept
            ? clone(kept)
            : { text: '', artifacts: [] }
        st.logs.push(
          this.entry(
            'info',
            sample
              ? 'Sample input for a test.'
              : n.kind === 'trigger'
                ? 'Start inputs for a test.'
                : kept
                  ? 'Kept the output from an earlier run.'
                  : 'No sample given, so this was left empty.'
          )
        )
      }
    }

    this.live.set(run.id, live)
    run.status = 'running'
    await this.persist(live, true)
    this.emit({ type: 'run.started', runId: run.id, workflowId: run.workflowId, at: run.startedAt })
    this.emit({ type: 'run.status', runId: run.id, status: 'running', at: nowIso() })
    this.pump(live)
    return run.id
  }

  async cancel(runId: RunId): Promise<void> {
    const live = await this.load(runId)
    if (!live || this.isTerminal(live.run.status)) return
    live.abort.abort()
    live.tokens.clear()
    this.clearResumeTimers(live)
    const at = nowIso()
    for (const st of Object.values(live.run.nodes)) {
      if (st.status === 'pending' || st.status === 'running' || st.status === 'waiting_input') {
        st.status = 'cancelled'
        st.finishedAt = at
        st.humanRequest = undefined
        this.emit({ type: 'node.status', runId, nodeId: st.nodeId, status: 'cancelled', at })
      }
    }
    this.setRunStatus(live, 'cancelled')
    await this.persist(live, true)
    this.release(live)
  }

  async submitHumanInput(
    runId: RunId,
    nodeId: NodeId,
    values: Record<string, unknown>
  ): Promise<void> {
    const live = await this.load(runId)
    if (!live) throw new Error("That run doesn't exist any more.")
    const node = live.run.workflow.nodes.find((n) => n.id === nodeId)
    const st = live.run.nodes[nodeId]
    if (!node || !st) throw new Error("That step isn't part of this run.")
    if (st.status !== 'waiting_input') throw new Error("That step isn't waiting for you.")
    if (node.kind !== 'human') {
      // Paused by a plan limit: Continue tries the step again.
      await this.resumePaused(live, nodeId, 'Trying again.')
      return
    }

    const fields = st.humanRequest?.fields ?? node.config.fields
    const clean = normaliseHumanValues(fields, values ?? {})
    const output: NodeOutput = { text: fieldsAsText(fields, clean), json: clean, artifacts: [] }
    st.output = output
    st.status = 'succeeded'
    st.finishedAt = nowIso()
    st.humanRequest = undefined
    this.emit({ type: 'node.output', runId, nodeId, output })
    this.emit({ type: 'node.status', runId, nodeId, status: 'succeeded', at: st.finishedAt })
    if (live.run.status !== 'running') this.setRunStatus(live, 'running')
    await this.persist(live, true)
    this.pump(live)
  }

  async retryNode(runId: RunId, nodeId: NodeId): Promise<void> {
    const live = await this.load(runId)
    if (!live) throw new Error("That run doesn't exist any more.")
    const wf = live.run.workflow
    if (!live.run.nodes[nodeId]) throw new Error("That step isn't part of this run.")
    // In a test run only the tested step runs, so a retry re-runs just that step.
    const targets = (live.run.testNodeId ? [nodeId] : [nodeId, ...descendants(wf, nodeId)]).filter(
      (id) => live.run.nodes[id]
    )
    if (targets.some((id) => live.run.nodes[id]!.status === 'running'))
      throw new Error('That step is still running. Stop the run first, or wait for it.')

    // Steps that never got to run because the run was stopped also get another go.
    const reset = new Set(targets)
    if (this.isTerminal(live.run.status) && !live.run.testNodeId)
      for (const st of Object.values(live.run.nodes))
        if (st.status === 'cancelled') reset.add(st.nodeId)

    if (live.abort.signal.aborted) live.abort = new AbortController()
    const at = nowIso()
    for (const id of reset) {
      const old = live.run.nodes[id]!
      const label = wf.nodes.find((n) => n.id === id)?.label ?? id
      live.run.nodes[id] = {
        ...freshState(id),
        attempt: old.attempt,
        logs: [
          ...old.logs,
          this.entry('info', id === nodeId ? `Retrying "${label}".` : 'Reset for a retry.')
        ]
      }
      this.emit({ type: 'node.status', runId, nodeId: id, status: 'pending', at })
    }
    live.run.error = undefined
    live.run.finishedAt = undefined
    this.setRunStatus(live, 'running')
    await this.persist(live, true)
    this.pump(live)
  }

  async get(runId: RunId): Promise<Run | null> {
    const live = this.live.get(runId)
    if (live) return clone(live.run)
    return this.deps.runs.get(runId)
  }

  onEvent(listener: (e: RunEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /**
   * Resolves once the run has finished, or is waiting for the user with nothing else running,
   * and that state has been saved. Handy for tests and for callers that want to await a run.
   */
  async whenSettled(runId: RunId): Promise<Run | null> {
    const live = this.live.get(runId)
    if (!live || this.isSettled(live)) return this.get(runId)
    return new Promise((resolve) => {
      const list = this.waiters.get(runId) ?? []
      list.push(resolve)
      this.waiters.set(runId, list)
    })
  }

  async recover(): Promise<void> {
    for (const run of await this.deps.runs.listUnfinished()) {
      if (this.live.has(run.id)) continue
      const at = nowIso()
      const nodes = Object.values(run.nodes)
      let changed = false
      for (const st of nodes) {
        if (st.status === 'running') {
          st.status = 'failed'
          st.error = APP_CLOSED
          st.finishedAt = at
          st.logs.push(this.entry('error', APP_CLOSED))
          changed = true
        }
      }
      if (nodes.some((st) => st.status === 'waiting_input')) {
        // Still resumable: the user can answer and the run carries on.
        if (run.status !== 'waiting') {
          run.status = 'waiting'
          changed = true
        }
      } else {
        for (const st of nodes) {
          if (st.status === 'pending') {
            st.status = 'cancelled'
            st.finishedAt = at
          }
        }
        run.status = 'failed'
        run.error = APP_CLOSED
        run.finishedAt = at
        changed = true
      }
      if (changed) await this.deps.runs.save(run)
      // Steps paused by a used-up plan try again by themselves at the reset time.
      const paused = Object.values(run.nodes).filter(
        (st) => st.status === 'waiting_input' && st.resumeAt
      )
      if (run.status === 'waiting' && paused.length) {
        const live = await this.load(run.id)
        if (live) for (const st of paused) this.armResume(live, st.nodeId)
      }
    }
  }

  async dispose(): Promise<void> {
    this.disposed = true
    const lives = [...this.live.values()]
    for (const live of lives) {
      live.tokens.clear() // ignore whatever comes back after this
      this.clearResumeTimers(live)
    }
    await Promise.all(lives.map((live) => this.persist(live, true)))
    for (const live of lives) live.abort.abort()
    this.live.clear()
  }

  // ---------------------------------------------------------------- scheduling

  protected emit(e: RunEvent): void {
    for (const l of this.listeners) {
      try {
        l(e)
      } catch (err) {
        console.error('[engine] event listener failed', err)
      }
    }
  }

  private pump(live: LiveRun): void {
    if (this.disposed || this.isTerminal(live.run.status)) return
    const { run } = live
    const wf = run.workflow
    const nodeOf = (id: NodeId): WorkflowNode | undefined => wf.nodes.find((n) => n.id === id)
    let running = Object.values(run.nodes).filter((s) => s.status === 'running').length
    for (const id of live.order) {
      const st = run.nodes[id]
      const node = nodeOf(id)
      if (!st || !node || st.status !== 'pending') continue
      if (node.disabled) {
        this.skip(live, id, 'Turned off, so it was skipped.')
        continue
      }
      const gate = this.incoming(live, id)
      if (gate.kind === 'wait') continue
      if (gate.kind === 'blocked') {
        this.skip(live, id, UPSTREAM_FAILED, true)
        continue
      }
      if (gate.kind === 'off-branch') {
        this.skip(live, id, 'Not on the branch this run took, so it was skipped.')
        continue
      }
      if (running >= this.concurrency) continue
      running++
      this.startNode(live, node, gate)
    }
    this.checkSettled(live)
  }

  /**
   * Skip a step. `becauseOfFailure` is stored as the step's error, which is how later
   * steps (and a resumed run) tell "skipped after a failure" from "turned off" or
   * "not on this branch": only the first one stops what comes after.
   */
  private skip(live: LiveRun, id: NodeId, message: string, becauseOfFailure = false): void {
    const st = live.run.nodes[id]!
    const at = nowIso()
    st.status = 'skipped'
    st.finishedAt = at
    st.error = becauseOfFailure ? message : undefined
    st.logs.push(this.entry('info', message))
    this.emit({
      type: 'node.status',
      runId: live.run.id,
      nodeId: id,
      status: 'skipped',
      at,
      ...(becauseOfFailure ? { error: message } : {})
    })
    this.persist(live)
  }

  /**
   * Where a pending step stands with the steps before it.
   * - wait: something before it hasn't finished
   * - blocked: something before it failed, was stopped, or was skipped after a failure
   * - error: a condition on one of its connections can't be read
   * - off-branch: every connection into it is switched off (condition false or source off-branch)
   * - ready: run it, with `active` = the steps whose connections were taken
   */
  private incoming(live: LiveRun, id: NodeId): Gate {
    const { run } = live
    const wf = run.workflow
    const edges = wf.edges.filter((e) => e.target === id && run.nodes[e.source])
    if (!edges.length) return { kind: 'ready', active: [] }
    const active: NodeId[] = []
    let waiting = false
    let error: string | undefined
    for (const e of edges) {
      const src = wf.nodes.find((n) => n.id === e.source)
      const st = run.nodes[e.source]!
      const optionalFailure = st.status === 'failed' && !!src?.continueOnError
      if ((st.status === 'failed' && !optionalFailure) || st.status === 'cancelled')
        return { kind: 'blocked' }
      if (st.status === 'skipped') {
        if (src?.disabled)
          active.push(e.source) // turned off: pass straight through
        else if (st.error) return { kind: 'blocked' } // skipped after a failure
        continue // off-branch source: this connection isn't taken
      }
      if (st.status !== 'succeeded' && !optionalFailure) {
        waiting = true
        continue
      }
      // A test runs its step whatever the conditions into it say.
      if (!e.condition?.trim() || run.testNodeId === id) {
        active.push(e.source)
        continue
      }
      const r = evaluateCondition(e.condition, buildTemplateContext(run, id), src?.key)
      if (!r.ok)
        error ??= `The condition after "${src?.label ?? 'a step'}" can't be read: ${r.error}`
      else if (r.value) active.push(e.source)
    }
    if (waiting) return { kind: 'wait' }
    if (error) return { kind: 'ready', active, error }
    return active.length ? { kind: 'ready', active } : { kind: 'off-branch' }
  }

  private checkSettled(live: LiveRun): void {
    const { run } = live
    if (this.isTerminal(run.status)) return
    const states = Object.values(run.nodes)
    if (states.some((s) => s.status === 'running')) return
    if (states.some((s) => s.status === 'waiting_input')) {
      if (run.status !== 'waiting') {
        this.setRunStatus(live, 'waiting')
        void this.persist(live, true)
      }
      this.notifySettled(live)
      return
    }
    if (states.some((s) => s.status === 'pending')) return // more to schedule
    // Optional steps (continueOnError) that failed don't fail the run.
    const optional = (id: NodeId): boolean =>
      !!run.workflow.nodes.find((n) => n.id === id)?.continueOnError
    const failed = states.filter((s) => s.status === 'failed' && !optional(s.nodeId))
    if (failed.length) {
      const names = failed.map(
        (s) => run.workflow.nodes.find((n) => n.id === s.nodeId)?.label ?? s.nodeId
      )
      run.error =
        failed.length === 1
          ? `"${names[0]}" failed: ${failed[0]!.error ?? 'unknown error'}`
          : `${failed.length} steps failed: ${names.map((n) => `"${n}"`).join(', ')}.`
      this.setRunStatus(live, 'failed')
    } else {
      this.setRunStatus(live, 'succeeded')
    }
    void this.persist(live, true)
    this.release(live)
  }

  private setRunStatus(live: LiveRun, status: RunStatus): void {
    const { run } = live
    run.status = status
    const at = nowIso()
    if (this.isTerminal(status)) run.finishedAt = at
    else {
      run.finishedAt = undefined
      if (status === 'running') run.error = undefined
    }
    this.emit({
      type: 'run.status',
      runId: run.id,
      status,
      at,
      ...(status === 'failed' && run.error ? { error: run.error } : {})
    })
  }

  private isTerminal(s: RunStatus): boolean {
    return TERMINAL_RUN_STATUSES.includes(s)
  }

  private isSettled(live: LiveRun): boolean {
    const states = Object.values(live.run.nodes)
    return (
      this.isTerminal(live.run.status) ||
      (live.run.status === 'waiting' && !states.some((s) => s.status === 'running'))
    )
  }

  private notifySettled(live: LiveRun): void {
    const list = this.waiters.get(live.run.id)
    if (!list?.length) return
    this.waiters.delete(live.run.id)
    const snap = clone(live.run)
    // Resolve once what we just changed is on disk, so callers can read the store.
    void live.saving.then(() => {
      for (const w of list) w(snap)
    })
  }

  /** A finished run leaves memory once saved; `get` reads it from the store after that. */
  private release(live: LiveRun): void {
    this.notifySettled(live)
    void live.saving.then(() => {
      if (this.isTerminal(live.run.status) && this.live.get(live.run.id) === live) {
        this.live.delete(live.run.id)
      }
    })
  }

  private async load(runId: RunId): Promise<LiveRun | null> {
    const existing = this.live.get(runId)
    if (existing) return existing
    const run = await this.deps.runs.get(runId)
    if (!run) return null
    const again = this.live.get(runId) // loaded by another call meanwhile
    if (again) return again
    const live: LiveRun = {
      run: clone(run),
      abort: new AbortController(),
      tokens: new Map(),
      order: topoSort(run.workflow) ?? [],
      saving: Promise.resolve()
    }
    this.live.set(runId, live)
    return live
  }

  // ---------------------------------------------------------------- persistence

  private persist(live: LiveRun, immediate = false): Promise<void> {
    if (!immediate) {
      if (!live.saveTimer) {
        live.saveTimer = setTimeout(() => {
          live.saveTimer = undefined
          void this.persist(live, true)
        }, this.throttleMs)
      }
      return live.saving
    }
    if (live.saveTimer) {
      clearTimeout(live.saveTimer)
      live.saveTimer = undefined
    }
    const snap = clone(live.run)
    live.saving = live.saving
      .then(() => this.deps.runs.save(snap))
      .catch((err) => console.error('[engine] could not save run', err))
    return live.saving
  }

  // ---------------------------------------------------------------- running a step

  private entry(level: LogEntry['level'], message: string): LogEntry {
    return { at: nowIso(), level, message }
  }

  private log(live: LiveRun, nodeId: NodeId, level: LogEntry['level'], message: string): void {
    const entry = this.entry(level, message)
    live.run.nodes[nodeId]?.logs.push(entry)
    this.emit({ type: 'node.log', runId: live.run.id, nodeId, entry })
    this.persist(live)
  }

  private owns(live: LiveRun, nodeId: NodeId, token: number): boolean {
    return (
      !this.disposed && live.tokens.get(nodeId) === token && this.live.get(live.run.id) === live
    )
  }

  private startNode(live: LiveRun, node: WorkflowNode, gate: ReadyGate): void {
    const runId = live.run.id
    const st = live.run.nodes[node.id]!
    const token = ++this.tokenSeq
    live.tokens.set(node.id, token)
    st.status = 'running'
    st.startedAt = nowIso()
    st.finishedAt = undefined
    st.attempt += 1
    st.streamText = ''
    st.error = undefined
    if (live.run.status !== 'running') this.setRunStatus(live, 'running')
    this.emit({ type: 'node.status', runId, nodeId: node.id, status: 'running', at: st.startedAt })
    void this.persist(live, true)

    void this.runStep(live, node, token, gate)
      .then((res) => {
        if (res.kind === 'waiting' || !this.owns(live, node.id, token)) return
        st.output = res.output
        if (res.usage) st.usage = res.usage
        if (node.kind !== 'agent') st.streamText = undefined
        st.status = 'succeeded'
        st.finishedAt = nowIso()
        if (node.kind === 'agent' || node.kind === 'tool') {
          const line = formatStats(stepStats(st))
          if (line) this.log(live, node.id, 'info', line)
        }
        this.emit({
          type: 'node.output',
          runId,
          nodeId: node.id,
          output: res.output,
          usage: res.usage
        })
        this.emit({
          type: 'node.status',
          runId,
          nodeId: node.id,
          status: 'succeeded',
          at: st.finishedAt
        })
      })
      .catch((e: unknown) => {
        if (!this.owns(live, node.id, token)) return
        if (e instanceof LimitError && e.code === 'usage_limit') {
          this.pauseForLimit(live, node, e)
          return
        }
        const message = errorText(e)
        st.status = 'failed'
        st.error = message
        st.finishedAt = nowIso()
        if (node.continueOnError) {
          // Optional step: keep the failure visible, but hand an empty output on so the
          // steps after it still run.
          const empty: NodeOutput = { text: '', artifacts: [] }
          st.output = empty
          st.streamText = undefined
          this.log(
            live,
            node.id,
            'warn',
            `${message} This step is optional, so the run carried on without it.`
          )
          this.emit({ type: 'node.output', runId, nodeId: node.id, output: empty })
        } else {
          this.log(live, node.id, 'error', message)
        }
        this.emit({
          type: 'node.status',
          runId,
          nodeId: node.id,
          status: 'failed',
          at: st.finishedAt,
          error: message
        })
      })
      .finally(() => {
        if (!this.owns(live, node.id, token)) return
        live.tokens.delete(node.id)
        void this.persist(live, true)
        this.pump(live)
      })
  }

  /**
   * A used-up plan isn't a failure: park the step as "waiting" with a plain message and
   * the reset time. The user can press Continue (submitHumanInput) to try again, and while
   * the app is open it tries again by itself at the reset time.
   */
  private pauseForLimit(live: LiveRun, node: WorkflowNode, e: LimitError): void {
    const runId = live.run.id
    const st = live.run.nodes[node.id]!
    const at = e.retryAt ? new Date(e.retryAt) : null
    const when =
      at && !Number.isNaN(at.getTime())
        ? at.toLocaleString(undefined, {
            weekday: 'short',
            hour: 'numeric',
            minute: '2-digit'
          })
        : null
    const instructions = when
      ? `${e.message} Flowboard tries this step again by itself at ${when} while it's open, or press Continue to try now.`
      : `${e.message} Press Continue to try this step again once your plan has reset.`
    st.status = 'waiting_input'
    st.error = undefined
    st.streamText = undefined
    st.humanRequest = {
      nodeId: node.id,
      instructions,
      fields: [{ key: 'continue', label: 'Try again now', type: 'confirm' }],
      upstream: {}
    }
    this.log(live, node.id, 'warn', e.message)
    this.emit({
      type: 'node.status',
      runId,
      nodeId: node.id,
      status: 'waiting_input',
      at: nowIso()
    })
    this.emit({ type: 'node.waiting_input', runId, nodeId: node.id, request: st.humanRequest })
    if (at && !Number.isNaN(at.getTime())) {
      st.resumeAt = at.toISOString()
      this.armResume(live, node.id)
    }
  }

  /** Try a plan-limited step again at its saved reset time (soon, if that time has passed). */
  private armResume(live: LiveRun, nodeId: NodeId): void {
    const runId = live.run.id
    const at = Date.parse(live.run.nodes[nodeId]?.resumeAt ?? '')
    if (Number.isNaN(at)) return
    const ms = Math.max(at - Date.now(), 0) + this.resumeGraceMs
    if (ms >= 2 ** 31 - 1) return // more than ~24 days away: Continue still works
    live.resumeTimers ??= new Map()
    clearTimeout(live.resumeTimers.get(nodeId))
    live.resumeTimers.set(
      nodeId,
      setTimeout(() => {
        live.resumeTimers?.delete(nodeId)
        if (this.live.get(runId) === live && live.run.nodes[nodeId]?.status === 'waiting_input')
          void this.resumePaused(live, nodeId, 'Trying again now that the plan has reset.')
      }, ms)
    )
  }

  /** Re-run a step that a plan limit paused. */
  private async resumePaused(live: LiveRun, nodeId: NodeId, message: string): Promise<void> {
    const st = live.run.nodes[nodeId]!
    clearTimeout(live.resumeTimers?.get(nodeId))
    live.resumeTimers?.delete(nodeId)
    live.run.nodes[nodeId] = {
      ...freshState(nodeId),
      attempt: st.attempt,
      toolCalls: st.toolCalls,
      logs: [...st.logs, this.entry('info', message)]
    }
    this.emit({ type: 'node.status', runId: live.run.id, nodeId, status: 'pending', at: nowIso() })
    if (live.abort.signal.aborted) live.abort = new AbortController()
    if (live.run.status !== 'running') this.setRunStatus(live, 'running')
    await this.persist(live, true)
    this.pump(live)
  }

  private clearResumeTimers(live: LiveRun): void {
    for (const t of live.resumeTimers?.values() ?? []) clearTimeout(t)
    live.resumeTimers?.clear()
  }

  private async runStep(
    live: LiveRun,
    node: WorkflowNode,
    token: number,
    gate: ReadyGate
  ): Promise<StepResult> {
    if (gate.error) throw new StepError(gate.error)
    const parents = gate.active
    const ctx = buildTemplateContext(live.run, node.id, nowIso(), parents)
    switch (node.kind) {
      case 'trigger':
        return this.runTrigger(live, node)
      case 'agent':
        return this.runAgent(live, node, ctx, token)
      case 'tool':
        return this.runTool(live, node, ctx)
      case 'human':
        return this.runHuman(live, node, ctx, token, parents)
      case 'output':
        return this.runOutput(live, node, ctx)
      case 'note':
        return { kind: 'done', output: { text: '', artifacts: [] } }
    }
  }

  private warnMissing(live: LiveRun, nodeId: NodeId, missing: string[]): void {
    const unique = [...new Set(missing)]
    if (unique.length)
      this.log(
        live,
        nodeId,
        'warn',
        `These references were empty: ${unique.map((m) => `{{${m}}}`).join(', ')}`
      )
  }

  private async aiSettings(): Promise<AiSettings> {
    try {
      return await this.deps.providers.settings.get()
    } catch {
      return { defaultProvider: 'claude-code', anthropicKeySet: false }
    }
  }

  private async workDir(live: LiveRun, node: WorkflowNode): Promise<string> {
    const dir = join(this.deps.workRoot, live.run.id, node.key)
    await mkdir(dir, { recursive: true })
    return dir
  }

  /** Saves an artifact for this node, announces it, and returns its ref. */
  private async saveArtifact(
    live: LiveRun,
    nodeId: NodeId,
    input: NewArtifact
  ): Promise<ArtifactRef> {
    const a = await this.deps.artifacts.save(
      { workflowId: live.run.workflowId, runId: live.run.id, nodeId },
      input
    )
    const ref: ArtifactRef = { id: a.id, name: a.name, kind: a.kind }
    this.emit({ type: 'artifact.created', runId: live.run.id, nodeId, artifact: ref })
    return ref
  }

  private toolContext(
    live: LiveRun,
    nodeId: NodeId,
    workDir: string,
    saved: ArtifactRef[]
  ): ToolContext {
    return {
      workflowId: live.run.workflowId,
      runId: live.run.id,
      nodeId,
      workDir,
      signal: live.abort.signal,
      dryRun: live.run.dryRun,
      log: (message, level = 'info') => this.log(live, nodeId, level, message),
      saveArtifact: async (input) => {
        const ref = await this.saveArtifact(live, nodeId, input)
        saved.push(ref)
        return ref
      }
    }
  }

  private setInput(
    live: LiveRun,
    nodeId: NodeId,
    resolved: NonNullable<NodeRunState['resolvedInput']>
  ): void {
    live.run.nodes[nodeId]!.resolvedInput = resolved
    this.emit({ type: 'node.input', runId: live.run.id, nodeId, resolvedInput: resolved })
  }

  // ---- trigger

  private async runTrigger(live: LiveRun, node: WorkflowNode): Promise<StepResult> {
    const inputs = live.run.triggerInputs ?? {}
    if (node.kind === 'trigger' && node.config.type === 'manual') {
      const missing = (node.config.inputs ?? []).filter((f) => f.required && isBlank(inputs[f.key]))
      if (missing.length) {
        const names = missing.map((f) => f.label)
        throw new StepError(
          `${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} needed to start.`
        )
      }
    }
    this.setInput(live, node.id, { params: { ...inputs } })
    return { kind: 'done', output: triggerOutput(node, inputs) }
  }

  // ---- agent

  private async runAgent(
    live: LiveRun,
    node: AgentNode,
    ctx: TemplateContext,
    token: number
  ): Promise<StepResult> {
    const runId = live.run.id
    const cfg = node.config
    const st = live.run.nodes[node.id]!
    const instructions = renderTemplate(cfg.instructions ?? '', ctx)
    const prompt = renderTemplate(cfg.inputTemplate?.trim() ? cfg.inputTemplate : '{{input}}', ctx)
    this.warnMissing(live, node.id, [...instructions.missing, ...prompt.missing])

    // Skills go to the provider separately (Claude Code loads them as real skill folders;
    // the others inline them), so the system prompt is just the step's instructions.
    const skills: AiSkill[] = []
    for (const id of cfg.skills ?? []) {
      const skill = await this.deps.skills.get(id)
      if (skill)
        skills.push({
          id: skill.id,
          name: skill.name,
          description: skill.description,
          instructions: skill.instructions,
          path: skill.path
        })
      else this.log(live, node.id, 'warn', `The skill "${id}" wasn't found, so it was left out.`)
    }
    if (skills.length)
      this.log(live, node.id, 'info', `Skills: ${skills.map((k) => k.name).join(', ')}.`)
    const system = instructions.text.trim()

    const specs: AiToolSpec[] = []
    if (cfg.tools?.length) {
      const defs = await this.deps.tools.list()
      for (const id of cfg.tools) {
        const def = defs.find((d) => d.id === id)
        if (!def) {
          this.log(
            live,
            node.id,
            'warn',
            `The tool "${id}" wasn't found, so the agent can't use it.`
          )
        } else if (!def.available) {
          const why = def.reason ? ` (${def.reason})` : ''
          this.log(
            live,
            node.id,
            'warn',
            `${def.name} isn't available${why}, so the agent can't use it.`
          )
        } else {
          specs.push({
            id: def.id,
            name: def.name,
            description: def.description,
            inputSchema: def.inputSchema
          })
        }
      }
    }

    this.setInput(live, node.id, { system: system || undefined, prompt: prompt.text })
    const model = resolveModelRef(cfg.model, live.run.workflow, await this.aiSettings())
    if (cfg.model.inherit)
      this.log(
        live,
        node.id,
        'info',
        `Using the workflow's default model: ${model.provider}${model.model ? ` · ${model.model}` : ''}.`
      )
    if (model.provider === 'mock') this.log(live, node.id, 'info', 'Dry run: no AI was used.')

    const provider = this.deps.providers.get(model.provider)
    const cwd = await this.workDir(live, node)
    const before = await snapshotDir(cwd)
    const saved: ArtifactRef[] = []
    const toolCtx = this.toolContext(live, node.id, cwd, saved)
    const allowed = new Set(specs.map((s) => s.id))
    const executeTool: ToolCallExecutor = async (toolId, input) => {
      if (!allowed.has(toolId))
        return { ok: false, content: `This step isn't allowed to use "${toolId}".` }
      try {
        const r = await this.deps.tools.execute(toolId, input, toolCtx)
        for (const a of r.artifacts ?? []) if (!saved.some((s) => s.id === a.id)) saved.push(a)
        return { ok: r.ok, content: r.ok ? r.text : r.error || r.text || 'The tool failed.' }
      } catch (e) {
        return { ok: false, content: errorText(e) }
      }
    }

    const req: AiRequest = {
      system: system || undefined,
      prompt: prompt.text,
      model: model.model,
      outputFormat: cfg.outputFormat,
      jsonSchema: cfg.outputFormat === 'json' ? cfg.jsonSchema : undefined,
      tools: specs.length ? specs : undefined,
      cwd,
      maxTurns: cfg.maxTurns,
      skills: skills.length ? skills : undefined
    }

    let final: { text: string; json?: unknown; usage?: AiUsage } | null = null
    let usage: AiUsage | undefined
    const calls = new Map<string, ToolCallRecord>()
    // Busy right now (rate_limit): wait and try again, up to 3 times, before giving up.
    for (let attempt = 1; ; attempt++) {
      try {
        for await (const ev of provider.run(req, { signal: live.abort.signal, executeTool })) {
          if (!this.owns(live, node.id, token)) return { kind: 'waiting' } // stopped or replaced
          switch (ev.type) {
            case 'text':
              st.streamText = (st.streamText ?? '') + ev.delta
              this.emit({ type: 'node.text', runId, nodeId: node.id, delta: ev.delta })
              this.persist(live)
              break
            case 'thinking':
              break
            case 'tool_call': {
              const call: ToolCallRecord = {
                callId: ev.callId,
                toolId: ev.toolId,
                input: ev.input,
                startedAt: nowIso()
              }
              calls.set(ev.callId, call)
              st.toolCalls.push(call)
              this.emit({ type: 'node.tool_call', runId, nodeId: node.id, call: { ...call } })
              this.persist(live)
              break
            }
            case 'tool_result': {
              const call = calls.get(ev.callId)
              if (call) {
                call.ok = ev.ok
                call.summary = ev.summary
                call.finishedAt = nowIso()
                this.emit({ type: 'node.tool_call', runId, nodeId: node.id, call: { ...call } })
                this.persist(live)
              }
              break
            }
            case 'usage':
              usage = { ...usage, ...ev.usage }
              break
            case 'done':
              final = { text: ev.text, json: ev.json, usage: ev.usage ?? usage }
              break
            case 'error': {
              const message = ev.message || 'The AI stopped with an error.'
              if (ev.code === 'usage_limit' || ev.code === 'rate_limit')
                throw new LimitError(message, ev.code, ev.retryAt)
              throw new StepError(message)
            }
          }
          if (final) break
        }
        break
      } catch (e) {
        if (!(e instanceof LimitError) || e.code !== 'rate_limit' || attempt >= 3) throw e
        if (live.abort.signal.aborted) throw e
        const wait = rateLimitDelay(e.retryAt, attempt)
        this.log(
          live,
          node.id,
          'warn',
          `The AI is busy right now. Trying again in ${formatDuration(wait)}.`
        )
        await sleep(wait, live.abort.signal)
        if (!this.owns(live, node.id, token)) return { kind: 'waiting' }
        final = null
        usage = undefined
        st.streamText = ''
        this.emit({ type: 'node.status', runId, nodeId: node.id, status: 'running', at: nowIso() })
      }
    }
    if (live.abort.signal.aborted) throw new StepError('Cancelled.')
    if (!final) throw new StepError('The AI stopped without an answer.')

    let text = final.text || st.streamText || ''
    let json: unknown = undefined
    if (cfg.outputFormat === 'json') {
      const parsed =
        final.json !== undefined ? { ok: true as const, value: final.json } : parseJsonAnswer(text)
      if (!parsed.ok) throw new StepError("The answer wasn't valid JSON.")
      const problems = checkJsonSchema(parsed.value, cfg.jsonSchema)
      if (problems.length)
        throw new StepError(
          `The answer didn't match the expected shape. ${problems.slice(0, 5).join(' ')}`
        )
      json = parsed.value
      text = JSON.stringify(json, null, 2)
    }
    st.streamText = text

    if (cfg.saveAs?.trim()) {
      saved.push(
        await this.saveArtifact(live, node.id, {
          name: cfg.saveAs.trim(),
          kind: artifactKindFor(cfg.saveAs, cfg.outputFormat),
          content: text
        })
      )
    }
    // Files the agent wrote into its work folder become artifacts too.
    for (const rel of changedFiles(before, await snapshotDir(cwd))) {
      saved.push(
        await this.saveArtifact(live, node.id, {
          name: rel,
          kind: artifactKindFor(rel),
          sourcePath: join(cwd, rel)
        })
      )
    }
    return { kind: 'done', output: { text, json, artifacts: saved }, usage: final.usage }
  }

  // ---- tool

  private async runTool(live: LiveRun, node: ToolNode, ctx: TemplateContext): Promise<StepResult> {
    const cfg = node.config
    if (!cfg.toolId) throw new StepError('Pick a tool for this step.')
    const handler = await this.deps.tools.get(cfg.toolId)
    if (!handler) throw new StepError(`The tool "${cfg.toolId}" wasn't found.`)
    const def = handler.definition
    if (!def.available)
      throw new StepError(`${def.name} isn't available${def.reason ? `: ${def.reason}` : '.'}`)
    const { params, missing } = renderParams(cfg.params ?? {}, ctx)
    this.warnMissing(live, node.id, missing)
    this.setInput(live, node.id, { params })

    const saved: ArtifactRef[] = []
    const toolCtx = this.toolContext(live, node.id, await this.workDir(live, node), saved)
    const r = await this.deps.tools.execute(cfg.toolId, params, toolCtx)
    if (!r.ok) throw new StepError(r.error || r.text || `${def.name} failed.`)
    for (const a of r.artifacts ?? []) if (!saved.some((s) => s.id === a.id)) saved.push(a)
    const jsonText = r.json !== undefined ? JSON.stringify(r.json, null, 2) : ''
    const text = r.text || jsonText
    if (cfg.saveAs?.trim()) {
      saved.push(
        await this.saveArtifact(live, node.id, {
          name: cfg.saveAs.trim(),
          kind: artifactKindFor(cfg.saveAs, !r.text && jsonText ? 'json' : 'text'),
          content: text
        })
      )
    }
    return { kind: 'done', output: { text, json: r.json, artifacts: saved } }
  }

  // ---- human

  private async runHuman(
    live: LiveRun,
    node: HumanNode,
    ctx: TemplateContext,
    token: number,
    parents: NodeId[]
  ): Promise<StepResult> {
    if (!this.owns(live, node.id, token)) return { kind: 'waiting' }
    const cfg = node.config
    const instructions = renderTemplate(cfg.instructions ?? '', ctx)
    const fields = resolveHumanFields(cfg.fields ?? [], ctx)
    const missing = [...instructions.missing]
    for (const f of cfg.fields ?? [])
      if (f.optionsFrom) missing.push(...renderTemplate(f.optionsFrom, ctx).missing)
    this.warnMissing(live, node.id, missing)
    for (const f of fields) {
      if ((f.type === 'choice' || f.type === 'multichoice') && f.optionsFrom && !f.options?.length)
        this.log(live, node.id, 'warn', `"${f.label}" has nothing to choose from yet.`)
    }
    const request: HumanInputRequest = {
      nodeId: node.id,
      instructions: instructions.text,
      fields,
      upstream: cfg.showUpstream === false ? {} : upstreamOutputs(live.run, node.id, parents)
    }
    const st = live.run.nodes[node.id]!
    this.setInput(live, node.id, { prompt: instructions.text })
    st.humanRequest = request
    st.status = 'waiting_input'
    live.tokens.delete(node.id)
    const runId = live.run.id
    this.emit({
      type: 'node.status',
      runId,
      nodeId: node.id,
      status: 'waiting_input',
      at: nowIso()
    })
    this.emit({ type: 'node.waiting_input', runId, nodeId: node.id, request })
    void this.persist(live, true)
    this.pump(live)
    return { kind: 'waiting' }
  }

  // ---- output

  private async runOutput(
    live: LiveRun,
    node: OutputNode,
    ctx: TemplateContext
  ): Promise<StepResult> {
    const cfg = node.config
    const r = renderTemplate(cfg.template?.trim() ? cfg.template : '{{input}}', ctx)
    this.warnMissing(live, node.id, r.missing)
    this.setInput(live, node.id, { prompt: r.text })
    let text = r.text
    let json: unknown = undefined
    if (cfg.format === 'json') {
      const parsed = parseJsonAnswer(text)
      if (parsed.ok) {
        json = parsed.value
        text = JSON.stringify(json, null, 2)
      } else this.log(live, node.id, 'warn', "This isn't valid JSON, so it was saved as text.")
    }
    const ext = cfg.format === 'json' ? 'json' : cfg.format === 'markdown' ? 'md' : 'txt'
    const name = cfg.fileName?.trim() || `${node.key}.${ext}`
    const ref = await this.saveArtifact(live, node.id, {
      name,
      kind: artifactKindFor(name, cfg.format),
      content: text
    })
    return { kind: 'done', output: { text, json, artifacts: [ref] } }
  }
}
