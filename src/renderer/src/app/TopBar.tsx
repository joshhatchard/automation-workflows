import { Play, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useUiStore } from '@/store/ui-store'
import { useWorkflowStore } from '@/store/workflow-store'

/** Workflow name, Run, and the Build with AI toggle. Run controls move to the run workstream's component. */
export function TopBar() {
  const workflow = useWorkflowStore((s) => s.workflow)
  const update = useWorkflowStore((s) => s.update)
  const { rightPanel, setRightPanel } = useUiStore()
  return (
    <header className="drag-region flex h-10 shrink-0 items-center gap-2 border-b border-border bg-panel px-3">
      {workflow ? (
        <input
          className="no-drag w-72 rounded bg-transparent px-1.5 py-0.5 text-[13px] font-medium outline-none hover:bg-panel-2 focus:bg-panel-2"
          value={workflow.name}
          onChange={(e) => update((wf) => ({ ...wf, name: e.target.value }))}
        />
      ) : (
        <span className="text-fg-3">Flowboard</span>
      )}
      <div className="flex-1" />
      <Button
        variant={rightPanel === 'builder' ? 'ai' : 'ghost'}
        className="no-drag"
        onClick={() => setRightPanel(rightPanel === 'builder' ? 'inspector' : 'builder')}
      >
        <Sparkles size={13} /> Build with AI
      </Button>
      <Button
        variant="primary"
        className="no-drag"
        disabled={!workflow}
        title="Running arrives with the run engine"
      >
        <Play size={13} /> Run
      </Button>
    </header>
  )
}
