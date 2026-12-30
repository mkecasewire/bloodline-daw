// After building, run CHROMIUM=/usr/bin/chromium node tools/drag-check.mjs with Playwright available to Node.
// A drag must draw once per animation frame, and a quick one must still end where the button was released.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { serve } from './serve.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
const server = serve(fileURLToPath(new URL('../dist', import.meta.url)))
try {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => {
    window.steps = 0
    const { instantiate } = WebAssembly
    WebAssembly.instantiate = async (...args) => {
      const made = await instantiate(...args)
      const instance = made.instance ?? made
      const { step_surface: step } = instance.exports
      if (!step) return made
      const exports = { ...instance.exports, step_surface: (...all) => (window.steps++, step(...all)) }
      return made.instance ? { module: made.module, instance: { exports } } : { exports }
    }
  })
  await page.goto('http://127.0.0.1:' + server.address().port)
  await page.getByRole('button', { name: 'Load the demo song' }).press('Enter')
  await page.getByRole('button', { name: /^Song map/ }).waitFor()

  // Sends pointer events to the first clip's name strip, `moves` of them before each of `frames` animation frames.
  const drag = (frames, moves, by) =>
    page.evaluate(async ([frames, moves, by]) => {
      const surface = document.getElementById('surface')
      const { left, top } = surface.getBoundingClientRect()
      const send = (type, x) =>
        surface.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, button: type === 'pointermove' ? -1 : 0,
          buttons: type === 'pointerup' ? 0 : 1, clientX: left + 420 + x, clientY: top + 105,
        }))
      const frame = () => new Promise(requestAnimationFrame)
      send('pointermove', 0)
      await frame()
      await frame()
      send('pointerdown', 0)
      const before = window.steps
      for (let i = 1; i <= frames; i++) {
        for (let k = 0; k < moves; k++) send('pointermove', (by * i) / frames)
        await frame()
      }
      const steps = window.steps - before
      if (!frames) send('pointermove', by)
      send('pointerup', by)
      await frame()
      return steps
    }, [frames, moves, by])
  const picture = () => page.screenshot()

  const start = await picture()
  const steps = await drag(30, 4, 200)
  assert(steps <= 33, `30 frames of a drag took ${steps} steps`)
  const slow = await picture()
  assert(!slow.equals(start), 'The drag should move the clip')
  await page.keyboard.press('Control+z')
  // Down, one move and up without a frame between them.
  await drag(0, 0, 200)
  assert((await picture()).equals(slow), 'A quick drag should end like a slow one')
  assert.deepEqual(errors, [])
  console.log(`Drag check passed: ${steps} steps in 30 frames.`)
} finally {
  await browser.close()
  server.close()
}
