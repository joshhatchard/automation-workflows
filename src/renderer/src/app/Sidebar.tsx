import { Boxes, FolderOpen, Moon, Plus, Settings, Sparkles, Sun, Wrench } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { TemplateInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useUiStore, type MainView } from '@/store/ui-store'
import { useWorkflowStore } from '@/store/workflow-store'

export function Sidebar() {
  const { summaries, workflow, open, create, refreshList } = useWorkflowStore()
  const { view, setView, theme, toggleTheme } = useUiStore()
  const [templates, setTemplates] = useState<TemplateInfo[]>([])
  const [showTemplates, setShowTemplates] = useState(false)

  useEffect(() => {
    void refreshList()
    void api.workflows.templates().then(setTemplates)
  }, [refreshList])

  const nav: { id: MainView; label: string; icon: typeof Boxes }[] = [
    { id: 'library', label: 'Library', icon: FolderOpen },
    { id: 'skills', label: 'Skills', icon: Sparkles },
    { id: 'tools', label: 'Tools', icon: Wrench },
    { id: 'settings', label: 'Settings', icon: Settings }
  ]

  return (
    <aside className="flex h-full w-60 flex-col border-r border-border bg-panel">
      <div className="drag-region h-10 shrink-0" />
      <div className="flex items-center justify-between px-3 pb-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-fg-3">
          Workflows
        </span>
        <Button
          size="icon"
          variant="ghost"
          className="no-drag h-6 w-6"
          title="New workflow"
          onClick={() => setShowTemplates((v) => !v)}
        >
          <Plus size={14} />
        </Button>
      </div>
      {showTemplates && (
        <div className="mx-2 mb-2 space-y-1 rounded-md border border-border bg-panel-2 p-1">
          {templates.map((t) => (
            <button
              key={t.id}
              className="w-full rounded px-2 py-1.5 text-left hover:bg-panel"
              onClick={() => {
                setShowTemplates(false)
                setView('canvas')
                void create(t.id)
              }}
            >
              <div className="font-medium">
                {t.icon} {t.name}
              </div>
              <div className="text-[11px] text-fg-3">{t.description}</div>
            </button>
          ))}
        </div>
      )}
      <div className="flex-1 overflow-y-auto px-2">
        {summaries.length === 0 && <div className="px-2 py-1 text-fg-3">No workflows yet.</div>}
        {summaries.map((s) => (
          <button
            key={s.id}
            onClick={() => {
              setView('canvas')
              void open(s.id)
            }}
            className={cn(
              'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-panel-2',
              workflow?.id === s.id && view === 'canvas' && 'bg-panel-2'
            )}
          >
            <span className="w-4 text-center">{s.icon ?? '◇'}</span>
            <span className="truncate">{s.name}</span>
          </button>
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
