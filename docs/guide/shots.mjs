// From the repo root with Node 20+ and Playwright available to Node:
//   npm install --prefix ../guide-tools playwright
//   ../guide-tools/node_modules/.bin/playwright install chromium
//   node tools/build.mjs && node tools/serve.mjs
// In another terminal:
//   NODE_PATH=../guide-tools/node_modules node docs/guide/shots.mjs
// Set CHROMIUM to use an existing Chromium executable instead.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { demoLoop, instantiate } from '../../web/wasm.js'
import { encodeWav } from '../../web/wav.js'

const { chromium } = createRequire(import.meta.url)('playwright')
const wasm = await readFile(new URL('../../dist/engine.wasm', import.meta.url))
const engine = instantiate(await WebAssembly.compile(wasm))

// Use Bloodline's own loops as files so the screenshots exercise the real importer.
async function loop(name, index) {
  const rate = 44100
  const channels = demoLoop(engine, index, 120, rate)
  const parts = await encodeWav({ blocks: [channels], frames: channels[0].length, peak: 1 }, rate)
  return { name, mimeType: 'audio/wav', buffer: Buffer.concat(parts) }
}

const drums = await loop('Drums.wav', 0)
const bass = await loop('Bass.wav', 1)
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--disable-gpu'] })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  const button = name => page.getByRole('button', { name, exact: true })
  // The canvas processes pointer events on the next animation frame.
  const frame = () => page.evaluate(() => new Promise(done => {
    requestAnimationFrame(() => requestAnimationFrame(() => done()))
  }))
  async function click(x, y) {
    await page.mouse.click(x, y, { delay: 50 })
    await frame()
  }
  async function drag(x, y, to) {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(to, y, { steps: 5 })
    await page.mouse.up()
    await frame()
  }
  async function shot(name) {
    await page.mouse.move(350, 22)
    await page.waitForTimeout(900) // Let the half-second autosave finish.
    assert.equal(await page.locator('#error').textContent(), '')
    await page.screenshot({ path: fileURLToPath(new URL(name + '.png', import.meta.url)) })
  }

  await page.goto('http://127.0.0.1:4173')
  await button('Load the demo song').waitFor({ state: 'attached' })
  for (const file of [drums, bass]) {
    // Feed the same input as Import audio without depending on a native file dialog.
    await page.locator('#files').setInputFiles(file)
    const track = file.name.slice(0, -4)
    await button(track + ' menu').waitFor({ state: 'attached' })
  }
  await frame()

  await click(462, 19) // Check the project tempo after recognition
  await page.keyboard.type('120')
  await page.keyboard.press('Enter')
  await frame()
  await click(250, 105) // Drums
  await click(95, 855) // Duplicate twice
  await click(95, 855)
  await drag(260, 171, 356) // Bass to bar 3
  await page.keyboard.press('w')
  await shot('arranged')

  await click(575, 105) // Middle drum clip
  await click(681, 90) // Bar 4 on the ruler
  await click(36, 855) // Split
  await click(720, 105) // Only the right half
  await click(168, 855) // Delete
  await drag(1152, 138, 995) // Trim the last drum clip to bar 6
  await click(555, 171)
  await click(370, 849) // Fade out
  await page.keyboard.type('2')
  await page.keyboard.press('Enter')
  await frame()
  await drag(1318, 218, 1290) // Bass level
  await page.keyboard.press('Home')
  await frame()
  await shot('ending')

  await page.keyboard.press('Space')
  await button('Pause (Space)').waitFor({ state: 'attached', timeout: 15000 })
  await page.waitForTimeout(12200) // Play through the end of bar 6.
  await page.keyboard.press('Space')
  await frame()
  const download = page.waitForEvent('download')
  await click(1230, 20)
  await button('Export').waitFor({ state: 'attached' })
  const start = await button('Export').boundingBox()
  await click(start.x + start.width / 2, start.y + start.height / 2)
  const mix = await download
  assert.equal(mix.suggestedFilename(), 'Bloodline mix.wav')
  const wav = await readFile(await mix.path())
  assert.equal((wav.length - 44) / wav.readUInt32LE(28), 12)
  console.log('Exported a 12-second mix.')
} finally {
  await browser.close()
}
