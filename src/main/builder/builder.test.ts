import { describe, expect, it } from 'vitest'
import { createWorkflow } from '@shared/factory'
import { validateWorkflow } from '@shared/graph'
import { buildReelsWorkflow } from '@shared/templates/reels'
import type {
  AiEvent,
  AiProvider,
  AiRequest,
  AiSettings,
  BuildWorkflowRequest,
  ProviderId,
  Skill,
  ToolDefinition,
  Workflow
} from '@shared/types'
import { MockProvider } from '../ai/providers/mock'
import type { ProviderRegistry, SkillStore, ToolRegistry } from '../services'
import { BUILTIN_TOOL_DEFS } from '../tools/builtin/definitions'
import { AiWorkflowBuilder } from './builder'
import type { DraftPatch } from './draft'

/** Provider that answers with canned replies, one per call, and records what it was asked. */
class ScriptedProvider implements AiProvider {
  readonly id = 'claude-code' as const
  readonly label = 'Scripted'
  readonly requests: AiRequest[] = []
  constructor(private readonly replies: (DraftPatch | string | { error: string })[]) {}
  async detect() {
    return { id: this.id, label: this.label, available: true }
  }
  async *run(req: AiRequest): AsyncIterable<AiEvent> {
    this.requests.push(req)
    const reply = this.replies[this.requests.length - 1]
    if (reply === undefined) throw new Error('No more scripted replies')
    if (typeof reply === 'string') {
      yield { type: 'text', delta: reply }
      yield { type: 'done', text: reply }
    } else if ('error' in reply) {
      yield { type: 'error', message: reply.error }
    } else {
      yield { type: 'done', text: JSON.stringify(reply), json: reply }
    }
  }
}

function setup(provider: AiProvider, settings: Partial<AiSettings> = {}) {
  const providers = new Map<ProviderId, AiProvider>([
    [provider.id, provider],
    ['mock', new MockProvider()]
  ])
  const registry: ProviderRegistry = {
    get: (id) => providers.get(id)!,
    list: () => [...providers.values()],
    statuses: async () => [],
    settings: {
      get: async () => ({ defaultProvider: 'claude-code', anthropicKeySet: false, ...settings }),
      set: async () => ({ defaultProvider: 'claude-code', anthropicKeySet: false })
    },
    setAnthropicKey: async () => {},
    getAnthropicKey: async () => null
  }
  const toolDefs: ToolDefinition[] = Object.values(BUILTIN_TOOL_DEFS).map((d) => ({
    ...d,
    available: true
  }))
  const tools = { list: async () => toolDefs } as unknown as ToolRegistry
  const skillList: Skill[] = [
    {
      id: 'hook-writing',
      name: 'Hook writing',
      description: 'Write scroll-stopping hooks',
      instructions: '...',
      source: 'builtin',
      updatedAt: '2026-01-01T00:00:00.000Z'
    }
  ]
  const skills = { list: async () => skillList } as unknown as SkillStore
  return new AiWorkflowBuilder({ providers: registry, tools, skills })
}

const req = (prompt: string, extra: Partial<BuildWorkflowRequest> = {}): BuildWorkflowRequest => ({
  prompt,
  provider: 'claude-code',
  ...extra
})

const byKey = (wf: Workflow, key: string) => wf.nodes.find((n) => n.key === key)!

