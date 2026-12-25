import { useWorkflowStore } from '@/store/workflow-store'

/** Placeholder. Inspector workstream: Setup / Input / Output / Logs tabs per node kind. */
export function Inspector() {
  const workflow = useWorkflowStore((s) => s.workflow)
  const ids = useWorkflowStore((s) => s.selectedNodeIds)
  const node = workflow?.nodes.find((n) => n.id === ids[0])
  if (!node) return <div className="p-4 text-fg-3">Select a step to see its setup.</div>
  return (
    <div className="space-y-2 p-4">
      <div className="text-[11px] uppercase tracking-wide text-fg-3">{node.kind}</div>
      <div className="text-sm font-semibold">{node.label}</div>
      <pre className="overflow-auto whitespace-pre-wrap rounded bg-panel-2 p-2 text-[11px] text-fg-2">
        {JSON.stringify(node.config, null, 2)}
      </pre>
    </div>
  )
}
