import { create } from 'zustand'
import type { NodeRunState, Run, RunEvent, RunId } from '@shared/types'
import { api } from '@/lib/api'

/**
 * Live runs, rebuilt from RunEvents. The run workstream owns this file.
 * `applyRunEvent` is pure so it can be unit tested.
 */
export function applyRunEvent(run: Run, e: RunEvent): Run {
  const node = (id: string): NodeRunState =>
    run.nodes[id] ?? { nodeId: id, status: 'idle', toolCalls: [], logs: [], attempt: 0 }
  const withNode = (id: string, patch: Partial<NodeRunState>): Run => ({
    ...run,
    nodes: { ...run.nodes, [id]: { ...node(id), ...patch } }
  })
  switch (e.type) {
    case 'run.started':
      return run
    case 'run.status':
      return {
        ...run,
        status: e.status,
        error: e.error,
        finishedAt: ['succeeded', 'failed', 'cancelled'].includes(e.status) ? e.at : run.finishedAt
      }
    case 'node.status':
      return withNode(e.nodeId, {
        status: e.status,
        error: e.error,
        ...(e.status === 'running' ? { startedAt: e.at, streamText: '' } : {}),
        ...(['succeeded', 'failed', 'skipped', 'cancelled'].includes(e.status)
          ? { finishedAt: e.at }
          : {})
      })
    case 'node.input':
      return withNode(e.nodeId, { resolvedInput: e.resolvedInput })
    case 'node.text':
      return withNode(e.nodeId, { streamText: (node(e.nodeId).streamText ?? '') + e.delta })
    case 'node.log':
      return withNode(e.nodeId, { logs: [...node(e.nodeId).logs, e.entry] })
    case 'node.tool_call': {
      const calls = node(e.nodeId).toolCalls.filter((c) => c.callId !== e.call.callId)
      return withNode(e.nodeId, { toolCalls: [...calls, e.call] })
    }
    case 'node.waiting_input':
      return withNode(e.nodeId, { status: 'waiting_input', humanRequest: e.request })
    case 'node.output':
      return withNode(e.nodeId, { output: e.output, usage: e.usage, humanRequest: undefined })
    case 'artifact.created':
      return run
  }
}

interface RunState {
  runs: Record<RunId, Run>
  /** The run shown on the canvas for the open workflow. */
  activeRunId: RunId | null
  start(workflowId: string, triggerInputs?: Record<string, unknown>): Promise<RunId>
  load(runId: RunId): Promise<void>
  setActive(runId: RunId | null): void
  handle(e: RunEvent): void
}

export const useRunStore = create<RunState>((set, get) => ({
  runs: {},
  activeRunId: null,
  async start(workflowId, triggerInputs) {
    const id = await api.runs.start(workflowId, { triggerInputs })
    set({ activeRunId: id })
    await get().load(id)
    return id
  },
  async load(runId) {
    const run = await api.runs.get(runId)
    if (run) set((s) => ({ runs: { ...s.runs, [runId]: run } }))
  },
  setActive(runId) {
    set({ activeRunId: runId })
  },
  handle(e) {
    const run = get().runs[e.runId]
    if (!run) {
      void get().load(e.runId)
      return
    }
    set((s) => ({ runs: { ...s.runs, [e.runId]: applyRunEvent(run, e) } }))
  }
}))

let subscribed = false
/** Call once from the app shell. */
export function subscribeToRunEvents(): () => void {
  if (subscribed) return () => {}
  subscribed = true
  const off = api.runs.onEvent((e) => useRunStore.getState().handle(e))
  return () => {
    subscribed = false
    off()
  }
}
