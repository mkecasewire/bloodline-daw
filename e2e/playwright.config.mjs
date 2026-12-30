// Used by run.mjs, which serves the site and gives its address in SITE.
import { defineConfig } from '@playwright/test'

// Tests that measure time are marked @alone and run by themselves, so that other browsers do not take the processor
// from them. run.mjs starts Playwright once for each set.
const alone = !!process.env.ALONE

export default defineConfig({
  testDir: 'tests',
  outputDir: alone ? 'out/results-alone' : 'out/results',
  grep: alone ? /@alone/ : undefined,
  grepInvert: alone ? undefined : /@alone/,
  workers: alone ? 1 : 3,
  forbidOnly: true,
  retries: 0,
  fullyParallel: true,
  timeout: 60_000,
  // GitHub's machines take longer than a desk computer, above all to make the demo song.
  expect: { timeout: 15_000 },
  use: { baseURL: process.env.SITE, screenshot: 'only-on-failure' },
  projects: [
    {
      name: 'chromium',
      // Playwright turns the autoplay rule off; this is what people have.
      use: {
        browserName: 'chromium',
        launchOptions: { args: ['--autoplay-policy=document-user-activation-required'] },
      },
    },
    {
      name: 'firefox',
      use: {
        browserName: 'firefox',
        launchOptions: { firefoxUserPrefs: { 'media.autoplay.default': 1, 'media.autoplay.blocking_policy': 0 } },
      },
    },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
})
