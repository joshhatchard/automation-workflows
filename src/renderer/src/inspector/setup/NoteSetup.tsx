import type { NoteNode } from '@shared/types'
import { useNodeEdit } from '../use-node-edit'
import { Section, TextArea } from '../ui'

export function NoteSetup({ node }: { node: NoteNode }) {
  const { setConfig } = useNodeEdit(node.id)
  const section = node.config.style === 'section'
  return (
    <Section title={section ? 'Section' : 'Note'}>
      <TextArea
        aria-label={section ? 'Section label' : 'Note text'}
        rows={section ? 2 : 8}
        className={section ? 'min-h-10' : undefined}
        placeholder={
          section ? 'Name this group of steps, e.g. Research' : 'Write anything. Notes never run.'
        }
        value={node.config.text}
        onChange={(e) => setConfig({ text: e.target.value })}
      />
      {section && (
        <p className="text-[11px] text-fg-3">
          The label shows on the canvas. Moving the section moves the steps inside it.
        </p>
      )}
    </Section>
  )
}
