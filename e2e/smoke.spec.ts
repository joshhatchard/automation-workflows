import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test } from '@playwright/test'

// Run `npm run build` first. Uses a throwaway data folder.
test('opens, makes the reels workflow from a template and shows it on the canvas', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'flowboard-e2e-'))
  const app = await electron.launch({
    args: [join(__dirname, '..', 'out', 'main', 'index.js'), '--no-sandbox'],
    env: { ...process.env, FLOWBOARD_DATA_DIR: dataDir }
  })
  try {
    const win = await app.firstWindow()
    await expect(win.getByText('Workflows', { exact: true })).toBeVisible()
    await win.getByTitle('New workflow').click()
    await win.getByText('Viral reels to scripts').first().click()
    await expect(win.locator('.react-flow__node')).toHaveCount(11)
    await expect(win.locator('.react-flow__node', { hasText: 'Pick the best reels' })).toBeVisible()
  } finally {
    await app.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})
