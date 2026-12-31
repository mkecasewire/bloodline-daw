import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTuner } from './tuner.js'
import { openSinging, readingTime, followPitch } from './sing-pitch.js'

test('a voice 30 cents flat lands within 20 ms of its note after input and output delay', t => {
  const sampleRate = 48000
  const hz = 440 * 2 ** (-30 / 1200)
  const analyser = {
    getFloatTimeDomainData(data) {
      for (let i = 0; i < data.length; i++) data[i] = 0.5 * Math.sin(2 * Math.PI * i * hz / sampleRate)
    },
  }
  const context = { sampleRate, currentTime: 7, createAnalyser: () => analyser }
  let measure, point
  t.mock.method(globalThis, 'setInterval', fn => { measure = fn; return 1 })
  const guide = followPitch([{ start: 1.99, end: 3, pitch: 69 }])
  const tuner = createTuner({
    context, source: { connect() {}, disconnect() {} }, singing: true,
    onReading(value, at) {
      // The voice is centred at 2 s. The round trip is 75 ms, the half-window 20 ms, delivery 12 ms.
      point = guide.read(readingTime(2.107, context.currentTime + 0.012, at, 0.075), value.hz)
    },
  })
  measure()
  tuner.close()
  assert.ok(Math.abs(point.time - 2) < 0.02)
  assert.equal(point.cents, -30)
  assert.equal(point.hint, '')
})

test('hints wait for half a second and the three worst places are distinct', () => {
  const guide = followPitch([0, 1, 2, 3].map(start => ({ start, end: start + 1, pitch: 69 })))
  const sing = (time, cents) => guide.read(time, 440 * 2 ** (cents / 1200))
  for (let i = 0; i < 10; i++) assert.equal(sing(i / 20, -30).hint, '')
  assert.equal(sing(0.5, -30).hint, 'A little low')
  assert.equal(sing(0.55, 0).mark, 1)
  assert.equal(sing(0.6, 45).mark, 2)
  for (const [at, cents] of [[1, 25], [2, 40], [3, -50]]) {
    for (let i = 0; i < 10; i++) sing(at + i / 20, cents)
  }
  assert.deepEqual(guide.worst.map(p => p.cents), [-50, 40, -30])
})

test('opening the panel leaves the keys with the song, so that Space plays', t => {
  const part = () => ({ style: {}, append() {}, remove() {}, setAttribute() {}, querySelector: part })
  const surface = { focus() { document.activeElement = surface } }
  const panel = { ...part(), show() { document.activeElement = 'Close' } }
  const page = { document: { activeElement: surface, body: part(), createElement: () => panel }, addEventListener() {} }
  for (const [name, value] of Object.entries(page)) {
    const before = globalThis[name]
    globalThis[name] = value
    t.after(() => { globalThis[name] = before })
  }
  const app = { app_sing_guides: () => 0 }
  openSinging({ ui: { handle: 1, exports: app }, store: { song: () => 1 } })
  assert.equal(document.activeElement, surface)
})
