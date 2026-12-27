import { describe, expect, it } from 'vitest'
import { afterEach } from 'vitest'
import {
  APPROVED_EXAMPLES,
  buildHonixBuild,
  buildHonixScripts,
  WRITING_RULES
} from '@shared/templates/honix'
import type { AiRequest, Workflow } from '@shared/types'
import { DagRunEngine } from '../../engine'
import { FakeToolRegistry, makeHarness, type Harness } from '../../engine/testing'
import { createHonixHandlers } from './index'
import { fakeDeps, fakeEngine, fakeRun } from './test-fakes'
import { loadHonixScripts } from './bank'

let harness: Harness | undefined
let engine: DagRunEngine | undefined

afterEach(async () => {
  await engine?.dispose()
  await harness?.cleanup()
  engine = undefined
  harness = undefined
})

const plans = Array.from({ length: 9 }, (_, i) => ({
  id: `idea-${i + 1}`,
  title: `Idea ${i + 1}`,
  premise: `You build idea ${i + 1} because you think it helps, but it already exists.`,
  topic: `Topic ${i + 1}`,
  hook: `Hook ${i + 1}`
}))

function scriptFor(plan: (typeof plans)[number]) {
  const script = [
    `You build ${plan.topic}.`,
    'You think students need it.',
    'Your flatmate Sam asks what it does.',
    'You tell him it saves their time.',
    'Sam opens his phone.',
    `Sam: The phone already does ${plan.topic}.`,
    'You say yours has a nicer colour.',
    'Sam looks at you for a while.',
    'You add dark mode instead.'
  ].join('\n')
  return { ...plan, script, twistLine: `Sam: The phone already does ${plan.topic}.` }
}

const written = plans.slice(0, 8).map(scriptFor)

function jsonAfter(prompt: string, before?: string): Record<string, unknown>[] {
  const value = before ? prompt.slice(prompt.indexOf(before) + before.length) : prompt
  const start = value.indexOf('[')
  const end = value.indexOf(']\n', start)
  return JSON.parse(value.slice(start, end === -1 ? undefined : end + 1)) as Record<
    string,
    unknown
  >[]
}

function realTemplate(workflow: Workflow): Workflow {
  return {
    ...workflow,
    nodes: workflow.nodes.map((node) =>
      node.kind === 'agent'
        ? { ...node, config: { ...node.config, model: { provider: 'anthropic' } } }
        : node
    )
  }
}

function honixAi(req: AiRequest) {
  const system = req.system ?? ''
  if (system.startsWith('For each video')) return { hooks: [] }
  if (system.includes('Return about half again')) return { scripts: plans }
  if (system.includes('Never lose, merge or rename')) return { scripts: written }
  if (system.startsWith('You are the comedy editor')) {
    const scripts = jsonAfter(req.prompt)
    return {
      scripts: scripts.map((script, i) =>
        // Deliberately lose twistLine once: the checker must retain the previous checked script.
        i === 1 ? { ...script, twistLine: '' } : script
      )
    }
  }
  if (system.includes('blind reader')) {
    return {
      checks: jsonAfter(req.prompt).map((script) => ({
        id: script.id,
        about: 'An app idea.',
        wentWrong: 'It already exists.',
        notFollowed: [],
        notNeeded: []
      }))
    }
  }
  if (system.includes('fact concerns'))
    return { checks: jsonAfter(req.prompt).map((script) => ({ id: script.id, claims: [] })) }
  if (system.includes('Use each premise next to the blind'))
    return { scripts: jsonAfter(req.prompt, 'Scripts:\n') }
  if (system.includes('harsh judge'))
    return {
      scripts: jsonAfter(req.prompt)
        .slice(0, 6)
        .map((script) => ({
          id: script.id,
          why: 'The premise is clear.'
        }))
    }
  if (system.includes('plan the pictures')) return '1. Dorm room. Main looks at a phone.'
  if (system.includes('Open every frame')) return { framesSeen: 2, bad: [], cover: 'hook' }
  if (system.includes('Write the post caption'))
    return 'A useful app idea.\nhonix.app\n#apps #students #founders #build'
  throw new Error(`Unexpected fake AI request: ${system.slice(0, 80)}`)
}

