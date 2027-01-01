// The whole app with fingers, at the sizes of a tablet both ways round and of a phone.
import { expect, test } from '@playwright/test'
import { panelsOnly } from './page.mjs'

test.setTimeout(90_000)
test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test move several fingers')
test.use({ hasTouch: true, isMobile: true })

const errors = []
let cdp

/** Puts fingers on the glass, moves them in steps through each list of places, and lifts them. */
async function fingers(page, ...paths) {
  const at = (step) => paths.map(([from, to], id) => ({ id, x: from[0] + (to[0] - from[0]) * step, y: from[1] + (to[1] - from[1]) * step }))
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) })
  for (let i = 1; i <= 8; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 8) })
    await page.evaluate(() => new Promise(requestAnimationFrame))
  }
  // A finger that rests throws nothing, so the view stands still at once.
  await page.waitForTimeout(150)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

const named = (page, name) => page.getByRole('button', { name, exact: true })
const chords = (page) => page.getByRole('button', { name: /^Chords, audio clip/ })

async function tap(page, control) {
  const box = await control.boundingBox()
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
}

test.beforeEach(async ({ page }) => {
  errors.length = 0
  page.on('pageerror', (error) => errors.push(error))
  cdp = await page.context().newCDPSession(page)
  await page.addInitScript(panelsOnly)
  await page.goto('/')
  await tap(page, page.getByRole('button', { name: 'Load the demo song' }))
  await expect(page.getByRole('button', { name: 'Mute Drums' })).toBeAttached({ timeout: 40_000 })
  // The page takes no edits until the demo is whole.
  await expect(page.locator('#hold[open]')).toHaveCount(0)
  // Wait for the song to be fitted into the window.
  await expect(chords(page)).toHaveCount(6)
})
test.afterEach(async ({ page }) => {
  expect(errors).toEqual([])
  // Whatever the fingers did, the browser scrolled and zoomed nothing and selected no text.
  expect(await page.evaluate(() => [scrollX, scrollY, visualViewport.scale, String(getSelection())])).toEqual([0, 0, 1, ''])
})

/** Scrolls and zooms over the sound of clips, where a finger edits nothing. */
async function scrollsAndZooms(page) {
  const names = await chords(page).evaluateAll((all) => all.map((x) => x.ariaLabel))
  // The clip in the middle, which stays in view.
  const clip = named(page, 'Chords, audio clip on Chords, bar 5 beat 1 to bar 9 beat 1')
  const before = await clip.boundingBox()
  const y = before.y + 45
  const x = before.x + before.width / 2
  await fingers(page, [[x - 20, y], [x - 60, y]], [[x + 20, y], [x + 60, y]])
  await expect.poll(async () => (await clip.boundingBox()).width).toBeGreaterThan(before.width * 1.5)
  // Its left end may be out of view, where it is cut off.
  const right = async () => { const box = await clip.boundingBox(); return box.x + box.width }
  const zoomed = await right()
  await fingers(page, [[x, y], [x - 30, y]])
  await expect.poll(right).toBeLessThan(zoomed - 20)
  // Nothing was moved in the song.
  expect((await chords(page).evaluateAll((all) => all.map((x) => x.ariaLabel))).every((name) => names.includes(name))).toBe(true)
}

