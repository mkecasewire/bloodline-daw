import { test as base, expect } from '@playwright/test'

/** Click-through tests that need the whole timeline visible. Runs before the app opens. */
export function panelsOnly() {
  if (window === top && location.protocol.startsWith('http')) {
    const settings = JSON.parse(localStorage.getItem('bloodline-settings'))
    localStorage.setItem('bloodline-settings', JSON.stringify({ ...settings, autoWindows: false }))
  }
}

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

export const RATE = 48000

/** A WAV file of 16 bits. `value` gives each frame of each side, up to 1; without it, a quiet tone. */
export function wav(seconds, sides = 1, value = (i) => 0.25 * Math.sin((2 * Math.PI * 440 * i) / RATE)) {
  const size = seconds * RATE * sides * 2
  const file = Buffer.alloc(44 + size)
  file.write('RIFF', 0)
  file.writeUInt32LE(36 + size, 4)
  file.write('WAVEfmt ', 8)
  file.writeUInt32LE(16, 16)
  file.writeUInt16LE(1, 20)
  file.writeUInt16LE(sides, 22)
  file.writeUInt32LE(RATE, 24)
  file.writeUInt32LE(RATE * sides * 2, 28)
  file.writeUInt16LE(sides * 2, 32)
  file.writeUInt16LE(16, 34)
  file.write('data', 36)
  file.writeUInt32LE(size, 40)
  for (let i = 0; i < size / 2; i++) file.writeInt16LE(Math.round(32767 * value(Math.floor(i / sides), i % sides)), 44 + 2 * i)
  return file
}
