import type { HumanConfig, HumanNode } from '@shared/types'
import { TemplateEditor } from '../TemplateEditor'
import { useNodeEdit } from '../use-node-edit'
import { Checkbox, Section } from '../ui'
import { FieldListEditor } from './FieldListEditor'

export function HumanSetup({ node }: { node: HumanNode }) {
  const { setConfig } = useNodeEdit(node.id)
  const set = (p: Partial<HumanConfig>) => setConfig(p)
  const c = node.config
  return (
    <>
      <Section title="What to ask">
        <TemplateEditor
          nodeId={node.id}
          label="Instructions for you"
          rows={3}
          placeholder="e.g. Pick the reels worth learning from."
          value={c.instructions}
          onChange={(v) => set({ instructions: v })}
        />
        <Checkbox
          label="Show results from earlier steps beside the form"
          checked={c.showUpstream !== false}
          onChange={(v) => set({ showUpstream: v })}
        />
      </Section>
      <Section title="Form">
        <FieldListEditor
          nodeId={node.id}
          fields={c.fields}
          onChange={(fields) => set({ fields })}
          emptyText="No fields yet, so the run won’t ask for anything."
        />
      </Section>
    </>
  )
}