test.describe('beside what holds a clip', () => {
  test.use({ viewport: { width: 1024, height: 768 } })
  const lead = (page) => named(page, 'Lead, audio clip on Lead, bar 9 beat 1 to bar 13 beat 1')
  const moved = (page) => named(page, 'Lead, audio clip on Lead, bar 8 beat 1 to bar 12 beat 1')
  const steps = [5, 10, 15, 20]

  test('another finger that touches and lifts moves nothing, nor does the mouse', async ({ page }) => {
    const clip = await lead(page).boundingBox()
    const [x, y] = [clip.x + 60, clip.y + 7]
    const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([id, x, y]) => ({ id, x, y })) })
    await touch('touchStart', [0, x, y])
    for (const by of steps) await touch('touchMove', [0, x - by, y])
    await expect(moved(page)).toBeAttached()
    await touch('touchStart', [0, x - 20, y], [1, 700, 600])
    await touch('touchEnd', [1, 700, 600])
    await page.waitForTimeout(200)
    await expect(moved(page)).toBeAttached()
    await page.mouse.move(700, 500)
    await page.waitForTimeout(200)
    await touch('touchEnd')
    await expect(moved(page)).toBeAttached()
  })

  test('a palm beside the pen moves nothing and shows nothing', async ({ page }) => {
    const clip = await lead(page).boundingBox()
    const [x, y] = [clip.x + 60, clip.y + 7]
    const pen = (type, x, buttons = 1) => cdp.send('Input.dispatchMouseEvent', { type, x, y, button: buttons ? 'left' : 'none', buttons, clickCount: 1, pointerType: 'pen' })
    const palm = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
    await pen('mouseMoved', x, 0)
    await pen('mousePressed', x)
    for (const by of steps) await pen('mouseMoved', x - by)
    await expect(moved(page)).toBeAttached()
    // Where the place of the clip would show beside a finger.
    const shown = () => page.screenshot({ clip: { x: 600, y: 480, width: 200, height: 160 } })
    const before = await shown()
    await palm('touchStart', { id: 5, x: 700, y: 600 })
    await page.waitForTimeout(200)
    expect((await shown()).equals(before)).toBe(true)
    await palm('touchEnd')
    await page.waitForTimeout(200)
    await pen('mouseReleased', x - 20)
    await expect(moved(page)).toBeAttached()
  })
})

test.describe('after the mouse', () => {
  test.use({ viewport: { width: 1200, height: 800 } })

  test('the first touch presses what is under it', async ({ page }) => {
    // The song is stored a moment after it opens. Without this, a quick reload finds an empty one.
    await expect.poll(() => page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => Object.assign(indexedDB.open('bloodline'), { onsuccess: ({ target }) => resolve(target.result), onerror: reject }))
      const bytes = await new Promise((resolve) => (db.transaction('project').objectStore('project').get('current').onsuccess = ({ target }) => resolve(target.result)))
      db.close()
      return !!bytes && JSON.parse(new TextDecoder().decode(bytes)).project.clips.length > 0
    })).toBe(true)
    // Nobody has used a finger since the page was opened.
    await page.reload()
    const click = async (control) => { const box = await control.boundingBox(); await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2) }
    await expect(named(page, 'Effects of Bass')).toBeAttached({ timeout: 30_000 })
    await click(named(page, 'Effects of Bass'))
    const close = named(page, 'Close the effects')
    const box = await close.boundingBox()
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height - 3)
    await expect(close).toHaveCount(0)
    await expect(named(page, 'Shift')).toBeAttached()
  })
})

test.describe('piano keys', () => {
  test.use({ viewport: { width: 1200, height: 900 } })

  test('a key sounds as long as a pen is on it', async ({ page }) => {
    await tap(page, named(page, 'Instrument track'))
    // A double tap on its empty lane begins a clip and opens its notes.
    const track = await named(page, 'Mute Instrument 1').boundingBox()
    for (let i = 0; i < 2; i++) await page.touchscreen.tap(600, track.y + 40)
    const keys = await page.getByRole('button', { name: 'Piano keys', exact: true }).or(page.getByLabel('Piano keys')).first().boundingBox()
    const [x, y] = [keys.x + 20, keys.y + keys.height / 2]
    const pen = (type, buttons) => cdp.send('Input.dispatchMouseEvent', { type, x, y, button: buttons ? 'left' : 'none', buttons, clickCount: 1, pointerType: 'pen' })
    // A key that sounds is lit.
    const shown = () => page.screenshot({ clip: { x: keys.x, y: y - 40, width: keys.width, height: 80 } })
    await pen('mouseMoved', 0)
    const quiet = await shown()
    await pen('mousePressed', 1)
    await expect.poll(async () => (await shown()).equals(quiet)).toBe(false)
    const lit = await shown()
    await page.waitForTimeout(900)
    expect((await shown()).equals(lit)).toBe(true)
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1, pointerType: 'pen' })
    await expect.poll(async () => (await shown()).equals(lit)).toBe(false)
  })
})

