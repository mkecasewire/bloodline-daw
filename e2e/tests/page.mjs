import { test as base, expect } from '@playwright/test'

/** Opens the test page and waits for its modules. */
export async function visit(page, query = '') {
  await page.goto(`/test.html${query}`)
  await page.waitForFunction(() => globalThis.bl)
}

/** Clicks the page, as people do, and waits until sound runs. */
export async function click(page) {
  await page.getByRole('button').click()
  await page.evaluate(() => bl.running())
}

export const test = base.extend({
  // Nothing may go wrong unnoticed in any test.
  page: async ({ page }, use) => {
    const errors = []
    page.on('pageerror', (error) => errors.push(error))
    await use(page)
    expect(errors).toEqual([])
  },
})
export { expect }

/** For `test.use`: starts Firefox with extra settings. The other browsers ignore them. */
export const withFirefoxPrefs = (prefs) => ({
  launchOptions: async ({ launchOptions }, use) => {
    await use({ ...launchOptions, firefoxUserPrefs: { ...launchOptions.firefoxUserPrefs, ...prefs } })
  },
})
