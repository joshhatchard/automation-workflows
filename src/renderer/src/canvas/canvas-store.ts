import { create } from 'zustand'
import type { NodeId, XY } from '@shared/types'
import type { ClipboardPayload } from './ops'

export type CanvasTool = 'select' | 'hand'

/** Where the add-step menu is open and what it will do. */
export interface AddMenuState {
  /** Menu position in pixels, relative to the canvas container. */
  screen: XY
  /** Where the new step goes, in flow coordinates. Omit to place it after `afterId`. */
  flow?: XY
  /** Connect the new step after this one. */
  afterId?: NodeId | null
}

interface CanvasUiState {
  tool: CanvasTool
  addMenu: AddMenuState | null
  clipboard: ClipboardPayload | null
  /** Selected connections (node selection lives in the workflow store). */
  selectedEdgeIds: string[]
  /** "Find a step" box is open. */
  searchOpen: boolean
  setTool(t: CanvasTool): void
  openAddMenu(m: AddMenuState): void
  closeAddMenu(): void
  setClipboard(c: ClipboardPayload | null): void
  selectEdges(ids: string[]): void
  setSearchOpen(open: boolean): void
}

/** Canvas-only UI state (not saved with the workflow). */
export const useCanvasStore = create<CanvasUiState>((set) => ({
  tool: 'select',
  addMenu: null,
  clipboard: null,
  selectedEdgeIds: [],
  searchOpen: false,
  setTool: (tool) => set({ tool }),
  openAddMenu: (addMenu) => set({ addMenu }),
  closeAddMenu: () => set({ addMenu: null }),
  setClipboard: (clipboard) => set({ clipboard }),
  selectEdges: (selectedEdgeIds) => set({ selectedEdgeIds }),
  setSearchOpen: (searchOpen) => set({ searchOpen, ...(searchOpen ? { addMenu: null } : {}) })
}))
