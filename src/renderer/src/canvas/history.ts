import { create } from 'zustand'
import type { Workflow } from '@shared/types'
import { useWorkflowStore } from '@/store/workflow-store'

/** The part of a workflow that undo/redo restores. Viewport and timestamps are left alone. */
export type Snapshot = Pick<Workflow, 'name' | 'description' | 'nodes' | 'edges'>

export function snapshotOf(wf: Workflow): Snapshot {
  return { name: wf.name, description: wf.description, nodes: wf.nodes, edges: wf.edges }
}

/** Cheap content key: two workflows with the same key need no undo step between them. */
export function contentKey(wf: Workflow): string {
  return JSON.stringify([wf.name, wf.description ?? '', wf.nodes, wf.edges])
}

/** Changes closer together than this merge into one undo step (typing, nudging). */
export const COALESCE_MS = 400
const LIMIT = 200

/**
 * Undo history for one open workflow. It records every content change that
 * reaches the workflow store, from the canvas, the inspector or the AI
 * builder, so Cmd+Z undoes whatever happened last.
 */
export class History {
  past: Snapshot[] = []
  future: Snapshot[] = []
  private workflowId: string | null = null
  private lastKey: string | null = null
  private lastAt = 0
  private applying = false

  constructor(private now: () => number = () => Date.now()) {}

  /** Start over for a different (or no) workflow. */
  reset(wf: Workflow | null): void {
    this.past = []
    this.future = []
    this.workflowId = wf?.id ?? null
    this.lastKey = wf ? contentKey(wf) : null
    this.lastAt = 0
  }

  /** The next change starts a new undo step even if it comes quickly. */
  boundary(): void {
    this.lastAt = 0
  }

  /** Feed every workflow change here. Returns true when an undo step was recorded. */
  observe(next: Workflow | null, prev: Workflow | null): boolean {
    if (!next || next.id !== this.workflowId) {
      this.reset(next)
      return false
    }
    const key = contentKey(next)
    if (key === this.lastKey) return false
    this.lastKey = key
    if (this.applying || !prev) return false
    const t = this.now()
    const merge = this.lastAt > 0 && t - this.lastAt < COALESCE_MS && this.past.length > 0
    this.lastAt = t
    this.future = []
    if (merge) return false
    this.past.push(snapshotOf(prev))
    if (this.past.length > LIMIT) this.past.shift()
    return true
  }

  /** Returns the snapshot to restore, or null. `current` goes onto the other stack. */
  undo(current: Workflow): Snapshot | null {
    const s = this.past.pop()
    if (!s) return null
    this.future.push(snapshotOf(current))
    this.lastAt = 0
    return s
  }

  redo(current: Workflow): Snapshot | null {
    const s = this.future.pop()
    if (!s) return null
    this.past.push(snapshotOf(current))
    this.lastAt = 0
    return s
  }

  /** Run `fn` without recording it (used to apply undo/redo). */
  silently(fn: () => void): void {
    this.applying = true
    try {
      fn()
    } finally {
      this.applying = false
    }
  }
}

/** Reactive flags for the undo/redo buttons. */
export const useHistoryStore = create<{ canUndo: boolean; canRedo: boolean }>(() => ({
  canUndo: false,
  canRedo: false
}))

export const history = new History()

const sync = (): void =>
  useHistoryStore.setState({ canUndo: history.past.length > 0, canRedo: history.future.length > 0 })

let unbind: (() => void) | null = null

/** Start recording workflow-store changes. Safe to call more than once. */
export function bindHistory(): () => void {
  if (unbind) return unbind
  history.reset(useWorkflowStore.getState().workflow)
  sync()
  const off = useWorkflowStore.subscribe((state, prev) => {
    if (state.workflow === prev.workflow) return
    history.observe(state.workflow, prev.workflow)
    sync()
  })
  unbind = () => {
    off()
    unbind = null
  }
  return unbind
}

function restore(pick: (h: History, wf: Workflow) => Snapshot | null): void {
  const { workflow, update } = useWorkflowStore.getState()
  if (!workflow) return
  const snap = pick(history, workflow)
  if (!snap) return
  history.silently(() => update((wf) => ({ ...wf, ...snap })))
  // drop selection of nodes that no longer exist
  const { selectedNodeIds, select, workflow: after } = useWorkflowStore.getState()
  const alive = new Set(after?.nodes.map((n) => n.id))
  if (selectedNodeIds.some((id) => !alive.has(id)))
    select(selectedNodeIds.filter((id) => alive.has(id)))
  sync()
}

export const undo = (): void => restore((h, wf) => h.undo(wf))
export const redo = (): void => restore((h, wf) => h.redo(wf))

/**
 * Apply a canvas edit as its own undo step: `fn` gets the current workflow
 * and returns the edited one (return the same object for "no change").
 */
export function commit(fn: (wf: Workflow) => Workflow): void {
  const { workflow, update } = useWorkflowStore.getState()
  if (!workflow) return
  const next = fn(workflow)
  if (next === workflow) return
  history.boundary()
  update(() => next)
  history.boundary()
}
