import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import { API_CHANNELS, RUN_EVENT_CHANNEL, type AppApi, type RunEvent } from '@shared/types'

/** Build window.api from the channel list so it always matches AppApi. */
const api: Record<string, Record<string, unknown>> = {}
for (const [group, methods] of Object.entries(API_CHANNELS)) {
  api[group] = {}
  for (const method of methods) {
    api[group]![method] = (...args: unknown[]) => ipcRenderer.invoke(`${group}:${method}`, ...args)
  }
}
api['runs']!['onEvent'] = (listener: (e: RunEvent) => void) => {
  const fn = (_e: IpcRendererEvent, ev: RunEvent): void => listener(ev)
  ipcRenderer.on(RUN_EVENT_CHANNEL, fn)
  return () => ipcRenderer.removeListener(RUN_EVENT_CHANNEL, fn)
}

contextBridge.exposeInMainWorld('api', api as unknown as AppApi)
contextBridge.exposeInMainWorld('platform', process.platform)
// Electron hides paths on File objects; human steps need them for file fields.
contextBridge.exposeInMainWorld('files', {
  pathFor: (file: File): string => webUtils.getPathForFile(file)
})
