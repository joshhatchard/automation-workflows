import { useState } from 'react'
import type { WorkflowNode } from '@shared/types'
import { useWorkflowStore } from '@/store/workflow-store'
import { countRefsTo, keyError } from '../lib/edit'
import { useNodeEdit } from '../use-node-edit'
import { Checkbox, Field, Section, TextArea, TextInput } from '../ui'

/** Name, key, description and on/off: the same for every step kind. */
export function CommonSetup({ node }: { node: WorkflowNode }) {
  const { setNode, renameKey } = useNodeEdit(node.id)
  const workflow = useWorkflowStore((s) => s.workflow)
  const [draftKey, setDraftKey] = useState(node.key)
  const [prevKey, setPrevKey] = useState(node.key)
  // keep the draft in step when the key changes elsewhere (undo, AI edit)
  if (prevKey !== node.key) {
    setPrevKey(node.key)
    setDraftKey(node.key)
  }
  const error = workflow && draftKey !== node.key ? keyError(workflow, node.id, draftKey) : null
  const refs = workflow ? countRefsTo(workflow, node.key) : 0

  const commitKey = () => {
    if (draftKey === node.key) return
    if (error) return
    renameKey(draftKey)
  }

  const isNote = node.kind === 'note'
  return (
    <Section>
      <Field label="Name" htmlFor="insp-label">
        <TextInput
          id="insp-label"
          value={node.label}
          placeholder="Name this step"
          onChange={(e) => setNode({ label: e.target.value })}
        />
      </Field>
      {!isNote && (
        <Field
          label="Key"
          htmlFor="insp-key"
          error={error}
          hint={
            refs > 0
              ? `Used in ${refs} ${refs === 1 ? 'place' : 'places'}. Renaming updates them too.`
              : `Other steps use it as {{steps.${node.key}.text}}.`
          }
        >
          <TextInput
            id="insp-key"
            value={draftKey}
            invalid={!!error}
            spellCheck={false}
            className="font-mono"
            onChange={(e) => setDraftKey(e.target.value)}
            onBlur={() => {
              commitKey()
              if (error) setDraftKey(node.key)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitKey()
              if (e.key === 'Escape') setDraftKey(node.key)
            }}
          />
        </Field>
      )}
      {!isNote && (
        <Field label="Description" htmlFor="insp-desc">
          <TextArea
            id="insp-desc"
            rows={2}
            className="min-h-10"
            placeholder="What this step is for (optional)"
            value={node.description ?? ''}
            onChange={(e) => setNode({ description: e.target.value || undefined })}
          />
        </Field>
      )}
      {!isNote && node.kind !== 'trigger' && (
        <>
          <Checkbox
            label="Skip this step"
            description="Skipped steps don’t run. Steps after them still do."
            checked={!!node.disabled}
            onChange={(v) => setNode({ disabled: v || undefined })}
          />
          <Checkbox
            label="Keep going if this step fails"
            description="Steps after it still run, with this step’s result left empty. Good for nice-to-have steps."
            checked={!!node.continueOnError}
            disabled={!!node.disabled}
            onChange={(v) => setNode({ continueOnError: v || undefined })}
          />
        </>
      )}
    </Section>
  )
}
