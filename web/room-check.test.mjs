import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LEVELS, POINTS, averageCurve, chooseBands, evened, heardWell, measureTone, openRoomCheck, playTone, risingTone, roomWords } from './room-check.js'
import { createRooms } from './rooms.js'
import { createEvener, roomBands, roomState, safeBands } from './room.js'
import { filterOf, levelAt } from './speakers.js'

const rate = 48000
const PEAKS = [['bell', 63, 9, 4], ['bell', 140, 7, 5]]

// A room with two peaks and an echo of nothing else: what the microphone gets of the tone, late and with a little noise.
function inRoom(filters, level = 0.03, noise = 0.0001) {
  const tone = risingTone(rate)
  const data = new Float32Array(5.5 * rate)
  data.set(tone.map((x) => x * level * 0.5), 0.52 * rate)
  for (const filter of filters) {
    const [b0, b1, b2, a1, a2] = filterOf(filter, rate)
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0
    for (let i = 0; i < data.length; i++) {
      const x = data[i]
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
      x2 = x1; x1 = x; y2 = y1; y1 = y
      data[i] = y
    }
  }
  let seed = 1
  return data.map((x) => x + noise * ((seed = (seed * 48271) % 2147483647) / 1073741824 - 1))
}
const measured = averageCurve([1, 2, 3].map(() => measureTone(inRoom(PEAKS), rate, 0.03)))

test('a room with two peaks is measured within 1.5 dB and said in plain words', () => {
  POINTS.forEach((hz, i) => {
    const wanted = levelAt({ filters: PEAKS }, hz, rate)
    assert.ok(Math.abs(measured[i] - wanted) < 1.5, `${hz} Hz: ${measured[i]} instead of ${wanted}`)
  })
  const words = roomWords(measured, measured)
  assert.equal(words.length, 2)
  assert.match(words[0], /^At 6[1-5] Hz it is [89] dB too loud here\.$/)
  assert.match(roomWords(measured, measured.map(() => 0))[0], /^Left speaker: at 6/)
})

test('the bands make it even within 3 dB, raise nothing and leave the sound above 500 Hz alone', () => {
  const bands = chooseBands(measured)
  assert.ok(bands.length && bands.length <= 6 && bands.every(([, db]) => db <= 0), JSON.stringify(bands))
  for (const db of evened(measured, bands)) assert.ok(Math.abs(db) < 3, `${db} dB`)
  const bells = { filters: bands.map((band) => ['bell', ...band]) }
  for (let hz = 500; hz < 20000; hz *= 1.1) assert.ok(Math.abs(levelAt(bells, hz, rate)) <= 0.55)
  // A dip stays as it is, and so does an even room.
  assert.deepEqual(chooseBands(POINTS.map((hz) => (Math.abs(hz - 90) < 10 ? -12 : 0))), [])
  // A peak close to 500 Hz cannot reach over it either.
  const high = { filters: chooseBands(POINTS.map((hz) => (hz > 350 ? 10 : 0))).map((band) => ['bell', ...band]) }
  for (let hz = 500; hz < 5000; hz *= 1.1) assert.ok(Math.abs(levelAt(high, hz, rate)) <= 0.55)
})

test('a tone that is not clear of the noise does not count', () => {
  assert.ok(heardWell(measureTone(inRoom([]), rate, 0.03)))
  assert.ok(!heardWell(measureTone(inRoom([], 0.0001, 0.05), rate, 0.0001)))
})

test('the evener does what its bands say, fades, and gives back the sound untouched when off', () => {
  const evener = createEvener(rate)
  const hear = (hz, blocks = 400) => {
    let peak = 0
    for (let b = 0; b < blocks; b++) {
      const left = Float32Array.from({ length: 128 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * (b * 128 + i)) / rate))
      const right = left.slice()
      evener.apply(left, right)
      if (b > blocks / 2) peak = Math.max(peak, ...left.map(Math.abs))
      if (!b) hear.first = left[1] / (0.5 * Math.sin((2 * Math.PI * hz) / rate))
      assert.ok(right.every(Number.isFinite))
    }
    return 20 * Math.log10(peak / 0.5)
  }
  assert.equal(hear(63), 0)
  evener.set([[[63, -9, 4]], []])
  assert.ok(Math.abs(hear(63) + 9) < 0.1 && Math.abs(hear.first - 1) < 0.01)
  assert.ok(Math.abs(hear(2000)) < 0.1)
  evener.set(null)
  hear(63, 20)
  const [left, right] = [Float32Array.of(0.5, -0.25), Float32Array.of(0.125, 1)]
  evener.apply(left, right)
  assert.deepEqual([[...left], [...right]], [[0.5, -0.25], [0.125, 1]])
})

