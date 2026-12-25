import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { NODE_KIND_META } from '@shared/factory'
import type { NodeKind } from '@shared/types'
import { cn } from '@/lib/utils'
import { useWorkflowStore } from '@/store/workflow-store'
import { useCanvasStore } from './canvas-store'
import { commit } from './history'
import { ADDABLE_KINDS } from './kinds'
import { KindIcon } from './nodes/KindIcon'
import { addStep } from './ops'

/** Popup list of step kinds. Opened by "+", the tool pill, double-click, or dropping a connection. */
export function AddStepMenu() {
  const menu = useCanvasStore((s) => s.addMenu)
  const close = useCanvasStore((s) => s.closeAddMenu)
  const ref = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(0)
  const kinds = menu?.afterId ? ADDABLE_KINDS.filter((k) => k !== 'note') : ADDABLE_KINDS

  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  useEffect(() => setActive(0), [menu])

  // keep the menu inside the canvas: flip up / left when it would overflow
  useLayoutEffect(() => {
    const el = ref.current
    if (!menu || !el) return setPos(null)
    const box = el.parentElement?.getBoundingClientRect()
    const w = el.offsetWidth
    const h = el.offsetHeight
    const maxX = (box?.width ?? Infinity) - w - 8
    const maxY = (box?.height ?? Infinity) - h - 8
    setPos({
      left: Math.max(8, Math.min(menu.screen.x, maxX)),
      top: Math.max(8, menu.screen.y > maxY ? Math.min(maxY, menu.screen.y - h) : menu.screen.y)
    })
  }, [menu])

  useEffect(() => {
    if (!menu) return
    const onDown = (e: PointerEvent): void => {
      if (!ref.current?.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
      else if (e.key === 'ArrowDown') setActive((i) => (i + 1) % kinds.length)
      else if (e.key === 'ArrowUp') setActive((i) => (i - 1 + kinds.length) % kinds.length)
      else if (e.key === 'Enter') pick(kinds[active]!)
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  })

  if (!menu) return null

  function pick(kind: NodeKind): void {
    if (!menu) return
    const wf = useWorkflowStore.getState().workflow
    close()
    if (!wf) return
    const r = addStep(wf, kind, { position: menu.flow, afterId: menu.afterId })
    commit(() => r.workflow)
    useWorkflowStore.getState().select([r.nodeId])
  }

  return (
    <div
      ref={ref}
      role="menu"
      aria-label="Add a step"
      className="absolute z-50 w-60 rounded-lg border border-border bg-panel p-1 shadow-xl"
      style={{
        left: pos?.left ?? menu.screen.x,
        top: pos?.top ?? menu.screen.y,
        visibility: pos ? 'visible' : 'hidden'
      }}
    >
      <div className="px-2 pb-1 pt-1.5 text-[11px] font-medium text-fg-3">
        {menu.afterId ? 'Add the next step' : 'Add a step'}
      </div>
      {kinds.map((k, i) => (
        <button
          key={k}
          role="menuitem"
          className={cn(
            'flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left',
            i === active ? 'bg-accent/15' : 'hover:bg-panel-2'
          )}
          onMouseEnter={() => setActive(i)}
          onClick={() => pick(k)}
        >
          <KindIcon kind={k} size={20} className="mt-px" />
          <span className="min-w-0">
            <span className="block text-[12px] font-medium text-fg">{NODE_KIND_META[k].label}</span>
            <span className="block text-[11px] leading-[15px] text-fg-3">
              {NODE_KIND_META[k].description}
            </span>
          </span>
        </button>
      ))}
    </div>
  )
}
