import { FileUp, FolderOpen, Moon, Plus, Settings, Sparkles, Sun, Wrench } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useUiStore, type MainView } from '@/store/ui-store'
import { useWorkflowStore } from '@/store/workflow-store'
import { WorkflowMenu } from './WorkflowMenu'

export function Sidebar() {
  const { summaries, workflow, open, close, refreshList, rename, importFile } = useWorkflowStore()
  const { view, setView, theme, toggleTheme } = useUiStore()
  const [renaming, setRenaming] = useState<string | null>(null)

  useEffect(() => {
    void refreshList()
  }, [refreshList])

  const nav: { id: MainView; label: string; icon: typeof FolderOpen }[] = [
    { id: 'library', label: 'Library', icon: FolderOpen },
    { id: 'skills', label: 'Skills', icon: Sparkles },
    { id: 'tools', label: 'Tools', icon: Wrench },
    { id: 'settings', label: 'Settings', icon: Settings }
  ]

  return (
    <aside className="flex h-full w-60 shrink-0 flex-col border-r border-border bg-panel">
      <div className="drag-region h-10 shrink-0" />
      <div className="flex items-center justify-between px-3 pb-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-fg-3">
          Workflows
        </span>
        <div className="flex">
          <Button
            size="icon"
            variant="ghost"
            className="no-drag h-6 w-6"
            title="Import a workflow file"
            onClick={() => void importFile()}
          >
            <FileUp size={13} />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="no-drag h-6 w-6"
            title="New workflow"
            onClick={() => {
              setView('canvas')
              void close()
            }}
          >
            <Plus size={14} />
          </Button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-2">
        {summaries.length === 0 && <div className="px-2 py-1 text-fg-3">Nothing here yet.</div>}
        {summaries.map((s) => (
          <div
            key={s.id}
            role="button"
            onClick={() => {
              setView('canvas')
              void open(s.id)
            }}
            className={cn(
              'group flex w-full cursor-default items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-panel-2',
              workflow?.id === s.id && view === 'canvas' && 'bg-panel-2'
            )}
          >
            <span className="w-4 text-center">{s.icon ?? '◇'}</span>
            {renaming === s.id ? (
              <input
                autoFocus
                defaultValue={s.name}
                className="min-w-0 flex-1 rounded bg-panel px-1 outline outline-1 outline-accent"
                onClick={(e) => e.stopPropagation()}
                onBlur={(e) => {
                  setRenaming(null)
                  void rename(s.id, e.target.value)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                  if (e.key === 'Escape') setRenaming(null)
                }}
              />
            ) : (
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
            )}
            <WorkflowMenu id={s.id} name={s.name} onRename={() => setRenaming(s.id)} />
          </div>
        ))}
      </div>
      <div className="border-t border-border p-2">
        {nav.map((n) => (
          <button
            key={n.id}
            onClick={() => setView(n.id)}
            className={cn(
              'flex w-full items-center gap-2 rounded px-2 py-1.5 text-fg-2 hover:bg-panel-2 hover:text-fg',
              view === n.id && 'bg-panel-2 text-fg'
            )}
          >
            <n.icon size={14} /> {n.label}
          </button>
        ))}
        <button
          onClick={toggleTheme}
          className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-fg-2 hover:bg-panel-2 hover:text-fg"
        >
          {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}{' '}
          {theme === 'dark' ? 'Light mode' : 'Dark mode'}
        </button>
      </div>
    </aside>
  )
}
