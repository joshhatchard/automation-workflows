import { Braces, Maximize2, X } from 'lucide-react'
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent
} from 'react'
import type { NodeId } from '@shared/types'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useWorkflowStore } from '@/store/workflow-store'
import { insertRef, lintTemplate, templateVariables, type TemplateVar } from './lib/variables'
import { Notice, TextArea, TextInput } from './ui'

/**
 * A text box that understands {{variables}}: an "Insert variable" picker built
 * from the steps that run before this one, warnings for references that won't
 * resolve, and an Expand button for long prompts.
 */
export function TemplateEditor({
  nodeId,
  value,
  onChange,
  label,
  placeholder,
  singleLine,
  rows = 4,
  id,
  invalid
}: {
  nodeId: NodeId
  value: string
  onChange(value: string): void
  label: string
  placeholder?: string
  singleLine?: boolean
  rows?: number
  id?: string
  invalid?: boolean
}) {
  const workflow = useWorkflowStore((s) => s.workflow)
  const vars = useMemo(
    () => (workflow ? templateVariables(workflow, nodeId) : []),
    [workflow, nodeId]
  )
  const issues = useMemo(
    () => (workflow ? lintTemplate(value, workflow, nodeId) : []),
    [workflow, value, nodeId]
  )
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const [expanded, setExpanded] = useState(false)
  const autoId = useId()
  const inputId = id ?? autoId

  const insert = (v: TemplateVar, el: HTMLInputElement | HTMLTextAreaElement | null) => {
    const start = el?.selectionStart ?? value.length
    const end = el?.selectionEnd ?? start
    const next = insertRef(value, v.ref, start, end)
    onChange(next.text)
    requestAnimationFrame(() => {
      if (!el) return
      el.focus()
      el.setSelectionRange(next.caret, next.caret)
    })
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-1">
        <label htmlFor={inputId} className="text-[11px] text-fg-2">
          {label}
        </label>
        <div className="flex items-center gap-0.5">
          <VariablePicker vars={vars} onPick={(v) => insert(v, ref.current)} />
          {!singleLine && (
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Expand ${label}`}
              title="Open a bigger editor"
              onClick={() => setExpanded(true)}
            >
              <Maximize2 className="size-3" />
            </Button>
          )}
        </div>
      </div>
      {singleLine ? (
        <TextInput
          id={inputId}
          ref={ref}
          value={value}
          placeholder={placeholder}
          invalid={invalid}
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <TextArea
          id={inputId}
          ref={ref}
          rows={rows}
          value={value}
          placeholder={placeholder}
          invalid={invalid}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {issues.length > 0 && (
        <div className="space-y-1">
          {issues.map((i) => (
            <Notice key={i.ref} tone="warning">
              <code className="font-mono">{`{{${i.ref}}}`}</code> {i.message}
            </Notice>
          ))}
        </div>
      )}
      {expanded && (
        <ExpandedEditor
          label={label}
          value={value}
          vars={vars}
          onChange={onChange}
          onClose={() => setExpanded(false)}
        />
      )}
    </div>
  )
}

function VariablePicker({ vars, onPick }: { vars: TemplateVar[]; onPick(v: TemplateVar): void }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  const q = query.trim().toLowerCase()
  const shown = q
    ? vars.filter((v) => `${v.group} ${v.label} ${v.ref}`.toLowerCase().includes(q))
    : vars
  const groups = [...new Set(shown.map((v) => v.group))]
  // keyboard order follows the grouped display order
  const ordered = groups.flatMap((g) => shown.filter((v) => v.group === g))
  const current = Math.min(active, Math.max(ordered.length - 1, 0))
  const pick = (v: TemplateVar) => {
    onPick(v)
    setOpen(false)
    setQuery('')
    setActive(0)
  }
  const onSearchKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = e.key === 'ArrowDown' ? current + 1 : current - 1
      setActive(Math.max(0, Math.min(next, ordered.length - 1)))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const v = ordered[current]
      if (v) pick(v)
    }
  }

  return (
    <div className="relative" ref={box}>
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        title="Insert a variable from an earlier step"
        onMouseDown={(e) => e.preventDefault() /* keep the caret in the text box */}
        onClick={() => setOpen((o) => !o)}
      >
        <Braces className="size-3" /> Variable
      </Button>
      {open && (
        <div
          role="listbox"
          aria-label="Variables"
          className="absolute right-0 z-30 mt-1 max-h-72 w-64 overflow-y-auto rounded-md border border-border bg-panel p-1 shadow-xl"
        >
          <TextInput
            autoFocus
            placeholder="Search variables"
            aria-label="Search variables"
            aria-activedescendant={ordered[current] ? optionId(ordered[current].ref) : undefined}
            value={query}
            onKeyDown={onSearchKey}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
            }}
            className="mb-1"
          />
          {groups.length === 0 && <p className="px-2 py-2 text-[11px] text-fg-3">Nothing found.</p>}
          {groups.map((g) => (
            <div key={g} className="py-0.5">
              <div className="px-2 pt-1 text-[10px] font-semibold uppercase tracking-wide text-fg-3">
                {g}
              </div>
              {shown
                .filter((v) => v.group === g)
                .map((v) => {
                  const isActive = ordered[current]?.ref === v.ref
                  return (
                    <button
                      key={v.ref}
                      id={optionId(v.ref)}
                      role="option"
                      tabIndex={-1}
                      aria-selected={isActive}
                      className={cn(
                        'block w-full rounded px-2 py-1 text-left hover:bg-panel-2',
                        isActive && 'bg-panel-2'
                      )}
                      ref={(el) => {
                        if (isActive) el?.scrollIntoView?.({ block: 'nearest' })
                      }}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActive(ordered.indexOf(v))}
                      onClick={() => pick(v)}
                    >
                      <span className="block text-xs text-fg">{v.label}</span>
                      <span className="block truncate font-mono text-[10px] text-fg-3">{`{{${v.ref}}}`}</span>
                    </button>
                  )
                })}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function ExpandedEditor({
  label,
  value,
  vars,
  onChange,
  onClose
}: {
  label: string
  value: string
  vars: TemplateVar[]
  onChange(v: string): void
  onClose(): void
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [onClose])

  return (
    <div
      role="dialog"
      aria-label={label}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-8"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="flex h-full max-h-[720px] w-full max-w-3xl flex-col rounded-lg border border-border bg-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <span className="text-xs font-semibold">{label}</span>
          <div className="flex items-center gap-1">
            <VariablePicker
              vars={vars}
              onPick={(v) => {
                const el = ref.current
                const start = el?.selectionStart ?? value.length
                const next = insertRef(value, v.ref, start, el?.selectionEnd ?? start)
                onChange(next.text)
                requestAnimationFrame(() => {
                  el?.focus()
                  el?.setSelectionRange(next.caret, next.caret)
                })
              }}
            />
            <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
              <X className="size-3.5" />
            </Button>
          </div>
        </div>
        <textarea
          ref={ref}
          autoFocus
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="flex-1 resize-none bg-transparent p-4 font-mono text-[13px] leading-relaxed text-fg outline-none select-text"
        />
      </div>
    </div>
  )
}

const optionId = (ref: string) => `insp-var-${ref.replace(/[^a-z0-9_-]/gi, '-')}`
