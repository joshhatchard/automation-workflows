import { describe, expect, it } from 'vitest'
import type { z } from 'zod'
import { createNode, createWorkflow } from './factory'
import { parseWorkflow, workflowSchema } from './schema'
import type { Workflow } from './types'

// Compile-time drift check between the zod schema and the TS type.
type Parsed = z.infer<typeof workflowSchema>
const _toType = (p: Parsed): Workflow => p as Workflow
const _fromType = (w: Workflow): Parsed => w
void _toType
void _fromType

describe('parseWorkflow', () => {
  it('accepts a new workflow', () => {
    expect(parseWorkflow(createWorkflow()).ok).toBe(true)
  })
  it('accepts notes drawn as sections, and rejects unknown note styles', () => {
    const wf = createWorkflow()
    wf.nodes.push(createNode('note', { config: { text: 'Research', style: 'section' } }))
    expect(parseWorkflow(wf).ok).toBe(true)
    const bad = structuredClone(wf) as unknown as { nodes: { config: { style?: string } }[] }
    bad.nodes[1]!.config.style = 'blob'
    expect(parseWorkflow(bad).ok).toBe(false)
  })
  it('rejects junk with readable errors', () => {
    const r = parseWorkflow({ id: 1 })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('schemaVersion')
  })
})
