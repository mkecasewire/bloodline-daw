// What moving through a list paints, with the built app (node tools/build.mjs app) and a small canvas made here.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { EDIT_OP, EV } from './blood-ui/abi.js'
import { renderer } from './blood-ui/render.js'
import { openWindow } from './blood-ui/window.js'

// Only a browser has it; the icons are painted with it.
globalThis.Path2D ??= class {}

const [W, H] = [1440, 900]
const DOWN = 63233
// The height of a row. One that lies between two pixels reaches into one more.
const ROW = 24, SEARCH_ROW = 28
const app = await WebAssembly.compile(await readFile(new URL('../dist/app.wasm', import.meta.url)))

/** A canvas of coloured pixels. A text is a block with a colour of its own; lines are left out. */
function canvas() {
  const pixels = new Uint32Array(W * H), inks = new Map([['', 0]])
  let clip = [0, 0, W, H], shape = null, touched = 0
  const kept = []
  const inkOf = (name) => inks.get(name) ?? inks.set(name, [...name].reduce((sum, c) => Math.imul(sum ^ c.charCodeAt(0), 0x01000193), 0x811c9dc5) >>> 0).get(name)
  const box = (x, y, w, h) => [Math.max(clip[0], Math.round(x)), Math.max(clip[1], Math.round(y)), Math.min(clip[2], Math.round(x + w)), Math.min(clip[3], Math.round(y + h))]
  const fill = (ink, ...area) => {
    const [left, top, right, bottom] = box(...area)
    for (let y = top; y < bottom && left < right; y++) pixels.fill(ink, y * W + left, y * W + right)
    if (left < right && top < bottom) touched++
  }
  const context = {
    canvas: { style: {} }, pixels, fillStyle: '',
    /** How many shapes and texts were painted since the last time. */
    painted() { const now = touched; touched = 0; return now },
    save() { kept.push([clip, context.fillStyle]) },
    restore() { [clip, context.fillStyle] = kept.pop() },
    beginPath() { shape = null },
    rect(...area) { shape = area },
    clip() { if (shape) clip = box(...shape) },
    clearRect(...area) { fill(0, ...area) },
    fillRect(...area) { fill(inkOf(context.fillStyle), ...area) },
    fillText(text, x, y) { fill(inkOf(context.fillStyle + text), x, y - 8, 5 * text.length, 10) },
    createLinearGradient: () => ({ addColorStop() {} }),
    measureText: (text) => ({
      width: 5 * text.length, actualBoundingBoxLeft: 0, actualBoundingBoxAscent: 8, actualBoundingBoxRight: 5 * text.length, actualBoundingBoxDescent: 2,
      fontBoundingBoxAscent: 10, fontBoundingBoxDescent: 3,
    }),
  }
  return new Proxy(context, { get: (own, name) => own[name] ?? (() => {}) })
}

/** The four canvases of a page and what paints a frame on them. */
async function page() {
  const [base, baseInk, over, overlayInk] = [canvas(), canvas(), canvas(), canvas()]
  const element = (ink) => ({ cloneNode: () => ({ getContext: () => ink }), replaceWith() {} })
  const [, draw] = await renderer(element(base), () => {}, element(over))
  return { below: [base, baseInk], above: [over, overlayInk], paint: (frame) => draw(frame, W, H, 1, { baseInk, overlayInk }) }
}

/** The app with a song of a template, and its page. */
async function song() {
  const ui = await openWindow(app, W, H, true)
  let now = 0
  const shown = await page()
  const step = (...event) => {
    const frame = ui.step(now += 16, ...event)
    shown.paint(frame)
    return frame
  }
  step()
  assert(ui.exports.app_template(ui.handle, 2))
  step()
  // The window of the search and its lines come and go over a few frames.
  const rest = () => { for (let i = 0; i < 40; i++) step() }
  const find = (text) => {
    step(EV.key, 1, 107)
    rest()
    const { focus } = step()
    assert(ui.edit(now, focus, EDIT_OP.type, 0, 0, text))
    rest()
  }
  const press = (name) => {
    const [x, y, w, h] = step().controls.find((c) => c.name === name).rect
    const at = [Math.round(16 * (x + w / 2)), Math.round(16 * (y + h / 2))]
    for (const type of [EV.move, EV.down, EV.up]) step(type, 0, ...at)
    return step()
  }
  const wheel = (...turn) => {
    assert(ui.exports.app_wheel(ui.handle, 700, 500, ...turn))
    return step()
  }
  return { shown, step, rest, find, press, wheel }
}

