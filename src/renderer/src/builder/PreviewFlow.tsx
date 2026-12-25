import {
  Background,
  BackgroundVariant,
  ReactFlow,
  ReactFlowProvider,
  type Edge,
  type Node
} from '@xyflow/react'
import { useMemo, type CSSProperties } from 'react'
import type { Proposal } from './builder-store'

const TONE = {
  added: { border: 'var(--ok)', background: 'color-mix(in srgb, var(--ok) 14%, var(--panel))' },
  changed: {
    border: 'var(--warn)',
    background: 'color-mix(in srgb, var(--warn) 14%, var(--panel))'
  },
  removed: { border: 'var(--err)', background: 'var(--panel)' },
  same: { border: 'var(--border)', background: 'var(--panel)' }
} as const

/** Build React Flow nodes/edges for a proposal: new workflow plus removed steps faded. */
export function previewElements(p: Proposal): { nodes: Node[]; edges: Edge[] } {
  const added = new Set(p.diff.added)
  const changed = new Set(p.diff.changed)
  const addedEdges = new Set(p.diff.addedEdges)

  const style = (tone: keyof typeof TONE, extra: CSSProperties = {}): CSSProperties => ({
    border: `1.5px solid ${TONE[tone].border}`,
    background: TONE[tone].background,
    color: 'var(--text)',
    fontSize: 11,
    borderRadius: 8,
    padding: '6px 8px',
    width: 170,
    ...extra
  })

  const nodes: Node[] = [
    ...p.workflow.nodes.map((n) => {
      const tone = added.has(n.id) ? 'added' : changed.has(n.id) ? 'changed' : 'same'
      return {
        id: n.id,
        position: n.position,
        data: { label: n.label },
        className: `preview-${tone}`,
        style: style(tone)
      }
    }),
    ...p.diff.removed.map((n) => ({
      id: `removed:${n.id}`,
      position: n.position,
      data: { label: n.label },
      className: 'preview-removed',
      style: style('removed', {
        opacity: 0.45,
        textDecoration: 'line-through',
        borderStyle: 'dashed'
      })
    }))
  ]

  const edges: Edge[] = [
    ...p.workflow.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      animated: addedEdges.has(e.id),
      style: addedEdges.has(e.id) ? { stroke: 'var(--ok)', strokeWidth: 2 } : undefined
    })),
    ...p.diff.removedEdges.map((e) => {
      const gone = (id: string) => p.diff.removed.some((n) => n.id === id)
      return {
        id: `removed:${e.id}`,
        source: gone(e.source) ? `removed:${e.source}` : e.source,
        target: gone(e.target) ? `removed:${e.target}` : e.target,
        style: { stroke: 'var(--err)', strokeDasharray: '4 4', opacity: 0.6 }
      }
    })
  ]
  return { nodes, edges }
}

/** Ids to frame in the preview: what changed plus its direct neighbours, so labels stay readable. */
export function focusIds(p: Proposal): string[] {
  const touched = new Set<string>([...p.diff.added, ...p.diff.changed])
  for (const e of p.workflow.edges) {
    if (p.diff.addedEdges.includes(e.id)) {
      touched.add(e.source)
      touched.add(e.target)
    }
  }
  const out = new Set(touched)
  for (const e of p.workflow.edges) {
    if (touched.has(e.source)) out.add(e.target)
    if (touched.has(e.target)) out.add(e.source)
  }
  for (const n of p.diff.removed) out.add(`removed:${n.id}`)
  for (const e of p.diff.removedEdges) {
    if (!p.diff.removed.some((n) => n.id === e.source)) out.add(e.source)
    if (!p.diff.removed.some((n) => n.id === e.target)) out.add(e.target)
  }
  return [...out]
}

/** Small read-only canvas showing what Apply would do. Has its own React Flow store. */
export function PreviewFlow({ proposal }: { proposal: Proposal }) {
  const { nodes, edges } = useMemo(() => previewElements(proposal), [proposal])
  const focus = useMemo(() => focusIds(proposal).map((id) => ({ id })), [proposal])
  return (
    <div
      className="h-60 overflow-hidden rounded-md border border-border bg-canvas"
      data-testid="builder-preview"
    >
      <ReactFlowProvider>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          fitView
          fitViewOptions={{ padding: 16, maxZoom: 1, ...(focus.length ? { nodes: focus } : {}) }}
          minZoom={0.05}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          zoomOnDoubleClick={false}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={16} size={1} color="var(--dot)" />
        </ReactFlow>
      </ReactFlowProvider>
    </div>
  )
}
