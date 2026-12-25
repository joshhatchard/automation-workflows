import { History, Sparkles } from 'lucide-react'
import { validateWorkflow } from '@shared/graph'
import { Button } from '@/components/ui/button'
import { RunControls } from '@/run/RunControls'
import { useUiStore } from '@/store/ui-store'
import { useWorkflowStore } from '@/store/workflow-store'
import { AiStatus } from './AiStatus'

/** Workflow name, save state, AI status, History, Build with AI and Run controls (from the run screens). */
export function TopBar() {
  const workflow = useWorkflowStore((s) => s.workflow)
  const dirty = useWorkflowStore((s) => s.dirty)
  const update = useWorkflowStore((s) => s.update)
  const { rightPanel, setRightPanel } = useUiStore()
  const errors = workflow ? validateWorkflow(workflow).filter((i) => i.level === 'error') : []

  return (
    <header className="drag-region flex h-10 shrink-0 items-center gap-2 border-b border-border bg-panel px-3">
      {workflow && (
        <>
          <input
            aria-label="Workflow name"
            className="no-drag w-64 rounded bg-transparent px-1.5 py-0.5 text-[13px] font-medium outline-none hover:bg-panel-2 focus:bg-panel-2"
            value={workflow.name}
            onChange={(e) => update((wf) => ({ ...wf, name: e.target.value }))}
          />
          <span className="text-[11px] text-fg-3">{dirty ? 'Saving…' : 'Saved'}</span>
          {errors.length > 0 && (
            <span className="text-[11px] text-warn" title={errors.map((e) => e.message).join('\n')}>
              {errors.length === 1 ? '1 thing to fix' : `${errors.length} things to fix`}
            </span>
          )}
        </>
      )}
      <div className="flex-1" />
      <AiStatus />
      {workflow && (
        <Button
          variant={rightPanel === 'history' ? 'secondary' : 'ghost'}
          size="icon"
          className="no-drag"
          title="Version history"
          aria-label="Version history"
          onClick={() => setRightPanel(rightPanel === 'history' ? 'inspector' : 'history')}
        >
          <History size={14} />
        </Button>
      )}
      <Button
        variant={rightPanel === 'builder' ? 'ai' : 'ghost'}
        className="no-drag"
        onClick={() => setRightPanel(rightPanel === 'builder' ? 'inspector' : 'builder')}
      >
        <Sparkles size={13} /> Build with AI
      </Button>
      {workflow && <RunControls />}
    </header>
  )
}
