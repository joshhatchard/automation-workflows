import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import type { HumanField, HumanFieldType, NodeId } from '@shared/types'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  FIELD_TYPE_LABELS,
  addField,
  fieldKeyError,
  hasOptions,
  moveField,
  parseOptions,
  removeField,
  updateField
} from '../lib/fields'
import { TemplateEditor } from '../TemplateEditor'
import { Checkbox, Chip, Field, Select, TextArea, TextInput } from '../ui'

/**
 * The form a person fills in: used by "Your input" steps and the start step.
 * Each field: label, key, type, required, help, and options for pick fields.
 */
export function FieldListEditor({
  nodeId,
  fields,
  onChange,
  allowOptionsFrom = true,
  emptyText
}: {
  nodeId: NodeId
  fields: HumanField[]
  onChange(fields: HumanField[]): void
  allowOptionsFrom?: boolean
  emptyText: string
}) {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <div className="space-y-1.5">
      {fields.length === 0 && <p className="text-[11px] text-fg-3">{emptyText}</p>}
      {fields.map((f, i) => (
        <div key={i} className="rounded-md border border-border">
          <div className="flex items-center gap-0.5 py-1 pl-2 pr-1">
            <button
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
              aria-expanded={open === i}
              onClick={() => setOpen(open === i ? null : i)}
            >
              <span className="truncate text-xs text-fg">{f.label || f.key}</span>
              {f.required && <span className="text-err">*</span>}
              <Chip className="ml-auto bg-panel-2 text-fg-3">{FIELD_TYPE_LABELS[f.type]}</Chip>
            </button>
            <Button
              variant="ghost"
              size="sm"
              className="px-1"
              aria-label={`Move ${f.label} up`}
              disabled={i === 0}
              onClick={() => {
                onChange(moveField(fields, i, -1))
                if (open === i) setOpen(i - 1)
              }}
            >
              <ChevronUp className="size-3" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="px-1"
              aria-label={`Move ${f.label} down`}
              disabled={i === fields.length - 1}
              onClick={() => {
                onChange(moveField(fields, i, 1))
                if (open === i) setOpen(i + 1)
              }}
            >
              <ChevronDown className="size-3" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="px-1"
              aria-label={`Remove ${f.label}`}
              onClick={() => {
                onChange(removeField(fields, i))
                setOpen(null)
              }}
            >
              <Trash2 className="size-3" />
            </Button>
          </div>
          {open === i && (
            <FieldEditor
              nodeId={nodeId}
              field={f}
              keyError={(k) => fieldKeyError(fields, i, k)}
              allowOptionsFrom={allowOptionsFrom}
              onChange={(patch) => onChange(updateField(fields, i, patch))}
            />
          )}
        </div>
      ))}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          onChange(addField(fields))
          setOpen(fields.length)
        }}
      >
        <Plus className="size-3" /> Add field
      </Button>
    </div>
  )
}

function FieldEditor({
  nodeId,
  field,
  keyError,
  allowOptionsFrom,
  onChange
}: {
  nodeId: NodeId
  field: HumanField
  keyError(key: string): string | null
  allowOptionsFrom: boolean
  onChange(patch: Partial<HumanField>): void
}) {
  const [draftKey, setDraftKey] = useState(field.key)
  const [prevKey, setPrevKey] = useState(field.key)
  if (prevKey !== field.key) {
    setPrevKey(field.key)
    setDraftKey(field.key)
  }
  const err = draftKey !== field.key ? keyError(draftKey) : null
  const commit = () => {
    if (draftKey !== field.key && !err) onChange({ key: draftKey })
    else if (err) setDraftKey(field.key)
  }
  return (
    <div className="space-y-2 border-t border-border p-2">
      <Field label="Label">
        <TextInput
          aria-label="Field label"
          value={field.label}
          onChange={(e) => onChange({ label: e.target.value })}
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Key" error={err}>
          <TextInput
            aria-label="Field key"
            className="font-mono"
            spellCheck={false}
            invalid={!!err}
            value={draftKey}
            onChange={(e) => setDraftKey(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => e.key === 'Enter' && commit()}
          />
        </Field>
        <Field label="Type">
          <Select
            aria-label="Field type"
            value={field.type}
            onChange={(e) => onChange({ type: e.target.value as HumanFieldType })}
          >
            {Object.entries(FIELD_TYPE_LABELS).map(([t, l]) => (
              <option key={t} value={t}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Checkbox
        label="Required"
        checked={!!field.required}
        onChange={(v) => onChange({ required: v || undefined })}
      />
      {hasOptions(field.type) && (
        <>
          <OptionsEditor
            options={field.options ?? []}
            onChange={(options) => onChange({ options: options.length ? options : undefined })}
          />
          {allowOptionsFrom && (
            <TemplateEditor
              nodeId={nodeId}
              singleLine
              label="Or take options from an earlier step"
              placeholder="{{steps.find_reels.json.reels}}"
              value={field.optionsFrom ?? ''}
              onChange={(v) => onChange({ optionsFrom: v || undefined })}
            />
          )}
        </>
      )}
      <Field label="Help text">
        <TextInput
          aria-label="Help text"
          placeholder="Shown under the field (optional)"
          value={field.help ?? ''}
          onChange={(e) => onChange({ help: e.target.value || undefined })}
        />
      </Field>
      {field.type !== 'confirm' && field.type !== 'file' && !hasOptions(field.type) && (
        <Field label="Placeholder">
          <TextInput
            aria-label="Placeholder"
            placeholder="Example text inside the box (optional)"
            value={field.placeholder ?? ''}
            onChange={(e) => onChange({ placeholder: e.target.value || undefined })}
          />
        </Field>
      )}
    </div>
  )
}

function OptionsEditor({
  options,
  onChange
}: {
  options: string[]
  onChange(options: string[]): void
}) {
  const [draft, setDraft] = useState(options.join('\n'))
  const [prev, setPrev] = useState(options)
  const emitted = useRef(options)
  if (prev !== options) {
    setPrev(options)
    if (options !== emitted.current) setDraft(options.join('\n'))
  }
  return (
    <Field label="Options" hint="One per line.">
      <TextArea
        aria-label="Options"
        rows={3}
        className={cn('min-h-12')}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value)
          const next = parseOptions(e.target.value)
          emitted.current = next
          onChange(next)
        }}
      />
    </Field>
  )
}
