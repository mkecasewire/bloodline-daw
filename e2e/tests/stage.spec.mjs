// The stage view over the real app: what its keys do, and that they do not reach the editor.
import { expect, test } from './page.mjs'

const control = (page, name) => page.getByRole('button', { name, exact: true }).first()

/** Opens the demo song and a set list that has it three times, on stage. */
async function onStage(page) {
  await page.goto('/')
  await control(page, 'Load the demo song').click({ force: true })
  await expect(control(page, 'Drums menu')).toBeAttached({ timeout: 30_000 })
  // The page takes no edits until the demo is whole.
  await expect(page.locator('#hold[open]')).toHaveCount(0)
  await expect(control(page, 'Play (Space)')).toBeAttached()
  await page.keyboard.press('Control+k')
  await page.getByRole('textbox', { name: 'Find a command, track, clip or audio file' }).fill('Set list…')
  await page.keyboard.press('Enter')
  const stage = page.locator('#stage')
  for (let songs = 1; songs <= 3; songs++) {
    await stage.getByRole('button', { name: 'Add song' }).click()
    await expect(stage.locator('li')).toHaveCount(songs)
  }
  await stage.getByRole('button', { name: 'Stage view' }).click()
  await expect(stage.locator('.status')).toContainText('to start', { timeout: 30_000 })
  await page.keyboard.press('Space')
  await expect(stage.locator('#set-title')).toHaveText('Playing')
  return stage
}

test('Space on stage does not play the song in the editor, also while the next song is queued', async ({ page }) => {
  const stage = await onStage(page)
  await expect(stage.locator('.status')).toContainText('to cue the next song', { timeout: 30_000 })
  await page.keyboard.press('Space')
  await expect(stage.locator('.go')).toBeDisabled()
  for (const key of ['Space', 'r', 'Control+k']) await page.keyboard.press(key)
  await page.waitForTimeout(300)
  await expect(control(page, 'Play (Space)')).toBeAttached()
  await expect(page.locator('#access-overlay button')).toHaveCount(0)
  await expect(stage).toBeVisible()
})

test('a locked stage stays open however often Escape is pressed', async ({ page }) => {
  const stage = await onStage(page)
  await stage.getByRole('button', { name: 'Lock' }).click()
  for (let i = 0; i < 4; i++) await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  await expect(stage).toBeVisible()
  await expect(stage.locator('#set-title')).toHaveText('Playing')
  await stage.getByRole('button', { name: 'Unlock' }).click()
  await page.keyboard.press('Escape')
  await expect(stage).toHaveCount(0)
})
