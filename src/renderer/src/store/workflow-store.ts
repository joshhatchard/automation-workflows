import { create } from 'zustand'
import type { NodeId, Workflow, WorkflowSummary } from '@shared/types'
import { api } from '@/lib/api'

/**
 * The open workflow and its selection. Every edit goes through `update` so
 * saving (and later undo/redo) has one entry point.
 */
interface WorkflowState {
  summaries: WorkflowSummary[]
  workflow: Workflow | null
  selectedNodeIds: NodeId[]
  dirty: boolean
  error: string | null
  refreshList(): Promise<void>
  open(id: string): Promise<void>
  create(templateId?: string): Promise<void>
  update(fn: (wf: Workflow) => Workflow, opts?: { by?: 'user' | 'ai' }): void
  select(ids: NodeId[]): void
  save(): Promise<void>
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
    set({ workflow: wf, selectedNodeIds: [], dirty: false })
  },

  async create(templateId) {
    const wf = await api.workflows.create({ templateId })
    set({ workflow: wf, selectedNodeIds: [], dirty: false })
    await get().refreshList()
  },

  update(fn, opts) {
    const wf = get().workflow
    if (!wf) return
    set({ workflow: { ...fn(wf), lastEditedBy: opts?.by ?? 'user' }, dirty: true })
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => void get().save(), 600)
  },

  select(ids) {
    set({ selectedNodeIds: ids })
  },

  async save() {
    const { workflow, dirty } = get()
    if (!workflow || !dirty) return
    try {
      const saved = await api.workflows.save(workflow)
      // keep local edits made while saving; only clear dirty if nothing changed meanwhile
      if (get().workflow === workflow) set({ dirty: false, workflow: saved, error: null })
      void get().refreshList()
    } catch (e) {
      set({ error: (e as Error).message })
    }
  }
}))
