import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, nativeTheme, shell, webContents } from 'electron'
import { createApiHandlers } from './api-handlers'
import { createServices } from './create-services'
import { setupBackgroundMode, type BackgroundMode } from './engine/triggers/background'
import { forwardRunEvents, registerIpc } from './ipc'
import { safeStorageSecret } from './secrets'
import { pruneOldRuns, settleWrites } from './storage'

const isDev = !app.isPackaged && !!process.env['ELECTRON_RENDERER_URL']

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'Flowboard',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1e1e' : '#f5f5f5',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  win.once('ready-to-show', () => win.show())
  // Links open in the browser, never in the app window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  if (isDev) void win.loadURL(process.env['ELECTRON_RENDERER_URL']!)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
  return win
}

let background: BackgroundMode | null = null

/** Bring the window back (from the tray or a notification), or open a new one. */
function showWindow(): void {
  const win = BrowserWindow.getAllWindows()[0]
  if (!win) {
    createWindow()
    return
  }
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

app.whenReady().then(async () => {
  const dataDir = process.env['FLOWBOARD_DATA_DIR'] ?? join(app.getPath('userData'), 'data')
  const services = createServices(
    dataDir,
    safeStorageSecret(join(dataDir, 'settings', 'anthropic.key')),
    safeStorageSecret(join(dataDir, 'settings', 'reel-engine.key'))
  )
  registerIpc(
    createApiHandlers(services, {
      version: () => app.getVersion(),
      openPath: async (p) => void (await shell.openPath(p)),
      showItemInFolder: (p) => shell.showItemInFolder(p),
      openExternal: (u) => shell.openExternal(u),
      fileUrl: (p) => pathToFileURL(p).toString(),
      setBadge: (count) => {
        app.setBadgeCount(count)
        if (process.platform === 'win32')
          for (const w of BrowserWindow.getAllWindows()) w.flashFrame(count > 0 && !w.isFocused())
      }
    })
  )
  forwardRunEvents(
    (l) => services.engine.onEvent(l),
    () => webContents.getAllWebContents()
  )
  await services.engine.recover().catch((e) => console.error('Run recovery failed', e))
  await services.honixBuildChain
    .recover()
    .catch((e) => console.error('Honix script recovery failed', e))
  // Clean up old finished runs in the background (pinned files are kept).
  void pruneOldRuns(services.runStore, services.artifactStore).catch((e) =>
    console.error('Pruning old runs failed', e)
  )

  // Schedules and webhooks run while the app is open (and in the tray after the window closes).
  await services.triggers.start().catch((e) => console.error('Starting triggers failed', e))
  background = setupBackgroundMode({ triggers: services.triggers, openWindow: showWindow })

  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
  // On quit: stop runs, then let the last debounced writes land before exiting.
  let quitting = false
  app.on('before-quit', (e) => {
    if (quitting) return
    quitting = true
    e.preventDefault()
    const shutdown = async (): Promise<void> => {
      background?.dispose()
      await services.triggers.stop().catch(() => {})
      services.honixBuildChain.dispose()
      await services.engine.dispose().catch(() => {})
      await services.runs.flush().catch(() => {})
      await settleWrites().catch(() => {})
      await services.tools.dispose().catch(() => {})
    }
    void Promise.race([shutdown(), new Promise((r) => setTimeout(r, 3000))]).finally(() =>
      app.quit()
    )
  })
})

app.on('window-all-closed', () => {
  // With schedules or webhooks set up, stay in the menu bar / tray so they keep running.
  if (background?.keepAlive()) return
  if (process.platform !== 'darwin') app.quit()
})
