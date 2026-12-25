// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { Run } from '@shared/types'
import { createWorkflow } from '@shared/factory'

vi.mock('@/lib/api', () => ({ api: {} }))
const { applyRunEvent } = await import('./run-store')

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
})
