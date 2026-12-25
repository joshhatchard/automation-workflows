import { describe, expect, it } from 'vitest'
import { createNode, createWorkflow } from '@shared/factory'
import type { Workflow } from '@shared/types'
import { NODE_HEIGHT, NODE_WIDTH, SECTION_HEADER, SECTION_PAD } from './kinds'
import { isSection, moveNodes } from './ops'
import { allSectionMembers, frameNodes, refitSections, sectionMembers } from './sections'
import { matchShortcut } from './shortcuts'
import { toFlowNodes } from './to-flow'

function twoSteps(): { wf: Workflow; a: string; b: string } {
  const wf = createWorkflow()
  const a = createNode('agent', { position: { x: 100, y: 100 }, takenKeys: ['start'] })
  const b = createNode('agent', { position: { x: 500, y: 300 }, takenKeys: ['start', a.key] })
  wf.nodes.push(a, b)
  return { wf, a: a.id, b: b.id }
}

describe('frameNodes', () => {
  it('puts a padded, labelled section around the steps, behind them', () => {
    const { wf, a, b } = twoSteps()
    const { workflow, nodeId } = frameNodes(wf, [a, b])
    const s = workflow.nodes[0]!
    expect(s.id).toBe(nodeId)
    expect(isSection(s)).toBe(true)
    expect(s.position).toEqual({ x: 100 - SECTION_PAD, y: 100 - SECTION_PAD - SECTION_HEADER })
    expect(s.size).toEqual({
      width: 500 + NODE_WIDTH + SECTION_PAD - (100 - SECTION_PAD),
      height: 300 + NODE_HEIGHT + SECTION_PAD - (100 - SECTION_PAD - SECTION_HEADER)
    })
    expect(s.kind === 'note' && s.config.text).toBe('Section')
  })

  it('uses measured sizes when given', () => {
    const { wf, a } = twoSteps()
    const { workflow } = frameNodes(wf, [a], { sizes: { [a]: { width: 300, height: 200 } } })
    expect(workflow.nodes[0]!.size!.width).toBe(300 + 2 * SECTION_PAD)
  })

  it('adds an empty section at a point when nothing is selected', () => {
    const { wf } = twoSteps()
    const { workflow } = frameNodes(wf, [], { at: { x: 7, y: 9 } })
    expect(workflow.nodes[0]!.position).toEqual({ x: 7, y: 9 })
  })
})

describe('sectionMembers', () => {
  it('finds the steps fully inside a section', () => {
    const { wf, a, b } = twoSteps()
    const { workflow, nodeId } = frameNodes(wf, [a])
    expect(sectionMembers(workflow, nodeId)).toEqual([a])
    const moved = moveNodes(workflow, { [b]: { x: 110, y: 110 } })
    expect(sectionMembers(moved, nodeId).sort()).toEqual([a, b].sort())
  })

  it('ignores steps that only overlap the edge', () => {
    const { wf, a, b } = twoSteps()
    const { workflow, nodeId } = frameNodes(wf, [a])
    const half = moveNodes(workflow, { [b]: { x: 200, y: 120 } })
    expect(sectionMembers(half, nodeId)).toEqual([a])
    void b
  })
})

describe('refitSections', () => {
  it('follows its steps after they move', () => {
    const { wf, a, b } = twoSteps()
    const framed = frameNodes(wf, [a, b])
    const members = allSectionMembers(framed.workflow)
    const moved = moveNodes(framed.workflow, {
      [a]: { x: 1000, y: 1000 },
      [b]: { x: 1400, y: 1000 }
    })
    const fitted = refitSections(moved, members)
    const s = fitted.nodes.find((n) => n.id === framed.nodeId)!
    expect(s.position.x).toBe(1000 - SECTION_PAD)
    expect(sectionMembers(fitted, framed.nodeId).sort()).toEqual([a, b].sort())
  })
})

describe('sections on the canvas', () => {
  it('render as section nodes behind notes, dragged by their label', () => {
    const { wf, a } = twoSteps()
    const { workflow } = frameNodes(wf, [a])
    workflow.nodes.push(createNode('note'))
    const nodes = toFlowNodes({ workflow, selected: new Set() })
    const section = nodes[0]!
    expect(section.type).toBe('section')
    expect(section.zIndex).toBe(-2)
    expect(section.dragHandle).toBe('.fb-section-handle')
    expect(nodes.at(-1)!.type).toBe('note')
  })

  it('Shift+S and Mod+Alt+G frame the selection', () => {
    const base = { metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }
    expect(matchShortcut({ ...base, key: 'S', code: 'KeyS', shiftKey: true }, true)).toBe('frame')
    expect(
      matchShortcut({ ...base, key: '©', code: 'KeyG', metaKey: true, altKey: true }, true)
    ).toBe('frame')
  })
})
