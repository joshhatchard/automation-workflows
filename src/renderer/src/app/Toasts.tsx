import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useToastStore } from '@/store/toast-store'

export function Toasts() {
  const { toasts, dismiss } = useToastStore()
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={cn(
            'pointer-events-auto flex items-start gap-2 rounded-lg border border-border bg-panel px-3 py-2 shadow-lg',
            t.tone === 'error' && 'border-err/60',
            t.tone === 'success' && 'border-ok/60'
          )}
        >
          <span className="flex-1 leading-snug">{t.message}</span>
          <button
            className="text-fg-3 hover:text-fg"
            onClick={() => dismiss(t.id)}
            aria-label="Dismiss"
          >
            <X size={12} />
          </button>
        </div>
      ))}
    </div>
  )
}
