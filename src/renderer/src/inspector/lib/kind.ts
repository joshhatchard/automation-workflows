import { NODE_KIND_META } from '@shared/factory'
import type { WorkflowNode } from '@shared/types'

/** A note drawn as a labelled frame around a group of steps. */
export const isSection = (node: WorkflowNode): boolean =>
  node.kind === 'note' && node.config.style === 'section'

/** What to call this step's kind in the UI: "Section" for section notes. */
export function kindLabel(node: WorkflowNode): string {
  return isSection(node) ? 'Section' : NODE_KIND_META[node.kind].label
}

/** Plain words for the run tabs of a note or section. */
export function neverRunsText(node: WorkflowNode): string {
  return isSection(node)
    ? 'Sections only group steps on the canvas. They never run.'
    : 'Notes never run.'
}
