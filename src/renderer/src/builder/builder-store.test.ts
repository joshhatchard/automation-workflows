// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createEdge, createNode, createWorkflow } from '@shared/factory'
import type { BuildWorkflowRequest, Workflow } from '@shared/types'

/** Fake main process: an in-memory workflow store and a scripted builder. */
const saved = new Map<string, Workflow>()
const buildCalls: BuildWorkflowRequest[] = []
let nextBuild: (base: Workflow, req: BuildWorkflowRequest) => Workflow | Promise<Workflow> = (b) =>
  b

vi.mock('@/lib/api', () => ({
  api: {
    workflows: {
      list: async () => [],
      get: async (id: string) => saved.get(id) ?? null,
      save: async (wf: Workflow) => {
        saved.set(wf.id, wf)
        return wf
      },
      create: async () => {
        const wf = createWorkflow()
        saved.set(wf.id, wf)
        return wf
      }
    },
    ai: {
      providers: async () => [
        { id: 'claude-code', label: 'Claude Code', available: false, reason: 'Not found' },
        { id: 'codex', label: 'Codex', available: true },
        { id: 'mock', label: 'Dry run (no AI)', available: true }
      ],
      getSettings: async () => ({ defaultProvider: 'claude-code', anthropicKeySet: false }),
      buildWorkflow: async (req: BuildWorkflowRequest) => {
        buildCalls.push(req)
        const base = saved.get(req.baseWorkflowId!)!
        return { workflow: await nextBuild(structuredClone(base), req), notes: 'Added a step.' }
      }
    }
  }
}))

const { useBuilderStore } = await import('./builder-store')
const { useWorkflowStore } = await import('@/store/workflow-store')

/** A build that adds one agent after the start step. */
function addsAgent(base: Workflow): Workflow {
  const n = createNode('agent', { label: 'Write hooks', position: { x: 320, y: 0 } })
  return {
    ...base,
    nodes: [...base.nodes, n],
    edges: [...base.edges, createEdge(base.nodes[0]!.id, n.id)]
  }
}

beforeEach(() => {
  saved.clear()
  buildCalls.length = 0
  nextBuild = addsAgent
  useWorkflowStore.setState({ workflow: null, dirty: false, selectedNodeIds: [] })
  useBuilderStore.setState({
    messages: [],
    proposal: null,
    busy: false,
    workflowId: null,
    provider: 'codex',
    model: ''
  })
})

describe('builder store', () => {
  it('picks an available provider when the default is not set up', async () => {
    await useBuilderStore.getState().loadProviders()
    expect(useBuilderStore.getState().provider).toBe('codex')
    expect(useBuilderStore.getState().providers).toHaveLength(3)
  })

  it('creates a blank workflow for a first prompt, previews, then applies', async () => {
    await useBuilderStore.getState().send('Make me a hooks workflow')
    const wf = useWorkflowStore.getState().workflow!
    expect(wf).toBeTruthy()
    expect(buildCalls[0]).toMatchObject({
      prompt: 'Make me a hooks workflow',
      provider: 'codex',
      baseWorkflowId: wf.id
    })

    const { proposal, messages } = useBuilderStore.getState()
    expect(proposal?.diff.added).toHaveLength(1)
    expect(messages.map((m) => m.role)).toEqual(['user', 'ai'])
    // nothing changed yet
    expect(useWorkflowStore.getState().workflow!.nodes).toHaveLength(1)

    useBuilderStore.getState().apply()
    const after = useWorkflowStore.getState()
    expect(after.workflow!.nodes.map((n) => n.label)).toEqual(['Start', 'Write hooks'])
    expect(after.workflow!.lastEditedBy).toBe('ai')
    expect(after.dirty).toBe(true)
    expect(after.selectedNodeIds).toEqual([proposal!.diff.added[0]])
    expect(useBuilderStore.getState().proposal).toBeNull()
  })

  it('discards without touching the workflow', async () => {
    await useWorkflowStore.getState().create()
    await useBuilderStore.getState().send('add a step')
    useBuilderStore.getState().discard()
    expect(useBuilderStore.getState().proposal).toBeNull()
    expect(useWorkflowStore.getState().workflow!.nodes).toHaveLength(1)
  })

  it('refines a waiting change with a follow-up', async () => {
    await useWorkflowStore.getState().create()
    await useBuilderStore.getState().send('add a hooks step')
    await useBuilderStore.getState().send('make it write 5')
    expect(buildCalls[1]!.prompt).toBe('add a hooks step\n\nThen also: make it write 5')
  })

  it('refuses to apply when the workflow was edited after the draft', async () => {
    await useWorkflowStore.getState().create()
    await useBuilderStore.getState().send('add a step')
    useWorkflowStore.getState().update((wf) => ({ ...wf, name: 'Edited by hand' }))
    useBuilderStore.getState().apply()
    expect(useWorkflowStore.getState().workflow!.nodes).toHaveLength(1)
    expect(useBuilderStore.getState().messages.at(-1)?.text).toMatch(/changed since/)
    expect(useBuilderStore.getState().proposal).not.toBeNull()
  })

  it('shows errors from main in plain words', async () => {
    nextBuild = () => {
      throw new Error(
        "Error invoking remote method 'ai:buildWorkflow': Error: Claude Code isn't connected yet."
      )
    }
    await useWorkflowStore.getState().create()
    await useBuilderStore.getState().send('add a step')
    expect(useBuilderStore.getState().messages.at(-1)).toMatchObject({
      role: 'system',
      text: "Claude Code isn't connected yet."
    })
    expect(useBuilderStore.getState().busy).toBe(false)
  })

  it('points a request at one selected step', async () => {
    await useWorkflowStore.getState().create()
    useWorkflowStore.getState().update((wf) => addsAgent(wf))
    await useWorkflowStore.getState().save()
    const step = useWorkflowStore.getState().workflow!.nodes[1]!
    await useBuilderStore.getState().send('use sonnet', step.id)
    expect(buildCalls[0]!.prompt).toBe(
      `About the selected step "Write hooks" (key: ${step.key}). Change only this step unless I say otherwise.\n\nuse sonnet`
    )
    expect(useBuilderStore.getState().messages[0]).toMatchObject({
      role: 'user',
      text: 'use sonnet',
      about: 'Write hooks'
    })
  })

  it('says so when the answer changes nothing', async () => {
    nextBuild = (b) => b
    await useWorkflowStore.getState().create()
    await useBuilderStore.getState().send('do nothing')
    expect(useBuilderStore.getState().proposal).toBeNull()
    expect(useBuilderStore.getState().messages.at(-1)?.text).toMatch(/doesn’t change anything/)
  })
})