test('damaged settings give no bands, and never one that raises', () => {
  assert.deepEqual(safeBands([[63, 9, 4], [NaN, -3, 1], 'x', [100, -3, 0], [80, -4, 2]]), [[80, -4, 2]])
  assert.equal(safeBands(Array(9).fill([80, -4, 2])).length, 6)
  assert.deepEqual([undefined, 5, { on: true }, { left: [], right: [] }, { left: [], right: [], on: true }].map(roomState), [0, 0, 0, 1, 2])
  assert.equal(roomBands({ left: [[80, -4, 2]], right: [] }), null)
})

// A context that writes down what would be heard.
function desk(stop) {
  const log = []
  let level
  const context = {
    sampleRate: 8000, currentTime: 0, destination: 'speakers',
    createBuffer: (channels, length) => ({ copyToChannel: (data, side) => log.push(['side', side, Math.max(...data.subarray(0, 80).map(Math.abs))]), length }),
    createGain: () => ({ gain: { get value() { return level }, set value(x) { level = x; log.push(['gain', x]) } }, connect: (to) => log.push(['to', to]), disconnect: () => log.push(['off']) }),
    createBufferSource: () => ({ connect() {}, start: () => log.push(['start']), stop: () => log.push(['stop']) }),
  }
  return { context, log, recorder: { start() {}, stop } }
}

test('the tone begins softly, is never louder than -20 dBFS, and stops at once on an abort and on an error', async () => {
  assert.ok(LEVELS[0] <= 0.01 && Math.max(...LEVELS) <= 0.1)
  let settle
  const one = desk(() => new Promise((resolve) => (settle = resolve)))
  const stopper = new AbortController()
  const playing = playTone(one.context, one.recorder, 1, 5, stopper.signal)
  assert.ok(one.log[0][1] === 1 && one.log[0][2] < 0.01)
  assert.deepEqual(one.log.slice(1), [['gain', 0.1], ['to', 'speakers'], ['start']])
  stopper.abort(Error('Closed.'))
  // Before anything else had a turn.
  assert.deepEqual(one.log.slice(4), [['gain', 0], ['off'], ['stop']])
  settle({ channels: [] })
  await assert.rejects(playing, /Closed/)

  const two = desk(async () => { throw Error('gone') })
  await assert.rejects(playTone(two.context, two.recorder, 0, 0.01, new AbortController().signal), /gone/)
  assert.deepEqual(two.log.slice(-3), [['gain', 0], ['off'], ['stop']])
})

test('the microphone is not asked for if the panel is closed while the sound wakes up', async (t) => {
  // Just enough of a page for the panel.
  const element = () => {
    const parts = new Map()
    return {
      children: [], setAttribute() {}, showModal() {}, close() {}, remove() {}, focus() {},
      append(child) { this.children.push(child) },
      replaceChildren(...children) { this.children = children },
      querySelector(what) { return parts.get(what) ?? parts.set(what, element()).get(what) },
    }
  }
  const panel = element()
  let asked = 0
  const page = {
    document: { addEventListener() {}, removeEventListener() {}, getElementById: () => null, createElement: (kind) => (kind === 'dialog' ? panel : element()), body: element() },
    navigator: { mediaDevices: { async getUserMedia() { asked++; throw Error('No microphone here.') } } },
    addEventListener() {}, removeEventListener() {},
  }
  for (const [name, value] of Object.entries(page)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
    t.after(() => (old ? Object.defineProperty(globalThis, name, old) : delete globalThis[name]))
  }
  let wake
  const context = Object.assign(new EventTarget(), { state: 'suspended', sampleRate: rate, audioWorklet: { async addModule() {} }, resume: () => new Promise((resolve) => (wake = resolve)) })
  const measure = async (closes) => {
    openRoomCheck({ context, rooms: createRooms({ settings: { get() {} }, onChange() {}, say() {} }) })
    const done = panel.querySelector('footer').children[0].onclick()
    if (closes) panel.querySelector('header button').onclick()
    wake()
    await done
  }
  await measure(true)
  assert.equal(asked, 0)
  await measure(false)
  assert.equal(asked, 1)
})
