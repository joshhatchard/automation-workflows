import { describe, expect, it } from 'vitest'
import { resolveModelRef } from './model-ref'

const settings = { defaultProvider: 'claude-code' as const, defaultModel: 'sonnet' }

describe('resolveModelRef', () => {
  it('keeps a step’s own model', () => {
    expect(
      resolveModelRef(
        { provider: 'codex', model: 'gpt-5-codex' },
        { defaultModel: { provider: 'anthropic' } },
        settings
      )
    ).toEqual({
      provider: 'codex',
      model: 'gpt-5-codex'
    })
    expect(resolveModelRef({ provider: 'anthropic', model: '' }, undefined, settings)).toEqual({
      provider: 'anthropic',
      model: undefined
    })
  })

  it('uses the workflow default, then the app default, for inheriting steps', () => {
    const step = { provider: 'mock' as const, inherit: true }
    expect(
      resolveModelRef(
        step,
        { defaultModel: { provider: 'anthropic', model: 'claude-opus-5-6' } },
        settings
      )
    ).toEqual({
      provider: 'anthropic',
      model: 'claude-opus-5-6'
    })
    expect(resolveModelRef(step, {}, settings)).toEqual({
      provider: 'claude-code',
      model: 'sonnet'
    })
    expect(
      resolveModelRef(step, { defaultModel: { provider: 'codex', inherit: true } }, settings)
    ).toEqual({
      provider: 'claude-code',
      model: 'sonnet'
    })
  })
})

describe('saved workflows keep the new model fields', () => {
  it('round-trips defaultModel and inherit through parseWorkflow', async () => {
    const { createWorkflow, createNode } = await import('./factory')
    const { parseWorkflow } = await import('./schema')
    const wf = createWorkflow('t')
    wf.defaultModel = { provider: 'anthropic', model: 'claude-opus-5-6' }
    const agent = createNode('agent')
    agent.config.model = { provider: 'claude-code', inherit: true }
    wf.nodes.push(agent)
    const r = parseWorkflow(JSON.parse(JSON.stringify(wf)))
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.workflow.defaultModel).toEqual({ provider: 'anthropic', model: 'claude-opus-5-6' })
      const node = r.workflow.nodes.find((n) => n.kind === 'agent')
      expect(node?.kind === 'agent' && node.config.model.inherit).toBe(true)
    }
  })
})
