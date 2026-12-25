// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Workflow } from '@shared/types'
import { buildReelsWorkflow } from '@shared/templates/reels'

vi.mock('@/lib/api', () => ({
  api: { workflows: { save: vi.fn(async (w: Workflow) => w), list: vi.fn(async () => []) } }
}))
const { useWorkflowStore } = await import('@/store/workflow-store')
const { CommonSetup } = await import('./CommonSetup')

let wf: Workflow
const node = (key: string) =>
  useWorkflowStore.getState().workflow!.nodes.find((n) => n.key === key)!

function Live({ k }: { k: string }) {
  const n = useWorkflowStore((s) => s.workflow!.nodes.find((x) => x.key === k)!)
  return <CommonSetup node={n} />
}

beforeEach(() => {
  wf = buildReelsWorkflow()
  useWorkflowStore.setState({ workflow: wf, selectedNodeIds: [], dirty: false })
})
afterEach(() => cleanup())

describe('Keep going if this step fails', () => {
  it('turns continueOnError on and off', () => {
    render(<Live k="write_scripts" />)
    const box = screen.getByLabelText(/Keep going if this step fails/) as HTMLInputElement
    expect(box.checked).toBe(false)
    fireEvent.click(box)
    expect(node('write_scripts').continueOnError).toBe(true)
    fireEvent.click(box)
    expect(node('write_scripts').continueOnError).toBeUndefined()
  })

  it('shows the template’s optional steps as on, and is off while the step is skipped', () => {
    render(<Live k="extract_key_frames" />)
    const box = screen.getByLabelText(/Keep going if this step fails/) as HTMLInputElement
    expect(box.checked).toBe(node('extract_key_frames').continueOnError === true)
    act(() => fireEvent.click(screen.getByLabelText(/Skip this step/)))
    expect(
      (screen.getByLabelText(/Keep going if this step fails/) as HTMLInputElement).disabled
    ).toBe(true)
  })

  it('isn’t offered on the start step', () => {
    render(<Live k="start" />)
    expect(screen.queryByLabelText(/Keep going if this step fails/)).toBeNull()
  })
})