for (const [width, height] of [[768, 1024], [1024, 768]]) {
  test.describe(`tablet, ${width} by ${height}`, () => {
    test.use({ viewport: { width, height } })

    test('scrolls, zooms, moves a clip and mixes, and keeps it', async ({ page }, info) => {
      const clip = await named(page, 'Lead, audio clip on Lead, bar 9 beat 1 to bar 13 beat 1').boundingBox()
      await fingers(page, [[clip.x + 40, clip.y + 7], [clip.x + 40 - clip.width, clip.y + 7]])
      const moved = named(page, 'Lead, audio clip on Lead, bar 5 beat 1 to bar 9 beat 1')
      await expect(moved).toBeAttached()

      const volume = page.getByRole('slider', { name: 'Bass volume' })
      const was = await volume.getAttribute('aria-valuetext')
      const box = await volume.boundingBox()
      await fingers(page, [[box.x + box.width * 0.7, box.y + 18], [box.x + box.width * 0.3, box.y + 18]])
      await expect(volume).not.toHaveAttribute('aria-valuetext', was)
      const now = await volume.getAttribute('aria-valuetext')
      await tap(page, named(page, 'Mute Drums'))
      await expect(named(page, 'Mute Drums')).toHaveAttribute('aria-pressed', 'true')
      await scrollsAndZooms(page)
      await page.screenshot({ path: info.outputPath(`tablet-${width}.png`) })

      // The system's swipe from the edge can close the page at any time.
      await page.reload()
      await expect(moved).toBeAttached({ timeout: 30_000 })
      await expect(volume).toHaveAttribute('aria-valuetext', now)
      await expect(named(page, 'Mute Drums')).toHaveAttribute('aria-pressed', 'true')
    })

    test('a quick tap on the button beside the last one presses that one', async ({ page }) => {
      const [mute, solo] = [await named(page, 'Mute Bass').boundingBox(), await named(page, 'Solo Bass').boundingBox()]
      await page.touchscreen.tap(mute.x + mute.width / 2, mute.y + 10)
      await page.touchscreen.tap(solo.x + 5, solo.y + 10)
      await expect(named(page, 'Solo Bass')).toHaveAttribute('aria-pressed', 'true')
      await expect(named(page, 'Mute Bass')).toHaveAttribute('aria-pressed', 'true')
    })

    test('holding still opens the menu, and buttons stand in for keys', async ({ page }) => {
      const clip = await named(page, 'Lead, audio clip on Lead, bar 9 beat 1 to bar 13 beat 1').boundingBox()
      const at = { id: 0, x: clip.x + 40, y: clip.y + 7 }
      const cut = page.getByRole('button', { name: /^Cut/ }).or(page.getByRole('menuitem', { name: /^Cut/ }))
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
      await expect(cut).toBeAttached()
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await expect(cut).toBeAttached()
      await page.touchscreen.tap(clip.x + 40, clip.y + 300)
      await expect(cut).toHaveCount(0)

      // With Ctrl, dragging a clip leaves one where it was.
      const lead = page.getByRole('button', { name: /^Lead, audio clip/ })
      await expect(lead).toHaveCount(3)
      await tap(page, named(page, 'Ctrl'))
      await fingers(page, [[clip.x + 40, clip.y + 7], [clip.x + 40 - clip.width, clip.y + 7]])
      await expect(lead).toHaveCount(4)
      await tap(page, named(page, 'Search'))
      await expect(page.locator(':focus')).toHaveAttribute('aria-label', /Find a command/)
    })
  })
}

test.describe('phone, 390 by 844', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('plays, looks around and mixes, and changes no clip', async ({ page }, info) => {
    await scrollsAndZooms(page)
    const lead = page.getByRole('button', { name: /^Lead, audio clip/ })
    const names = await lead.evaluateAll((all) => all.map((x) => x.ariaLabel))
    const clip = await lead.first().boundingBox()
    await fingers(page, [[clip.x + 20, clip.y + 7], [clip.x + 20, clip.y - 60]])
    expect(await lead.evaluateAll((all) => all.map((x) => x.ariaLabel))).toEqual(names)
    await tap(page, named(page, 'Solo Bass'))
    await expect(named(page, 'Solo Bass')).toHaveAttribute('aria-pressed', 'true')
    await tap(page, page.getByRole('button', { name: /^Undo/ }))
    await expect(named(page, 'Solo Bass')).toHaveAttribute('aria-pressed', 'false')
    await tap(page, named(page, 'Play (Space)'))
    await expect(named(page, 'Pause (Space)')).toBeAttached()
    await page.screenshot({ path: info.outputPath('phone.png') })
    await tap(page, page.getByRole('button', { name: /^Stop/ }))
    await expect(named(page, 'Play (Space)')).toBeAttached()
  })
})
