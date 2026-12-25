// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TemplateInfo } from '@shared/types'

const templates: TemplateInfo[] = [
  {
    id: 'blank',
    name: 'Blank workflow',
    description: 'Just a start step.',
    category: 'Start',
    stepCount: 1
  },
  {
    id: 'reels-pipeline',
    name: 'Viral reels to scripts',
    description: 'Hooks and scripts.',
    category: 'Content',
    stepCount: 10,
    tools: ['web_search', 'video_frames'],
    hasHumanStep: true
  },
  {
    id: 'competitor-research',
    name: 'Competitor research report',
    description: 'Side-by-side report.',
    category: 'Research',
    stepCount: 6,
    tools: ['web_fetch']
  },
  { id: 'odd', name: 'Uncategorised', description: 'x' }
]
const created: string[] = []
const api = {
  workflows: {
    templates: vi.fn(async () => templates),
    create: vi.fn(async ({ templateId }: { templateId?: string }) => {
      created.push(templateId ?? '')
      return { id: 'new', name: 'n', nodes: [], edges: [] }
    }),
    list: vi.fn(async () => []),
    save: vi.fn(async (w: unknown) => w)
  }
}
vi.mock('@/lib/api', () => ({ api }))
const { TemplateGallery, TemplateGalleryDialog, groupTemplates, matchesTemplate } =
  await import('./TemplateGallery')
const { useUiStore } = await import('@/store/ui-store')

afterEach(() => cleanup())

describe('TemplateGallery', () => {
  it('groups templates by category in a set order', () => {
    expect(groupTemplates(templates).map((g) => g.category)).toEqual([
      'Start',
      'Content',
      'Research',
      'More'
    ])
    expect(matchesTemplate(templates[1]!, 'video stills')).toBe(true)
    expect(matchesTemplate(templates[1]!, 'newsletter')).toBe(false)
  })

  it('shows cards with step counts and tool chips, filters, and makes a workflow', async () => {
    useUiStore.getState().setView('library')
    const onCreated = vi.fn()
    render(<TemplateGallery onCreated={onCreated} />)
    await waitFor(() => expect(screen.getAllByTestId('template-card')).toHaveLength(4))
    expect(screen.getByText('10 steps')).toBeTruthy()
    expect(screen.getByText('Asks you to pick')).toBeTruthy()
    expect(screen.getByText('Video stills')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Search templates'), { target: { value: 'competitor' } })
    expect(screen.getAllByTestId('template-card')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Competitor research report' }))
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(created).toContain('competitor-research')
    expect(useUiStore.getState().view).toBe('canvas')
  })

  it('opens in a dialog that closes with Escape', async () => {
    const onClose = vi.fn()
    const { rerender } = render(<TemplateGalleryDialog open={false} onClose={onClose} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    rerender(<TemplateGalleryDialog open onClose={onClose} />)
    expect(screen.getByRole('dialog', { name: 'New workflow' })).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })
})
