import {
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  SelectionMode,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeChangeset,
  type IsValidConnection,
  type NodeChangeset,
  type NodeTypes,
  type OnConnectEnd,
  type Viewport
} from '@xyflow/react'
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { validateWorkflow } from '@shared/graph'
import type { NodeId, XY } from '@shared/types'
import { useBuilderPreview } from '@/builder'
import { cn } from '@/lib/utils'
import { useRunStore } from '@/store/run-store'
import { useUiStore } from '@/store/ui-store'
import { useWorkflowStore } from '@/store/workflow-store'
import { useCanvasActions } from './actions'
import { AddStepMenu } from './AddStepMenu'
import { useCanvasStore } from './canvas-store'
import { bindHistory, commit } from './history'
import { parseStatusKey, useRunStatusKey } from './hooks'
import { PreviewBanner } from './PreviewBanner'
import { previewDisplay } from './preview'
import { CANVAS_KIND_META, NODE_HEIGHT, NODE_WIDTH } from './kinds'
import { NoteNode } from './nodes/NoteNode'
import { SectionNode } from './nodes/SectionNode'
import { StepNode } from './nodes/StepNode'
import { connect, connectionProblem, isSection, moveNodes } from './ops'
import { sectionMembers } from './sections'
import { IS_MAC, useCanvasShortcuts } from './shortcuts'
import { statusLook, TONE_COLOR } from './status'
import { StepSearch } from './StepSearch'
import { toFlowEdges, toFlowNodes, type StepFlowNode, type StepNodeData } from './to-flow'
import { ToolPill, ViewControls } from './Toolbar'
import './canvas-styles.css'

const nodeTypes: NodeTypes = { step: StepNode, note: NoteNode, section: SectionNode }
type Size = { width: number; height: number }

/**
 * The workflow canvas. The workflow store is the source of truth: every
 * finished edit goes through `commit` (one undo step each), while drags and
 * resizes are shown from local state until they end.
 */
export function Canvas() {
  const hasWorkflow = useWorkflowStore((s) => !!s.workflow)
  useEffect(() => bindHistory(), [])
  if (!hasWorkflow)
    return (
      <div className="grid h-full place-items-center text-fg-3">
        Pick a workflow or make a new one.
      </div>
    )
  return <FlowCanvas />
}

