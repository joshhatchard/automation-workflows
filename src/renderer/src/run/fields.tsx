import { Check, CircleCheck, CircleX, FileText, Upload, X } from 'lucide-react'
import { useId, useRef, useState, type ReactNode } from 'react'
import type { HumanField, ReviewOption } from '@shared/types'
import { cn } from '@/lib/utils'
import { toggleOption, type FieldValue, type FieldValues } from './human-values'

/**
 * The full path of a picked or dropped file. Electron hides it from File
 * objects, so preload may expose `window.files.pathFor` (webUtils.getPathForFile);
 * without it we fall back to the file name.
 */
export function filePath(file: File): string {
  const bridge = (window as unknown as { files?: { pathFor?(f: File): string } }).files
  try {
    const p = bridge?.pathFor?.(file)
    if (p) return p
  } catch {
    // fall through
  }
  return (file as File & { path?: string }).path || file.name
}

function hostOf(s: string): string | null {
  try {
    const u = new URL(s.trim())
    return u.protocol.startsWith('http') ? u.hostname.replace(/^www\./, '') : null
  } catch {
    return null
  }
}

const inputClass =
  'w-full rounded-md border border-border bg-panel-2 px-2.5 py-1.5 text-xs text-fg outline-none placeholder:text-fg-3 focus:border-accent'

function OptionCard({
  label,
  selected,
  multi,
  onClick
}: {
  label: string
  selected: boolean
  multi: boolean
  onClick(): void
}) {
  const host = hostOf(label)
  return (
    <button
      type="button"
      role={multi ? 'checkbox' : 'radio'}
      aria-checked={selected}
      onClick={onClick}
      className={cn(
        'flex w-full items-start gap-2 rounded-lg border p-2.5 text-left transition-colors',
        selected ? 'border-accent bg-accent/10' : 'border-border bg-panel-2/60 hover:border-fg-3'
      )}
    >
      <span
        className={cn(
          'mt-px grid h-4 w-4 shrink-0 place-items-center border',
          multi ? 'rounded' : 'rounded-full',
          selected ? 'border-accent bg-accent text-white' : 'border-fg-3'
        )}
      >
        {selected && <Check size={11} strokeWidth={3} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-3 break-words text-xs text-fg">{label}</span>
        {host && <span className="mt-0.5 block text-[10px] text-fg-3">{host}</span>}
      </span>
    </button>
  )
}

function FilePicker({ value, onChange }: { value: string[]; onChange(v: string[]): void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const add = (files: FileList | null): void => {
    if (!files?.length) return
    const next = [...value]
    for (const f of Array.from(files)) {
      const p = filePath(f)
      if (!next.includes(p)) next.push(p)
    }
    onChange(next)
  }
  return (
    <div className="space-y-1.5">
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          add(e.dataTransfer.files)
        }}
        className={cn(
          'flex items-center justify-center gap-2 rounded-lg border border-dashed px-3 py-4 text-[11px] text-fg-3',
          over ? 'border-accent bg-accent/10 text-fg' : 'border-border'
        )}
      >
        <Upload size={13} />
        <span>Drop files here or</span>
        <button
          type="button"
          className="font-medium text-accent hover:underline"
          onClick={() => ref.current?.click()}
        >
          choose files
        </button>
        <input
          ref={ref}
          type="file"
          multiple
          hidden
          data-testid="file-input"
          onChange={(e) => {
            add(e.target.files)
            e.target.value = ''
          }}
        />
      </div>
      {value.map((p) => (
        <div
          key={p}
          className="flex items-center gap-2 rounded-md bg-panel-2 px-2 py-1 text-[11px]"
        >
          <FileText size={12} className="shrink-0 text-fg-3" />
          <span className="min-w-0 flex-1 truncate" title={p}>
            {p}
          </span>
          <button
            type="button"
            aria-label={`Remove ${p}`}
            className="text-fg-3 hover:text-fg"
            onClick={() => onChange(value.filter((x) => x !== p))}
          >
            <X size={12} />
          </button>
        </div>
      ))}
    </div>
  )
}

