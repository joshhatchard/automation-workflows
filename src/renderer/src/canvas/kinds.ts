import type { NodeKind } from '@shared/types'

/** Default card size for steps, in flow units. Matches the template spacing (x step 340). */
export const NODE_WIDTH = 260
export const NODE_HEIGHT = 96
export const NOTE_SIZE = { width: 220, height: 140 }
export const SECTION_SIZE = { width: 640, height: 360 }
/** Space between a section's edge and the steps inside it. */
export const SECTION_PAD = 40
/** Extra room at the top of a section for its label. */
export const SECTION_HEADER = 28

export interface CanvasKindMeta {
  /** Tile colour behind the icon. */
  color: string
  /** Has a left (incoming) handle. */
  input: boolean
  /** Has a right (outgoing) handle and a "+" button. */
  output: boolean
  /** Shown in the add-step menu. */
  addable: boolean
}

export const CANVAS_KIND_META: Record<NodeKind, CanvasKindMeta> = {
  trigger: { color: '#14ae5c', input: false, output: true, addable: false },
  agent: { color: 'var(--ai)', input: true, output: true, addable: true },
  human: { color: '#f97316', input: true, output: true, addable: true },
  tool: { color: 'var(--accent)', input: true, output: true, addable: true },
  output: { color: '#ec4899', input: true, output: true, addable: true },
  note: { color: '#f5c400', input: false, output: false, addable: true }
}

/** Order of kinds in the add-step menu. */
export const ADDABLE_KINDS: NodeKind[] = ['agent', 'human', 'tool', 'output', 'note']
