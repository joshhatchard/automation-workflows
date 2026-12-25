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

test('runs the reels template as a dry run, answers both "Your turn" steps and finds the content pack in the Library', async () => {
  const { app, cleanup } = await launch()
  try {
    const win = await app.firstWindow()
    await win
      .getByRole('button', { name: /Viral reels to scripts/ })
      .first()
      .click()
    await expect(win.locator('.react-flow__node').first()).toBeVisible()

    const dry = win.getByRole('button', { name: 'Dry run' })
    if ((await dry.getAttribute('aria-pressed')) !== 'true') await dry.click()
    await win.getByRole('button', { name: 'Run', exact: true }).click()

    // Start form
    await win.getByLabel(/Viral reels or reference videos/).fill('https://example.com/reel/1')
    await win.getByLabel(/Your niche/).fill('design students')
    await win.getByRole('button', { name: 'Start', exact: true }).click()

    // Your turn 1: pick reels
    await win
      .getByRole('button', { name: /Your turn: Pick the best reels/ })
      .click({ timeout: 30_000 })
    await win.getByRole('checkbox').first().click()
    await win.getByRole('button', { name: 'Continue', exact: true }).click()

    // Your turn 2: hooks to film
    await win
      .getByRole('button', { name: /Your turn: Choose hooks to film/ })
      .click({ timeout: 30_000 })
    await win.getByLabel(/^Hooks/).fill('Hook one\nHook two')
    await win.getByRole('button', { name: 'Continue', exact: true }).click()

    // Outputs land in the Library
    await expect
      .poll(
        async () => {
          await win.getByRole('button', { name: 'Library', exact: true }).click()
          return win.getByText('content-pack.md').count()
        },
        { timeout: 30_000 }
      )
      .toBeGreaterThan(0)
  } finally {
    await cleanup()
  }
})