/** Checks that every canvas looks as if this frame had been the first one. Returns how much that paints. */
async function looksNew(shown, frame) {
  const fresh = await page()
  fresh.paint(frame)
  // Only what the page shows: a canvas with nothing to show is hidden.
  for (const [at, ink] of [...shown.below, ...shown.above].entries()) {
    const other = [...fresh.below, ...fresh.above][at]
    assert.equal(ink.canvas.style.display, other.canvas.style.display)
    if (ink.canvas.style.display !== 'none') assert.equal(ink.pixels.findIndex((p, i) => p !== other.pixels[i]), -1, 'canvas ' + at)
  }
  return fresh.below[1].painted()
}

/** Moves the mark a few times. In the list no more than two rows are painted, and nothing of the page below it, unless that shows
 * what was chosen. */
async function moves(shown, move, { alone = true, row = ROW, rest = () => {} } = {}) {
  const untouched = 0xdeadbeef, { pixels } = shown.above[1]
  shown.below.forEach((ink) => ink.painted())
  for (let i = 0; i < 4; i++) {
    const before = pixels.slice()
    // So that what is painted over with the same colours shows too.
    pixels.fill(untouched)
    const frame = move(i)
    const lines = Array.from({ length: H }, (_, y) => y).filter((y) => pixels.subarray(y * W, (y + 1) * W).some((p) => p !== untouched))
    pixels.forEach((p, at) => { if (p === untouched) pixels[at] = before[at] })
    assert(lines.length > 0 && lines.length <= 2 * (row + 1), `${lines.length} lines of pixels were painted`)
    if (alone) assert.deepEqual(shown.below.map((ink) => ink.painted()), [0, 0], 'The page below stays')
    await looksNew(shown, frame)
    rest()
  }
}

test('moving the mark in the search paints two rows', async () => {
  const { shown, step, rest, find } = await song()
  find('syn')
  await moves(shown, () => step(EV.key, 0, DOWN), { row: SEARCH_ROW, rest })
})

test('moving through a menu paints two rows', async () => {
  const { shown, step, press } = await song()
  const { controls } = press('Project menu')
  const [x, y] = controls.find((c) => c.name === 'New project').rect
  const over = (row) => step(EV.move, 0, 16 * (x + 40), Math.round(16 * (y + ROW * row + 10)))
  over(0)
  await moves(shown, (i) => over(i % 2 ? 0 : 1))
})

test('trying one sound after another paints two rows of the list', async () => {
  const { shown, step, rest, press, find } = await song()
  press('Keys')
  find('Find a sound')
  step(EV.key, 0, 13)
  for (let i = 0; i < 3; i++) step(EV.key, 0, DOWN)
  // PoraUI fades the mark out of a line and into the next one.
  rest()
  await moves(shown, () => step(EV.key, 0, DOWN), { alone: false, rest })
})

test('a view that scrolls or is zoomed looks as if all of it were painted', async (t) => {
  // A frame here takes as long as in the browser.
  let time = 0
  t.mock.method(performance, 'now', () => time)
  const { shown, wheel } = await song()
  wheel(0, -90, 8)
  for (const turn of [[60, 0, 0], [37, 0, 0], [0, 40, 0], [0, -25, 0], [0, 30, 8], [-33, 0, 0]]) for (let i = 0; i < 3; i++) {
    shown.below[1].painted()
    time += 16
    const frame = wheel(...turn)
    const count = shown.below[1].painted()
    const whole = await looksNew(shown, frame)
    assert(count < 0.9 * whole, `What stands still is not painted: ${count} of ${whole}`)
  }
  shown.below[1].painted()
  time += 200
  const count = (wheel(0, 0, 0), shown.below[1].painted())
  assert.equal(count, await looksNew(shown, wheel(0, 0, 0)), 'All of it is painted once more when it is still')
})
