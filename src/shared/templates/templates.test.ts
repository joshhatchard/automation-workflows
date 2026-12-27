import { describe, expect, it } from 'vitest'
import { validateWorkflow } from '../graph'
import { parseWorkflow } from '../schema'
import { listRefs } from '../template'
import { APPROVED_EXAMPLE } from './honix'
import { TEMPLATES } from './index'

describe('templates', () => {
  for (const t of TEMPLATES) {
    it(`${t.id} builds a valid workflow`, () => {
      const wf = t.build()
      const parsed = parseWorkflow(JSON.parse(JSON.stringify(wf)))
      expect(parsed.ok, parsed.ok ? '' : parsed.error).toBe(true)
      expect(validateWorkflow(wf).filter((i) => i.level === 'error')).toEqual([])
    })
    it(`${t.id} only references steps that exist`, () => {
      const wf = t.build()
      const keys = new Set(wf.nodes.map((n) => n.key))
      const text = JSON.stringify(wf.nodes.map((n) => n.config))
      for (const ref of listRefs(text)) {
        if (ref.startsWith('steps.')) expect(keys, ref).toContain(ref.split('.')[1])
      }
    })
  }
  it('builds fresh ids each time', () => {
    const t = TEMPLATES[1]!
    expect(t.build().id).not.toBe(t.build().id)
  })
})

describe('reels template', () => {
  it('lets the run carry on when optional tool steps fail', () => {
    const wf = TEMPLATES.find((t) => t.id === 'reels-pipeline')!.build()
    for (const n of wf.nodes.filter((x) => x.kind === 'tool'))
      expect(n.continueOnError, n.label).toBe(true)
  })
})

describe('Honix scripts writing rules', () => {
  const wf = TEMPLATES.find((t) => t.id === 'honix-scripts')!.build()
  const agent = (key: string) => {
    const n = wf.nodes.find((x) => x.key === key)
    if (n?.kind !== 'agent') throw new Error(`no agent step ${key}`)
    return n.config
  }

  it('shows the writer the approved example, short enough to be made', () => {
    const lines = APPROVED_EXAMPLE.split('\n')
    expect(lines.length).toBeGreaterThanOrEqual(10)
    expect(lines.length).toBeLessThanOrEqual(14)
    expect(APPROVED_EXAMPLE.split(/\s+/).length).toBeLessThanOrEqual(130) // Reel Engine's word cap
    for (const key of ['write_the_scripts', 'punch_them_up', 'fix_the_scripts'])
      expect(agent(key).instructions, key).toContain(APPROVED_EXAMPLE)
  })

  it('asks for a batch with stable ids and premises', () => {
    const schema = agent('pick_topics').jsonSchema as {
      properties: { scripts: { items: { required: string[] } } }
    }
    expect(schema.properties.scripts.items.required).toEqual(
      expect.arrayContaining(['id', 'premise'])
    )
  })

  it('edits for comedy between writing and checking', () => {
    const id = (key: string) => wf.nodes.find((n) => n.key === key)!.id
    const linked = (a: string, b: string) =>
      wf.edges.some((e) => e.source === id(a) && e.target === id(b))
    expect(linked('write_the_scripts', 'check_written_scripts')).toBe(true)
    expect(linked('check_written_scripts', 'punch_them_up')).toBe(true)
    expect(linked('punch_them_up', 'check_punched_up_scripts')).toBe(true)
    expect(linked('reader_scripts', 'check_the_stories')).toBe(true)
    expect(agent('punch_them_up').model.model).toBe('sonnet')
  })
})
