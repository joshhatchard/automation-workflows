import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  type Edge,
  type Node
} from '@xyflow/react'
import { useMemo } from 'react'
import { useWorkflowStore } from '@/store/workflow-store'

/**
 * Placeholder canvas: shows the workflow read-only with default nodes.
 * Canvas workstream replaces this with custom nodes, editing, "+" add-step,
 * palette, tidy-up and run-status overlays.
 */
export function Canvas() {
  const workflow = useWorkflowStore((s) => s.workflow)
  const select = useWorkflowStore((s) => s.select)
  const { nodes, edges } = useMemo(() => {
    if (!workflow) return { nodes: [] as Node[], edges: [] as Edge[] }
    return {
      nodes: workflow.nodes.map((n) => ({
        id: n.id,
        position: n.position,
        data: { label: `${n.label}` },
        type: 'default'
      })),
      edges: workflow.edges.map((e) => ({ id: e.id, source: e.source, target: e.target }))
    }
  }, [workflow])

  if (!workflow)
    return (
      <div className="grid h-full place-items-center text-fg-3">
        Pick a workflow or make a new one.
      </div>
    )

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      fitView
      proOptions={{ hideAttribution: true }}
      onSelectionChange={({ nodes: sel }) => select(sel.map((n) => n.id))}
    >
      <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color="var(--dot)" />
      <MiniMap pannable zoomable />
      <Controls />
    </ReactFlow>
  )
}
