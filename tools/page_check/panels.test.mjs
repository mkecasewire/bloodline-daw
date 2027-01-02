import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { ACCEPTED, LEFT_OUT, PANELS, controlFaults } from './panels.mjs'
import { contrast, textFaults, watchText } from './text.mjs'

const picture = (grey) => ({ width: 100, height: 100, rgba: Buffer.alloc(40000, grey) })
const text = (text, box, more) => ({ text, full: box, wanted: box, shown: box, colour: '#000000', cut: false, off: false, ...more })

test('black on white has the contrast 21, and each theme asks for its own', () => {
  assert.equal(contrast([0, 0, 0], [255, 255, 255]), 21)
  const grey = [text('grey', [10, 10, 40, 20], { colour: '#6c6c6c' })]
  assert.deepEqual(textFaults(grey, picture(255), 4.5), [])
  assert.deepEqual(textFaults(grey, picture(255), 7), ['Hard to read: "grey", 5.3 to 1'])
})

test('what cannot be used now needs less contrast, but not none', () => {
  const run = (colour) => [text('later', [10, 10, 40, 20], { off: true, colour })]
  assert.deepEqual(textFaults(run('#888888'), picture(255), 4.5), [])
  assert.deepEqual(textFaults(run('#bbbbbb'), picture(255), 4.5), ['Hard to read: "later", 1.9 to 1'])
})

test('a text that is cut, outside or under another is a fault, and one beside another is not', () => {
  assert.deepEqual(textFaults([
    text('cut', [10, 10, 40, 20], { full: [10, 10, 50, 20] }),
    text('out', [80, 30, 100, 40], { wanted: [80, 30, 130, 40], full: [80, 30, 130, 40] }),
    text('low', [10, 50, 40, 60], { cut: true }),
    text('one', [10, 70, 40, 80]), text('two', [30, 72, 60, 82]), text('three', [60, 72, 90, 82]),
  ], picture(255), 4.5), ['Cut off above or below: "low"', 'Cut off: "cut"', 'Outside the window: "out"', 'Over each other: "one" and "two"'])
})

test('the overhang of the J in Junebug fits at both scales but a shorter clip still cuts it', () => {
  for (const scale of [1, 2]) {
    class Ink {
      canvas = { width: 100, height: 100 }
      textAlign = 'left'
      fillStyle = '#000000'
      getTransform() { return { a: scale, d: scale, e: 0, f: 0 } }
      measureText() { return { actualBoundingBoxLeft: 2, actualBoundingBoxRight: 36, actualBoundingBoxAscent: 9, actualBoundingBoxDescent: 3 } }
      rect() {}
      clip() {}
      fillText() {}
    }
    const page = {}
    new Function('window', 'document', 'CanvasRenderingContext2D', `(${watchText})()`)(page, { querySelectorAll: () => [] }, Ink)
    const check = (left, width) => {
      const ink = new Ink()
      ink.rect(left, 0, width, 25)
      ink.clip()
      ink.fillText('Junebug', 5, 15)
      return textFaults(page.watchedText.runs.splice(0), picture(255), 4.5)
    }
    assert.deepEqual(check(5, 40), [])
    assert.deepEqual(check(8, 40), ['Cut off: "Junebug"'])
    assert.deepEqual(check(5, 30), ['Cut off: "Junebug"'])
  }
})

test('painting a part of the page again neither cuts a text at its edge nor shows one behind a panel', () => {
  class Ink {
    canvas
    textAlign = 'left'
    fillStyle = '#ffffff'
    constructor(canvas) { this.canvas = canvas }
    getTransform() { return { a: 1, d: 1, e: 0, f: 0 } }
    measureText() { return { actualBoundingBoxLeft: 0, actualBoundingBoxRight: 30, actualBoundingBoxAscent: 9, actualBoundingBoxDescent: 3 } }
  }
  for (const name of ['save', 'restore', 'beginPath', 'rect', 'roundRect', 'clip', 'clearRect', 'fillRect', 'fill', 'fillText']) Ink.prototype[name] = () => {}
  const canvases = [{ width: 100, height: 100 }, { width: 100, height: 100 }], page = {}
  new Function('window', 'document', 'CanvasRenderingContext2D', `(${watchText})()`)(page, { querySelectorAll: () => canvases }, Ink)
  const [below, above] = canvases.map((canvas) => new Ink(canvas))
  const files = () => {
    below.clearRect(0, 0, 100, 100)
    below.fillRect(0, 0, 100, 100)
    below.fillText('0:01.5', 10, 20)
    below.fillText('0:04.2', 10, 60)
  }
  files()
  // A panel on the canvas above covers the second one.
  above.fillRect(0, 40, 100, 40)
  const seen = () => page.watchedText.runs.map(({ text, shown }) => [text, shown])
  assert.deepEqual(seen(), [['0:01.5', [10, 11, 40, 23]]])
  below.save()
  below.beginPath()
  below.rect(25, 0, 20, 100)
  below.clip()
  files()
  below.restore()
  assert.deepEqual(seen(), [['0:01.5', [10, 11, 40, 23]]])
  // The whole page again, without the panel.
  files()
  assert.deepEqual(seen(), [['0:01.5', [10, 11, 40, 23]], ['0:04.2', [10, 51, 40, 63]]])
})

