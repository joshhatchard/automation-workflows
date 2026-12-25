import type { OutputConfig, OutputNode } from '@shared/types'
import { TemplateEditor } from '../TemplateEditor'
import { useNodeEdit } from '../use-node-edit'
import { Field, Section, Select, TextInput } from '../ui'

const EXT: Record<OutputConfig['format'], string> = { markdown: '.md', text: '.txt', json: '.json' }

export function OutputSetup({ node }: { node: OutputNode }) {
  const { setConfig } = useNodeEdit(node.id)
  const set = (p: Partial<OutputConfig>) => setConfig(p)
  const c = node.config
  const extMismatch = c.fileName && !c.fileName.toLowerCase().endsWith(EXT[c.format])
  return (
    <Section title="File">
      <TemplateEditor
        nodeId={node.id}
        label="What goes in it"
        rows={6}
        placeholder="{{input}}"
        value={c.template ?? ''}
        onChange={(v) => set({ template: v || undefined })}
      />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Format" htmlFor="insp-out-format">
          <Select
            id="insp-out-format"
            value={c.format}
            onChange={(e) => set({ format: e.target.value as OutputConfig['format'] })}
          >
            <option value="markdown">Formatted text</option>
            <option value="text">Plain text</option>
            <option value="json">Data (JSON)</option>
          </Select>
        </Field>
        <Field label="File name" htmlFor="insp-out-file">
          <TextInput
            id="insp-out-file"
            placeholder={`output${EXT[c.format]}`}
            value={c.fileName}
            onChange={(e) => set({ fileName: e.target.value })}
          />
        </Field>
      </div>
      {extMismatch && (
        <p className="text-[11px] text-fg-3">
          Tip: {EXT[c.format]} files open best for this format.
        </p>
      )}
    </Section>
  )
}
