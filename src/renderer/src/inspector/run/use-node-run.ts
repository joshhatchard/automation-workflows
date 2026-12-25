import type { NodeId, NodeRunState, Run } from '@shared/types'
import { useRunStore } from '@/store/run-store'
import { useWorkflowStore } from '@/store/workflow-store'

/** The active run for the open workflow, and this step's state in it. */
export function useNodeRun(nodeId: NodeId): { run?: Run; state?: NodeRunState } {
  const workflowId = useWorkflowStore((s) => s.workflow?.id)
  const run = useRunStore((s) => (s.activeRunId ? s.runs[s.activeRunId] : undefined))
  if (!run || run.workflowId !== workflowId) return {}
  return { run, state: run.nodes[nodeId] }
}