test('every command that opens a panel has a line, or a reason why not', async () => {
  const source = await readFile(new URL('../../app/commands.blood', import.meta.url), 'utf8')
  const commands = [...source.matchAll(/Command \{ name: "([^"$]+)"/g)].map(([, name]) => name)
  const opened = new Set(PANELS.flatMap(({ open }) => open))
  const missing = commands.filter((name) => (name.endsWith('…') || /^(Add effect|Use instrument): /.test(name)) && !opened.has(name) && !(name in LEFT_OUT))
  assert.deepEqual(missing, [], 'Add each to PANELS or LEFT_OUT in tools/page_check/panels.mjs')
  assert.equal(new Set(PANELS.map(({ name }) => name)).size, PANELS.length)
  for (const reason of [...Object.values(LEFT_OUT), ...ACCEPTED.map(([, why]) => why)]) assert(reason)
})

test('two buttons over each other are caught as an overlap fault', () => {
  const viewport = { w: 1024, h: 768 }
  const controls = [
    { id: 1, label: 'Other parts', rect: [600, 100, 700, 124] },
    { id: 2, label: 'Change notes…', rect: [680, 104, 780, 128] },
  ]
  const faults = controlFaults(controls, viewport, 'note editor')
  assert.equal(faults.length, 1)
  assert.match(faults[0], /^Controls overlap: "Other parts"/)
  assert.match(faults[0], /"Change notes…"/)
  assert.match(faults[0], /overlap 20x20 px/)
})

test('a control partly outside its panel or outside the window is caught', () => {
  const viewport = { w: 1024, h: 768 }
  const controls = [
    { id: 1, label: 'Cut edge', rect: [280, 50, 320, 74], panel: { label: 'Tool row', rect: [0, 0, 300, 100] } },
    { id: 2, label: 'Off right', rect: [1010, 50, 1050, 74] },
  ]
  const faults = controlFaults(controls, viewport, 'note editor')
  assert.equal(faults.length, 2)
  assert.ok(faults.some((f) => f.startsWith('Control outside panel: "Cut edge"')))
  assert.ok(faults.some((f) => f.startsWith('Control outside window: "Off right"')))
})

test('a control smaller than 18x18 px is caught', () => {
  const viewport = { w: 1024, h: 768 }
  const controls = [
    { id: 1, label: 'Tiny box', rect: [10, 10, 26, 26] },
    { id: 2, label: 'Too short', rect: [40, 10, 60, 24] },
    { id: 3, label: 'Just enough', rect: [80, 10, 98, 28] },
  ]
  const faults = controlFaults(controls, viewport, 'mixer')
  assert.equal(faults.length, 2)
  assert.ok(faults.some((f) => f.startsWith('Control too small: "Tiny box" (16x16 px')))
  assert.ok(faults.some((f) => f.startsWith('Control too small: "Too short" (20x14 px')))
})

test('touching controls, nested controls, and hidden controls are not false positives', () => {
  const viewport = { w: 1024, h: 768 }
  const controls = [
    { id: 1, label: 'Left', rect: [10, 10, 60, 34] },
    { id: 2, label: 'Right', rect: [60, 10, 110, 34] },
    { id: 3, label: 'Edge touch 1px', rect: [109, 10, 160, 34] },
    { id: 4, label: 'Parent', rect: [10, 60, 200, 120] },
    { id: 5, label: 'Child', rect: [20, 70, 80, 100], ancestorIds: [4] },
    { id: 6, label: 'Hidden', rect: [10, 10, 15, 15], hidden: true },
    { id: 7, label: 'Zero', rect: [10, 10, 10, 30] },
  ]
  assert.deepEqual(controlFaults(controls, viewport, 'arrangement'), [])
})

test('a control inside a strip or card container is ignored against it, but overlapping siblings inside are caught', () => {
  const viewport = { w: 1024, h: 768 }
  const controls = [
    { id: 1, label: 'Chords', rect: [130, 100, 260, 600], container: true },
    { id: 2, label: 'Chords pan', rect: [140, 200, 250, 224] },
    { id: 3, label: 'Chords mute', rect: [230, 204, 258, 228] },
    { id: 4, label: 'Amp', rect: [300, 500, 500, 528], container: true },
    { id: 5, label: 'On', rect: [450, 503, 494, 525] },
  ]
  const faults = controlFaults(controls, viewport, 'mixer')
  assert.equal(faults.length, 1)
  assert.match(faults[0], /^Controls overlap: "Chords pan"/)
  assert.match(faults[0], /"Chords mute"/)
})

test('wrapped multi-line links are compared by their separate line rects', () => {
  const viewport = { w: 1024, h: 768 }
  const noOverlap = [
    {
      id: 1,
      label: 'First song',
      rect: [100, 100, 220, 118],
      rects: [[100, 100, 220, 118]],
    },
    {
      id: 2,
      label: 'Keyboard and mouse shortcuts',
      rect: [100, 100, 320, 138],
      rects: [[230, 100, 320, 118], [100, 120, 260, 138]],
    },
  ]
  assert.deepEqual(controlFaults(noOverlap, viewport, 'what is new'), [])

  const realOverlap = [
    noOverlap[0],
    {
      id: 2,
      label: 'Keyboard and mouse shortcuts',
      rect: [100, 100, 320, 138],
      rects: [[180, 100, 320, 118], [100, 120, 260, 138]],
    },
  ]
  const faults = controlFaults(realOverlap, viewport, 'what is new')
  assert.equal(faults.length, 1)
  assert.match(faults[0], /overlap 40x18 px/)
})
