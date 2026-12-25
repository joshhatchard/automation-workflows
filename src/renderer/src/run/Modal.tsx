import { X } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'

/**
 * A centred dialog rendered into <body>, so it is never inside the window's
 * drag region. Escape and the backdrop close it.
 */
export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  className
}: {
  title: ReactNode
  subtitle?: ReactNode
  onClose(): void
  children: ReactNode
  footer?: ReactNode
  className?: string
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <div
      className="no-drag fixed inset-0 z-50 grid place-items-center bg-black/50 p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        className={cn(
          'flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-xl border border-border bg-panel shadow-2xl',
          className
        )}
      >
        <header className="flex items-start gap-3 border-b border-border px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-[13px] font-semibold">{title}</h2>
            {subtitle && <div className="mt-0.5 text-[11px] text-fg-3">{subtitle}</div>}
          </div>
          <button
            type="button"
            aria-label="Close"
            className="rounded p-1 text-fg-3 hover:bg-panel-2 hover:text-fg"
            onClick={onClose}
          >
            <X size={14} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        {footer && (
          <footer className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body
  )
}
