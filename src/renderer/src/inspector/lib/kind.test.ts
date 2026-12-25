import { describe, expect, it } from 'vitest'
import { createNode } from '@shared/factory'
import { isSection, kindLabel, neverRunsText } from './kind'

describe('kind labels', () => {
  it('calls section notes "Section" and everything else by its kind', () => {
    const sticky = createNode('note')
    const section = createNode('note', { config: { text: 'Research', style: 'section' } })
    expect(isSection(section)).toBe(true)
    expect(isSection(sticky)).toBe(false)
    expect(kindLabel(section)).toBe('Section')
    expect(kindLabel(sticky)).toBe('Note')
    expect(kindLabel(createNode('agent'))).toBe('Agent')
    expect(neverRunsText(section)).toMatch(/^Sections/)
    expect(neverRunsText(sticky)).toBe('Notes never run.')
  })
})
