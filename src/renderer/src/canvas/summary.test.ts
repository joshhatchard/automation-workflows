import { describe, expect, it } from 'vitest'
import { createNode } from '@shared/factory'
import type { NodeRunState } from '@shared/types'
import { matchShortcut } from './shortcuts'
import { STATUS_LOOK } from './status'
import { nodeSummary, previewText } from './summary'

const state = (p: Partial<NodeRunState>): NodeRunState => ({
  nodeId: 'n',
  status: 'idle',
  toolCalls: [],
  logs: [],
  attempt: 0,
  ...p
})

describe('nodeSummary', () => {
  it('shows model and tools for agents', () => {
    const n = createNode('agent', {
      config: {
        model: { provider: 'claude-code', model: 'sonnet' },
        tools: ['web_search', 'web_fetch', 'file_read']
      }
    })
    const s = nodeSummary(n, (id) => id.replace('_', ' '))
    expect(s.chips).toEqual(['Claude Code · sonnet', 'web search', 'web fetch', '+1'])
  })

  it('counts fields for human steps', () => {
    expect(nodeSummary(createNode('human')).line).toBe('Asks you for 1 field')
  })

  it('asks for a tool when none is picked', () => {
    expect(nodeSummary(createNode('tool')).line).toBe('Pick a tool')
  })

  it('shows the file name for outputs', () => {
    expect(nodeSummary(createNode('output')).chips).toEqual(['output.md'])
  })
})

describe('previewText', () => {
  it('shows the tail of streamed text while running', () => {
    const p = previewText(state({ status: 'running', streamText: 'a\nb\nc\nd' }))
    expect(p).toEqual({ lines: ['b', 'c', 'd'], live: true })
  })

  it('shows the first lines of the output, without markdown marks', () => {
    const p = previewText(
      state({
        status: 'succeeded',
        output: { text: '# Hooks\n\n**One**\nTwo\nThree', artifacts: [] }
      })
    )
    expect(p).toEqual({ lines: ['Hooks', 'One', 'Two'], live: false })
  })

  it('shows the error when failed', () => {
    expect(previewText(state({ status: 'failed', error: 'Boom' }))!.lines).toEqual(['Boom'])
  })

  it('is empty for idle steps', () => {
    expect(previewText(state({}))).toBeNull()
    expect(previewText(undefined)).toBeNull()
  })
})

describe('status look', () => {
  it('uses plain words', () => {
    expect(STATUS_LOOK.waiting_input.label).toBe('Your turn')
    expect(STATUS_LOOK.running.tone).toBe('running')
  })
})

describe('matchShortcut', () => {
  const k = (
    key: string,
    mods: Partial<Record<'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey', boolean>> = {},
    code = ''
  ) => ({
    key,
    code,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...mods
  })

  it('maps the common keys on macOS', () => {
    expect(matchShortcut(k('z', { metaKey: true }), true)).toBe('undo')
    expect(matchShortcut(k('Z', { metaKey: true, shiftKey: true }), true)).toBe('redo')
    expect(matchShortcut(k('d', { metaKey: true }), true)).toBe('duplicate')
    expect(matchShortcut(k('Backspace'), true)).toBe('delete')
    expect(matchShortcut(k('!', { shiftKey: true }, 'Digit1'), true)).toBe('fit')
    expect(matchShortcut(k('T', { shiftKey: true }), true)).toBe('tidy')
    expect(matchShortcut(k('v'), true)).toBe('toolSelect')
    expect(matchShortcut(k('h'), true)).toBe('toolHand')
  })

  it('uses Ctrl on Windows and ignores Cmd there', () => {
    expect(matchShortcut(k('c', { ctrlKey: true }), false)).toBe('copy')
    expect(matchShortcut(k('y', { ctrlKey: true }), false)).toBe('redo')
    expect(matchShortcut(k('c', { metaKey: true }), false)).toBeNull()
  })
})
