import { useViewport } from '@xyflow/react'
import {
  Frame,
  Hand,
  Maximize,
  Minus,
  MousePointer2,
  Network,
  Plus,
  Redo2,
  Search,
  SquarePlus,
  StickyNote,
  Undo2,
  type LucideIcon
} from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { CanvasActions } from './actions'
import { useCanvasStore } from './canvas-store'
import { useHistoryStore } from './history'
import { IS_MAC } from './shortcuts'

const mod = IS_MAC ? '⌘' : 'Ctrl+'

function ToolButton({
  icon: Icon,
  label,
  hint,
  active,
  disabled,
  onClick
}: {
  icon: LucideIcon
  label: string
  hint?: string
  active?: boolean
  disabled?: boolean
  onClick(): void
}) {
  return (
    <button
      type="button"
      title={hint ? `${label} (${hint})` : label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'grid h-8 w-8 place-items-center rounded-md text-fg-2 transition-colors hover:bg-panel-2 hover:text-fg disabled:pointer-events-none disabled:opacity-40',
        active && 'bg-accent text-white hover:bg-accent hover:text-white'
      )}
    >
      <Icon size={16} />
    </button>
  )
}

function Pill({
  children,
  className,
  vertical
}: {
  children: ReactNode
  className?: string
  vertical?: boolean
}) {
  return (
    <div
      className={cn(
        'pointer-events-auto flex items-center gap-0.5 rounded-xl border border-border bg-panel p-1 shadow-lg',
        vertical && 'flex-col',
        className
      )}
    >
      {children}
    </div>
  )
}

const Divider = () => <span className="mx-0.5 h-5 w-px bg-border" />
const HDivider = () => <span className="my-0.5 h-px w-5 bg-border" />

/** Left tool rail: Select, Hand, Add step, Note. (Bottom centre belongs to the run panel.) */
export function ToolPill({ actions }: { actions: CanvasActions }) {
  const tool = useCanvasStore((s) => s.tool)
  const setTool = useCanvasStore((s) => s.setTool)
  const searchOpen = useCanvasStore((s) => s.searchOpen)
  const setSearchOpen = useCanvasStore((s) => s.setSearchOpen)
  return (
    <div className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2">
      <Pill vertical>
        <ToolButton
          icon={MousePointer2}
          label="Select"
          hint="V"
          active={tool === 'select'}
          onClick={() => setTool('select')}
        />
        <ToolButton
          icon={Hand}
          label="Hand"
          hint="H, or hold Space"
          active={tool === 'hand'}
          onClick={() => setTool('hand')}
        />
        <HDivider />
        <ToolButton
          icon={SquarePlus}
          label="Add step"
          hint="A, or double-click the canvas"
          onClick={actions.openAddMenuAtCenter}
        />
        <ToolButton
          icon={StickyNote}
          label="Note"
          hint="N"
          onClick={() => actions.addAtCenter('note')}
        />
        <ToolButton
          icon={Frame}
          label="Section"
          hint="Shift+S: puts the selected steps in a section"
          onClick={actions.frameSelection}
        />
        <HDivider />
        <ToolButton
          icon={Search}
          label="Find a step"
          hint={`${mod}F`}
          active={searchOpen}
          onClick={() => setSearchOpen(true)}
        />
      </Pill>
    </div>
  )
}

/** Bottom-right, above the minimap: undo/redo, tidy up, zoom out / level / in, fit. */
export function ViewControls({ actions, locked }: { actions: CanvasActions; locked?: boolean }) {
  const { zoom } = useViewport()
  const canUndo = useHistoryStore((s) => s.canUndo)
  const canRedo = useHistoryStore((s) => s.canRedo)
  return (
    <div className="pointer-events-none absolute right-[15px] bottom-[144px] z-10">
      <Pill>
        <ToolButton
          icon={Undo2}
          label="Undo"
          hint={`${mod}Z`}
          disabled={!canUndo}
          onClick={actions.undo}
        />
        <ToolButton
          icon={Redo2}
          label="Redo"
          hint={`${mod}Shift+Z`}
          disabled={locked || !canRedo}
          onClick={actions.redo}
        />
        <Divider />
        <ToolButton
          icon={Network}
          label="Tidy up"
          hint="Shift+T"
          disabled={locked}
          onClick={actions.tidy}
        />
        <Divider />
        <ToolButton icon={Minus} label="Zoom out" hint={`${mod}-`} onClick={actions.zoomOut} />
        <button
          type="button"
          title={`Zoom to 100% (${mod}0)`}
          onClick={actions.zoomTo100}
          className="h-8 w-12 rounded-md text-[11px] tabular-nums text-fg-2 hover:bg-panel-2 hover:text-fg"
        >
          {Math.round(zoom * 100)}%
        </button>
        <ToolButton icon={Plus} label="Zoom in" hint={`${mod}+`} onClick={actions.zoomIn} />
        <ToolButton icon={Maximize} label="Zoom to fit" hint="Shift+1" onClick={actions.fit} />
      </Pill>
    </div>
  )
}
