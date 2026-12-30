// After building: CHROMIUM=/usr/bin/chromium node app/spectrum_view.browser.mjs
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { serve } from '../tools/serve.mjs'
import { encodeWav } from '../web/wav.js'

const { chromium } = createRequire(import.meta.url)('playwright')
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
const server = serve(fileURLToPath(new URL('../dist', import.meta.url)))

async function tone(name, hz, rate) {
  const frames = 8 * rate
  const wave = Float32Array.from({ length: frames }, (_, i) =>
    0.5 * Math.sin(2 * Math.PI * (i < frames / 2 ? hz : 2500) * i / rate))
  const parts = await encodeWav({ blocks: [[wave, wave]], frames, peak: 0.5 }, rate)
  return { name, mimeType: 'audio/wav', buffer: Buffer.concat(parts) }
}

try {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('http://127.0.0.1:' + server.address().port)
  await page.getByRole('button', { name: 'Import audio', exact: true }).first().waitFor({ state: 'attached' })
  const rate = await page.evaluate(() => {
    const context = new AudioContext()
    const rate = context.sampleRate
    context.close()
    window.times = []
    const frame = (time) => { window.times.push(time); requestAnimationFrame(frame) }
    requestAnimationFrame(frame)
    window.draws = []
    const put = CanvasRenderingContext2D.prototype.putImageData
    CanvasRenderingContext2D.prototype.putImageData = function (...args) {
      if (this.canvas.id === 'clip-spectrum') window.draws.push(performance.now())
      return put.apply(this, args)
    }
    return rate
  })

  const image = page.locator('#clip-spectrum')
  const complete = () => page.waitForFunction(() => {
    const canvas = document.querySelector('#clip-spectrum')
    return !canvas.hidden && canvas.getContext('2d').getImageData(canvas.width - 1, 0, 1, 1).data[3] === 255
  })
  async function hzAt(fraction, expected) {
    const { row, height } = await image.evaluate((canvas, fraction) => {
      const height = canvas.height
      const data = canvas.getContext('2d').getImageData(Math.floor(canvas.width * fraction), 0, 1, height).data
      let row = 0
      for (let i = 1; i < height; i++) if (data[i * 4] < data[row * 4]) row = i
      return { row, height }
    }, fraction)
    const expectedRow = height * (1 - Math.log(expected / 20) / Math.log(rate / 40))
    assert(Math.abs(row + 0.5 - expectedRow) < 1, 'Incorrect peak row for ' + expected + ' Hz: ' + row)
    const box = await image.boundingBox()
    await page.mouse.move(box.x + box.width * fraction, box.y + row + 0.5)
    const reading = await page.locator('#spectrum-reading').innerText()
    assert(Math.abs(parseInt(reading) / expected - 1) < 0.04, reading)
    assert.match(reading, /-6 dBFS/)
  }
  const files = page.locator('#files')
  await files.setInputFiles(await tone('one.wav', 1000, rate))
  await page.getByRole('button', { name: 'Frequencies' }).press('Enter')
  await complete()
  await hzAt(0.25, 1000)
  await hzAt(0.75, 2500)
  console.log('Frame intervals while tiles arrived (ms):', await page.evaluate(() => {
    const frames = window.times.filter((t) => t >= window.draws[0] && t <= window.draws.at(-1))
    const gaps = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => a - b)
    return { tiles: window.draws.length, median: gaps[Math.floor(gaps.length / 2)], worst: gaps.at(-1) }
  }))
  // The left grip stays in the Blood overlay. Dragging it keeps the same spectral window.
  await page.mouse.move(444, 747)
  await page.mouse.down()
  await page.mouse.move(690, 747, { steps: 4 })
  await page.mouse.up()
  // Read the composited image. A WebGPU overlay may discard its buffer after presentation.
  const grip = await page.screenshot({ clip: { x: 680, y: 742, width: 20, height: 12 } })
  const handle = await page.evaluate(async (png) => {
    const frame = new Image()
    frame.src = 'data:image/png;base64,' + png
    await frame.decode()
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(frame, 0, 0)
    return ctx.getImageData(0, 0, 20, 12).data.filter((byte, i) => i % 4 === 0 && byte === 255).length >= 25
  }, grip.toString('base64'))
  assert(handle, 'Missing fade grip above the spectrogram')
  assert.equal(await image.evaluate((c) => getComputedStyle(c).pointerEvents), 'none')
  await page.setViewportSize({ width: 1240, height: 820 })
  await page.waitForFunction(() => document.querySelector('#clip-spectrum').width === 800)
  await complete()
  assert.deepEqual(await image.boundingBox(), { x: 440, y: 662, width: 800, height: 136 })
  await hzAt(0.25, 1000)

  // Trim the start at the left edge of the first clip. The transition moves towards the left.
  await page.mouse.move(210, 138)
  await page.mouse.down()
  await page.mouse.move(258, 138, { steps: 5 })
  await page.mouse.up()
  await complete()
  await hzAt(0.45, 2500)
  await files.setInputFiles(await tone('two.wav', 500, rate))
  await page.waitForFunction(() => document.querySelectorAll('#access button[aria-label*="two"]').length)
  for (let i = 0; i < 10; i++) await page.mouse.click(310, 105 + (i % 2) * 66)
  await complete()
  await hzAt(0.25, 500)
  await page.getByRole('button', { name: 'Waveform', exact: true }).press('Enter')
  await image.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('#error').textContent(), '')
  assert.deepEqual(errors, [])
  console.log('Frequency, level, trim, resize, ten selection changes and return to waveform passed.')
} finally {
  await browser.close()
  server.close()
}
