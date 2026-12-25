import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createNode } from '@shared/factory'
import { createApiHandlers } from './api-handlers'
import { createServices } from './create-services'

/** History and trigger settings through the same handlers IPC uses. */
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'flowboard-history-'))
  dirs.push(root)
  const services = createServices(root, { get: async () => null, set: async () => {} })
  const api = createApiHandlers(services, {
    version: () => 'test',
    openPath: async () => {},
    showItemInFolder: () => {},
    openExternal: async () => {},
    fileUrl: (p) => `file://${p}`
  })
  return { services, api }
}

describe('version history wiring', () => {
  it('saves versions on create, edit and AI edit, and restores an older one', async () => {
    const { api } = setup()
    const wf = await api.workflows.create({ templateId: 'blank', name: 'Mine' })
    const step = createNode('agent', { label: 'Research', takenKeys: wf.nodes.map((n) => n.key) })
    await api.workflows.save({ ...wf, nodes: [...wf.nodes, step] })
    const ai = createNode('agent', { label: 'AI added', takenKeys: ['start', step.key] })
    await api.workflows.save({ ...wf, nodes: [...wf.nodes, step, ai], lastEditedBy: 'ai' })

    const versions = await api.versions.list(wf.id)
    expect(versions.map((v) => v.reason)).toEqual(['ai', 'edit', 'created'])

    const restored = await api.versions.restore(wf.id, versions.at(-1)!.id)
    expect(restored.id).toBe(wf.id)
    expect(restored.nodes).toHaveLength(1)
    expect((await api.workflows.get(wf.id))!.nodes).toHaveLength(1)
    const after = await api.versions.list(wf.id)
    expect(after[0]).toMatchObject({ reason: 'restore', restoredFrom: versions.at(-1)!.id })

    const named = await api.versions.save(wf.id, '  Clean start  ')
    expect(named).toMatchObject({ reason: 'manual', label: 'Clean start' })
    await expect(api.versions.restore(wf.id, 'gone')).rejects.toThrow(/no longer kept/)
  })

  it('removes history and triggers with the workflow', async () => {
    const { api } = setup()
    const wf = await api.workflows.create({})
    await api.triggers.save({
      workflowId: wf.id,
      schedules: [{ id: '', enabled: true, cron: '0 9 * * 1', createdAt: '' }],
      webhooks: [],
      updatedAt: ''
    })
    expect((await api.triggers.get(wf.id)).schedules).toHaveLength(1)
    await api.workflows.delete(wf.id)
    expect(await api.versions.list(wf.id)).toEqual([])
    expect((await api.triggers.get(wf.id)).schedules).toEqual([])
    await expect(
      api.triggers.save({ workflowId: wf.id, schedules: [], webhooks: [], updatedAt: '' })
    ).rejects.toThrow(/not found/)
  })

  it('describes templates for the gallery', async () => {
    const { api } = setup()
    const reels = (await api.workflows.templates()).find((t) => t.id === 'reels-pipeline')!
    expect(reels.stepCount).toBeGreaterThan(5)
    expect(reels.tools).toContain('web_search')
    expect(reels.hasHumanStep).toBe(true)
  })
})
