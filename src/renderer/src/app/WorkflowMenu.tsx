import { Copy, Download, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useWorkflowStore } from '@/store/workflow-store'

/** "…" menu on a sidebar row: rename, duplicate, export, delete. */
export function WorkflowMenu({
  id,
  name,
  onRename
}: {
  id: string
  name: string
  onRename(): void
}) {
  const [open, setOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const { duplicate, exportFile, remove } = useWorkflowStore()

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) {
        setOpen(false)
        setConfirmDelete(false)
      }
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])

  const item = 'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-panel'
  return (
    <div ref={ref} className="relative" onClick={(e) => e.stopPropagation()}>
      <span
        role="button"
        aria-label={`More for ${name}`}
        onClick={() => setOpen((v) => !v)}
        className="grid h-5 w-5 place-items-center rounded text-fg-3 opacity-0 group-hover:opacity-100 hover:bg-panel hover:text-fg data-[open=true]:opacity-100"
        data-open={open}
      >
        <MoreHorizontal size={13} />
      </span>
      {open && (
        <div className="absolute right-0 top-6 z-40 w-44 rounded-md border border-border bg-panel-2 p-1 shadow-lg">
          <button className={item} onClick={() => (setOpen(false), onRename())}>
            <Pencil size={12} /> Rename
          </button>
          <button className={item} onClick={() => (setOpen(false), void duplicate(id))}>
            <Copy size={12} /> Duplicate
          </button>
          <button className={item} onClick={() => (setOpen(false), void exportFile(id))}>
            <Download size={12} /> Export file
          </button>
          {confirmDelete ? (
            <button
              className={`${item} text-err`}
              onClick={() => (setOpen(false), setConfirmDelete(false), void remove(id))}
            >
              <Trash2 size={12} /> Delete for good?
            </button>
          ) : (
            <button className={`${item} text-err`} onClick={() => setConfirmDelete(true)}>
              <Trash2 size={12} /> Delete
            </button>
          )}
        </div>
      )}
    </div>
  )
}
