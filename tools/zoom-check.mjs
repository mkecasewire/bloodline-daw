// After building, run CHROMIUM=/usr/bin/chromium node tools/zoom-check.mjs with Playwright available to Node.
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
  await page.goto('http://127.0.0.1:' + server.address().port)
  await page.getByRole('button', { name: 'Load the demo song' }).press('Enter')
  const map = page.getByRole('button', { name: /^Song map/ })
  await map.waitFor()

  // A page going into the back/forward cache saves its view and keeps the app alive.
  async function view() {
    const saved = await page.evaluate(async () => {
      await new Promise(requestAnimationFrame)
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
      return JSON.parse(localStorage.getItem('bloodline-settings'))?.arrangement
    })
    assert(saved, 'The app should save its arrangement view on pagehide')
    return saved
  }
  const press = (key) => page.keyboard.press(key)
  await press('w')
  const whole = await view()
  await press('Shift+Equal')
  const closer = await view()
  assert.equal(closer.zoom, whole.zoom * 2)
  await press('Minus')
  assert.deepEqual(await view(), whole)
  await press('NumpadAdd')
  await press('PageDown')
  const later = await view()
  assert.equal(later.zoom, closer.zoom)
  assert(later.left > closer.left)
  await press('z')
  assert((await view()).zoom > later.zoom)
  await press('Shift+KeyZ')
  assert.deepEqual(await view(), later)

  const filter = page.getByRole('textbox', { name: 'Filter files by name' })
  await filter.focus()
  for (const key of ['z', 'Shift+KeyZ', 'Shift+Equal', 'Minus', 'PageUp']) await press(key)
  assert.equal(await filter.inputValue(), 'zZ+-')
  assert.deepEqual(await view(), later)

  const before = await map.screenshot()
  await page.reload()
  await map.waitFor()
  assert.deepEqual(await view(), later)
  assert((await map.screenshot()).equals(before), 'The song map should show the same view after reload')
  await press('PageUp')
  assert.deepEqual(await view(), closer)
  await press('PageDown')
  assert.deepEqual(await view(), later)
  assert.deepEqual(errors, [])
  console.log('Zoom shortcuts, typing in the file filter and restoring the view after reload passed.')
} finally {
  await browser.close()
  server.close()
}