function FlowCanvas() {
  const realWorkflow = useWorkflowStore((s) => s.workflow)!
  // While an AI change waits for Apply, the canvas shows it read-only.
  const proposal = useBuilderPreview()
  const preview = useMemo(() => (proposal ? previewDisplay(proposal) : null), [proposal])
  const workflow = preview?.workflow ?? realWorkflow
  const locked = !!preview
  const selectedNodeIds = useWorkflowStore((s) => s.selectedNodeIds)
  const select = useWorkflowStore((s) => s.select)
  const tool = useCanvasStore((s) => s.tool)
  const selectedEdgeIds = useCanvasStore((s) => s.selectedEdgeIds)
  const containerRef = useRef<HTMLDivElement>(null)
  const getContainer = useCallback(() => containerRef.current, [])
  const actions = useCanvasActions(getContainer)
  const rf = useReactFlow()
  useCanvasShortcuts(actions, !locked)

  const [dragging, setDragging] = useState<Record<NodeId, XY>>({})
  const [measured, setMeasured] = useState<Record<NodeId, Size>>({})
  const [resizing, setResizing] = useState<Record<NodeId, Size>>({})
  const resizingRef = useRef(resizing)
  resizingRef.current = resizing
  const cache = useRef(new Map<NodeId, StepFlowNode>())
  const measuredRef = useRef(measured)
  measuredRef.current = measured
  // marquee in progress: a section touched by the marquee shouldn't get selected
  const marquee = useRef(false)
  // section being dragged -> where it started and where its steps started
  const sectionDrag = useRef<Record<NodeId, { start: XY; members: Record<NodeId, XY> }>>({})
  const previewCache = useRef(new Map<NodeId, StepFlowNode>())

  const selected = useMemo(() => new Set(selectedNodeIds), [selectedNodeIds])
  const selectedEdges = useMemo(() => new Set(selectedEdgeIds), [selectedEdgeIds])

  const issues = useMemo(() => {
    const map = new Map<NodeId, NonNullable<StepNodeData['issues']>>()
    for (const i of validateWorkflow(workflow)) {
      if (!i.nodeId) continue
      map.set(i.nodeId, [...(map.get(i.nodeId) ?? []), { level: i.level, message: i.message }])
    }
    return map
  }, [workflow])

  const statusKey = useRunStatusKey()
  const statuses = useMemo(() => parseStatusKey(statusKey), [statusKey])

  const nodes = useMemo(
    () =>
      preview
        ? toFlowNodes(
            { workflow, selected: new Set(), measured, marks: preview.nodeMarks },
            previewCache.current
          )
        : toFlowNodes({ workflow, selected, dragging, measured, resizing, issues }, cache.current),
    [preview, workflow, selected, dragging, measured, resizing, issues]
  )
  const edges = useMemo(
    () =>
      preview
        ? toFlowEdges(workflow.edges, new Set(), undefined, preview.edgeMarks)
        : toFlowEdges(workflow.edges, selectedEdges, statuses),
    [preview, workflow.edges, selectedEdges, statuses]
  )

  // Open each workflow where it was left, or fit it to the screen.
  const workflowId = realWorkflow.id
  useEffect(() => {
    const vp = useWorkflowStore.getState().workflow?.viewport
    setDragging({})
    setResizing({})
    useCanvasStore.getState().selectEdges([])
    useCanvasStore.getState().closeAddMenu()
    if (vp) void rf.setViewport(vp)
    else void rf.fitView({ padding: 80, maxZoom: 1 })
  }, [workflowId, rf])

  // Frame the whole drawing when an AI change arrives, so new steps aren't off screen.
  useEffect(() => {
    if (!proposal) return
    const t = window.setTimeout(
      () => void rf.fitView({ padding: 80, maxZoom: 1, duration: 300 }),
      50
    )
    return () => window.clearTimeout(t)
  }, [proposal, rf])

  const onNodesChange = useCallback(
    (changes: NodeChangeset<StepFlowNode>) => {
      let nextSel: Set<NodeId> | null = null
      const drag: Record<NodeId, XY> = {}
      const done: Record<NodeId, XY> = {}
      const dims: Record<NodeId, Size> = {}
      const live: Record<NodeId, Size> = {}
      const resized: NodeId[] = []
      const wfNow = useWorkflowStore.getState().workflow
      for (const c of changes) {
        if (c.type === 'select') {
          if (c.selected && marquee.current) {
            const n = wfNow?.nodes.find((x) => x.id === c.id)
            if (n && isSection(n)) continue
          }
          nextSel ??= new Set(useWorkflowStore.getState().selectedNodeIds)
          if (c.selected) nextSel.add(c.id)
          else nextSel.delete(c.id)
        } else if (c.type === 'position' && c.position) {
          if (c.dragging) drag[c.id] = c.position
          else done[c.id] = c.position
        } else if (c.type === 'dimensions' && c.dimensions) {
          dims[c.id] = c.dimensions
          if (c.resizing) live[c.id] = c.dimensions
          else if (c.resizing === false) resized.push(c.id)
        }
      }
      if (nextSel && !locked) select([...nextSel])
      // steps inside a dragged section move with it
      for (const [sid, sd] of Object.entries(sectionDrag.current)) {
        const p = drag[sid] ?? done[sid]
        if (!p) continue
        const target = drag[sid] ? drag : done
        const dx = p.x - sd.start.x
        const dy = p.y - sd.start.y
        for (const [mid, m] of Object.entries(sd.members)) {
          if (!target[mid]) target[mid] = { x: m.x + dx, y: m.y + dy }
        }
      }
      // a resize from the top or left also moves the note; NoteNode commits that with the size
      const moved = Object.fromEntries(
        Object.entries(done).filter(([id]) => !resizingRef.current[id] && !live[id])
      )
      if (Object.keys(moved).length) commit((wf) => moveNodes(wf, moved))
      if (Object.keys(drag).length || Object.keys(done).length) {
        setDragging((d) => {
          const next = { ...d, ...drag }
          for (const id of Object.keys(done)) delete next[id]
          return next
        })
      }
      if (Object.keys(dims).length) {
        setMeasured((m) => {
          const changed = Object.entries(dims).some(
            ([id, s]) => m[id]?.width !== s.width || m[id]?.height !== s.height
          )
          return changed ? { ...m, ...dims } : m
        })
      }
      if (Object.keys(live).length || resized.length) {
        setResizing((r) => {
          const next = { ...r, ...live }
          for (const id of resized) delete next[id]
          return next
        })
      }
    },
    [select, locked]
  )

  const onEdgesChange = useCallback((changes: EdgeChangeset<Edge>) => {
    const sel = new Set(useCanvasStore.getState().selectedEdgeIds)
    let touched = false
    for (const c of changes) {
      if (c.type !== 'select') continue
      touched = true
      if (c.selected) sel.add(c.id)
      else sel.delete(c.id)
    }
    if (touched) useCanvasStore.getState().selectEdges([...sel])
  }, [])

  const isValidConnection: IsValidConnection = useCallback((c) => {
    const wf = useWorkflowStore.getState().workflow
    return !!wf && !connectionProblem(wf, c.source, c.target)
  }, [])

  const onConnect = useCallback((c: Connection) => {
    commit((wf) => connect(wf, c.source, c.target))
  }, [])

  // Dropping a connection on empty canvas offers to add a step there, already connected.
  const onConnectEnd: OnConnectEnd = useCallback((_e, state) => {
    if (state.isValid || !('fromNode' in state) || !state.fromNode || state.toNode) return
    if (state.fromHandle?.type !== 'source') return
    useCanvasStore.getState().openAddMenu({
      screen: { x: state.pointer.x + 8, y: state.pointer.y - 20 },
      flow: { x: state.to.x, y: state.to.y - NODE_HEIGHT / 2 },
      afterId: state.fromNode.id
    })
  }, [])

  const onDoubleClick = (e: MouseEvent<HTMLDivElement>): void => {
    if (!(e.target as HTMLElement).classList.contains('react-flow__pane')) return
    const r = containerRef.current!.getBoundingClientRect()
    const p = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY })
    useCanvasStore.getState().openAddMenu({
      screen: { x: e.clientX - r.left, y: e.clientY - r.top },
      flow: { x: p.x - NODE_WIDTH / 2, y: p.y - NODE_HEIGHT / 2 },
      afterId: null
    })
  }

  const onMoveEnd = useCallback((_e: unknown, vp: Viewport) => {
    const cur = useWorkflowStore.getState().workflow?.viewport
    if (cur && cur.x === vp.x && cur.y === vp.y && cur.zoom === vp.zoom) return
    useWorkflowStore
      .getState()
      .update((wf) => ({ ...wf, viewport: { x: vp.x, y: vp.y, zoom: vp.zoom } }))
  }, [])

  const minimapColor = useCallback(
    (n: StepFlowNode) =>
      n.type === 'section' ? 'rgb(128 128 128 / 0.18)' : CANVAS_KIND_META[n.data.node.kind].color,
    []
  )
  const minimapStroke = useCallback(
    (n: StepFlowNode) => {
      const s = statuses[n.id]
      return s && s !== 'idle' ? TONE_COLOR[statusLook(s).tone] : 'transparent'
    },
    [statuses]
  )

  const hand = tool === 'hand'
  const mod = IS_MAC ? 'Meta' : 'Control'

  return (
    <div
      ref={containerRef}
      className={cn(
        'fb-canvas relative h-full w-full overflow-hidden',
        hand && 'fb-hand',
        locked && 'fb-previewing'
      )}
      onDoubleClick={locked ? undefined : onDoubleClick}
    >
      <ReactFlow<StepFlowNode, Edge>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onConnectEnd={onConnectEnd}
        isValidConnection={isValidConnection}
        onNodeClick={(_, n) => {
          if (locked) return
          // a step waiting for the user opens its form
          useRunStore.getState().openHumanInput(n.id)
        }}
        onNodeDragStart={(_, _node, dragged) => {
          const wf = useWorkflowStore.getState().workflow
          if (!wf) return
          const ids = new Set(dragged.map((d) => d.id))
          const next: typeof sectionDrag.current = {}
          for (const d of dragged) {
            const n = wf.nodes.find((x) => x.id === d.id)
            if (!n || !isSection(n)) continue
            const members: Record<NodeId, XY> = {}
            for (const mid of sectionMembers(wf, n.id, measuredRef.current)) {
              const m = wf.nodes.find((x) => x.id === mid)
              if (m && !ids.has(mid)) members[mid] = { ...m.position }
            }
            next[n.id] = { start: { ...n.position }, members }
          }
          sectionDrag.current = next
        }}
        onNodeDragStop={() => {
          sectionDrag.current = {}
        }}
        onSelectionStart={() => {
          marquee.current = true
        }}
        onSelectionEnd={() => {
          marquee.current = false
        }}
        onNodeDoubleClick={(_, n) => {
          if (n.type === 'step' && !locked) useUiStore.getState().setRightPanel('inspector')
        }}
        onMoveEnd={onMoveEnd}
        proOptions={{ hideAttribution: true }}
        minZoom={0.1}
        maxZoom={4}
        deleteKeyCode={null}
        selectionKeyCode={null}
        multiSelectionKeyCode={['Shift', mod]}
        panActivationKeyCode="Space"
        zoomActivationKeyCode={mod}
        selectionOnDrag={!hand && !locked}
        selectionMode={SelectionMode.Partial}
        panOnDrag={hand ? true : [1, 2]}
        panOnScroll
        zoomOnDoubleClick={false}
        nodesDraggable={!hand && !locked}
        nodesConnectable={!locked}
        elementsSelectable={!locked}
        connectionRadius={24}
        defaultEdgeOptions={{ interactionWidth: 16 }}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color="var(--dot)" />
        <MiniMap<StepFlowNode>
          pannable
          zoomable
          width={180}
          height={120}
          nodeColor={minimapColor}
          nodeStrokeColor={minimapStroke}
          nodeStrokeWidth={6}
          nodeBorderRadius={6}
          ariaLabel="Mini map"
          className="fb-minimap"
        />
      </ReactFlow>
      {proposal && <PreviewBanner proposal={proposal} />}
      {!locked && <ToolPill actions={actions} />}
      <ViewControls actions={actions} locked={locked} />
      {!locked && <AddStepMenu />}
      <StepSearch />
    </div>
  )
}
