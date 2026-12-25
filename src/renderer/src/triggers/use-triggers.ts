import { useCallback, useEffect, useState } from 'react'
import type { TriggerSettings, TriggerStatus } from '@shared/types'
import { api } from '@/lib/api'

/**
 * Live view of schedules and webhooks, refreshed every few seconds while the
 * component is on screen (saves reach main half a second later, so this catches up).
 */
export function useTriggers(pollMs = 4000): {
  status: TriggerStatus | null
  settings: TriggerSettings | null
  setSettings(patch: Partial<TriggerSettings>): Promise<void>
  refresh(): Promise<void>
} {
  const [status, setStatus] = useState<TriggerStatus | null>(null)
  const [settings, setLocal] = useState<TriggerSettings | null>(null)

  const refresh = useCallback(async () => {
    try {
      const [s, cfg] = await Promise.all([api.triggers.status(), api.triggers.getSettings()])
      setStatus(s)
      setLocal(cfg)
    } catch {
      // main not ready or an older build without triggers: leave as is
    }
  }, [])

  useEffect(() => {
    void refresh()
    const t = setInterval(() => void refresh(), pollMs)
    return () => clearInterval(t)
  }, [refresh, pollMs])

  const setSettings = useCallback(
    async (patch: Partial<TriggerSettings>) => {
      setLocal(await api.triggers.setSettings(patch))
      await refresh()
    },
    [refresh]
  )

  return { status, settings, setSettings, refresh }
}

/** "Fri 26 Dec, 9:00 AM" or "Today, 9:00 AM". */
export function formatWhen(d: Date, now = new Date()): string {
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (d.toDateString() === now.toDateString()) return `Today, ${time}`
  const tomorrow = new Date(now)
  tomorrow.setDate(now.getDate() + 1)
  if (d.toDateString() === tomorrow.toDateString()) return `Tomorrow, ${time}`
  const day = d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
  return `${day}, ${time}`
}
