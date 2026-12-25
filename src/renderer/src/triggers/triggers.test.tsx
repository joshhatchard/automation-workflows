// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWorkflow } from '@shared/factory'
import type { TriggerStatus, TriggerNode } from '@shared/types'
import { createMockApi } from '@/lib/mock-api'

const mock = vi.hoisted(() => ({ api: null as unknown as ReturnType<typeof createMockApi> }))
vi.mock('@/lib/api', () => ({
  get api() {
    return mock.api
  }
}))

const {
  cleanPath,
  previewSchedule,
  webhookUrl,
  ScheduleFields,
  TriggerSettingsPanel,
  TriggerSettingsSection
} = await import('./index')
const { useWorkflowStore } = await import('@/store/workflow-store')
const { TriggerSetup } = await import('@/inspector/setup/TriggerSetup')

beforeEach(() => {
  mock.api = createMockApi()
})
afterEach(cleanup)

const status = (patch: Partial<TriggerStatus> = {}): TriggerStatus => ({
  enabled: true,
  schedules: [],
  webhooks: [],
  problems: [],
  server: { listening: false, url: null },
  ...patch
})

describe('trigger helpers', () => {
  it('previews the next runs or explains the problem', () => {
    const from = new Date('2026-03-06T08:00:00Z') // a Friday
    const ok = previewSchedule('0 9 * * 1-5', 'UTC', 3, from)
    expect(ok.error).toBeNull()
    expect(ok.times.map((t) => t.toISOString())).toEqual([
      '2026-03-06T09:00:00.000Z',
      '2026-03-09T09:00:00.000Z',
      '2026-03-10T09:00:00.000Z'
    ])
    expect(previewSchedule('0 9 * *', 'UTC').error).toContain('five parts')
    expect(previewSchedule('0 9 * * *', 'Mars/Base').error).toContain("isn't a time zone")
    expect(previewSchedule('0 0 31 2 *', 'UTC').error).toContain('never comes')
  })

  it('cleans webhook paths and builds the address', () => {
    expect(cleanPath('/New Reel!/Hooks ')).toBe('new-reel/hooks')
    expect(cleanPath('')).toBe('')
    const live = status({
      webhooks: [{ workflowId: 'w1', name: 'W', url: 'http://127.0.0.1:5000/hooks/go' }]
    })
    expect(webhookUrl('go', 'w1', live, null)).toBe('http://127.0.0.1:5000/hooks/go')
    expect(
      webhookUrl('Go Now', 'w2', live, {
        enabled: true,
        keepRunningInBackground: true,
        webhookHost: '0.0.0.0',
        webhookPort: 4000
      })
    ).toBe('http://127.0.0.1:4000/hooks/go-now')
  })
})

describe('ScheduleFields', () => {
  it('picks a preset, describes it and flags a bad schedule', () => {
    const onChange = vi.fn()
    const { rerender } = render(
      <ScheduleFields cron="0 9 * * 1-5" timezone="UTC" onChange={onChange} />
    )
    expect(screen.getByText(/Weekdays at 9:00 AM\./)).toBeTruthy()
    expect(screen.getByText('Next runs')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('How often'), { target: { value: '0 * * * *' } })
    expect(onChange).toHaveBeenCalledWith({ cron: '0 * * * *', timezone: 'UTC' })

    rerender(<ScheduleFields cron="61 * * * *" timezone="UTC" onChange={onChange} />)
    expect(screen.getByRole('alert').textContent).toBe('"61" is out of range for the minute.')
    expect((screen.getByLabelText('How often') as HTMLSelectElement).value).toBe('custom')
  })
})

describe('TriggerSettingsPanel', () => {
  it('shows what is coming up and changes settings', () => {
    const onChange = vi.fn()
    render(
      <TriggerSettingsPanel
        status={status({
          schedules: [{ workflowId: 'a', name: 'Daily digest', next: '2026-03-06T09:00:00Z' }],
          problems: [{ workflowId: 'b', name: 'Broken', message: 'A schedule needs five parts.' }]
        })}
        settings={{
          enabled: true,
          keepRunningInBackground: true,
          webhookHost: '127.0.0.1',
          webhookPort: 47474
        }}
        onChange={onChange}
      />
    )
    expect(screen.getByText(/Daily digest:/)).toBeTruthy()
    expect(screen.getByText('Broken: A schedule needs five parts.')).toBeTruthy()
    fireEvent.click(screen.getByLabelText(/Keep running in the background/))
    expect(onChange).toHaveBeenCalledWith({ keepRunningInBackground: false })
    fireEvent.click(screen.getByLabelText(/other devices on my network/))
    expect(onChange).toHaveBeenCalledWith({ webhookHost: '0.0.0.0' })
  })
})

describe('TriggerSetup', () => {
  it('switches a workflow to a schedule or a webhook', async () => {
    const wf = createWorkflow('Daily Reel Ideas')
    useWorkflowStore.setState({ workflow: wf, selectedNodeIds: [wf.nodes[0]!.id] })
    const startNode = () => useWorkflowStore.getState().workflow!.nodes[0] as TriggerNode
    const { rerender } = render(<TriggerSetup node={startNode()} />)

    await act(async () => {
      fireEvent.click(screen.getByRole('radio', { name: /On a schedule/ }))
    })
    expect(startNode().config).toMatchObject({ type: 'schedule', cron: '0 9 * * 1-5' })
    rerender(<TriggerSetup node={startNode()} />)
    expect(screen.getByLabelText('Schedule (cron)')).toBeTruthy()
    await waitFor(() =>
      expect(screen.getByLabelText(/Keep running in the background/)).toBeTruthy()
    )

    await act(async () => {
      fireEvent.click(screen.getByRole('radio', { name: /From a link/ }))
    })
    expect(startNode().config).toEqual({ type: 'webhook', path: 'daily-reel-ideas' })
    rerender(<TriggerSetup node={startNode()} />)
    await waitFor(() =>
      expect(screen.getByText('http://127.0.0.1:47474/hooks/daily-reel-ideas')).toBeTruthy()
    )
    expect(screen.getByText(/starts working once the workflow is saved/)).toBeTruthy()

    await act(async () => {
      fireEvent.click(screen.getByRole('radio', { name: /When you press Run/ }))
    })
    expect(startNode().config).toEqual({ type: 'manual', inputs: [] })
  })
})

describe('TriggerSettingsSection', () => {
  it('shows on the Settings page and saves the background switch', async () => {
    render(<TriggerSettingsSection />)
    await waitFor(() => expect(screen.getByText('Schedules and webhooks')).toBeTruthy())
    await waitFor(() => expect(screen.getByText(/No workflow runs on its own yet/)).toBeTruthy())
    const box = screen.getByLabelText(/Keep running in the background/) as HTMLInputElement
    await waitFor(() => expect(box.disabled).toBe(false))
    expect(box.checked).toBe(true)
    await act(async () => {
      fireEvent.click(box)
    })
    expect((await mock.api.triggers.getSettings()).keepRunningInBackground).toBe(false)
  })
})
