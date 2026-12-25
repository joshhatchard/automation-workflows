import { useEffect } from 'react'
import type { CanvasActions } from './actions'
import { useCanvasStore } from './canvas-store'

export type ShortcutAction =
  | 'delete'
  | 'copy'
  | 'cut'
  | 'paste'
  | 'duplicate'
  | 'selectAll'
  | 'undo'
  | 'redo'
  | 'tidy'
  | 'zoomIn'
  | 'zoomOut'
  | 'zoom100'
  | 'fit'
  | 'toolSelect'
  | 'toolHand'
  | 'addStep'
  | 'addNote'
  | 'frame'
  | 'search'
  | 'escape'

interface KeyLike {
  key: string
  code: string
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
}

/** Shortcut list for the help tooltip. `mod` is Cmd on macOS, Ctrl elsewhere. */
export const SHORTCUTS: { keys: string; label: string }[] = [
  { keys: 'V', label: 'Select' },
  { keys: 'H or hold Space', label: 'Hand' },
  { keys: 'A', label: 'Add step' },
  { keys: 'N', label: 'Add note' },
  { keys: 'Mod+Z / Mod+Shift+Z', label: 'Undo / redo' },
  { keys: 'Mod+C / X / V / D', label: 'Copy / cut / paste / duplicate' },
  { keys: 'Delete', label: 'Delete' },
  { keys: 'Mod+F', label: 'Find a step' },
  { keys: 'Mod+A', label: 'Select all' },
  { keys: 'Shift+T', label: 'Tidy up' },
  { keys: 'Shift+S or Mod+Alt+G', label: 'Put the selection in a section' },
  { keys: 'Shift+1', label: 'Zoom to fit' },
  { keys: 'Mod+0 / + / -', label: 'Zoom to 100% / in / out' }
]

/** Which canvas action a key press means. Pure, so it can be tested. */
export function matchShortcut(e: KeyLike, isMac: boolean): ShortcutAction | null {
  const mod = isMac ? e.metaKey : e.ctrlKey
  const k = e.key.toLowerCase()
  if (mod && e.altKey && !e.shiftKey && e.code === 'KeyG') return 'frame'
  if (mod && !e.altKey) {
    if (k === 'z') return e.shiftKey ? 'redo' : 'undo'
    if (k === 'y' && !isMac) return 'redo'
    if (e.shiftKey) return null
    if (k === 'c') return 'copy'
    if (k === 'x') return 'cut'
    if (k === 'v') return 'paste'
    if (k === 'd') return 'duplicate'
    if (k === 'a') return 'selectAll'
    if (k === 'f') return 'search'
    if (k === '0') return 'zoom100'
    if (k === '=' || k === '+') return 'zoomIn'
    if (k === '-') return 'zoomOut'
    return null
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return null
  if (e.key === 'Delete' || e.key === 'Backspace') return 'delete'
  if (e.key === 'Escape') return 'escape'
  if (e.shiftKey) {
    if (e.code === 'Digit1' || e.key === '!') return 'fit'
    if (k === 't') return 'tidy'
    if (k === 's') return 'frame'
    return null
  }
  if (k === 'v') return 'toolSelect'
  if (k === 'h') return 'toolHand'
  if (k === 'a') return 'addStep'
  if (k === 'n') return 'addNote'
  if (k === '=' || k === '+') return 'zoomIn'
  if (k === '-') return 'zoomOut'
  return null
}

/** True when the key press belongs to a text field, not the canvas. */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
}

export const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

/** Wire canvas shortcuts to window while the canvas is mounted. */
export function useCanvasShortcuts(actions: CanvasActions, enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || isTyping(e.target)) return
      const action = matchShortcut(e, IS_MAC)
      if (!action) return
      const ui = useCanvasStore.getState()
      if (ui.addMenu && action !== 'escape') return
      e.preventDefault()
      const run: Record<ShortcutAction, () => void> = {
        delete: actions.deleteSelection,
        copy: actions.copy,
        cut: actions.cut,
        paste: actions.paste,
        duplicate: actions.duplicate,
        selectAll: actions.selectAll,
        undo: actions.undo,
        redo: actions.redo,
        tidy: actions.tidy,
        zoomIn: actions.zoomIn,
        zoomOut: actions.zoomOut,
        zoom100: actions.zoomTo100,
        fit: actions.fit,
        toolSelect: () => ui.setTool('select'),
        toolHand: () => ui.setTool('hand'),
        addStep: actions.openAddMenuAtCenter,
        addNote: () => actions.addAtCenter('note'),
        frame: actions.frameSelection,
        search: () => ui.setSearchOpen(true),
        escape: () => (ui.addMenu ? ui.closeAddMenu() : actions.clearSelection())
      }
      run[action]()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [actions, enabled])
}
