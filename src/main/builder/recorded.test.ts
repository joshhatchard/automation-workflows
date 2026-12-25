import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createWorkflow } from '@shared/factory'
import { ancestors, validateWorkflow } from '@shared/graph'
import { buildReelsWorkflow } from '@shared/templates/reels'
import type { AgentNode, Workflow, WorkflowNode } from '@shared/types'
import { ScriptedProvider, setup } from './test-helpers'

/**
 * Real-world requests with recorded answers (written in the shape a good
 * model sends back, including the messy bits: code fences, nulls, tool
 * names instead of ids, bare model names). No AI is called.
 */
const fixture = (name: string): object | string => {
  const raw = readFileSync(join(__dirname, 'fixtures', name), 'utf8')
  return name.endsWith('.json') ? (JSON.parse(raw) as object) : raw
}

const byKey = (wf: Workflow, key: string): WorkflowNode => {
  const n = wf.nodes.find((x) => x.key === key)
  if (!n) throw new Error(`no step ${key}`)
  return n
}
const agent = (wf: Workflow, key: string): AgentNode => {
  const n = byKey(wf, key)
  if (n.kind !== 'agent') throw new Error(`${key} is not an agent`)
  return n
}
const errorsOf = (wf: Workflow) => validateWorkflow(wf).filter((i) => i.level === 'error')
const keyOf = (wf: Workflow, id: string) => wf.nodes.find((n) => n.id === id)?.key

