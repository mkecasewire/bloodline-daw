// A song on a tablet of 1,180 by 820 pixels with fingers alone. Each test is one thing that a finger could not do before.
import { expect, test } from '@playwright/test'
import { panelsOnly } from './page.mjs'

test.setTimeout(90_000)
test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test move several fingers')
test.use({ hasTouch: true, isMobile: true, viewport: { width: 1180, height: 820 } })

const errors = []
let cdp

const named = (page, name) => page.getByRole('button', { name, exact: true })
const middle = async (control) => { const box = await control.boundingBox(); return [box.x + box.width / 2, box.y + box.height / 2] }
const tap = async (page, control) => page.touchscreen.tap(...(await middle(control)))
const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ id, x, y })) })

/** Drags one finger, which rests before it is lifted. */
async function finger(page, from, to) {
  await touch('touchStart', from)
  for (let i = 1; i <= 8; i++) {
    await touch('touchMove', from.map((x, k) => x + ((to[k] - x) * i) / 8))
    await page.evaluate(() => new Promise(requestAnimationFrame))
  }
  await page.waitForTimeout(150)
  await touch('touchEnd')
}

async function mouse(page, from, to) {
  await page.mouse.move(...from)
  await page.mouse.down()
  await page.mouse.move(...to, { steps: 8 })
  await page.evaluate(() => new Promise(requestAnimationFrame))
  await page.mouse.up()
}

async function hold(page, at) {
  await touch('touchStart', at)
  await page.waitForTimeout(700)
  await touch('touchEnd')
}

test.beforeEach(async ({ page }) => {
  errors.length = 0
  page.on('pageerror', (error) => errors.push(error))
  cdp = await page.context().newCDPSession(page)
  await page.addInitScript(panelsOnly)
  await page.goto('/')
})
test.afterEach(() => expect(errors).toEqual([]))

async function template(page) {
  await tap(page, named(page, 'Song'))
  await expect(named(page, 'Mute Drums')).toBeAttached({ timeout: 40_000 })
}
const beat = (page) => page.getByRole('button', { name: /^Beat, note clip on Drums, bar 13 beat 1/ })

test('a finger draws on the pictures of a dialog', async ({ page }) => {
  await tap(page, named(page, 'Load the demo song'))
  const lead = named(page, 'Lead, audio clip on Lead, bar 9 beat 1 to bar 13 beat 1')
  await expect(lead).toBeAttached({ timeout: 40_000 })
  // The page takes no edits until the demo is whole.
  await expect(page.locator('#hold[open]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Chords, audio clip/ })).toHaveCount(6)
  const clip = await lead.boundingBox()
  await page.touchscreen.tap(clip.x + 40, clip.y + 7)
  await tap(page, named(page, 'Search'))
  await page.keyboard.type('Clean up')
  await page.keyboard.press('Enter')
  const place = named(page, 'Place that holds only noise')
  await expect(place).toHaveAttribute('aria-description', 'Found by itself')
  const box = await place.boundingBox()
  await finger(page, [box.x + 40, box.y + 30], [box.x + 160, box.y + 30])
  await expect(place).toHaveAttribute('aria-description', / to .* s$/)
})

test('a finger turns a knob whose name is wider than the knob is high', async ({ page }) => {
  await template(page)
  await tap(page, named(page, 'Instrument of Drums'))
  const pan = page.getByRole('slider', { name: 'Pan', exact: true })
  const [x, y] = await middle(pan)
  const was = await pan.getAttribute('aria-valuetext')
  await finger(page, [x, y], [x, y - 30])
  await expect(pan).not.toHaveAttribute('aria-valuetext', was)
})

test('a pad opens its menu when it is held, and plays when it is tapped', async ({ page }) => {
  await template(page)
  await tap(page, named(page, 'Instrument of Drums'))
  const pad = named(page, 'Pad 2')
  await tap(page, pad)
  await expect(pad).toHaveAttribute('aria-pressed', 'true')
  const rename = page.getByRole('button', { name: /^Rename pad/ }).or(page.getByRole('menuitem', { name: /^Rename pad/ }))
  await expect(rename).toHaveCount(0)
  await hold(page, await middle(pad))
  await expect(rename).toBeAttached()
})

test('a finger takes hold of the end of a clip from 20 pixels away, on both sides', async ({ page }) => {
  await template(page)
  const end = async () => { const box = await beat(page).boundingBox(); return [box.x + box.width, box.y + 7] }
  const label = () => beat(page).getAttribute('aria-label')
  const [x, y] = await end()
  // The mouse is as exact as it was: beside the clip it selects time, and inside it moves the clip.
  await mouse(page, [x + 18, y], [x - 60, y])
  expect(await label()).toBe('Beat, note clip on Drums, bar 13 beat 1 to bar 17 beat 1')

  await finger(page, [x - 20, y], [x - 64, y])
  await expect.poll(label).toBe('Beat, note clip on Drums, bar 13 beat 1 to bar 16 beat 1')
  const [shorter] = await end()
  await finger(page, [shorter + 18, y], [shorter - 26, y])
  await expect.poll(label).toBe('Beat, note clip on Drums, bar 13 beat 1 to bar 15 beat 1')

  const [last] = await end()
  await mouse(page, [last - 20, y], [last - 64, y])
  await expect(page.getByRole('button', { name: 'Beat, note clip on Drums, bar 12 beat 1 to bar 14 beat 1' })).toBeAttached()
})

test('a finger held still shows the hint of what it is on, until the next touch', async ({ page }) => {
  await template(page)
  const [x, y] = await middle(page.getByRole('slider', { name: 'Drums volume' }))
  const hint = () => page.screenshot({ clip: { x: 0, y: 785, width: 640, height: 34 } })
  // A tap in the empty lane of Voice takes the messages away.
  await page.touchscreen.tap(600, 700)
  await page.waitForTimeout(300)
  const before = await hint()
  await hold(page, [x, y])
  await expect(page.getByRole('button', { name: /^Show automation lane/ }).or(page.getByRole('menuitem', { name: /^Show automation lane/ }))).toBeAttached()
  await expect.poll(async () => (await hint()).equals(before)).toBe(false)
  const shown = await hint()
  await page.waitForTimeout(500)
  expect((await hint()).equals(shown)).toBe(true)
  await page.touchscreen.tap(600, 700)
  await expect.poll(async () => (await hint()).equals(before)).toBe(true)
})
