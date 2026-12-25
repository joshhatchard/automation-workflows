import { useReactFlow } from '@xyflow/react'
import { useMemo } from 'react'
import type { NodeKind, XY } from '@shared/types'
import { useWorkflowStore } from '@/store/workflow-store'
import { useCanvasStore } from './canvas-store'
import { commit, redo, undo } from './history'
import { NODE_HEIGHT, NODE_WIDTH } from './kinds'
import { tidyPositions } from './layout'
import { allSectionMembers, frameNodes, refitSections } from './sections'
import {
  addStep,
  copyElements,
  duplicateElements,
  moveNodes,
  pasteElements,
  removeElements
} from './ops'

export interface CanvasActions {
  deleteSelection(): void
  copy(): void
  cut(): void
  paste(): void
  duplicate(): void
  selectAll(): void
  clearSelection(): void
  tidy(): void
  undo(): void
  redo(): void
  zoomIn(): void
  zoomOut(): void
  zoomTo100(): void
  fit(): void
  /** Add a step in the middle of the view (after the selected step when there is one). */
  addAtCenter(kind: NodeKind): void
  /** Open the add-step menu in the middle of the view. */
  openAddMenuAtCenter(): void
  /** Put the selected steps in a new section (or add an empty one in the middle). */
  frameSelection(): void
}

/** Everything the toolbar, shortcuts and menus can do. Needs ReactFlowProvider. */
export function useCanvasActions(container: () => HTMLElement | null): CanvasActions {
  const rf = useReactFlow()
  return useMemo(() => {
    const wf = () => useWorkflowStore.getState().workflow
    const selected = () => useWorkflowStore.getState().selectedNodeIds
    const select = (ids: string[]) => useWorkflowStore.getState().select(ids)
    const centerFlow = (): XY => {
      const r = container()?.getBoundingClientRect()
      if (!r) return { x: 0, y: 0 }
      return rf.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 })
    }
    const paneSize = (): XY => {
      const r = container()?.getBoundingClientRect()
      return { x: r?.width ?? 0, y: r?.height ?? 0 }
    }

    const actions: CanvasActions = {
      deleteSelection() {
        const edges = useCanvasStore.getState().selectedEdgeIds
        commit((w) => removeElements(w, selected(), edges))
        const alive = new Set(wf()?.nodes.map((n) => n.id))
        select(selected().filter((id) => alive.has(id)))
        useCanvasStore.getState().selectEdges([])
      },
      copy() {
        const w = wf()
        if (!w) return
        const payload = copyElements(w, selected())
        if (payload) useCanvasStore.getState().setClipboard(payload)
      },
      cut() {
        actions.copy()
        actions.deleteSelection()
      },
      paste() {
        const w = wf()
        const clip = useCanvasStore.getState().clipboard
        if (!w || !clip) return
        // paste next to the originals when they're still here, otherwise in the middle of the view
        const originalsHere = clip.nodes.some((n) => w.nodes.some((o) => o.id === n.id))
        const c = centerFlow()
        const r = pasteElements(
          w,
          clip,
          originalsHere ? {} : { at: { x: c.x - NODE_WIDTH / 2, y: c.y - NODE_HEIGHT / 2 } }
        )
        commit(() => r.workflow)
        select(r.nodeIds)
        // pasting again cascades from the new copies
        useCanvasStore.getState().setClipboard(copyElements(r.workflow, r.nodeIds))
      },
      duplicate() {
        const w = wf()
        if (!w) return
        const r = duplicateElements(w, selected())
        if (r.nodeIds.length === 0) return
        commit(() => r.workflow)
        select(r.nodeIds)
      },
      selectAll() {
        select(wf()?.nodes.map((n) => n.id) ?? [])
      },
      clearSelection() {
        select([])
        useCanvasStore.getState().selectEdges([])
      },
      tidy() {
        const w = wf()
        if (!w) return
        const sizes: Record<string, { width: number; height: number } | undefined> = {}
        for (const n of w.nodes) {
          const m = rf.getInternalNode(n.id)?.measured
          if (m?.width && m.height) sizes[n.id] = { width: m.width, height: m.height }
        }
        // sections follow the steps they held
        const members = allSectionMembers(w, sizes)
        commit((x) => refitSections(moveNodes(x, tidyPositions(x, { sizes })), members, sizes))
        window.requestAnimationFrame(() => void rf.fitView({ padding: 80, duration: 300 }))
      },
      undo,
      redo,
      zoomIn: () => void rf.zoomIn({ duration: 150 }),
      zoomOut: () => void rf.zoomOut({ duration: 150 }),
      zoomTo100: () => void rf.zoomTo(1, { duration: 150 }),
      fit: () => void rf.fitView({ padding: 80, duration: 300 }),
      addAtCenter(kind) {
        const w = wf()
        if (!w) return
        const c = centerFlow()
        const after = kind !== 'note' && selected().length === 1 ? selected()[0] : null
        const r = addStep(w, kind, {
          afterId: after,
          position: after ? undefined : { x: c.x - NODE_WIDTH / 2, y: c.y - NODE_HEIGHT / 2 }
        })
        commit(() => r.workflow)
        select([r.nodeId])
      },
      frameSelection() {
        const w = wf()
        if (!w) return
        const sizes: Record<string, { width: number; height: number } | undefined> = {}
        for (const id of selected()) {
          const m = rf.getInternalNode(id)?.measured
          if (m?.width && m.height) sizes[id] = { width: m.width, height: m.height }
        }
        const c = centerFlow()
        const r = frameNodes(w, selected(), { sizes, at: { x: c.x - 320, y: c.y - 180 } })
        commit(() => r.workflow)
        select([r.nodeId])
      },
      openAddMenuAtCenter() {
        const s = paneSize()
        const c = centerFlow()
        const after = selected().length === 1 ? selected()[0] : null
        useCanvasStore.getState().openAddMenu({
          screen: { x: Math.max(8, s.x / 2 - 120), y: Math.max(8, s.y / 2 - 120) },
          flow: after ? undefined : { x: c.x - NODE_WIDTH / 2, y: c.y - NODE_HEIGHT / 2 },
          afterId: after
        })
      }
    }
    return actions
  }, [rf, container])
}
