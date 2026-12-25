import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes
} from 'react'
import { cn } from '@/lib/utils'

/** Small building blocks shared by the Settings, Tools and Skills pages. */

export function Page({
  title,
  subtitle,
  actions,
  children
}: {
  title: string
  subtitle?: string
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="drag-region h-10 shrink-0" />
      <div className="mx-auto max-w-3xl px-6 pb-10">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold">{title}</h1>
            {subtitle && <p className="mt-0.5 text-fg-3">{subtitle}</p>}
          </div>
          {actions && <div className="no-drag flex shrink-0 gap-2">{actions}</div>}
        </div>
        {children}
      </div>
    </div>
  )
}

export function Section({
  title,
  actions,
  children
}: {
  title: string
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="mb-6">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-[11px] font-semibold uppercase tracking-wide text-fg-3">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  )
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn('rounded-lg border border-border bg-panel p-3', className)}>{children}</div>
  )
}

export type Tone = 'ok' | 'warn' | 'err' | 'muted' | 'accent'

export function Chip({
  tone = 'muted',
  children,
  title
}: {
  tone?: Tone
  children: ReactNode
  title?: string
}) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium',
        tone === 'ok' && 'bg-ok/15 text-ok',
        tone === 'warn' && 'bg-warn/15 text-warn',
        tone === 'err' && 'bg-err/15 text-err',
        tone === 'accent' && 'bg-accent/15 text-accent',
        tone === 'muted' && 'bg-panel-2 text-fg-3'
      )}
    >
      {children}
    </span>
  )
}

export function Field({
  label,
  hint,
  children
}: {
  label: string
  hint?: ReactNode
  children: ReactNode
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-medium text-fg-2">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-fg-3">{hint}</span>}
    </label>
  )
}

const inputClass =
  'w-full rounded-md border border-border bg-panel-2 px-2 py-1.5 text-xs text-fg outline-none placeholder:text-fg-3 focus:border-accent'

export function TextInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(inputClass, className)} {...props} />
}

export function TextArea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(inputClass, 'resize-y font-mono leading-relaxed', className)}
      {...props}
    />
  )
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(inputClass, className)} {...props} />
}

export function Segmented<T extends string>({
  value,
  options,
  onChange
}: {
  value: T
  options: { id: T; label: string }[]
  onChange(v: T): void
}) {
  return (
    <div className="inline-flex rounded-md bg-panel-2 p-0.5" role="tablist">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="tab"
          aria-selected={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            'rounded px-2.5 py-1 text-[11px]',
            value === o.id ? 'bg-panel text-fg shadow-sm' : 'text-fg-3 hover:text-fg'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Notice({
  tone = 'muted',
  children
}: {
  tone?: 'muted' | 'err' | 'ok'
  children: ReactNode
}) {
  return (
    <div
      role={tone === 'err' ? 'alert' : 'status'}
      className={cn(
        'mb-3 rounded-md px-3 py-2 text-[11px]',
        tone === 'err' && 'bg-err/10 text-err',
        tone === 'ok' && 'bg-ok/10 text-ok',
        tone === 'muted' && 'bg-panel-2 text-fg-2'
      )}
    >
      {children}
    </div>
  )
}

export function errorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  // Electron prefixes IPC errors with "Error invoking remote method '…': Error: ".
  return msg.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
}