function ReviewList({
  options,
  value,
  onChange
}: {
  options: ReviewOption[]
  value: FieldValue
  onChange(v: FieldValue): void
}) {
  const choices = Array.isArray(value) ? value : []
  const update = (id: string, patch: Record<string, unknown>): void => {
    onChange(
      options.map((option) => {
        const old = choices.find(
          (choice) =>
            typeof choice === 'object' &&
            choice !== null &&
            'id' in choice &&
            choice.id === option.id
        )
        return {
          id: option.id,
          script: option.script,
          note: '',
          ...(old && typeof old === 'object' ? old : {}),
          ...(option.id === id ? patch : {})
        }
      }) as FieldValue
    )
  }
  const approved = choices.filter(
    (choice) =>
      typeof choice === 'object' &&
      choice !== null &&
      'status' in choice &&
      choice.status === 'approved'
  ).length
  const rejected = choices.filter(
    (choice) =>
      typeof choice === 'object' &&
      choice !== null &&
      'status' in choice &&
      choice.status === 'rejected'
  ).length
  return (
    <div className="mx-auto max-w-[720px] space-y-3">
      <p className="sticky top-0 z-10 -mx-1 border-b border-border bg-panel px-1 py-2 text-[11px] text-fg-3">
        {approved} approved, {rejected} rejected, {options.length - approved - rejected} left
      </p>
      {options.map((option) => {
        const choice = choices.find(
          (item) =>
            typeof item === 'object' && item !== null && 'id' in item && item.id === option.id
        ) as { status?: string; script?: string; note?: string } | undefined
        return (
          <section
            key={option.id}
            className="space-y-2 rounded-lg border border-border bg-panel-2/60 p-3"
          >
            <h3 className="text-sm font-semibold text-fg">{option.title}</h3>
            <p className="text-xs leading-relaxed text-fg-2">{option.premise}</p>
            {option.judge && <p className="text-xs text-fg-3">{option.judge}</p>}
            <textarea
              aria-label={`${option.title} script`}
              rows={Math.max(9, (choice?.script ?? option.script).split('\n').length + 2)}
              className={cn(
                inputClass,
                'field-sizing-content resize-none font-sans text-sm leading-relaxed'
              )}
              value={choice?.script ?? option.script}
              onChange={(e) => update(option.id, { script: e.target.value })}
            />
            <div className="flex gap-2">
              <button
                type="button"
                aria-pressed={choice?.status === 'approved'}
                onClick={() => update(option.id, { status: 'approved' })}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold',
                  choice?.status === 'approved'
                    ? 'border-accent bg-accent/20 text-fg ring-1 ring-accent'
                    : 'border-border text-fg-2'
                )}
              >
                <CircleCheck size={14} aria-hidden="true" />
                Approve
              </button>
              <button
                type="button"
                aria-pressed={choice?.status === 'rejected'}
                onClick={() => update(option.id, { status: 'rejected' })}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold',
                  choice?.status === 'rejected'
                    ? 'border-err bg-err/20 text-fg ring-1 ring-err'
                    : 'border-border text-fg-2'
                )}
              >
                <CircleX size={14} aria-hidden="true" />
                Reject
              </button>
            </div>
            <input
              aria-label={`${option.title} note`}
              className={inputClass}
              placeholder="Why? Optional"
              value={choice?.note ?? ''}
              onChange={(e) => update(option.id, { note: e.target.value })}
            />
          </section>
        )
      })}
    </div>
  )
}

export function FieldInput({
  field,
  value,
  onChange,
  id
}: {
  field: HumanField
  value: FieldValue
  onChange(v: FieldValue): void
  id?: string
}) {
  const str = typeof value === 'string' ? value : ''
  const list = (Array.isArray(value) ? value : []).filter(
    (item): item is string => typeof item === 'string'
  )
  const options = field.options ?? []
  switch (field.type) {
    case 'review':
      return <ReviewList options={field.reviewOptions ?? []} value={value} onChange={onChange} />
    case 'longtext':
      return (
        <textarea
          id={id}
          className={cn(inputClass, 'min-h-28 resize-y leading-relaxed')}
          placeholder={field.placeholder ?? 'Type or paste here'}
          value={str}
          onChange={(e) => onChange(e.target.value)}
        />
      )
    case 'choice':
    case 'multichoice': {
      const multi = field.type === 'multichoice'
      if (!options.length)
        return (
          <div className="space-y-1">
            <input
              id={id}
              className={inputClass}
              placeholder={field.placeholder ?? 'Type your answer'}
              value={multi ? list.join(', ') : str}
              onChange={(e) =>
                onChange(
                  multi
                    ? e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean)
                    : e.target.value
                )
              }
            />
            <p className="text-[10px] text-fg-3">No options came through, so type your answer.</p>
          </div>
        )
      return (
        <div
          role={multi ? 'group' : 'radiogroup'}
          aria-label={field.label}
          className={cn('grid gap-1.5', options.length > 4 && 'sm:grid-cols-2')}
        >
          {options.map((o) => (
            <OptionCard
              key={o}
              label={o}
              multi={multi}
              selected={multi ? list.includes(o) : str === o}
              onClick={() => onChange(multi ? toggleOption(list, o, options) : str === o ? '' : o)}
            />
          ))}
        </div>
      )
    }
    case 'file':
      return <FilePicker value={list} onChange={onChange} />
    case 'confirm':
      return (
        <OptionCard
          label={field.placeholder || 'Yes, carry on'}
          multi
          selected={value === true}
          onClick={() => onChange(value !== true)}
        />
      )
    default:
      return (
        <input
          id={id}
          className={inputClass}
          type={field.type === 'number' ? 'text' : field.type === 'url' ? 'url' : 'text'}
          inputMode={field.type === 'number' ? 'decimal' : undefined}
          placeholder={field.placeholder ?? (field.type === 'url' ? 'https://' : undefined)}
          value={str}
          onChange={(e) => onChange(e.target.value)}
        />
      )
  }
}

function FieldRow({
  field,
  error,
  children
}: {
  field: HumanField
  error?: string
  children: (id: string) => ReactNode
}) {
  const id = useId()
  const pickCount = field.type === 'multichoice' && field.options?.length ? ` (pick any)` : ''
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[11px] font-medium text-fg-2">
        {field.label}
        {pickCount && <span className="font-normal text-fg-3">{pickCount}</span>}
        {field.required && <span className="ml-0.5 text-warn">*</span>}
      </label>
      {children(id)}
      {field.help && !error && <p className="text-[10px] text-fg-3">{field.help}</p>}
      {error && (
        <p role="alert" className="text-[10px] text-err">
          {error}
        </p>
      )}
    </div>
  )
}

/** Every field of a human step or the start form, with its problem under it. */
export function FieldList({
  fields,
  values,
  errors,
  onChange
}: {
  fields: HumanField[]
  values: FieldValues
  errors: Record<string, string>
  onChange(key: string, v: FieldValue): void
}) {
  return (
    <div className="space-y-4">
      {fields.map((f) => (
        <FieldRow key={f.key} field={f} error={errors[f.key]}>
          {(id) => (
            <FieldInput
              id={id}
              field={f}
              value={values[f.key] ?? ''}
              onChange={(v) => onChange(f.key, v)}
            />
          )}
        </FieldRow>
      ))}
    </div>
  )
}
