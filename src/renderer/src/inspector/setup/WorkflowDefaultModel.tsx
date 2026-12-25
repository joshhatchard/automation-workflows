import type { ModelRef } from '@shared/types'
import { Button } from '@/components/ui/button'
import { useWorkflowStore } from '@/store/workflow-store'
import { ModelRefEditor, useResolvedModel } from './ModelRefEditor'

const INHERIT_REF: ModelRef = { provider: 'claude-code', inherit: true }

/**
 * Shown under a step set to "Workflow default": what that resolves to right
 * now, and the workflow's default model itself, which every such step shares.
 */
export function WorkflowDefaultModel() {
  const workflow = useWorkflowStore((s) => s.workflow)
  const update = useWorkflowStore((s) => s.update)
  const resolved = useResolvedModel(INHERIT_REF, workflow)
  if (!workflow) return null
  const def = workflow.defaultModel
  const users = workflow.nodes.filter((n) => n.kind === 'agent' && n.config.model.inherit).length
  const setDefault = (next: ModelRef | undefined) =>
    update((wf) => {
      const copy = { ...wf }
      if (next) copy.defaultModel = next
      else delete copy.defaultModel
      return copy
    })

  return (
    <div className="space-y-2 rounded-md border border-border p-2">
      <p className="text-[11px] text-fg-2">
        Runs on <span className="text-fg">{resolved.text}</span>
        {resolved.source === 'workflow'
          ? ', this workflow’s default.'
          : resolved.known
            ? ', your default in Settings.'
            : ', unless Settings says otherwise.'}
      </p>
      <ModelRefEditor
        idPrefix="insp-wf-default"
        providerLabelText="Workflow default"
        inheritLabel="Use my default from Settings"
        value={def ?? INHERIT_REF}
        onChange={(next) => setDefault(next.inherit ? undefined : next)}
      />
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] text-fg-3">
          {users === 1
            ? 'Only this step uses the workflow default.'
            : `${users} steps use the workflow default.`}
        </p>
        {def && (
          <Button variant="ghost" size="sm" onClick={() => setDefault(undefined)}>
            Clear
          </Button>
        )}
      </div>
    </div>
  )
}
