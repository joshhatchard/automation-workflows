import { describe, expect, it } from 'vitest'
import { createMockApi } from './mock-api'

describe('createMockApi', () => {
  it('creates from a template and lists it', async () => {
    const api = createMockApi()
    const wf = await api.workflows.create({ templateId: 'reels-pipeline' })
    expect((await api.workflows.list()).map((s) => s.id)).toEqual([wf.id])
  })
  it('delivers emitted run events', () => {
    const api = createMockApi()
    const got: string[] = []
    const off = api.runs.onEvent((e) => got.push(e.type))
    api.emit({ type: 'run.started', runId: 'r', workflowId: 'w', at: 't' })
    off()
    api.emit({ type: 'run.started', runId: 'r', workflowId: 'w', at: 't' })
    expect(got).toEqual(['run.started'])
  })
})
