import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { test } from 'node:test'
import { setImmediate as settle } from 'node:timers/promises'
import { displayPitch, listen } from './tuner-panel.js'

function microphone(t) {
  let grant, refuse
  const request = new Promise((resolve, reject) => { grant = resolve; refuse = reject })
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  t.after(() => original ? Object.defineProperty(globalThis, 'navigator', original) : delete globalThis.navigator)
  const mediaDevices = { getUserMedia: () => request }
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices } })

  const track = new EventTarget()
  track.stop = t.mock.fn()
  const stream = { getTracks: () => [track] }
  const analyser = { getFloatTimeDomainData: data => data.fill(0) }
  const source = { connect: t.mock.fn(), disconnect: t.mock.fn() }
  const context = {
    sampleRate: 48000, destination: {}, close: assert.fail, suspend: assert.fail,
    createMediaStreamSource: t.mock.fn(() => source), createAnalyser: () => analyser,
  }
  const timers = new Set()
  t.mock.method(globalThis, 'setInterval', fn => { timers.add(fn); return fn })
  t.mock.method(globalThis, 'clearInterval', fn => timers.delete(fn))
  const errors = [], readings = []
  const close = listen(context, reading => readings.push(reading), error => errors.push(error))
  return { grant: () => grant(stream), refuse, track, source, analyser, context, timers, errors, readings, close }
}

test('refusal explains how to allow the microphone and leaves playback alone', async t => {
  const mic = microphone(t)
  mic.refuse(new DOMException('blocked', 'NotAllowedError'))
  await settle()
  assert.equal(mic.errors.length, 1)
  assert.match(mic.errors[0], /allow microphone access.*settings/i)
  assert.equal(mic.context.createMediaStreamSource.mock.callCount(), 0)
  mic.close()
})

test('closing before permission arrives releases the late stream without starting analysis', async t => {
  const mic = microphone(t)
  mic.close()
  mic.grant()
  await settle()
  assert.equal(mic.track.stop.mock.callCount(), 1)
  assert.equal(mic.context.createMediaStreamSource.mock.callCount(), 0)
  assert.deepEqual(mic.errors, [])
})

test('failed analyser setup releases the stream and removes the disconnect listener', async t => {
  const mic = microphone(t)
  mic.context.createAnalyser = () => { throw Error('unavailable') }
  mic.grant()
  await settle()
  assert.equal(mic.errors.length, 1)
  assert.equal(mic.track.stop.mock.callCount(), 1)
  assert.equal(getEventListeners(mic.track, 'ended').length, 0)
})

for (const unplug of [false, true]) {
  test((unplug ? 'unplugging' : 'closing') + ' releases the microphone and analyser without routing to speakers', async t => {
    const mic = microphone(t)
    mic.grant()
    await settle()
    assert.deepEqual(mic.source.connect.mock.calls.map(call => call.arguments), [[mic.analyser]])
    for (const tick of mic.timers) tick()
    assert.deepEqual(mic.readings, [null])
    if (unplug) mic.track.dispatchEvent(new Event('ended'))
    else mic.close()
    assert.equal(mic.track.stop.mock.callCount(), 1)
    assert.equal(mic.timers.size, 0)
    assert.equal(getEventListeners(mic.track, 'ended').length, 0)
    assert.deepEqual(mic.source.disconnect.mock.calls.map(call => call.arguments), [[mic.analyser]])
    mic.close()
    mic.track.dispatchEvent(new Event('ended'))
    assert.equal(mic.track.stop.mock.callCount(), 1)
    assert.equal(mic.errors.length, Number(unplug))
  })
}

test('the tuner clears silence and draws the chromatic note and signed needle offset', () => {
  assert.equal(displayPitch(undefined, '', 440), null)
  assert.equal(displayPitch(0, 'Guitar', 440), null)
  const a = displayPitch(440, '', 440)
  assert.equal(a.note, 'A4')
  assert.equal(a.index, null)
  assert.equal(a.message, 'A4 · In tune')
  assert.equal(a.stats, '440.00 Hz · 0.0 cents')
  assert.equal(a.position, 50)
  for (const cents of [-25, 25]) {
    const pitch = displayPitch(440 * 2 ** (cents / 1200), '', 440)
    assert.ok(Math.abs(pitch.position - 50 - cents) < 1e-8)
    assert.match(pitch.message, cents < 0 ? /Flat/ : /Sharp/)
    assert.equal(pitch.tuned, false)
  }
})

test('the guitar string uses the chosen A4 and the needle stays on the scale', () => {
  const guitar = cents => displayPitch(110.5 * 2 ** (cents / 1200), 'Guitar', 442)
  const a = guitar(0)
  assert.equal(a.index, 1)
  assert.equal(a.message, 'String 5 · A2 · In tune')
  assert.equal(guitar(-80).position, 0)
  assert.equal(guitar(80).position, 100)
  assert.doesNotMatch(guitar(-0.01).stats, /-0\.0 cents/)
})
