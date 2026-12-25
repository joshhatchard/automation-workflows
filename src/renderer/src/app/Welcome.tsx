import { FileUp, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TemplateGallery } from '@/gallery'
import { useUiStore } from '@/store/ui-store'
import { useWorkflowStore } from '@/store/workflow-store'

/** Shown on the canvas area when no workflow is open: AI, import, or a starter from the gallery. */
export function Welcome() {
  const create = useWorkflowStore((s) => s.create)
  const importFile = useWorkflowStore((s) => s.importFile)
  const setRightPanel = useUiStore((s) => s.setRightPanel)

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-4xl flex-col gap-6 px-8 py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold">Start a workflow</h1>
            <p className="mt-1 text-fg-2">
              Pick a starting point, or describe what you want and let AI lay it out.
            </p>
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
        <TemplateGallery />
      </div>
    </div>
  )
}
