import { ipcMain, type WebContents } from 'electron'
import { API_CHANNELS, RUN_EVENT_CHANNEL, type RunEvent } from '@shared/types'
import type { ApiHandlers } from './api-handlers'

/** Register one ipcMain.handle per API method: `${group}:${method}`. */
export function registerIpc(handlers: ApiHandlers): void {
  for (const [group, methods] of Object.entries(API_CHANNELS)) {
    for (const method of methods) {
      const fn = (
        handlers as unknown as Record<string, Record<string, (...a: unknown[]) => unknown>>
      )[group]![method]!
      ipcMain.handle(`${group}:${method}`, async (_e, ...args: unknown[]) => fn(...args))
    }
  }
}

export function forwardRunEvents(
  subscribe: (l: (e: RunEvent) => void) => () => void,
  targets: () => WebContents[]
): () => void {
  return subscribe((e) => {
    for (const wc of targets()) if (!wc.isDestroyed()) wc.send(RUN_EVENT_CHANNEL, e)
  })
}
