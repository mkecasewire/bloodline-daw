import assert from 'node:assert/strict'
import test from 'node:test'
import { aim, gestures, grip, landing, HOLD_MS, PALM, ZONE } from './blood-ui/touch.js'

const { hold, scroll, sideways, upright, press, pad } = ZONE
// [type, id, x, y, time, more]
const run = (events) => {
  const step = gestures()
  return events.flatMap(([type, id, x, y, t, more]) => step({ type, id, x, y, t, ...more })).map((a) => a.map((v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)))
}
const names = (events) => run(events).map(([name]) => name)
const pen = { pen: true, zone: hold }

const cases = {
  'a tap presses where the finger landed': [
    [['down', 1, 10, 10, 0, { zone: scroll }], ['move', 1, 14, 12, 20], ['up', 1, 15, 12, 60]],
    [['down', 10, 10], ['up', 10, 10]],
  ],
  'a second tap close by is in the same place': [
    [['down', 1, 10, 10, 0, { zone: scroll }], ['up', 1, 10, 10, 50], ['down', 2, 25, 20, 200, { zone: scroll }], ['up', 2, 25, 20, 250]],
    [['down', 10, 10], ['up', 10, 10], ['down', 10, 10], ['up', 10, 10]],
  ],
  'on something to move it takes hold from where it landed': [
    [['down', 1, 10, 10, 0, { zone: hold }], ['move', 1, 30, 10, 20], ['move', 1, 40, 12, 40], ['up', 1, 40, 12, 60]],
    [['down', 10, 10], ['move', 30, 10], ['move', 40, 12], ['up', 40, 12]],
  ],
  'elsewhere it scrolls, and rests before it is lifted': [
    [['down', 1, 50, 50, 0, { zone: scroll }], ['move', 1, 30, 50, 20], ['move', 1, 25, 45, 40], ['up', 1, 25, 45, 300]],
    [['scroll', 30, 50, -20, 0], ['scroll', 25, 45, -5, -5]],
  ],
  'on a level slider sideways moves it': [
    [['down', 1, 50, 50, 0, { zone: sideways }], ['move', 1, 62, 52, 20], ['up', 1, 62, 52, 40]],
    [['down', 50, 50], ['move', 62, 52], ['up', 62, 52]],
  ],
  'a second finger that arrives late zooms, and presses nothing': [
    [['down', 1, 100, 50, 0, { zone: scroll }], ['down', 2, 200, 50, 300, { zone: hold }], ['move', 2, 250, 50, 320], ['up', 1, 100, 50, 340], ['up', 2, 250, 50, 600]],
    [['scroll', 175, 50, 25, 0], ['zoom', 175, 50, 1.5]],
  ],
  'two fingers side by side scroll without a zoom': [
    [['down', 1, 100, 50, 0, { zone: scroll }], ['down', 2, 200, 50, 10, { zone: scroll }], ['move', 1, 110, 50, 20], ['move', 2, 210, 50, 30]],
    [['scroll', 155, 50, 5, 0], ['scroll', 160, 50, 5, 0]],
  ],
  'after one of two is lifted the other goes on scrolling': [
    [['down', 1, 100, 50, 0, { zone: hold }], ['down', 2, 200, 50, 10, { zone: hold }], ['up', 1, 100, 50, 50], ['move', 2, 200, 40, 70], ['up', 2, 200, 40, 400]],
    [['scroll', 200, 40, 0, -10]],
  ],
  'a second finger changes nothing while one holds something': [
    [['down', 1, 10, 10, 0, { zone: hold }], ['move', 1, 30, 10, 20], ['down', 2, 200, 50, 30, { zone: hold }], ['move', 2, 240, 50, 40], ['up', 2, 240, 50, 50], ['move', 1, 50, 10, 60], ['up', 1, 50, 10, 80]],
    [['down', 10, 10], ['move', 30, 10], ['move', 50, 10], ['up', 50, 10]],
  ],
  'held still it opens the menu, and lifting it does nothing more': [
    [['down', 1, 10, 10, 0, { zone: hold }], ['move', 1, 13, 10, 200], ['time', 0, 0, 0, HOLD_MS], ['move', 1, 90, 10, 600], ['up', 1, 90, 10, 700]],
    [['menu', 10, 10]],
  ],
  'a piano key sounds at once and as long as it is held': [
    [['down', 1, 10, 10, 0, { zone: press }], ['time', 0, 0, 0, HOLD_MS], ['up', 1, 10, 10, 900]],
    [['down', 10, 10], ['up', 10, 10]],
  ],
  'a pad sounds at once, and opens its menu when it is held': [
    [['down', 1, 10, 10, 0, { zone: pad }], ['time', 0, 0, 0, HOLD_MS], ['up', 1, 10, 10, 900]],
    [['down', 10, 10], ['cancel'], ['menu', 10, 10]],
  ],
  'when the system takes a finger away, what it held goes back': [
    [['down', 1, 10, 10, 0, { zone: hold }], ['move', 1, 30, 10, 20], ['cancel', 1, 0, 0, 30], ['up', 1, 30, 10, 40]],
    [['down', 10, 10], ['move', 30, 10], ['cancel']],
  ],
  'a pen presses at once, also where a finger scrolls': [
    [['down', 1, 10, 10, 0, { ...pen, zone: scroll }], ['move', 1, 12, 10, 20, pen], ['up', 1, 12, 10, 40, pen]],
    [['down', 10, 10], ['move', 12, 10], ['up', 12, 10]],
  ],
  'a pen holds down a piano key as long as a finger does': [
    [['down', 1, 10, 10, 0, { pen: true, zone: press }], ['time', 0, 0, 0, HOLD_MS], ['up', 1, 10, 10, 900, pen]],
    [['down', 10, 10], ['up', 10, 10]],
  ],
  'a pen held still opens the menu': [
    [['down', 1, 10, 10, 0, pen], ['time', 0, 0, 0, HOLD_MS], ['up', 1, 10, 10, 700, pen]],
    [['down', 10, 10], ['cancel'], ['menu', 10, 10]],
  ],
  'a palm beside the pen does nothing, before and after': [
    [['down', 5, 300, 300, 0, { zone: scroll }], ['down', 1, 10, 10, 20, pen], ['move', 5, 340, 300, 40], ['down', 6, 320, 300, 50, { zone: scroll }], ['move', 6, 380, 300, 60], ['up', 1, 10, 10, 70, pen], ['up', 6, 380, 300, 80], ['up', 5, 340, 300, 90], ['down', 7, 300, 300, 500, { zone: scroll }], ['up', 7, 300, 300, 540]],
    [['down', 10, 10], ['up', 10, 10]],
  ],
  'a wide touch is a palm': [
    [['down', 1, 10, 10, 0, { zone: hold, wide: PALM + 1 }], ['move', 1, 90, 10, 20], ['up', 1, 90, 10, 60]],
    [],
  ],
}
for (const [name, [events, actions]] of Object.entries(cases)) test(name, () => assert.deepEqual(run(events), actions))

