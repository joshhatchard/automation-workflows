import { FileUp, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { TemplateInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { useUiStore } from '@/store/ui-store'
import { useWorkflowStore } from '@/store/workflow-store'

/** Shown on the canvas area when no workflow is open. */
export function Welcome() {
  const create = useWorkflowStore((s) => s.create)
  const importFile = useWorkflowStore((s) => s.importFile)
  const setRightPanel = useUiStore((s) => s.setRightPanel)
  const [templates, setTemplates] = useState<TemplateInfo[]>([])

  useEffect(() => {
    void api.workflows.templates().then(setTemplates)
  }, [])

  return (
    <div className="flex h-full flex-col items-center justify-center gap-8 p-8">
      <div className="text-center">
        <h1 className="text-xl font-semibold">Start a workflow</h1>
        <p className="mt-1 text-fg-2">
          Pick a starting point, or describe what you want and let AI lay it out.
        </p>
      </div>
      <div className="grid w-full max-w-2xl grid-cols-2 gap-3">
        {templates.map((t) => (
          <button
            key={t.id}
            onClick={() => void create(t.id)}
            className="rounded-xl border border-border bg-panel p-4 text-left transition-colors hover:border-accent"
          >
            <div className="text-2xl">{t.icon}</div>
            <div className="mt-2 text-[13px] font-medium">{t.name}</div>
            <div className="mt-1 leading-snug text-fg-2">{t.description}</div>
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <Button
          variant="ai"
          onClick={async () => {
            await create(undefined, 'New workflow')
            setRightPanel('builder')
          }}
        >
          <Sparkles size={13} /> Build with AI
        </Button>
        <Button variant="ghost" onClick={() => void importFile()}>
          <FileUp size={13} /> Import a workflow file
        </Button>
      </div>
    </div>
  )
}
