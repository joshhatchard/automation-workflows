import type { NoteNode } from '@shared/types'
import { useNodeEdit } from '../use-node-edit'
import { Section, TextArea } from '../ui'

export function NoteSetup({ node }: { node: NoteNode }) {
  const { setConfig } = useNodeEdit(node.id)
  return (
    <Section title="Note">
      <TextArea
        aria-label="Note text"
        rows={8}
        placeholder="Write anything. Notes never run."
        value={node.config.text}
        onChange={(e) => setConfig({ text: e.target.value })}
      />
    </Section>
  )
}