/** Every {{steps.x...}} reference points at an earlier step. */
function referencesAreUpstream(wf: Workflow): string[] {
  const bad: string[] = []
  for (const n of wf.nodes) {
    const text = JSON.stringify(n.config)
    const before = new Set(ancestors(wf, n.id).map((id) => keyOf(wf, id)))
    for (const m of text.matchAll(/\{\{\s*steps\.([a-z0-9_]+)/g)) {
      if (!before.has(m[1]!)) bad.push(`${n.key} -> ${m[1]}`)
    }
  }
  return bad
}

/** The text the panel sends when one step is selected. Keep in sync with the renderer's focusPrompt. */
const aboutStep = (label: string, key: string, text: string) =>
  `About the selected step "${label}" (key: ${key}). Change only this step unless I say otherwise.\n\n${text}`

describe('recorded answers: new workflows', () => {
  it('reels pipeline from a blank workflow', async () => {
    const provider = new ScriptedProvider([fixture('reels-from-blank.json')])
    const { workflow, notes } = await setup(provider).build(
      {
        prompt:
          'Find viral reels in my niche, let me pick the best 5, break down their hooks, write hooks and scripts for my account, and save everything.',
        provider: 'claude-code'
      },
      createWorkflow()
    )
    expect(errorsOf(workflow)).toEqual([])
    expect(referencesAreUpstream(workflow)).toEqual([])
    expect(workflow.name).toBe('Viral reels to scripts')
    expect(workflow.nodes.map((n) => n.key)).toEqual([
      'start',
      'find_reels',
      'pick_reels',
      'break_down_hooks',
      'write_hooks',
      'write_scripts',
      'save_pack'
    ])
    const pick = byKey(workflow, 'pick_reels')
    expect(pick.kind === 'human' && pick.config.fields[0]?.optionsFrom).toBe(
      '{{steps.find_reels.json.reels}}'
    )
    expect(agent(workflow, 'find_reels').config.tools).toEqual(['web_search', 'web_fetch'])
    expect(agent(workflow, 'write_hooks').config.skills).toEqual(['hook-writing'])
    // save_pack gets both hooks and scripts
    const save = byKey(workflow, 'save_pack')
    expect(
      workflow.edges.filter((e) => e.target === save.id).map((e) => keyOf(workflow, e.source))
    ).toEqual(['write_scripts', 'write_hooks'])
    // the main chain runs left to right
    const chain = [
      'start',
      'find_reels',
      'pick_reels',
      'break_down_hooks',
      'write_hooks',
      'write_scripts',
      'save_pack'
    ]
    const xs = chain.map((k) => byKey(workflow, k).position.x)
    expect(xs).toEqual([...xs].sort((a, b) => a - b))
    expect(notes.split('\n')).toHaveLength(1) // nothing needed fixing
  })

  it('research workflow from a chatty text answer with nulls and tool names', async () => {
    const { workflow } = await setup(
      new ScriptedProvider([fixture('research-text-answer.txt')])
    ).build(
      {
        prompt:
          'Research what problems design students complain about on Reddit and give me a ranked list.',
        provider: 'claude-code'
      },
      createWorkflow()
    )
    expect(errorsOf(workflow)).toEqual([])
    expect(workflow.name).toBe('Design student problems')
    expect(workflow.description).toBeUndefined()
    const search = agent(workflow, 'search_reddit')
    expect(search.config.tools).toEqual(['web_search', 'web_fetch'])
    expect(search.config.model).toEqual({ provider: 'claude-code', model: 'sonnet' })
    expect(search.config.jsonSchema).toBeUndefined()
    expect(agent(workflow, 'rank_problems').config.model).toEqual({
      provider: 'claude-code',
      model: 'sonnet'
    })
    expect(byKey(workflow, 'start').label).toBe('Start')
  })
})

describe('recorded answers: editing the reels template', () => {
  it('adds captions after scripts and feeds them into the saved pack', async () => {
    const base = buildReelsWorkflow()
    const { workflow } = await setup(
      new ScriptedProvider([fixture('reels-add-captions.json')])
    ).build(
      { prompt: 'After the scripts, write 3 captions for each one', provider: 'claude-code' },
      base
    )
    expect(errorsOf(workflow)).toEqual([])
    expect(referencesAreUpstream(workflow)).toEqual([])
    for (const n of base.nodes) expect(workflow.nodes).toContainEqual(n)
    const captions = byKey(workflow, 'write_captions')
    const edgesIn = workflow.edges.filter((e) => e.target === captions.id)
    const edgesOut = workflow.edges.filter((e) => e.source === captions.id)
    expect(edgesIn.map((e) => keyOf(workflow, e.source))).toEqual(['write_scripts'])
    expect(edgesOut.map((e) => keyOf(workflow, e.target))).toEqual(['save_content_pack'])
  })

  it('edits only the selected step: Sonnet plus web search, keeping its other tools', async () => {
    const base = buildReelsWorkflow()
    const target = base.nodes.find((n) => n.key === 'break_down_the_hooks')!
    const provider = new ScriptedProvider([fixture('reels-selected-step.json')])
    const { workflow } = await setup(provider).build(
      {
        prompt: aboutStep(target.label, target.key, 'make this step use Sonnet and add web search'),
        provider: 'claude-code'
      },
      base
    )
    const changed = workflow.nodes.filter(
      (n) => JSON.stringify(n) !== JSON.stringify(base.nodes.find((b) => b.id === n.id))
    )
    expect(changed.map((n) => n.key)).toEqual(['break_down_the_hooks'])
    const step = agent(workflow, 'break_down_the_hooks')
    expect(step.config.model).toEqual({ provider: 'claude-code', model: 'sonnet' })
    expect(step.config.tools).toEqual(['web_fetch', 'web_search'])
    expect(step.config.instructions).toBe((target as AgentNode).config.instructions)
    expect(workflow.edges).toEqual(base.edges)

    // what we told the model
    const sent = provider.requests[0]!
    expect(sent.prompt).toContain(
      'About the selected step "Break down the hooks" (key: break_down_the_hooks)'
    )
    expect(sent.system).toContain('selected step')
    expect(sent.system).toContain('Lists (tools, skills, fields, inputs) are replaced whole')
  })

  it('keeps a step on Codex when only the model name changes', async () => {
    const base = buildReelsWorkflow()
    const target = base.nodes.find((n) => n.key === 'break_down_the_hooks') as AgentNode
    target.config.model = { provider: 'codex' }
    const { workflow } = await setup(
      new ScriptedProvider([fixture('reels-selected-step.json')])
    ).build(
      { prompt: aboutStep(target.label, target.key, 'use sonnet'), provider: 'claude-code' },
      base
    )
    expect(agent(workflow, 'break_down_the_hooks').config.model).toEqual({
      provider: 'codex',
      model: 'sonnet'
    })
  })

  it('drops the voiceover step', async () => {
    const base = buildReelsWorkflow()
    const { workflow } = await setup(
      new ScriptedProvider([fixture('reels-drop-voiceover.json')])
    ).build({ prompt: 'Drop the voiceover step', provider: 'claude-code' }, base)
    expect(errorsOf(workflow)).toEqual([])
    expect(workflow.nodes.some((n) => n.key === 'voiceover_preview')).toBe(false)
    expect(workflow.nodes).toHaveLength(base.nodes.length - 1)
    // the existing scripts -> save connection is kept, not duplicated
    const save = byKey(workflow, 'save_content_pack')
    expect(workflow.edges.filter((e) => e.target === save.id)).toHaveLength(1)
  })

  it('retries a wrong answer (second start step, wrong key) and uses the fixed one', async () => {
    const provider = new ScriptedProvider([
      fixture('reels-bad-first-answer.json'),
      fixture('reels-fixed-answer.json')
    ])
    const { workflow } = await setup(provider).build(
      { prompt: 'Add thumbnail ideas after the scripts', provider: 'claude-code' },
      buildReelsWorkflow()
    )
    expect(provider.requests).toHaveLength(2)
    const retry = provider.requests[1]!.prompt
    expect(retry).toContain('already has a start step')
    expect(retry).toContain('no step with the key "scripts"')
    expect(workflow.nodes.filter((n) => n.kind === 'trigger')).toHaveLength(1)
    const thumbs = byKey(workflow, 'thumbnails')
    expect(
      workflow.edges.some(
        (e) => e.target === thumbs.id && keyOf(workflow, e.source) === 'write_scripts'
      )
    ).toBe(true)
  })
})

const fixRequest = (label: string, key: string, error: string, logs: string) =>
  aboutStep(
    label,
    key,
    `This step failed in the last run.\nError: ${error}\nLast log lines:\n${logs}\n\nFind the cause and change the workflow so it works. If changing the workflow can't fix it, make no changes and tell me what I need to do.`
  )

describe('recorded answers: explain and fix', () => {
  it('explains without changing anything, even if the AI sends a change', async () => {
    const base = buildReelsWorkflow()
    const provider = new ScriptedProvider([fixture('reels-explain.json')])
    const { workflow, notes } = await setup(provider).build(
      {
        prompt:
          "Explain this workflow in plain words, one short line per step in the order it runs. Don't change anything.",
        provider: 'claude-code'
      },
      base
    )
    expect(workflow.nodes).toEqual(base.nodes)
    expect(workflow.edges).toEqual(base.edges)
    expect(notes).toContain('8. Write scripts: turns them into short scripts.')
    expect(provider.requests[0]!.system).toContain('Explain this workflow in plain words')
  })

  it('fixes a step that answered in the wrong shape', async () => {
    const base = buildReelsWorkflow()
    const provider = new ScriptedProvider([fixture('reels-fix-json.json')])
    const { workflow } = await setup(provider).build(
      {
        prompt: fixRequest(
          'Find similar viral reels',
          'find_similar_viral_reels',
          "The answer didn't match the JSON schema: reels is required.",
          '[info] Searching the web\n[warn] Answer was not JSON'
        ),
        provider: 'claude-code'
      },
      base
    )
    const step = agent(workflow, 'find_similar_viral_reels')
    expect(step.config.instructions).toMatch(/Answer only with the JSON object/)
    expect(step.config.maxTurns).toBe(15)
    expect(step.config.tools).toEqual(['web_search', 'web_fetch']) // untouched
    expect(provider.requests[0]!.prompt).toContain("Error: The answer didn't match the JSON schema")
  })

  it('makes no change when the problem is outside the workflow', async () => {
    const base = buildReelsWorkflow()
    const { workflow, notes } = await setup(
      new ScriptedProvider([fixture('reels-fix-not-fixable.json')])
    ).build(
      {
        prompt: fixRequest('Write scripts', 'write_scripts', 'Claude Code not found on PATH', ''),
        provider: 'claude-code'
      },
      base
    )
    expect(workflow.nodes).toEqual(base.nodes)
    expect(notes).toMatch(/Install Claude Code/)
  })
})

describe('dry run understands the panel’s requests', () => {
  const dry = (prompt: string) =>
    setup(new ScriptedProvider([])).build({ prompt, provider: 'mock' }, buildReelsWorkflow())

  it('explains the workflow offline', async () => {
    const { workflow, notes } = await dry(
      "Explain this workflow in plain words. Don't change anything."
    )
    expect(notes.split('\n')[0]).toBe('“Viral reels to scripts” has 10 steps.')
    expect(workflow.nodes).toHaveLength(11)
  })

  it('notes a selected-step request on that step instead of adding one', async () => {
    const { workflow, notes } = await dry(aboutStep('Write scripts', 'write_scripts', 'use sonnet'))
    expect(workflow.nodes).toHaveLength(11)
    expect(byKey(workflow, 'write_scripts').description).toBe('Dry run note: use sonnet')
    expect(notes).toMatch(/^Dry run: noted "use sonnet" on Write scripts/)
  })

  it('says a fix needs a real AI', async () => {
    const { workflow, notes } = await dry(fixRequest('Write scripts', 'write_scripts', 'boom', ''))
    expect(workflow.nodes).toHaveLength(11)
    expect(notes).toMatch(/The error was: boom/)
  })
})

describe('recorded answers: new tools and skills', () => {
  it('adds an http tool and a step that uses it by name', async () => {
    const result = await setup(new ScriptedProvider([fixture('new-tool-weather.json')])).build(
      {
        prompt: 'Get the weather for my city and write a caption about it',
        provider: 'claude-code'
      },
      createWorkflow()
    )
    expect(errorsOf(result.workflow)).toEqual([])
    expect(result.newTools).toEqual([
      expect.objectContaining({
        kind: 'http',
        id: 'custom:city-weather',
        url: 'https://wttr.in/{{input.city}}?format=j1'
      })
    ])
    const step = byKey(result.workflow, 'get_weather')
    expect(step.kind === 'tool' && step.config.toolId).toBe('custom:city-weather')
    expect(result.newSkills).toBeUndefined()
  })

  it('adds a skill and gives it to an existing step', async () => {
    const result = await setup(new ScriptedProvider([fixture('new-skill-brand-voice.json')])).build(
      { prompt: 'Make a brand voice skill and use it for scripts', provider: 'claude-code' },
      buildReelsWorkflow()
    )
    expect(result.newSkills).toEqual([
      expect.objectContaining({ id: 'brand-voice', name: 'Brand voice', source: 'user' })
    ])
    expect(result.newSkills![0]!.instructions).toMatch(/^# Brand voice/)
    expect(agent(result.workflow, 'write_scripts').config.skills).toEqual(['brand-voice'])
  })

  it('adds a command tool, shown as such, used by a tool step', async () => {
    const result = await setup(new ScriptedProvider([fixture('new-tool-whisper.json')])).build(
      { prompt: 'Transcribe the picked reels', provider: 'claude-code' },
      buildReelsWorkflow()
    )
    expect(errorsOf(result.workflow)).toEqual([])
    expect(result.newTools).toEqual([
      expect.objectContaining({
        kind: 'command',
        command: 'whisper',
        id: 'custom:transcribe-audio'
      })
    ])
    expect(referencesAreUpstream(result.workflow)).toEqual([])
  })

  it('refuses a tool with a key in it and retries', async () => {
    const provider = new ScriptedProvider([
      fixture('new-tool-with-key.json'),
      fixture('new-tool-without-key.json')
    ])
    const result = await setup(provider).build(
      { prompt: 'Look up trending sounds', provider: 'claude-code' },
      createWorkflow()
    )
    expect(provider.requests[1]!.prompt).toContain(
      'don\'t put a key or token in the "Authorization" header'
    )
    expect(result.newTools![0]).not.toHaveProperty('headers')
    expect(result.notes).toMatch(/needs your API key/)
  })

  it('reuses a tool or skill that already exists instead of adding it again', async () => {
    const result = await setup(new ScriptedProvider([fixture('new-skill-brand-voice.json')]), {}, [
      { id: 'brand-voice', name: 'Brand voice' }
    ]).build(
      { prompt: 'use my brand voice for scripts', provider: 'claude-code' },
      buildReelsWorkflow()
    )
    expect(result.newSkills).toBeUndefined()
    expect(result.notes).toContain('Used the skill you already have called "Brand voice".')
    expect(agent(result.workflow, 'write_scripts').config.skills).toEqual(['brand-voice'])
  })
})
