import { useReactFlow } from '@xyflow/react'
import { Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { NodeId } from '@shared/types'
import { cn } from '@/lib/utils'
import { useWorkflowStore } from '@/store/workflow-store'
import { useCanvasStore } from './canvas-store'
import { KindIcon } from './nodes/KindIcon'
import { nodeSize } from './ops'
import { searchSteps } from './search'

const WHERE: Record<string, string> = {
  key: 'matches its key',
  kind: 'matches its kind',
  text: 'matches its text'
}

/** "Find a step" box (Mod+F): type, then Enter or click to select the step and bring it into view. */
export function StepSearch() {
  const open = useCanvasStore((s) => s.searchOpen)
  const setOpen = useCanvasStore((s) => s.setSearchOpen)
  const workflow = useWorkflowStore((s) => s.workflow)
  const rf = useReactFlow()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  const results = useMemo(() => (workflow ? searchSteps(workflow, query) : []), [workflow, query])

  useEffect(() => {
    if (open) {
      setQuery('')
      setActive(0)
      window.requestAnimationFrame(() => input.current?.focus())
    }
  }, [open])

  useEffect(() => setActive(0), [query])

  if (!open) return null

  const jump = (id: NodeId): void => {
    const n = useWorkflowStore.getState().workflow?.nodes.find((x) => x.id === id)
    if (!n) return
    const m = rf.getInternalNode(id)?.measured
    const size = m?.width && m.height ? { width: m.width, height: m.height } : nodeSize(n)
    useWorkflowStore.getState().select([id])
    void rf.setCenter(n.position.x + size.width / 2, n.position.y + size.height / 2, {
      zoom: Math.max(rf.getZoom(), 1),
      duration: 300
    })
    setOpen(false)
  }

  return (
    <div className="absolute left-3 top-3 z-30 w-72" role="search">
      <div className="flex items-center gap-2 rounded-lg border border-border bg-panel px-2.5 shadow-lg focus-within:border-accent">
        <Search size={14} className="shrink-0 text-fg-3" />
        <input
          ref={input}
          className="h-8 min-w-0 flex-1 bg-transparent text-[12px] text-fg outline-none placeholder:text-fg-3"
          placeholder="Find a step"
          aria-label="Find a step"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false)
            else if (e.key === 'ArrowDown') setActive((i) => Math.min(i + 1, results.length - 1))
            else if (e.key === 'ArrowUp') setActive((i) => Math.max(i - 1, 0))
            else if (e.key === 'Enter' && results[active]) jump(results[active].node.id)
            else return
            e.preventDefault()
          }}
          onBlur={(e) => {
            // keep it open while clicking a result
            if (!e.currentTarget.parentElement?.parentElement?.contains(e.relatedTarget as Node))
              setOpen(false)
          }}
        />
        <button
          className="grid h-5 w-5 place-items-center rounded text-fg-3 hover:bg-panel-2 hover:text-fg"
          aria-label="Close"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setOpen(false)}
        >
          <X size={12} />
        </button>
      </div>
      {query.trim() && (
        <div
          className="mt-1 overflow-hidden rounded-lg border border-border bg-panel p-1 shadow-lg"
          role="listbox"
          aria-label="Steps found"
        >
          {results.length === 0 ? (
            <div className="px-2 py-1.5 text-[11px] text-fg-3">No step matches that.</div>
          ) : (
            results.map((r, i) => (
              <button
                key={r.node.id}
                role="option"
                aria-selected={i === active}
                className={cn(
                  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left',
                  i === active ? 'bg-accent/15' : 'hover:bg-panel-2'
                )}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => jump(r.node.id)}
              >
                <KindIcon kind={r.node.kind} size={18} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] text-fg">{r.node.label}</span>
                  <span className="block truncate font-mono text-[10.5px] text-fg-3">
                    {r.node.key}
                    {WHERE[r.where] ? ` · ${WHERE[r.where]}` : ''}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}
