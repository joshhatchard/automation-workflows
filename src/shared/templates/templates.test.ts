import { describe, expect, it } from 'vitest'
import { validateWorkflow } from '../graph'
import { parseWorkflow } from '../schema'
import { listRefs } from '../template'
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
