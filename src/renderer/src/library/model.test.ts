import { describe, expect, it } from 'vitest'
import type { Artifact, ArtifactKind } from '@shared/types'
import {
  countByGroup,
  filterArtifacts,
  formatBytes,
  formatWhen,
  groupOf,
  hostOf,
  prettyJson,
  sectionize,
  stepLabel
} from './model'

const art = (kind: ArtifactKind, over: Partial<Artifact> = {}): Artifact => ({
  id: `${kind}-${Math.random()}`,
  workflowId: 'wf1',
  runId: 'r1',
  nodeId: 'n1',
  name: `${kind} file`,
  kind,
  mimeType: 'x',
  createdAt: '2026-12-25T00:00:00.000Z',
  ...over
})

describe('library model', () => {
  it('groups kinds into sections', () => {
    expect(groupOf('markdown')).toBe('text')
    expect(groupOf('text')).toBe('text')
    expect(groupOf('json')).toBe('data')
    expect(groupOf('file')).toBe('data')
    expect(groupOf('video')).toBe('videos')
    expect(groupOf('link')).toBe('links')
  })

  it('filters by kind, workflow, run, pin and search', () => {
    const list = [
      art('markdown', { name: 'Hook script', preview: 'POV: you finally' }),
      art('video', { workflowId: 'wf2' }),
      art('image', { runId: 'r2', pinned: true }),
      art('link', { url: 'https://www.tiktok.com/@x/video/1' })
    ]
    expect(filterArtifacts(list, { group: 'text' })).toHaveLength(1)
    expect(filterArtifacts(list, { group: 'all', workflowId: 'wf2' })).toHaveLength(1)
    expect(filterArtifacts(list, { group: 'all', runId: 'r2' })).toHaveLength(1)
    expect(filterArtifacts(list, { group: 'all', pinnedOnly: true })).toHaveLength(1)
    expect(filterArtifacts(list, { group: 'all', search: 'finally' })).toHaveLength(1)
    expect(filterArtifacts(list, { group: 'all', search: 'TIKTOK' })).toHaveLength(1)
    expect(filterArtifacts(list, { group: 'all', search: '  ' })).toHaveLength(4)
  })

  it('counts and splits into ordered, non-empty sections', () => {
    const list = [art('markdown'), art('video'), art('text'), art('audio')]
    const c = countByGroup(list)
    expect(c).toMatchObject({ all: 4, text: 2, videos: 1, audio: 1, images: 0 })
    expect(sectionize(list).map((s) => [s.id, s.items.length])).toEqual([
      ['videos', 1],
      ['text', 2],
      ['audio', 1]
    ])
  })

  it('formats sizes and times', () => {
    expect(formatBytes(undefined)).toBe('')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(50 * 1024 * 1024)).toBe('50 MB')
    const now = new Date('2026-12-25T12:00:00.000Z')
    expect(formatWhen('2026-12-25T11:59:30.000Z', now)).toBe('Just now')
    expect(formatWhen('2026-12-25T11:50:00.000Z', now)).toBe('10 min ago')
    expect(formatWhen('2026-12-25T11:00:00.000Z', now)).toBe('1 hour ago')
    expect(formatWhen('2026-12-24T10:00:00.000Z', now)).toBe('Yesterday')
    expect(formatWhen('nonsense', now)).toBe('')
  })

  it('prefers the run’s frozen step label', () => {
    const run = { workflow: { nodes: [{ id: 'n1', label: 'Hook finder' }] } }
    const current = { nodes: [{ id: 'n1', label: 'Renamed' }] }
    expect(stepLabel('n1', run, current)).toBe('Hook finder')
    expect(stepLabel('n1', null, current)).toBe('Renamed')
    expect(stepLabel('zz', run, current)).toBeUndefined()
  })

  it('reads hosts and pretty-prints JSON', () => {
    expect(hostOf('https://www.youtube.com/watch?v=1')).toBe('youtube.com')
    expect(hostOf('not a url')).toBe('not a url')
    expect(prettyJson('{"a":1}')).toBe('{\n  "a": 1\n}')
    expect(prettyJson('{oops')).toBe('{oops')
  })
})
