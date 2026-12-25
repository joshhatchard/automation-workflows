import { NodeResizer, type NodeProps } from '@xyflow/react'
import { memo, useEffect, useRef, useState } from 'react'
import type { NoteNode as NoteWorkflowNode } from '@shared/types'
import { cn } from '@/lib/utils'
import { commit } from '../history'
import type { StepFlowNode } from '../to-flow'

/**
 * A labelled frame behind a group of steps. Drag it by its label (the steps
 * inside move with it), double-click the label to rename, drag the corners to
 * resize. The inside stays click-through so you can still select steps.
 */
function SectionNodeInner({ id, data, selected }: NodeProps<StepFlowNode>) {
  const node = data.node as NoteWorkflowNode
  const label = node.config.text || node.label || 'Section'
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(label)
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editing) ref.current?.select()
  }, [editing])

  const save = (): void => {
    setEditing(false)
    const text = draft.trim() || 'Section'
    if (text === label) return
    commit((wf) => ({
      ...wf,
      nodes: wf.nodes.map((n) =>
        n.id === id && n.kind === 'note' ? { ...n, label: text, config: { ...n.config, text } } : n
      )
    }))
  }

  return (
    <div className={cn('fb-section h-full w-full rounded-2xl', selected && 'fb-selected')}>
      <NodeResizer
        isVisible={selected && !editing}
        minWidth={200}
        minHeight={120}
        lineClassName="fb-resize-line"
        handleClassName="fb-resize-handle"
        onResizeEnd={(_, p) =>
          commit((wf) => ({
            ...wf,
            nodes: wf.nodes.map((n) =>
              n.id === id
                ? {
                    ...n,
                    position: { x: Math.round(p.x), y: Math.round(p.y) },
                    size: { width: Math.round(p.width), height: Math.round(p.height) }
                  }
                : n
            )
          }))
        }
      />
      {editing ? (
        <input
          ref={ref}
          className="fb-section-label nodrag absolute left-2 top-2 w-56 rounded-md border border-accent bg-panel px-2 py-0.5 text-[12px] font-medium text-fg outline-none"
          value={draft}
          aria-label="Section name"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save()
            if (e.key === 'Escape') {
              setDraft(label)
              setEditing(false)
            }
            e.stopPropagation()
          }}
        />
      ) : (
        <div
          className="fb-section-label fb-section-handle absolute left-2 top-2 max-w-[calc(100%-16px)] cursor-grab truncate rounded-md px-2 py-0.5 text-[12px] font-medium"
          title="Drag to move the section and its steps. Double-click to rename."
          data-testid={`section-${node.key}`}
          onDoubleClick={(e) => {
            e.stopPropagation()
            setDraft(label)
            setEditing(true)
          }}
        >
          {label}
        </div>
      )}
    </div>
  )
}

export const SectionNode = memo(SectionNodeInner)
