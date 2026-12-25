// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Artifact, ArtifactKind } from '@shared/types'

const read = vi.fn()
vi.mock('@/lib/api', () => ({
  api: {
    artifacts: { read: (id: string) => read(id), open: vi.fn() },
    app: { openExternal: vi.fn() }
  }
}))
const { ArtifactPreview } = await import('./ArtifactPreview')

afterEach(() => {
  cleanup()
  read.mockReset()
})

let n = 0
const art = (kind: ArtifactKind, over: Partial<Artifact> = {}): Artifact => ({
  id: `a${n++}`,
  workflowId: 'wf',
  runId: 'r',
  nodeId: 'n',
  name: `out.${kind}`,
  kind,
  mimeType: 'x',
  createdAt: '2026-12-25T00:00:00.000Z',
  ...over
})

describe('ArtifactPreview', () => {
  it('renders markdown from the file', async () => {
    read.mockResolvedValue({ text: '# Three hooks\n\n- one' })
    render(<ArtifactPreview artifact={art('markdown')} />)
    expect((await screen.findByRole('heading', { name: 'Three hooks' })).tagName).toBe('H1')
    expect(screen.getByText('one')).toBeTruthy()
  })

  it('uses the stored preview in cards without reading the file', async () => {
    render(<ArtifactPreview artifact={art('markdown', { preview: '## Hook' })} variant="card" />)
    expect(await screen.findByRole('heading', { name: 'Hook' })).toBeTruthy()
    expect(read).not.toHaveBeenCalled()
  })

  it('does not render raw HTML or remote images from markdown', async () => {
    read.mockResolvedValue({ text: '<b id="x">bold</b>\n\n![chart](https://evil.test/a.png)' })
    const { container } = render(<ArtifactPreview artifact={art('markdown')} />)
    await screen.findByText('[image: chart]')
    expect(container.querySelector('#x')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
  })

  it('pretty-prints JSON', async () => {
    read.mockResolvedValue({ text: '{"title":"A","n":1}' })
    const { container } = render(<ArtifactPreview artifact={art('json')} />)
    await waitFor(() =>
      expect(container.querySelector('pre')?.textContent).toContain('"title": "A"')
    )
  })

  it('shows images, video and audio from the file URL', async () => {
    read.mockImplementation(async (id: string) => ({ url: `file:///data/${id}` }))
    const img = art('image', { name: 'frame.png' })
    const vid = art('video')
    const aud = art('audio')
    const { container } = render(
      <>
        <ArtifactPreview artifact={img} variant="card" />
        <ArtifactPreview artifact={vid} />
        <ArtifactPreview artifact={aud} />
      </>
    )
    expect(((await screen.findByAltText('frame.png')) as HTMLImageElement).src).toBe(
      `file:///data/${img.id}`
    )
    await waitFor(() => expect(container.querySelector('video')).not.toBeNull())
    expect(container.querySelector('video')!.hasAttribute('controls')).toBe(true)
    expect(container.querySelector('audio')!.getAttribute('src')).toBe(`file:///data/${aud.id}`)
  })

  it('shows links without reading anything', () => {
    render(<ArtifactPreview artifact={art('link', { url: 'https://www.tiktok.com/@a/video/1' })} />)
    expect(screen.getByText('tiktok.com')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Open link/ })).toBeTruthy()
    expect(read).not.toHaveBeenCalled()
  })

  it('says when a file cannot be read', async () => {
    read.mockRejectedValue(new Error('File not found'))
    render(<ArtifactPreview artifact={art('text')} />)
    expect(await screen.findByText('File not found')).toBeTruthy()
  })
})
