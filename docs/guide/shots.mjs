// From the repository root, with Playwright installed outside the project:
//   npm install --prefix ../guide-tools playwright
//   ../guide-tools/node_modules/.bin/playwright install chromium
//   node tools/build.mjs
//   NODE_PATH=../guide-tools/node_modules node docs/guide/shots.mjs
// Set CHROMIUM to use an existing Chromium executable instead.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { serve } from '../../tools/serve.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--disable-gpu'] })
const server = serve(fileURLToPath(new URL('../../dist/', import.meta.url)))
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  const button = name => page.getByRole('button', { name, exact: true })
  // The canvas processes pointer events on the next animation frame.
  const frame = () => page.evaluate(() => new Promise(done => {
    requestAnimationFrame(() => requestAnimationFrame(() => done()))
  }))
  async function click(name) {
    const { x, y, width, height } = await button(name).boundingBox()
    await page.mouse.click(x + width / 2, y + height / 2, { delay: 50 })
    await frame()
  }
  async function press(key) {
    await page.keyboard.press(key)
    await frame()
  }
  async function shot(name, clip) {
    await page.mouse.move(350, 42)
    await page.waitForTimeout(900) // Let the half-second autosave finish.
    assert.equal(await page.locator('#error').textContent(), '')
    await page.screenshot({ clip, path: fileURLToPath(new URL(name + '.png', import.meta.url)) })
  }

  await page.goto('http://127.0.0.1:' + server.address().port)
  await button('Load the demo song').waitFor({ state: 'attached' })
  await click('Project menu')
  await click('Play and write')
  await click('Ideas')
  await shot('ideas', { x: 218, y: 496, width: 340, height: 330 })
  await click('Listen')
  await button('Stop').waitFor()
  await click('Stop')
  await click('Add to song')
  await button('Melody menu').waitFor()
  await click('Close')
  await press('Control+d')
  await press('w')
  assert.equal(await button('Start').getAttribute('aria-description'), '5.1.1')
  await shot('arranged', { x: 0, y: 0, width: 1440, height: 406 })

  // The name strip in the first four bars of the Melody row.
  await page.mouse.click(310, 304, { delay: 50 })
  await frame()
  assert.equal(await button('Start').getAttribute('aria-description'), '1.1.1')
  await press('Delete')
  await press('Home')
  await shot('ending', { x: 0, y: 0, width: 1440, height: 406 })
  await press('Space')
  await button('Pause (Space)').waitFor()
  await press('Space')

  await click('Project menu')
  await click('Project')
  await click('Rename')
  await page.keyboard.type('First song')
  await press('Enter')
  await click('Project menu')
  const copy = page.waitForEvent('download')
  await click('Save a copy')
  assert.equal((await copy).suggestedFilename(), 'First song.bloodline')

  const download = page.waitForEvent('download')
  await click('Export…')
  await button('Export').waitFor()
  await click('Export')
  const mix = await download
  assert.equal(mix.suggestedFilename(), 'First song.wav')
  const wav = await readFile(await mix.path())
  assert.equal(wav.readUInt16LE(22), 2)
  assert.equal(wav.readUInt16LE(34), 24)
  // Eight bars, and the last notes ring out.
  const seconds = (wav.length - 44) / wav.readUInt32LE(28)
  assert(seconds >= 16 && seconds < 17)
  assert(wav.subarray(44).some(byte => byte !== 0))
  console.log('Exported a stereo mix of about 16 seconds.')
} finally {
  await browser.close()
  server.close()
}
