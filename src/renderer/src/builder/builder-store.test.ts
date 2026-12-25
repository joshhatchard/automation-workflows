// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createEdge, createNode, createWorkflow } from '@shared/factory'
import type { BuildWorkflowRequest, Workflow } from '@shared/types'

/** Fake main process: an in-memory workflow store and a scripted builder. */
const saved = new Map<string, Workflow>()
const buildCalls: BuildWorkflowRequest[] = []
const savedSkills: unknown[] = []
const savedTools: unknown[] = []
let extras: Record<string, unknown> = {}
let failToolSave = false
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
        return {
          workflow: await nextBuild(structuredClone(base), req),
          notes: 'Added a step.',
          ...extras
        }
      }
    },
    skills: {
      save: async (s: unknown) => {
        savedSkills.push(s)
        return s
      }
    },
    tools: {
      saveCustom: async (t: unknown) => {
        if (failToolSave)
          throw new Error("Error invoking remote method 'tools:saveCustom': Error: Bad URL")
        savedTools.push(t)
        return t
      }
    }
  }
}))

const { useBuilderStore } = await import('./builder-store')
const { useWorkflowStore } = await import('@/store/workflow-store')
const { useRunStore } = await import('@/store/run-store')
const { useUiStore } = await import('@/store/ui-store')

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
  savedSkills.length = 0
  savedTools.length = 0
  extras = {}
  failToolSave = false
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

  it('explains without making a proposal or touching a waiting one', async () => {
    await useWorkflowStore.getState().create()
    await useBuilderStore.getState().send('add a step')
    const waiting = useBuilderStore.getState().proposal
    nextBuild = (b) => b
    await useBuilderStore.getState().explain()
    expect(buildCalls[1]!.prompt).toMatch(/^Explain this workflow in plain words/)
    expect(useBuilderStore.getState().proposal).toBe(waiting)
    const last = useBuilderStore.getState().messages.slice(-2)
    expect(last.map((m) => [m.role, m.text])).toEqual([
      ['user', 'Explain this workflow'],
      ['ai', 'Added a step.']
    ])
  })

  it('asks for a fix with the failed step’s error and logs', async () => {
    await useWorkflowStore.getState().create()
    useWorkflowStore.getState().update((wf) => addsAgent(wf))
    await useWorkflowStore.getState().save()
    const wf = useWorkflowStore.getState().workflow!
    const step = wf.nodes[1]!
    useRunStore.setState({
      activeRunId: 'r1',
      runs: {
        r1: {
          id: 'r1',
          workflowId: wf.id,
          workflow: wf,
          status: 'failed',
          startedAt: 'x',
          trigger: 'manual',
          nodes: {
            [step.id]: {
              nodeId: step.id,
              status: 'failed',
              error: 'Claude Code not found',
              toolCalls: [],
              logs: [{ at: 'x', level: 'error', message: 'spawn claude ENOENT' }],
              attempt: 1
            }
          }
        }
      }
    } as never)
    useUiStore.setState({ rightPanel: 'inspector' })
    await useBuilderStore.getState().fixStep(step.id)
    expect(useUiStore.getState().rightPanel).toBe('builder')
    const prompt = buildCalls[0]!.prompt
    expect(prompt).toContain(`About the selected step "Write hooks" (key: ${step.key}).`)
    expect(prompt).toContain('Error: Claude Code not found')
    expect(prompt).toContain('[error] spawn claude ENOENT')
    expect(useBuilderStore.getState().messages[0]).toMatchObject({
      text: 'Fix “Write hooks”',
      about: 'Write hooks'
    })
  })

  it('saves new skills and tools first, then applies the change', async () => {
    const skill = {
      id: 'brand-voice',
      name: 'Brand voice',
      description: '',
      instructions: 'x',
      source: 'user',
      updatedAt: 'x'
    }
    const tool = {
      kind: 'http',
      id: 'custom:city-weather',
      name: 'City weather',
      description: '',
      method: 'GET',
      url: 'https://wttr.in/{{input.city}}',
      inputSchema: {}
    }
    extras = { newSkills: [skill], newTools: [tool] }
    await useWorkflowStore.getState().create()
    await useBuilderStore.getState().send('add weather')
    expect(useBuilderStore.getState().proposal?.newTools).toEqual([tool])
    await useBuilderStore.getState().apply()
    expect(savedSkills).toEqual([skill])
    expect(savedTools).toEqual([tool])
    expect(useWorkflowStore.getState().workflow!.nodes).toHaveLength(2)
    expect(useBuilderStore.getState().messages.at(-1)?.text).toBe(
      'Applied, and saved the skill “Brand voice” and the tool “City weather”.'
    )
  })

  it('changes nothing when a new tool can’t be saved', async () => {
    extras = {
      newTools: [
        {
          kind: 'http',
          id: 'custom:x',
          name: 'X',
          description: '',
          method: 'GET',
          url: 'nope',
          inputSchema: {}
        }
      ]
    }
    failToolSave = true
    await useWorkflowStore.getState().create()
    await useBuilderStore.getState().send('add x')
    await useBuilderStore.getState().apply()
    expect(useWorkflowStore.getState().workflow!.nodes).toHaveLength(1)
    expect(useBuilderStore.getState().proposal).not.toBeNull()
    expect(useBuilderStore.getState().messages.at(-1)?.text).toBe(
      'Couldn’t save the new skill or tool, so nothing changed: Bad URL'
    )
  })

  it('offers a change that only adds a skill', async () => {
    nextBuild = (b) => b
    extras = {
      newSkills: [
        { id: 'k', name: 'K', description: '', instructions: 'x', source: 'user', updatedAt: 'x' }
      ]
    }
    await useWorkflowStore.getState().create()
    await useBuilderStore.getState().send('make a skill')
    expect(useBuilderStore.getState().proposal?.newSkills).toHaveLength(1)
  })

  it('says so when the answer changes nothing', async () => {
    nextBuild = (b) => b
    await useWorkflowStore.getState().create()
    await useBuilderStore.getState().send('do nothing')
    expect(useBuilderStore.getState().proposal).toBeNull()
    expect(useBuilderStore.getState().messages.at(-1)?.text).toMatch(/doesn’t change anything/)
  })
})
