import { create } from 'zustand'
import type { NodeId, Workflow, WorkflowSummary } from '@shared/types'
import { api } from '@/lib/api'
import { downloadText, fileSafe, pickTextFile } from '@/lib/files'
import { toast } from './toast-store'

const LAST_OPEN_KEY = 'lastWorkflowId'

/**
 * The open workflow and its selection. Every edit goes through `update` so
 * saving (and undo/redo, owned by the canvas) has one entry point.
 */
interface WorkflowState {
  summaries: WorkflowSummary[]
  workflow: Workflow | null
  selectedNodeIds: NodeId[]
  dirty: boolean
  error: string | null
  refreshList(): Promise<void>
  open(id: string): Promise<void>
  close(): Promise<void>
  /** Open the workflow used last time, if it still exists. */
  restoreLast(): Promise<void>
  create(templateId?: string, name?: string): Promise<Workflow>
  update(fn: (wf: Workflow) => Workflow, opts?: { by?: 'user' | 'ai' }): void
  /** Replace the whole open workflow (AI apply, undo/redo). */
  replace(wf: Workflow, opts?: { by?: 'user' | 'ai' }): void
  select(ids: NodeId[]): void
  save(): Promise<void>
  rename(id: string, name: string): Promise<void>
  duplicate(id: string): Promise<void>
  remove(id: string): Promise<void>
  exportFile(id: string): Promise<void>
  importFile(): Promise<void>
}

let saveTimer: ReturnType<typeof setTimeout> | undefined

export const useWorkflowStore = create<WorkflowState>((set, get) => ({
  summaries: [],
  workflow: null,
  selectedNodeIds: [],
  dirty: false,
  error: null,

  async refreshList() {
    set({ summaries: await api.workflows.list() })
  },

  async open(id) {
    await get().save()
    const wf = await api.workflows.get(id)
    if (!wf) {
      toast('That workflow is gone.', 'error')
      return
    }
    localStorage.setItem(LAST_OPEN_KEY, id)
    set({ workflow: wf, selectedNodeIds: [], dirty: false })
  },

  async close() {
    await get().save()
    localStorage.removeItem(LAST_OPEN_KEY)
    set({ workflow: null, selectedNodeIds: [], dirty: false })
  },

  async restoreLast() {
    const id = localStorage.getItem(LAST_OPEN_KEY)
    if (id && !get().workflow) {
      const wf = await api.workflows.get(id).catch(() => null)
      if (wf) set({ workflow: wf })
    }
  },

  async create(templateId, name) {
    await get().save()
    const wf = await api.workflows.create({ templateId, name })
    localStorage.setItem(LAST_OPEN_KEY, wf.id)
    set({ workflow: wf, selectedNodeIds: [], dirty: false })
    await get().refreshList()
    return wf
  },

  update(fn, opts) {
    const wf = get().workflow
    if (!wf) return
    get().replace(fn(wf), opts)
  },

  replace(wf, opts) {
    set({ workflow: { ...wf, lastEditedBy: opts?.by ?? 'user' }, dirty: true })
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => void get().save(), 600)
  },

  select(ids) {
    set({ selectedNodeIds: ids })
  },

  async save() {
    clearTimeout(saveTimer)
    const { workflow, dirty } = get()
    if (!workflow || !dirty) return
    try {
      const saved = await api.workflows.save(workflow)
      // keep edits made while saving; only take the saved copy if nothing changed meanwhile
      if (get().workflow === workflow) set({ dirty: false, workflow: saved, error: null })
      void get().refreshList()
    } catch (e) {
      set({ error: (e as Error).message })
      toast(`Couldn't save: ${(e as Error).message}`, 'error')
    }
  },

  async rename(id, name) {
    const trimmed = name.trim()
    if (!trimmed) return
    if (get().workflow?.id === id) {
      get().update((wf) => ({ ...wf, name: trimmed }))
      await get().save()
      return
    }
    const wf = await api.workflows.get(id)
    if (wf) await api.workflows.save({ ...wf, name: trimmed })
    await get().refreshList()
  },

  async duplicate(id) {
    await get().save()
    const copy = await api.workflows.duplicate(id)
    await get().refreshList()
    await get().open(copy.id)
    toast(`Made a copy: ${copy.name}`, 'success')
  },

  async remove(id) {
    await api.workflows.delete(id)
    if (get().workflow?.id === id) {
      localStorage.removeItem(LAST_OPEN_KEY)
      set({ workflow: null, selectedNodeIds: [], dirty: false })
    }
    await get().refreshList()
  },

  async exportFile(id) {
    await get().save()
    const json = await api.workflows.exportJson(id)
    const name = get().summaries.find((s) => s.id === id)?.name ?? 'workflow'
    downloadText(`${fileSafe(name)}.flowboard.json`, json)
  },

  async importFile() {
    const text = await pickTextFile('.json')
    if (!text) return
    try {
      const wf = await api.workflows.importJson(text)
      await get().refreshList()
      await get().open(wf.id)
      toast(`Imported ${wf.name}`, 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
}))
