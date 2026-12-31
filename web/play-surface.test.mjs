// The surface to play on, with made-up fingers and a mouse.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createLivePlay } from './live-play.js'
import { REST_MS } from './play-surface.js'

// A surface of ten keys of 40 pixels, from middle C on, in rows of 40 pixels a fourth apart, 100 pixels from the top. `each` is
// whether the instrument bends its notes on their own.
function rig(t, { snap = false, modulation = false, each = true } = {}) {
  const names = ['window', 'document', 'navigator']
  const before = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name))
  const window = new EventTarget()
  const document = Object.assign(new EventTarget(), { hidden: false })
  const globals = [window, document, {}]
  names.forEach((name, i) => Object.defineProperty(globalThis, name, { configurable: true, value: globals[i] }))
  const said = []
  const place = ({ clientX: x, clientY: y }, row = y) => {
    if (x < 0 || x >= 400 || y < 100 || y >= 200) return null
    const low = 60 + 5 * Math.floor((row - 100) / 40)
    return { pitch: low + Math.floor(x / 40), place: low + x / 40 - 0.5, velocity: 0.5, snap, modulation, x, y }
  }
  const live = createLivePlay({
    context: { currentTime: 0 },
    play: (track, pitch, velocity, on) => said.push(`${on ? 'on' : 'off'} ${track} ${pitch}`),
    express: (track, pitch, bend, brightness, pressure) => said.push(`bend ${pitch} ${bend.toFixed(2)} ${pressure.toFixed(2)}`),
    wheels: (track, bend, value, pressure) => said.push(`wheels ${bend.toFixed(2)} ${value.toFixed(2)} ${pressure.toFixed(2)}`),
    repeat: {}, onNote() {}, onWheels() {}, onKeys() {}, onDevices() {}, report() {},
    surface: { element: { contains: () => true, setPointerCapture() {} }, at: place },
  })
  t.after(() => {
    live.close()
    names.forEach((name, i) => (before[i] ? Object.defineProperty(globalThis, name, before[i]) : delete globalThis[name]))
  })
  live.setTrack(3, each)
  live.useSurface(1)
  // Returns whether the UI host does not see it.
  function point(type, pointerId, clientX, clientY, more) {
    const event = Object.assign(new Event(type, { cancelable: true }), { pointerId, clientX, clientY, pointerType: 'touch', button: 0, buttons: 1, ...more })
    window.dispatchEvent(event)
    return event.cancelBubble
  }
  return { live, window, document, point, take: () => said.splice(0) }
}

test('two fingers bend their own notes, and each ends only its own', (t) => {
  const { point, take } = rig(t)
  assert.equal(point('pointerdown', 1, 20, 110), true)
  point('pointerdown', 2, 180, 110)
  assert.deepEqual(take(), ['bend 60 0.00 0.00', 'on 3 60', 'bend 64 0.00 0.00', 'on 3 64'])
  point('pointermove', 1, 60, 110)
  point('pointermove', 2, 160, 146)
  // Up and down presses harder, also in another row.
  assert.deepEqual(take(), ['bend 60 1.00 0.00', 'bend 64 -0.50 0.50'])
  point('pointerup', 1, 60, 110)
  assert.deepEqual(take(), ['off 3 60'])
  point('pointermove', 2, 180, 110)
  point('pointercancel', 2, 180, 110)
  assert.deepEqual(take(), ['bend 64 0.00 0.00', 'off 3 64'])
})

test('two fingers on the same pitch hold it until the last one goes', (t) => {
  const { point, take } = rig(t)
  point('pointerdown', 1, 220, 110)
  point('pointerdown', 2, 20, 150)
  take()
  point('pointerup', 2, 20, 150)
  assert.deepEqual(take(), [])
  point('pointerup', 1, 220, 110)
  assert.deepEqual(take(), ['off 3 65'])
})

test('a finger that leaves the surface ends its note for good, and stays away from the rest of the page', (t) => {
  const { point, take } = rig(t)
  point('pointerdown', 1, 20, 110)
  take()
  assert.equal(point('pointermove', 1, 20, 90), true)
  assert.deepEqual(take(), ['off 3 60'])
  assert.equal(point('pointermove', 1, 20, 110), true)
  assert.equal(point('pointerup', 1, 20, 110), true)
  assert.deepEqual(take(), [])
  // One that began elsewhere belongs to the page, also over the keys.
  assert.equal(point('pointerdown', 4, 20, 50), false)
  assert.equal(point('pointermove', 4, 20, 110), false)
  assert.deepEqual(take(), [])
})

