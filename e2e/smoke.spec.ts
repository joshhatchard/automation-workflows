import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'

// Run `npm run build` first. Each test uses a throwaway data folder.
async function launch(): Promise<{ app: ElectronApplication; cleanup(): Promise<void> }> {
  const dataDir = mkdtempSync(join(tmpdir(), 'flowboard-e2e-'))
  const app = await electron.launch({
    args: [join(__dirname, '..', 'out', 'main', 'index.js'), '--no-sandbox'],
    env: { ...process.env, FLOWBOARD_DATA_DIR: dataDir }
  })
  return {
    app,
    cleanup: async () => {
      await app.close()
      rmSync(dataDir, { recursive: true, force: true })
    }
  }
}

test('makes the reels workflow from the welcome screen and shows it on the canvas', async () => {
  const { app, cleanup } = await launch()
  try {
    const win = await app.firstWindow()
    await expect(win.getByText('Start a workflow')).toBeVisible()
    await win.getByRole('button', { name: /Viral reels to scripts/ }).click()
    await expect(win.locator('.react-flow__node')).toHaveCount(11)
    await expect(win.locator('.react-flow__node', { hasText: 'Pick the best reels' })).toBeVisible()
    await expect(win.getByText('Saved')).toBeVisible()
  } finally {
    await cleanup()
  }
})

test('renames and duplicates from the sidebar', async () => {
  const { app, cleanup } = await launch()
  try {
    const win = await app.firstWindow()
    await win.getByRole('button', { name: /Blank workflow/ }).click()
    const name = win.getByLabel('Workflow name')
    await name.fill('My research flow')
    await expect(win.getByText('Saved')).toBeVisible()
    await expect(win.locator('aside').getByText('My research flow')).toBeVisible()
    await win.getByLabel('More for My research flow').click({ force: true })
    await win.getByRole('button', { name: 'Duplicate', exact: true }).click()
    await expect(win.locator('aside').getByText('My research flow copy')).toBeVisible()
  } finally {
    await cleanup()
  }
})