test('a second tap on the control beside the first one presses that one', () => {
  // Two buttons that meet at x 24.
  const step = gestures((a, b) => a.x < 24 !== b.x < 24)
  const taps = [[10, 0], [22, 200], [30, 400]].flatMap(([x, t]) => [{ type: 'down', id: t, x, y: 10, t, zone: hold }, { type: 'up', id: t, x, y: 10, t: t + 50 }])
  assert.deepEqual(taps.flatMap(step).map(([, x]) => x), [10, 10, 10, 10, 30, 30])
})

test('a slider leaves the other direction to scrolling', () => {
  const moved = (zone, x, y) => names([['down', 1, 50, 50, 0, { zone }], ['move', 1, 50 + x, 50 + y, 20]])
  assert.deepEqual(moved(sideways, 0, 20), ['scroll'])
  assert.deepEqual(moved(upright, 0, 20), ['down', 'move'])
  assert.deepEqual(moved(upright, 20, 0), ['scroll'])
})

test('a finger lifted while it scrolls throws the view', () => {
  const [, , last] = run([['down', 1, 100, 50, 0, { zone: scroll }], ['move', 1, 80, 50, 20], ['move', 1, 60, 50, 40], ['up', 1, 60, 50, 50]])
  assert.equal(last[0], 'throw')
  assert.ok(last[3] < -0.5 && last[4] === 0)
})

