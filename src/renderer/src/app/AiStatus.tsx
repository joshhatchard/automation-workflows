import { useEffect, useState } from 'react'
import type { AiSettings, ProviderStatus } from '@shared/types'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/store/ui-store'

/** Small chip: which AI runs agents by default, and whether it's reachable. Click → Settings. */
export function AiStatus() {
  const [status, setStatus] = useState<ProviderStatus | null>(null)
  const setView = useUiStore((s) => s.setView)
  useEffect(() => {
    let alive = true
    const load = async (): Promise<void> => {
      const [settings, all]: [AiSettings, ProviderStatus[]] = await Promise.all([
        api.ai.getSettings(),
        api.ai.providers()
      ])
      if (alive) setStatus(all.find((p) => p.id === settings.defaultProvider) ?? null)
    }
    void load()
    const t = setInterval(load, 30_000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [])
  if (!status) return null
  return (
    <button
      onClick={() => setView('settings')}
      title={status.available ? (status.detail ?? 'Connected') : (status.reason ?? 'Not connected')}
      className="no-drag flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-[11px] text-fg-2 hover:text-fg"
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', status.available ? 'bg-ok' : 'bg-warn')} />
      {status.label}
      {!status.available && ' · not connected'}
    </button>
  )
}
