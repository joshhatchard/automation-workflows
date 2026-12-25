import { createEdge, createNode, createWorkflow } from '@shared/factory'
import type { HumanInputRequest, Run, RunEvent, Workflow } from '@shared/types'

/** A small workflow for run-screen tests: Start -> Find ideas -> Pick ideas -> Save. */
export function makeWorkflow(): Workflow {
  const wf = createWorkflow('Reel ideas')
  const start = wf.nodes[0]!
  const agent = createNode('agent', { label: 'Find ideas', position: { x: 200, y: 0 } })
  const human = createNode('human', {
    label: 'Pick ideas',
    position: { x: 400, y: 0 },
    config: {
      instructions: 'Pick the ideas you like.\nTwo is plenty.',
      fields: [{ key: 'picks', label: 'Ideas', type: 'multichoice', required: true }]
    }
  })
  const out = createNode('output', { label: 'Save', position: { x: 600, y: 0 } })
  const note = createNode('note', { label: 'Note', position: { x: 0, y: 200 } })
  return {
    ...wf,
    nodes: [start, agent, human, out, note],
    edges: [
      createEdge(start.id, agent.id),
      createEdge(agent.id, human.id),
      createEdge(human.id, out.id)
    ]
  }
}

export function makeRun(wf: Workflow = makeWorkflow(), patch: Partial<Run> = {}): Run {
  return {
    id: 'run-1',
    workflowId: wf.id,
    workflow: wf,
    status: 'running',
    startedAt: '2026-12-25T10:00:00.000Z',
    nodes: {},
    trigger: 'manual',
    ...patch
  }
}

export function stepId(wf: Workflow, label: string): string {
  return wf.nodes.find((n) => n.label === label)!.id
}

export function humanRequest(wf: Workflow): HumanInputRequest {
  return {
    nodeId: stepId(wf, 'Pick ideas'),
    instructions: 'Pick the ideas you like.\nTwo is plenty.',
    fields: [
      {
        key: 'picks',
        label: 'Ideas',
        type: 'multichoice',
        required: true,
        options: ['Desk setup', 'Morning routine', 'Coffee hack']
      }
    ],
    upstream: { find_ideas: { text: '1. Desk setup\n2. Morning routine', artifacts: [] } }
  }
}

/** Events that take the fixture run up to "Pick ideas" waiting for the user. */
export function eventsToWaiting(wf: Workflow, runId = 'run-1'): RunEvent[] {
  const start = wf.nodes[0]!.id
  const agent = stepId(wf, 'Find ideas')
  const human = stepId(wf, 'Pick ideas')
  return [
    {
      type: 'node.status',
      runId,
      nodeId: start,
      status: 'running',
      at: '2026-12-25T10:00:00.100Z'
    },
    {
      type: 'node.output',
      runId,
      nodeId: start,
      output: { text: '', artifacts: [] }
    },
    {
      type: 'node.status',
      runId,
      nodeId: start,
      status: 'succeeded',
      at: '2026-12-25T10:00:00.200Z'
    },
    {
      type: 'node.status',
      runId,
      nodeId: agent,
      status: 'running',
      at: '2026-12-25T10:00:01.000Z'
    },
    { type: 'node.text', runId, nodeId: agent, delta: '1. Desk setup\n' },
    {
      type: 'node.tool_call',
      runId,
      nodeId: agent,
      call: {
        callId: 'c1',
        toolId: 'web_search',
        input: { q: 'reels' },
        ok: true,
        summary: '8 results',
        startedAt: '2026-12-25T10:00:02.000Z'
      }
    },
    {
      type: 'node.output',
      runId,
      nodeId: agent,
      output: { text: '1. Desk setup', artifacts: [] },
      usage: { costUsd: 0.012, inputTokens: 100, outputTokens: 50 }
    },
    {
      type: 'node.status',
      runId,
      nodeId: agent,
      status: 'succeeded',
      at: '2026-12-25T10:00:05.000Z'
    },
    { type: 'node.waiting_input', runId, nodeId: human, request: humanRequest(wf) },
    { type: 'run.status', runId, status: 'waiting', at: '2026-12-25T10:00:05.100Z' }
  ]
}
