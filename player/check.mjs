// Run after the build with Playwright and Chromium available to Node: node player/check.mjs
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { serve } from '../tools/serve.mjs'
import { fixture, title } from './fixture.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
const project = Buffer.from(await (await fixture()).arrayBuffer())
const second = Buffer.from(await (await fixture('Second song')).arrayBuffer())
const server = serve(fileURLToPath(new URL('../dist', import.meta.url)))
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const origin = 'http://127.0.0.1:' + server.address().port
const player = origin + '/player/?file=/song.bloodline'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 } })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (entry) => { if (entry.type() === 'error') errors.push(entry.text()) })
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) {
      errors.push('Outside request: ' + url)
      return route.abort()
    }
    if (url.pathname === '/song.bloodline') return route.fulfill({ body: project })
    if (url.pathname === '/huge.bloodline') {
      return route.fulfill({ body: 'x', headers: { 'Content-Length': '10000000000' } })
    }
    return route.continue()
  })
  // Observe the real worklet's meters without changing the player's transport or sound.
  await page.addInitScript(() => {
    window.AudioWorkletNode = class extends AudioWorkletNode {
      constructor(...args) {
        super(...args)
        this.port.addEventListener('message', ({ data }) => {
          if (data.type === 'state') window.meters = data.peaks
        })
      }
    }
  })
  await page.goto(player)
  // With --enable-features=WebAssemblyUnlimitedSyncCompilation this check would miss what Chrome refuses other people.
  assert(await page.evaluate(() => {
    const size = 9 * 1024 * 1024 // one empty section of its own, after the 8 bytes that begin a module
    const bytes = new Uint8Array(13 + size)
    bytes.set([0, 97, 115, 109, 1, 0, 0, 0, 0, ...[0, 7, 14, 21].map((shift) => ((size >> shift) & 127) | (shift < 21 ? 128 : 0))])
    try { new WebAssembly.Module(bytes) } catch (error) { return /main thread/.test(error.message) }
    return false
  }), 'This browser starts large modules at once, unlike the Chrome that people have. Run it without that switch.')
  await page.locator('#song').waitFor()
  assert.equal(await page.locator('#title').textContent(), title)
  assert.equal(await page.locator('#song img, #song script').count(), 0)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert(await page.evaluate(() => {
    const ctx = document.querySelector('canvas').getContext('2d')
    return ctx.getImageData(10, 20, 1180, 1).data.some(Boolean)
  }))

  const key = (key) => page.keyboard.press(key)
  await key('Tab') // Open file
  await key('Tab')
  await key('Enter')
  await page.locator('[aria-label="Pause"]').waitFor()
  await page.waitForFunction(() => document.querySelector('#position').valueAsNumber > 0.1)
  await page.waitForFunction(() => window.meters?.[2] > 0 && window.meters[4] > 0)
  await key('Space')
  await page.locator('[aria-label="Play"]').waitFor()
  await key('Tab')
  await key('Home')
  await key('ArrowRight')
  assert(Number(await page.locator('#position').inputValue()) > 0)
  for (const label of ['Mute', 'Solo']) {
    await key('Tab')
    await key('Space')
    assert.equal(await page.locator('[aria-label="' + label + '"]').first().getAttribute('aria-pressed'), 'true')
  }
  await key('Tab')
  await key('ArrowLeft')
  assert.equal(await page.locator('.track span').first().textContent(), '99%')

  await page.goto(origin + '/player/?file=/huge.bloodline')
  await page.getByText(/too large/).waitFor()
  async function drop(bytes) {
    await page.evaluate((encoded) => {
      const transfer = new DataTransfer()
      const data = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
      transfer.items.add(new File([data], 'local.bloodline'))
      document.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer }))
    }, bytes.toString('base64'))
  }
  await drop(project.subarray(0, 100))
  await page.waitForFunction(() => /damaged|not a Bloodline/i.test(document.querySelector('#status').textContent))
  await drop(project)
  await page.locator('#song').waitFor()
  assert.equal(await page.locator('.track').count(), 2)

  // A second song takes the place of one that plays, and plays too.
  await page.locator('#play').click()
  await page.locator('[aria-label="Pause"]').waitFor()
  await drop(second)
  await page.getByText('Second song').waitFor()
  assert.equal(await page.locator('#position').inputValue(), '0')
  await page.locator('[aria-label="Play"]').click()
  await page.waitForFunction(() => document.querySelector('#position').valueAsNumber > 0.1 && window.meters?.[2] > 0)
  await page.locator('#position').press('End')
  await page.locator('[aria-label="Play"]').waitFor()

  await page.setViewportSize({ width: 800, height: 640 })
  await page.route(origin + '/frame-test', (route) => route.fulfill({ contentType: 'text/html', body:
    ('<iframe width="360" height="580" src="' + player + '"></iframe>').repeat(2) }))
  await page.goto(origin + '/frame-test')
  const [one, two] = page.frames().slice(1)
  await one.locator('#play').click()
  await one.locator('[aria-label="Pause"]').waitFor()
  await one.locator('[aria-label="Mute"]').first().click()
  await one.waitForFunction(() => window.meters?.[2] === 0 && window.meters[4] > 0)
  assert.equal(await two.locator('[aria-label="Mute"]').first().getAttribute('aria-pressed'), 'false')
  assert.equal(await two.locator('#position').inputValue(), '0')
  await two.locator('#play').click()
  await two.locator('[aria-label="Pause"]').waitFor()
  await two.locator('[aria-label="Solo"]').first().click()
  await two.waitForFunction(() => window.meters?.[2] > 0 && window.meters[4] === 0)
  await two.locator('[aria-label="Level"]').first().press('Home')
  await two.waitForFunction(() => window.meters?.[0] === 0 && window.meters[1] === 0)
  await one.locator('#play').click()
  await one.locator('[aria-label="Play"]').waitFor()
  assert.equal(await two.locator('#play').getAttribute('aria-label'), 'Pause')
  assert.deepEqual(errors, [])
  console.log('Player passed: 320px, keyboard playback and mixing, huge and damaged files, a second song and two independent frames.')
} finally {
  await browser.close()
  server.close()
}