describe('AiWorkflowBuilder', () => {
  it('builds a whole workflow from a prompt on a blank start', async () => {
    const draft: DraftPatch = {
      summary: 'Built a research workflow.',
      ops: [
        { op: 'setMeta', name: 'Problem research', icon: '🔎' },
        {
          op: 'updateNode',
          key: 'start',
          config: { inputs: [{ key: 'topic', label: 'Topic', type: 'text', required: true }] }
        },
        {
          op: 'addNode',
          kind: 'agent',
          key: 'find_problems',
          label: 'Find problems',
          after: 'start',
          config: {
            instructions: 'Find 10 problems people post about {{trigger.topic}}.',
            outputFormat: 'json',
            jsonSchema: {
              type: 'object',
              properties: { problems: { type: 'array', items: { type: 'string' } } }
            },
            tools: ['web_search']
          }
        },
        {
          op: 'addNode',
          kind: 'human',
          key: 'pick',
          label: 'Pick problems',
          after: 'find_problems',
          config: {
            instructions: 'Pick the ones worth digging into.',
            fields: [
              {
                key: 'chosen',
                label: 'Problems',
                type: 'multichoice',
                optionsFrom: '{{steps.find_problems.json.problems}}'
              }
            ]
          }
        },
        {
          op: 'addNode',
          kind: 'output',
          key: 'save',
          label: 'Save',
          after: 'pick',
          config: { format: 'markdown', fileName: 'problems.md' }
        }
      ]
    }
    const provider = new ScriptedProvider([draft])
    const { workflow, notes, patch } = await setup(provider).build(
      req('Research problems'),
      createWorkflow()
    )

    expect(workflow.name).toBe('Problem research')
    expect(workflow.icon).toBe('🔎')
    expect(workflow.nodes.map((n) => n.key)).toEqual(['start', 'find_problems', 'pick', 'save'])
    expect(workflow.edges).toHaveLength(3)
    expect(validateWorkflow(workflow).filter((i) => i.level === 'error')).toEqual([])
    expect(notes.split('\n')[0]).toBe('Built a research workflow.')
    expect(patch.ops.filter((o) => o.op === 'addNode')).toHaveLength(3)

    const trigger = byKey(workflow, 'start')
    expect(
      trigger.kind === 'trigger' && trigger.config.type === 'manual' && trigger.config.inputs
    ).toHaveLength(1)
    const agent = byKey(workflow, 'find_problems')
    if (agent.kind !== 'agent') throw new Error('expected agent')
    expect(agent.config.model).toEqual({ provider: 'claude-code' })
    expect(agent.config.tools).toEqual(['web_search'])
    expect(agent.config.inputTemplate).toBe('{{input}}')
    // left to right
    const xs = ['start', 'find_problems', 'pick', 'save'].map((k) => byKey(workflow, k).position.x)
    expect([...xs].sort((a, b) => a - b)).toEqual(xs)
    expect(new Set(xs).size).toBe(4)

    // the provider was asked for JSON with our schema and a throwaway folder
    const sent = provider.requests[0]!
    expect(sent.outputFormat).toBe('json')
    expect(sent.jsonSchema).toBeDefined()
    expect(sent.cwd).toMatch(/flowboard-builder-/)
    expect(sent.system).toContain('web_search')
    expect(sent.system).toContain('hook-writing')
    expect(sent.prompt).toContain('Research problems')
  })

  it('edits an existing workflow and leaves the rest alone', async () => {
    const base = buildReelsWorkflow()
    const hooks = base.nodes.find((n) => n.label === 'Break down the hooks')!
    const draft: DraftPatch = {
      summary: 'Added a caption writer after the hook breakdown.',
      ops: [
        {
          op: 'addNode',
          kind: 'agent',
          key: 'captions',
          label: 'Write captions',
          after: hooks.key,
          config: {
            instructions: 'Write 3 captions from {{steps.' + hooks.key + '.text}}.',
            outputFormat: 'markdown',
            skills: ['Hook writing']
          }
        }
      ]
    }
    const { workflow } = await setup(new ScriptedProvider([draft])).build(req('add captions'), base)

    expect(workflow.nodes).toHaveLength(base.nodes.length + 1)
    for (const n of base.nodes) expect(workflow.nodes.find((m) => m.id === n.id)).toEqual(n)
    for (const e of base.edges) expect(workflow.edges).toContainEqual(e)
    const added = byKey(workflow, 'captions')
    if (added.kind !== 'agent') throw new Error('expected agent')
    expect(added.config.skills).toEqual(['hook-writing']) // matched by name
    expect(workflow.edges).toContainEqual(
      expect.objectContaining({ source: hooks.id, target: added.id })
    )
    expect(added.position.x).toBeGreaterThan(hooks.position.x)
    // no overlap with any existing step
    for (const n of base.nodes) {
      const clash =
        Math.abs(n.position.x - added.position.x) < 260 &&
        Math.abs(n.position.y - added.position.y) < 130
      expect(clash).toBe(false)
    }
  })

  it('fixes clashing keys, drops unknown tools and uses the default model', async () => {
    const draft: DraftPatch = {
      summary: 'Added a step.',
      ops: [
        {
          op: 'addNode',
          kind: 'agent',
          key: 'start',
          label: 'Another start-ish step',
          after: 'start',
          config: { instructions: 'x', outputFormat: 'text', tools: ['web_fetch', 'teleport'] }
        },
        // "start" now means the new step for the rest of the change
        { op: 'addNode', kind: 'note', key: 'n', label: 'Note', after: 'start' }
      ]
    }
    const { workflow, notes } = await setup(new ScriptedProvider([draft]), {
      defaultProvider: 'codex',
      defaultModel: 'gpt-5-codex'
    }).build(req('x'), createWorkflow())
    const added = byKey(workflow, 'start_2')
    if (added.kind !== 'agent') throw new Error('expected agent')
    expect(added.config.tools).toEqual(['web_fetch'])
    expect(added.config.model).toEqual({ provider: 'codex', model: 'gpt-5-codex' })
    expect(notes).toContain('start_2')
    expect(notes).toContain('teleport')
    const note = byKey(workflow, 'n')
    expect(workflow.edges).toContainEqual(
      expect.objectContaining({ source: added.id, target: note.id })
    )
  })

  it('retries once with the problems when the first answer does not fit', async () => {
    const bad: DraftPatch = {
      summary: 'x',
      ops: [{ op: 'addNode', kind: 'agent', key: 'a', label: 'A', after: 'nope' }]
    }
    const good: DraftPatch = {
      summary: 'Added A.',
      ops: [{ op: 'addNode', kind: 'agent', key: 'a', label: 'A', after: 'start' }]
    }
    const provider = new ScriptedProvider([bad, good])
    const { workflow } = await setup(provider).build(req('add A'), createWorkflow())
    expect(provider.requests).toHaveLength(2)
    expect(provider.requests[1]!.prompt).toContain('no step with the key "nope"')
    expect(provider.requests[1]!.prompt).toContain('Your previous answer')
    expect(byKey(workflow, 'a')).toBeDefined()
  })

  it('gives up after the second bad answer', async () => {
    const twoTriggers: DraftPatch = {
      summary: 'x',
      ops: [{ op: 'addNode', kind: 'trigger', key: 'go', label: 'Go' }]
    }
    const provider = new ScriptedProvider([twoTriggers, twoTriggers])
    await expect(setup(provider).build(req('x'), createWorkflow())).rejects.toThrow(
      /already has a start step/
    )
    expect(provider.requests).toHaveLength(2)
  })

  it('rejects changes that would loop', async () => {
    const draft: DraftPatch = {
      summary: 'x',
      ops: [
        { op: 'addNode', kind: 'agent', key: 'a', label: 'A', after: 'start' },
        { op: 'addNode', kind: 'agent', key: 'b', label: 'B', after: 'a' },
        { op: 'connect', from: 'b', to: 'a' }
      ]
    }
    await expect(
      setup(new ScriptedProvider([draft, draft])).build(req('x'), createWorkflow())
    ).rejects.toThrow(/loop back/)
  })

  it('reads JSON from a plain text answer, with fences and nulls', async () => {
    const text =
      'Here you go:\n```json\n' +
      JSON.stringify({
        summary: 'Added A.',
        ops: [
          {
            op: 'addNode',
            kind: 'note',
            key: null,
            label: 'Remember',
            after: null,
            config: { text: 'hi' }
          }
        ]
      }) +
      '\n```'
    const { workflow } = await setup(new ScriptedProvider([text])).build(req('x'), createWorkflow())
    expect(workflow.nodes.some((n) => n.kind === 'note' && n.label === 'Remember')).toBe(true)
  })

  it('passes provider errors through in plain words', async () => {
    await expect(
      setup(new ScriptedProvider([{ error: 'Claude Code not found' }])).build(
        req('x'),
        createWorkflow()
      )
    ).rejects.toThrow('Claude Code not found')
  })

  it('updates and removes steps and connections', async () => {
    const base = buildReelsWorkflow()
    const voice = base.nodes.find((n) => n.label === 'Voiceover (preview)')!
    const scripts = base.nodes.find((n) => n.label === 'Write scripts')!
    const draft: DraftPatch = {
      summary: 'Removed the voiceover and made scripts shorter.',
      ops: [
        { op: 'removeNode', key: voice.key },
        {
          op: 'updateNode',
          key: scripts.key,
          label: 'Write short scripts',
          config: { maxTurns: 2 }
        }
      ]
    }
    const { workflow } = await setup(new ScriptedProvider([draft])).build(req('x'), base)
    expect(workflow.nodes.find((n) => n.id === voice.id)).toBeUndefined()
    expect(workflow.edges.some((e) => e.source === voice.id || e.target === voice.id)).toBe(false)
    const s = workflow.nodes.find((n) => n.id === scripts.id)!
    if (s.kind !== 'agent' || scripts.kind !== 'agent') throw new Error('expected agent')
    expect(s.label).toBe('Write short scripts')
    expect(s.config.maxTurns).toBe(2)
    expect(s.config.instructions).toBe(scripts.config.instructions)
  })

  it('makes an offline change with the dry run provider', async () => {
    const provider = new ScriptedProvider([])
    const { workflow, notes } = await setup(provider).build(
      req('Turn podcast episodes into tweets', { provider: 'mock' }),
      createWorkflow()
    )
    expect(provider.requests).toHaveLength(0)
    expect(notes).toMatch(/^Dry run/)
    expect(workflow.name).toBe('Turn podcast episodes into tweets')
    expect(workflow.nodes.map((n) => n.kind)).toEqual(['trigger', 'agent', 'output'])
    expect(validateWorkflow(workflow).filter((i) => i.level === 'error')).toEqual([])
  })

  it('asks for a prompt', async () => {
    await expect(setup(new ScriptedProvider([])).build(req('  '))).rejects.toThrow(/Describe/)
  })
})
