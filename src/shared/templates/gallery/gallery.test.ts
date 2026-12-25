import { describe, expect, it } from 'vitest'
import { BUILTIN_TOOL_IDS } from '../../builtin-ids'
import { GALLERY_TEMPLATES } from './index'

describe('gallery templates', () => {
  for (const t of GALLERY_TEMPLATES) {
    it(`${t.id} uses only built-in tools, has a category and saves a file`, () => {
      const wf = t.build()
      expect(t.category).toBeTruthy()
      const tools = new Set<string>(BUILTIN_TOOL_IDS)
      for (const n of wf.nodes) {
        if (n.kind === 'agent') for (const id of n.config.tools) expect(tools, id).toContain(id)
        if (n.kind === 'tool') expect(tools, n.config.toolId).toContain(n.config.toolId)
      }
      expect(wf.nodes.some((n) => n.kind === 'output')).toBe(true)
      expect(wf.nodes.some((n) => n.kind === 'human')).toBe(true)
    })
  }

  it('have unique ids', () => {
    const ids = GALLERY_TEMPLATES.map((t) => t.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