test('after everything was lifted the next tap counts again', () => {
  assert.deepEqual(names([
    ['down', 1, 10, 10, 0, { zone: hold }], ['down', 2, 90, 10, 10, { zone: hold }], ['down', 3, 200, 10, 15, { zone: hold }],
    ['up', 2, 90, 10, 20], ['up', 1, 10, 10, 30], ['up', 3, 200, 10, 700],
    ['down', 4, 10, 10, 1000, { zone: hold }], ['up', 4, 10, 10, 1050],
  ]), ['down', 'up'])
})

const control = (left, top, w, h, more) => ({ rect: [left, top, w, h], value: '', over: false, ...more })
const at = (controls, x, y) => { const p = aim(controls, x, y); return [p.x, p.y] }

test('a finger 15 pixels beside a close mark presses it, and one further away does not', () => {
  const close = control(100, 100, 22, 20)
  for (const [x, y] of [[85, 110], [137, 110], [111, 85], [111, 135]]) {
    const [a, b] = at([close], x, y)
    assert.ok(a >= 100 && a < 122 && b >= 100 && b < 120, `${x} ${y}`)
  }
  assert.deepEqual(at([close], 80, 110), [80, 110])
})

test('between two buttons the nearest one gets the finger, and what was hit itself keeps it', () => {
  const [mute, solo] = [control(100, 100, 24, 24), control(134, 100, 24, 24)]
  assert.deepEqual(at([mute, solo], 127, 110), [123, 110])
  assert.deepEqual(at([mute, solo], 131, 110), [135, 110])
  assert.deepEqual(at([mute, solo], 134.5, 110), [134.5, 110])
  // A wide control beside them keeps its own edge, also one that lies over the page.
  assert.deepEqual(at([mute, control(126, 90, 300, 60)], 127, 110), [127, 110])
  assert.deepEqual(at([mute, control(90, 60, 300, 60, { over: true })], 127, 110), [127, 110])
})

test('a finger on a menu over a slider stays where it is, and one on the slider itself moves its handle', () => {
  const slider = control(100, 100, 200, 20, { value: '\u0001slider\u0001\u0001\u0001\u00010.75' })
  const menu = control(120, 90, 160, 40, { over: true })
  assert.deepEqual(landing([slider], false, 150, 110), { x: 250, y: 110 })
  for (const modal of [false, true]) assert.deepEqual(landing([slider, menu], modal, 150, 110), { x: 150, y: 110 })
})

test('a track header gives way to the small buttons in it, for 40 pixels each way', () => {
  const controls = [control(0, 80, 248, 66), control(100, 100, 24, 24)]
  assert.deepEqual(at(controls, 131, 112), [123, 112])
  assert.deepEqual(at(controls, 133, 112), [133, 112])
  assert.deepEqual(at(controls, 112, 93), [112, 101])
  // Clips have ends that the app widens by itself.
  assert.deepEqual(at([control(100, 100, 24, 24, { value: '\u0001clip' })], 127, 112), [127, 112])
})

test('a drag soon after a tap is no double click', () => {
  const tap = [['down', 1, 10, 10, 0, { zone: hold }], ['up', 1, 10, 10, 50]]
  const drag = (t) => [['down', 2, 10, 10, t, { zone: hold }], ['move', 2, 30, 10, t + 50]]
  assert.deepEqual(names([...tap, ...drag(200)]), ['down', 'up', 'cancel', 'down', 'move'])
  assert.deepEqual(names([...tap, ...drag(600)]), ['down', 'up', 'down', 'move'])
})

test('a finger on a slider that goes to the press takes its handle, and other sliders stay where it landed', () => {
  const rect = [100, 20, 200, 22]
  assert.equal(grip({ rect, value: '\u0001slider\u000125\u0001-12 dB\u0001\u00010.25' }, 280), 150)
  assert.equal(grip({ rect, value: '\u0001slider\u0001100\u00016 dB\u0001\u00011' }, 120), 300 - 1 / 16)
  assert.equal(grip({ rect, value: '\u0001slider\u000125\u0001C\u0001Moves it.' }, 280), 280)
  assert.equal(grip({ rect }, 280), 280)
})
