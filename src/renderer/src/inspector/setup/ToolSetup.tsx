import { useRef, useState } from 'react'
import type { ToolNode, ToolNodeConfig } from '@shared/types'
import { useCatalogStore } from '../catalog-store'
import {
  carryParams,
  formatParam,
  paramFields,
  parseParam,
  type ParamField
} from '../lib/schema-form'
import { TemplateEditor } from '../TemplateEditor'
import { useNodeEdit } from '../use-node-edit'
import { Checkbox, Chip, Field, Notice, Section, Select, TextArea, TextInput } from '../ui'

export function ToolSetup({ node }: { node: ToolNode }) {
  const { setConfig } = useNodeEdit(node.id)
  const set = (p: Partial<ToolNodeConfig>) => setConfig(p)
  const c = node.config
  const tools = useCatalogStore((s) => s.tools)
  const tool = tools.find((t) => t.id === c.toolId)
  const fields = paramFields(tool?.inputSchema)
  const known = new Set(fields.map((f) => f.name))
  const extra = Object.keys(c.params).filter((k) => !known.has(k))
  const categories = [...new Set(tools.map((t) => t.category))]

  const setParam = (name: string, value: unknown) => {
    const params = { ...c.params }
    if (value === undefined) delete params[name]
    else params[name] = value
    set({ params })
  }

  return (
    <>
      <Section title="Tool">
        <Field label="Which tool" htmlFor="insp-tool">
          <Select
            id="insp-tool"
            value={c.toolId}
            onChange={(e) => {
              const next = tools.find((t) => t.id === e.target.value)
              set({ toolId: e.target.value, params: carryParams(c.params, next?.inputSchema) })
            }}
          >
            <option value="">Pick a tool…</option>
            {categories.map((cat) => (
              <optgroup key={cat} label={cat}>
                {tools
                  .filter((t) => t.category === cat)
                  .map((t) => (
                    <option key={t.id} value={t.id} disabled={!t.available && t.id !== c.toolId}>
                      {t.name}
                      {t.available ? '' : ' (not available)'}
                    </option>
                  ))}
              </optgroup>
            ))}
            {c.toolId && !tool && <option value={c.toolId}>{c.toolId} (missing)</option>}
          </Select>
        </Field>
        {tool && (
          <p className="text-[11px] text-fg-3">
            {tool.description} {tool.stub && <Chip>Preview</Chip>}
          </p>
        )}
        {tool && !tool.available && (
          <Notice tone="warning">{tool.reason ?? 'This tool isn’t available right now.'}</Notice>
        )}
        {c.toolId && !tool && tools.length > 0 && (
          <Notice tone="error">The tool “{c.toolId}” isn’t installed. Pick another one.</Notice>
        )}
      </Section>

      {tool && (
        <Section title="Settings">
          {fields.length === 0 && (
            <p className="text-[11px] text-fg-3">This tool needs no settings.</p>
          )}
          {fields.map((f) => (
            <ParamInput
              key={f.name}
              nodeId={node.id}
              field={f}
              value={c.params[f.name]}
              onChange={(v) => setParam(f.name, v)}
            />
          ))}
          {extra.map((k) => (
            <Notice key={k} tone="info">
              <span className="font-mono">{k}</span> isn’t used by this tool.{' '}
              <button className="underline" onClick={() => setParam(k, undefined)}>
                Remove
              </button>
            </Notice>
          ))}
          {tool.outputDescription && (
            <p className="text-[11px] text-fg-3">Gives back: {tool.outputDescription}</p>
          )}
        </Section>
      )}

      <Section title="Result">
        <Field
          label="Save as a file"
          htmlFor="insp-tool-saveas"
          hint="Optional. It shows up in the Library."
        >
          <TextInput
            id="insp-tool-saveas"
            placeholder="Don’t save"
            value={c.saveAs ?? ''}
            onChange={(e) => set({ saveAs: e.target.value || undefined })}
          />
        </Field>
      </Section>
    </>
  )
}

function ParamInput({
  nodeId,
  field,
  value,
  onChange
}: {
  nodeId: string
  field: ParamField
  value: unknown
  onChange(v: unknown): void
}) {
  const label = `${field.name}${field.required ? ' *' : ''}`
  if (field.kind === 'boolean' && typeof value !== 'string') {
    return (
      <Checkbox
        label={field.name}
        description={field.description}
        checked={value === true}
        onChange={(v) => onChange(v)}
      />
    )
  }
  if (field.enumValues) {
    return (
      <Field label={label} hint={field.description}>
        <Select
          aria-label={field.name}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value || undefined)}
        >
          <option value="">Default</option>
          {field.enumValues.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </Select>
      </Field>
    )
  }
  if (field.kind === 'json') {
    return <JsonParamInput field={field} label={label} value={value} onChange={onChange} />
  }
  return (
    <div className="space-y-1">
      <TemplateEditor
        nodeId={nodeId}
        singleLine
        label={label}
        value={formatParam(field, value)}
        onChange={(v) => onChange(parseParam(field, v))}
      />
      {field.description && <p className="text-[11px] text-fg-3">{field.description}</p>}
    </div>
  )
}

/** JSON params keep what you type until it parses, so the text never jumps. */
function JsonParamInput({
  field,
  label,
  value,
  onChange
}: {
  field: ParamField
  label: string
  value: unknown
  onChange(v: unknown): void
}) {
  const [draft, setDraft] = useState(formatParam(field, value))
  const [prev, setPrev] = useState(value)
  const emitted = useRef(value)
  if (prev !== value) {
    setPrev(value)
    if (value !== emitted.current) setDraft(formatParam(field, value))
  }
  return (
    <Field
      label={label}
      hint={field.description ?? 'JSON, or a {{variable}} from an earlier step.'}
    >
      <TextArea
        aria-label={field.name}
        rows={3}
        className="font-mono text-[11px]"
        spellCheck={false}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value)
          const next = parseParam(field, e.target.value)
          emitted.current = next
          onChange(next)
        }}
      />
    </Field>
  )
}
