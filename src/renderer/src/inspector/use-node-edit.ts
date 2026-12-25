import { useCallback } from 'react'
import type { NodeId, WorkflowNode } from '@shared/types'
import { useWorkflowStore } from '@/store/workflow-store'
import { patchConfig, patchNode, renameStepKey, replaceConfig } from './lib/edit'

/** Edit helpers bound to one node. Every change goes through useWorkflowStore.update. */
export function useNodeEdit(nodeId: NodeId) {
  const update = useWorkflowStore((s) => s.update)
  return {
    setNode: useCallback(
      (patch: Partial<Omit<WorkflowNode, 'id' | 'kind' | 'config'>>) =>
        update((wf) => patchNode(wf, nodeId, patch)),
      [update, nodeId]
    ),
    setConfig: useCallback(
      (patch: Record<string, unknown>) => update((wf) => patchConfig(wf, nodeId, patch)),
      [update, nodeId]
    ),
    replaceConfig: useCallback(
      (config: unknown) => update((wf) => replaceConfig(wf, nodeId, config)),
      [update, nodeId]
    ),
    renameKey: useCallback(
      (key: string) => update((wf) => renameStepKey(wf, nodeId, key)),
      [update, nodeId]
    )
  }
}
