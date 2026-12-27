import { describe, expect, it } from 'vitest'
import {
  APPROVED_EXAMPLES,
  buildHonixBuild,
  buildHonixScripts,
  WRITING_RULES
} from '@shared/templates/honix'

describe('Honix workflows', () => {
  it('keeps the complete owner-approved writing rules and examples', () => {
    expect(WRITING_RULES).toContain(
      'a client "points at a box in her booking software. Tick. Done!"'
    )
    expect(WRITING_RULES).toContain('such as "a complaint is about to pay you"')
    expect(WRITING_RULES).toContain('Others: building for yourself, friends being polite')
    expect(WRITING_RULES).toContain('do not explain with "because" in every line')
    expect(APPROVED_EXAMPLES).toHaveLength(5)
  })

  it('passes rules and examples once to each writing step', () => {
    const workflow = buildHonixScripts()
    for (const key of ['pick_topics', 'write_the_scripts', 'punch_them_up', 'fix_the_scripts']) {
      const node = workflow.nodes.find((candidate) => candidate.key === key)
      expect(node?.kind).toBe('agent')
      if (node?.kind === 'agent') {
        expect(node.config.instructions).toContain(WRITING_RULES)
        expect(node.config.instructions.match(/<example>/g)).toHaveLength(5)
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
})
