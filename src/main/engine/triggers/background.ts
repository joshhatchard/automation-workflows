/**
 * Menu-bar / tray mode, so schedules and webhooks keep working after the last
 * window closes. Electron-only: imported by src/main/index.ts, never by tests.
 */
import { app, Menu, nativeImage, Notification, Tray } from 'electron'
import type { TriggerService } from './service'

// 32x32 black glyph (three linked steps) with transparency; used as a template image on macOS.
const ICON_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAo0lEQVR42mNgGAXDGDgCcQUUO9LTYh4g3gTE/9HwJqgczQE2y5EdQfNg/08A0zQ6KohwQMWwdIA+EC8kwnKqRwEpFpOUCCOB+AAQf4fiA1AxQhYvhMpRlA178Pigh4DFFBdEkSQEJy6LKQIHBspiGPhOhOXfaZmPB9wBAx4FA54IBzwbDoqCaFAUxUOmMhptDwy6JtmAN0oHRbN8wDsmo4AkAAC6S/dtQXX4ewAAAABJRU5ErkJggg=='

function trayIcon(): Electron.NativeImage {
  const img = nativeImage.createFromBuffer(Buffer.from(ICON_PNG_BASE64, 'base64'), {
    scaleFactor: 2
  })
  if (process.platform === 'darwin') img.setTemplateImage(true)
  return img
}

function when(iso: string): string {
  const d = new Date(iso)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return sameDay
    ? time
    : `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} ${time}`
}

export interface BackgroundMode {
  /** True when closing the last window should keep the app running. */
  keepAlive(): boolean
  dispose(): void
}

export function setupBackgroundMode(opts: {
  triggers: TriggerService
  openWindow(): void
}): BackgroundMode {
  const { triggers } = opts
  let tray: Tray | null = null

  const wanted = (): boolean =>
    triggers.currentSettings.enabled &&
    triggers.currentSettings.keepRunningInBackground &&
    triggers.hasActiveTriggers()

  const render = (): void => {
    if (!wanted()) {
      tray?.destroy()
      tray = null
      return
    }
    if (!tray) {
      tray = new Tray(trayIcon())
      tray.setToolTip('Flowboard')
      tray.on('click', () => opts.openWindow())
    }
    const s = triggers.status()
    const items: Electron.MenuItemConstructorOptions[] = [
      { label: 'Open Flowboard', click: () => opts.openWindow() },
      { type: 'separator' }
    ]
    for (const sch of s.schedules.slice(0, 5))
      items.push({ label: `${sch.name}: next at ${when(sch.next)}`, enabled: false })
    if (s.webhooks.length)
      items.push({
        label: s.server.listening
          ? `Listening for ${s.webhooks.length} webhook${s.webhooks.length === 1 ? '' : 's'}`
          : (s.server.error ?? 'Webhooks are off'),
        enabled: false
      })
    items.push({ type: 'separator' }, { label: 'Quit Flowboard', click: () => app.quit() })
    tray.setContextMenu(Menu.buildFromTemplate(items))
  }

  const offChange = triggers.onChange(render)
  const offFire = triggers.onFire((e) => {
    if (e.outcome !== 'started' || !Notification.isSupported()) return
    const via = e.via === 'schedule' ? 'on its schedule' : 'from a webhook'
    const n = new Notification({ title: 'Flowboard', body: `"${e.name}" started ${via}.` })
    n.on('click', () => opts.openWindow())
    n.show()
  })
  render()

  return {
    keepAlive: wanted,
    dispose() {
      offChange()
      offFire()
      tray?.destroy()
      tray = null
    }
  }
}
