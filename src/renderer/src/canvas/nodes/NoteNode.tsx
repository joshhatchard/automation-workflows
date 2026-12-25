import { NodeResizer, type NodeProps } from '@xyflow/react'
import { memo, useEffect, useRef, useState } from 'react'
import type { NoteNode as NoteWorkflowNode } from '@shared/types'
import { cn } from '@/lib/utils'
import { commit } from '../history'
import type { StepFlowNode } from '../to-flow'

/** Sticky note. Double-click to edit the text; drag the corners to resize. Never runs. */
function NoteNodeInner({ id, data, selected }: NodeProps<StepFlowNode>) {
  const node = data.node as NoteWorkflowNode
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(node.config.text)
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (editing) ref.current?.focus()
  }, [editing])

  const save = (): void => {
    setEditing(false)
    if (draft === node.config.text) return
    commit((wf) => ({
      ...wf,
      nodes: wf.nodes.map((n) =>
        n.id === id && n.kind === 'note' ? { ...n, config: { ...n.config, text: draft } } : n
      )
    }))
  }

  return (
    <div
      className={cn(
        'fb-note h-full w-full rounded-lg p-3 text-[12px] leading-[17px] shadow-sm',
        selected && 'fb-selected'
      )}
      onDoubleClick={(e) => {
        e.stopPropagation()
        setDraft(node.config.text)
        setEditing(true)
      }}
    >
      <NodeResizer
        isVisible={selected && !editing}
        minWidth={140}
        minHeight={80}
        lineClassName="fb-resize-line"
        handleClassName="fb-resize-handle"
        onResizeEnd={(_, p) =>
          commit((wf) => ({
            ...wf,
            nodes: wf.nodes.map((n) =>
              n.id === id
                ? {
                    ...n,
                    position: { x: p.x, y: p.y },
                    size: { width: Math.round(p.width), height: Math.round(p.height) }
                  }
                : n
            )
          }))
        }
      />
      {editing ? (
        <textarea
          ref={ref}
          className="nodrag nowheel h-full w-full resize-none bg-transparent outline-none"
          value={draft}
          placeholder="Write a note"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setDraft(node.config.text)
              setEditing(false)
            }
            e.stopPropagation()
          }}
        />
      ) : (
        <div
          className={cn(
            'h-full overflow-hidden whitespace-pre-wrap',
            !node.config.text && 'opacity-60'
          )}
        >
          {node.config.text || 'Double-click to write a note'}
        </div>
      )}
    </div>
  )
}

export const NoteNode = memo(NoteNodeInner)
