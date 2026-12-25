import type { ComponentProps, ReactNode } from 'react'
import { CircleAlert, TriangleAlert, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Small building blocks shared by every inspector tab. */

export function Section({
  title,
  action,
  children,
  className
}: {
  title?: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn('space-y-2 border-b border-border px-3 py-3', className)}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-2">
          {title && <h3 className="text-[11px] font-semibold text-fg">{title}</h3>}
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function Field({
  label,
  hint,
  error,
  htmlFor,
  action,
  children
}: {
  label: string
  hint?: ReactNode
  error?: string | null
  htmlFor?: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={htmlFor} className="text-[11px] text-fg-2">
          {label}
        </label>
        {action}
      </div>
      {children}
      {error ? (
        <p role="alert" className="text-[11px] text-err">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[11px] text-fg-3">{hint}</p>
      ) : null}
    </div>
  )
}

const control =
  'w-full rounded-md border border-transparent bg-panel-2 px-2 text-xs text-fg placeholder:text-fg-3 outline-none focus:border-accent'

export function TextInput({
  className,
  invalid,
  ...props
}: ComponentProps<'input'> & { invalid?: boolean }) {
  return (
    <input
      className={cn(control, 'h-7', invalid && 'border-err focus:border-err', className)}
      {...props}
    />
  )
}

export function TextArea({
  className,
  invalid,
  ...props
}: ComponentProps<'textarea'> & { invalid?: boolean }) {
  return (
    <textarea
      className={cn(
        control,
        'min-h-16 resize-y py-1.5 leading-relaxed',
        invalid && 'border-err focus:border-err',
        className
      )}
      {...props}
    />
  )
}

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cn(control, 'h-7 pr-6', className)} {...props} />
}

export function Checkbox({
  label,
  checked,
  onChange,
  disabled,
  description,
  className
}: {
  label: ReactNode
  checked: boolean
  onChange(checked: boolean): void
  disabled?: boolean
  description?: ReactNode
  className?: string
}) {
  return (
    <label
      className={cn(
        'flex cursor-pointer items-start gap-2 text-xs text-fg',
        disabled && 'cursor-not-allowed opacity-50',
        className
      )}
    >
      <input
        type="checkbox"
        className="mt-0.5 accent-[var(--accent)]"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="min-w-0">
        <span className="block">{label}</span>
        {description && <span className="block text-[11px] text-fg-3">{description}</span>}
      </span>
    </label>
  )
}

export function Chip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium leading-none',
        className ?? 'bg-panel-2 text-fg-2'
      )}
    >
      {children}
    </span>
  )
}

export function Notice({
  tone,
  children
}: {
  tone: 'error' | 'warning' | 'info'
  children: ReactNode
}) {
  const Icon = tone === 'error' ? CircleAlert : TriangleAlert
  return (
    <div
      className={cn(
        'flex items-start gap-1.5 rounded-md px-2 py-1.5 text-[11px]',
        tone === 'error' && 'bg-err/15 text-err',
        tone === 'warning' && 'bg-warn/15 text-warn',
        tone === 'info' && 'bg-panel-2 text-fg-2'
      )}
    >
      {tone !== 'info' && <Icon className="mt-px size-3 shrink-0" />}
      <div className="min-w-0">{children}</div>
    </div>
  )
}

/** Friendly placeholder for a panel or tab with nothing to show yet. */
export function Empty({
  children,
  title,
  icon: Icon,
  action
}: {
  children?: ReactNode
  title?: string
  icon?: LucideIcon
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-1.5 px-4 py-8 text-center">
      {Icon && <Icon className="mb-1 size-5 text-fg-3" aria-hidden />}
      {title && <p className="text-xs font-medium text-fg-2">{title}</p>}
      {children && <p className="max-w-60 text-xs text-fg-3">{children}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  )
}

/** Selectable monospace block for prompts and results. */
export function Pre({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <pre
      className={cn(
        'max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md bg-panel-2 p-2 font-mono text-[11px] leading-relaxed text-fg-2 select-text',
        className
      )}
    >
      {children}
    </pre>
  )
}