test('no note hangs when the page loses the focus or is hidden, the panel closes, its keys move, or another track is chosen', (t) => {
  const { live, window, document, point, take } = rig(t)
  const ways = [
    () => window.dispatchEvent(new Event('blur')),
    () => {
      document.hidden = true
      document.dispatchEvent(new Event('visibilitychange'))
    },
    () => live.useSurface(2),
    () => live.useSurface(0),
    () => live.setTrack(4, true),
    () => live.setTrack(0),
    () => live.releaseAll(),
    () => live.close(),
  ]
  ways.forEach((end, i) => {
    live.setTrack(3, true)
    live.useSurface(1)
    const [one, two] = [10 * i + 1, 10 * i + 2]
    point('pointerdown', one, 20, 110)
    point('pointerdown', two, 100, 110)
    take()
    end()
    assert.deepEqual(take().sort(), ['off 3 60', 'off 3 62'], String(end))
    // The fingers are still down, and move and leave.
    point('pointermove', one, 60, 110)
    point('pointerup', one, 60, 110)
    point('pointerup', two, 100, 110)
    assert.deepEqual(take(), [])
  })
})

test('the mouse plays one note, which ends even if its button went up unseen', (t) => {
  const { point, take } = rig(t)
  const mouse = { pointerType: 'mouse' }
  assert.equal(point('pointerdown', 1, 20, 110, { ...mouse, button: 2 }), false)
  point('pointerdown', 1, 20, 110, mouse)
  point('pointermove', 1, 60, 110, mouse)
  assert.deepEqual(take(), ['bend 60 0.00 0.00', 'on 3 60', 'bend 60 1.00 0.00'])
  assert.equal(point('pointermove', 1, 80, 110, { ...mouse, buttons: 0 }), false)
  assert.deepEqual(take(), ['off 3 60'])
})

test('Snap starts in tune, glides while the finger moves, and settles on the key under it', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { point, take } = rig(t, { snap: true })
  point('pointerdown', 1, 30, 110)
  assert.deepEqual(take(), ['bend 60 0.00 0.00', 'on 3 60'])
  // It trembles, and then slides.
  point('pointermove', 1, 33, 110)
  assert.deepEqual(take(), [])
  point('pointermove', 1, 40, 110)
  point('pointermove', 1, 90, 110)
  assert.deepEqual(take(), ['bend 60 1.25 0.00'])
  for (let i = 0; i < 20; i++) t.mock.timers.tick(i ? 10 : REST_MS)
  assert.equal(take().at(-1), 'bend 60 2.00 0.00')
  point('pointermove', 1, 110, 110)
  point('pointermove', 1, 130, 110)
  assert.deepEqual(take(), ['bend 60 2.50 0.00'])
  point('pointerup', 1, 130, 110)
  t.mock.timers.tick(1000)
  assert.deepEqual(take(), ['off 3 60'])
})

test('modulation is that of the finger that moved furthest, and goes with the last one', (t) => {
  const { point, take } = rig(t, { modulation: true })
  point('pointerdown', 1, 20, 110)
  point('pointerdown', 2, 100, 110)
  take()
  point('pointermove', 1, 20, 146)
  point('pointermove', 2, 100, 132)
  assert.deepEqual(take(), ['wheels 0.00 0.50 0.00'])
  point('pointerup', 1, 20, 146)
  point('pointerup', 2, 100, 132)
  assert.deepEqual(take(), ['off 3 60', 'wheels 0.00 0.25 0.00', 'off 3 62', 'wheels 0.00 0.00 0.00'])
})

test('an instrument with one pitch for all notes follows what the fingers share', (t) => {
  const { point, take } = rig(t, { each: false })
  point('pointerdown', 1, 20, 110)
  point('pointermove', 1, 60, 110)
  assert.deepEqual(take(), ['on 3 60', 'wheels 0.50 0.00 0.00'])
})