async function settle(runId: string) {
  const run = await engine!.whenSettled(runId)
  if (!run) throw new Error('run vanished')
  return run
}

describe('Honix workflows', () => {
  it('keeps the complete owner-approved writing rules and examples', () => {
    expect(WRITING_RULES).toContain(
      'a client "points at a box in her booking software. Tick. Done!"'
    )
    expect(WRITING_RULES).toContain('such as "a complaint is about to pay you"')
    expect(WRITING_RULES).toContain('Others: building for yourself, friends being polite')
    expect(WRITING_RULES).toContain('do not explain with "because" in every line')
    expect(APPROVED_EXAMPLES).toHaveLength(6)
  })

  it('passes rules and examples once to each writing step', () => {
    const workflow = buildHonixScripts()
    for (const key of ['pick_topics', 'write_the_scripts', 'punch_them_up', 'fix_the_scripts']) {
      const node = workflow.nodes.find((candidate) => candidate.key === key)
      expect(node?.kind).toBe('agent')
      if (node?.kind === 'agent') {
        expect(node.config.instructions).toContain(WRITING_RULES)
        expect(node.config.instructions.match(/<example>/g)).toHaveLength(6)
      }
    }
  })

  it('gives blind readers only ids and scripts, with schemas for both checks', () => {
    const workflow = buildHonixScripts()
    const reader = workflow.nodes.find((node) => node.key === 'reader_scripts')
    const story = workflow.nodes.find((node) => node.key === 'check_the_stories')
    const facts = workflow.nodes.find((node) => node.key === 'check_the_facts')
    expect(reader?.kind === 'tool' && reader.config.toolId).toBe('honix_reader_scripts')
    expect(
      workflow.nodes.filter(
        (node) => node.kind === 'tool' && node.config.toolId === 'honix_check_scripts'
      )
    ).toHaveLength(3)
    if (story?.kind === 'agent')
      expect(JSON.stringify(story.config.jsonSchema)).toContain('notFollowed')
    if (facts?.kind === 'agent') expect(JSON.stringify(facts.config.jsonSchema)).toContain('claims')
  })

  it('keeps the complete scene and frame handoffs in the build workflow', () => {
    const workflow = buildHonixBuild()
    const plan = workflow.nodes.find((node) => node.key === 'plan_the_scenes')
    const frames = workflow.nodes.find((node) => node.key === 'check_the_frames')
    if (plan?.kind === 'agent')
      expect(plan.config.inputTemplate).toContain('Cast:\n{{steps.get_the_cast.text}}\n\nScript:')
    if (frames?.kind === 'agent') {
      expect(frames.config.inputTemplate).toContain('Scene plan:')
      expect(JSON.stringify(frames.config.jsonSchema)).toContain('screen_text')
    }
  })

  it('stops successfully after the queue reports no approved scripts', () => {
    const workflow = buildHonixBuild()
    const next = workflow.nodes.find((node) => node.key === 'next_approved_script')!
    const cast = workflow.nodes.find((node) => node.key === 'get_the_cast')!
    expect(
      workflow.edges.find((edge) => edge.source === next.id && edge.target === cast.id)
    ).toMatchObject({
      condition: 'not {{output.json.empty}}'
    })
  })

  it('runs the real script and build templates through approval, saved history, and Reel Engine', async () => {
    const reel = fakeEngine()
    harness = await makeHarness()
    const deps = await fakeDeps({
      dataDir: harness.root,
      fetch: reel.fetch,
      run: fakeRun({ accounts: { creator: [10, 20, 30, 40, 50] } }).run
    })
    harness.deps.tools = new FakeToolRegistry(createHonixHandlers(deps))
    harness.scripted.script = async function* (request) {
      const reply = honixAi(request)
      yield { type: 'done', text: typeof reply === 'string' ? reply : JSON.stringify(reply) }
    }
    engine = new DagRunEngine(harness.deps, { saveThrottleMs: 1 })
    const scripts = realTemplate(buildHonixScripts())
    const inputs = {
      accounts: 'creator',
      audience: 'Students',
      facts: 'Honix finds what people say online.',
      address: 'https://engine.test',
      count: 6
    }

    const firstId = await engine.start(scripts, { triggerInputs: inputs })
    let first = await settle(firstId)
    const topics = scripts.nodes.find((node) => node.key === 'pick_topics')!
    const checked = scripts.nodes.find((node) => node.key === 'check_written_scripts')!
    const punched = scripts.nodes.find((node) => node.key === 'check_punched_up_scripts')!
    const approve = scripts.nodes.find((node) => node.key === 'approve_the_scripts')!
    expect(first.status).toBe('waiting')
    const scriptsOf = (nodeId: string) =>
      (first.nodes[nodeId]!.output?.json as { scripts?: unknown[] } | undefined)?.scripts
    expect(scriptsOf(topics.id)).toHaveLength(9)
    const checkedScripts = scriptsOf(checked.id) as {
      id: string
      script: string
      twistLine: string
    }[]
    const punchedScripts = scriptsOf(punched.id) as {
      id: string
      script: string
      twistLine: string
    }[]
    expect(checkedScripts).toHaveLength(8)
    expect(punchedScripts).toHaveLength(8)
    expect(punchedScripts.find((script) => script.id.endsWith('idea-2'))).toEqual(
      checkedScripts.find((script) => script.id.endsWith('idea-2'))
    )
    const options = first.nodes[approve.id]!.humanRequest!.fields[0]!.reviewOptions!
    expect(options).toHaveLength(6)

    // A persisted waiting run must still accept the exact review choices after restart.
    await engine.dispose()
    engine = new DagRunEngine(harness.deps, { saveThrottleMs: 1 })
    await engine.recover()
    await engine.submitHumanInput(firstId, approve.id, {
      choices: options.map((option, i) => ({
        id: option.id,
        script: i === 1 ? `${option.script}\nStill dark mode.` : option.script,
        status: i < 2 ? 'approved' : 'rejected',
        note: i === 2 ? 'Avoid this exact premise.' : ''
      }))
    })
    first = await settle(firstId)
    expect(first.status).toBe('succeeded')
    expect(await loadHonixScripts(harness.root)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: options[0]!.id, status: 'approved' }),
        expect.objectContaining({
          id: options[1]!.id,
          script: expect.stringContaining('Still dark mode.')
        }),
        expect.objectContaining({
          id: options[2]!.id,
          status: 'rejected',
          note: 'Avoid this exact premise.'
        })
      ])
    )

    const secondId = await engine.start(scripts, { triggerInputs: inputs })
    const second = await settle(secondId)
    const bank = scripts.nodes.find((node) => node.key === 'hook_bank')!
    expect(second.nodes[bank.id]!.output?.text).toContain('Avoid this exact premise.')
    expect(second.nodes[bank.id]!.output?.text).toContain(options[0]!.script)
    const secondOptions = second.nodes[approve.id]!.humanRequest!.fields[0]!.reviewOptions!
    await engine.submitHumanInput(secondId, approve.id, {
      choices: secondOptions.map((option) => ({
        id: option.id,
        script: option.script,
        status: 'rejected',
        note: 'Not this time.'
      }))
    })
    await settle(secondId)
    const saved = await loadHonixScripts(harness.root)
    expect(saved).toHaveLength(12)
    expect(new Set(saved.map((script) => script.id)).size).toBe(12)
    const secondSaved = saved.filter((script) =>
      secondOptions.some((option) => option.id === script.id)
    )
    expect(secondSaved).toHaveLength(secondOptions.length)
    expect(secondSaved.every((script) => script.status === 'rejected')).toBe(true)

    // Retrying Save uses the same choices and is idempotent.
    const save = scripts.nodes.find((node) => node.key === 'save_my_choices')!
    await engine.retryNode(secondId, save.id)
    await settle(secondId)
    expect(await loadHonixScripts(harness.root)).toHaveLength(12)

    const build = realTemplate(buildHonixBuild())
    const buildInputs = {
      facts: inputs.facts,
      address: inputs.address,
      sayAs: '',
      folder: '/tmp/honix-pipeline-test'
    }
    await settle(await engine.start(build, { triggerInputs: buildInputs }))
    await settle(await engine.start(build, { triggerInputs: buildInputs }))
    expect(
      (await loadHonixScripts(harness.root)).filter((script) => script.status === 'built')
    ).toHaveLength(2)
  })
})
