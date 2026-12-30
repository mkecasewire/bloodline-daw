// Keyboards with a channel for each finger, from their messages to the sound and the recording.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createLastPlayed } from './last-played.js'
import { createLivePlay } from './live-play.js'
import { createLiveTake } from './live-take.js'
import { createMpe, inCommon } from './mpe.js'

const say = (mpe, ...messages) => messages.map((data) => mpe.hear('k', data))
const zone = (channel, members) => [[0xb0 | channel, 101, 0], [0xb0 | channel, 100, 6], [0xb0 | channel, 6, members]]
const wheel = (channel, value) => [0xe0 | channel, value & 127, value >> 7]

test('zones are read as the standard has them, with their bend ranges', () => {
  const mpe = createMpe()
  assert.deepEqual(say(mpe, ...zone(0, 7), ...zone(15, 7)), [false, false, true, false, false, true])
  assert.deepEqual([0, 1, 7, 8, 14, 15].map((channel) => mpe.master('k', channel)), [undefined, 0, 0, 15, 15, undefined])
  say(mpe, wheel(1, 16383), [0xd1, 127], [0xb1, 74, 0])
  assert.deepEqual(mpe.finger('k', 1), { bend: 48, brightness: -1, pressure: 1 })
  // One finger's range is that of its zone, and of no other.
  say(mpe, [0xb2, 101, 0], [0xb2, 100, 0], [0xb2, 6, 24], wheel(8, 0))
  assert.equal(mpe.finger('k', 1).bend, 24)
  assert.equal(mpe.finger('k', 8).bend, -48)
  // The wheel for all fingers goes two semitones either way unless it says otherwise.
  assert.equal(mpe.wheel('k', 0, 0.5), 0.5)
  say(mpe, [0xb0, 101, 0], [0xb0, 100, 0], [0xb0, 6, 1])
  assert.equal(mpe.wheel('k', 0, 0.5), 0.25)
  // A zone that grows takes the other's channels, and none ends it.
  say(mpe, ...zone(0, 15))
  assert.equal(mpe.master('k', 14), 0)
  assert.equal(mpe.master('k', 15), 0)
  say(mpe, ...zone(0, 0))
  assert.equal(mpe.master('k', 1), undefined)
})

test('a keyboard that announces nothing is found out by its second finger, an ordinary one never', () => {
  const mpe = createMpe()
  const finger = (channel) => [wheel(channel, 8192), [0xb0 | channel, 74, 64], [0x90 | channel, 60 + channel, 100]]
  assert.deepEqual(say(mpe, ...finger(1), ...finger(2)), [false, false, false, false, false, true])
  assert.equal(mpe.master('k', 3), 0)
  const plain = createMpe()
  for (let i = 0; i < 9; i++) assert.ok(!say(plain, wheel(1, 9000 + i), [0xb1, 74, i], [0x91, 60, 100], [0x92, 61, 100]).includes(true))
  assert.equal(plain.master('k', 1), undefined)
  const off = createMpe()
  off.setMode('off')
  assert.ok(!say(off, ...zone(0, 15), ...finger(1), ...finger(2)).includes(true))
  const on = createMpe()
  on.setMode('on')
  say(on, wheel(4, 16383))
  assert.equal(on.finger('k', 4).bend, 48)
})

test('fingers have in common what all of them do', () => {
  const f = (bend, pressure = 0) => ({ bend, brightness: 0, pressure })
  assert.deepEqual(inCommon([f(1.5, 0.2), f(0.5, 0.6)]), { bend: 0.5, pressure: 0.6 })
  assert.deepEqual(inCommon([f(-1), f(-3)]), { bend: -1, pressure: 0 })
  assert.equal(inCommon([f(1), f(-1)]).bend, 0)
})

async function rig(t) {
  const names = ['window', 'document', 'navigator']
  const before = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name))
  const port = { id: 'p', name: 'Pads', type: 'input', state: 'connected' }
  const globals = [new EventTarget(), Object.assign(new EventTarget(), { hidden: false }), { requestMIDIAccess: async () => ({ inputs: new Map([['p', port]]) }) }]
  names.forEach((name, i) => Object.defineProperty(globalThis, name, { configurable: true, value: globals[i] }))
  const log = []
  const heard = []
  const live = createLivePlay({
    context: { state: 'running', currentTime: 0, getOutputTimestamp: () => ({ contextTime: 1, performanceTime: 2000 }) },
    play: (_, pitch, velocity, on) => log.push(`${on ? 'on' : 'off'} ${pitch}`),
    wheels: (_, bend, modulation, pressure) => log.push(`wheels ${bend} ${modulation} ${pressure}`),
    express: (_, pitch, bend, brightness, pressure) => log.push(`finger ${pitch} ${bend} ${brightness} ${pressure}`),
    onNote: (note) => heard.push(['note', note]),
    onWheels: () => {},
    onFinger: (finger) => heard.push(['finger', finger]),
    onKeys() {}, onDevices() {}, report() {},
  })
  t.after(() => {
    live.close()
    names.forEach((name, i) => (before[i] ? Object.defineProperty(globalThis, name, before[i]) : delete globalThis[name]))
  })
  await live.useMidi()
  const midi = (data, ms = 2500) => port.onmidimessage({ data, receivedTime: ms })
  for (const data of zone(0, 15)) midi(data)
  return { live, midi, heard, take: () => log.splice(0) }
}

test('each finger bends its own note, which starts where the finger is and stays there under the pedal', async (t) => {
  const { live, midi, take } = await rig(t)
  live.setTrack(3, true)
  midi(wheel(1, 0))
  midi([0x91, 60, 100])
  midi([0x92, 64, 100])
  midi([0xd2, 127])
  midi([0xb0, 64, 127])
  midi([0x81, 60, 0])
  // The finger is gone, and only the pedal holds the note.
  midi(wheel(1, 8192))
  assert.deepEqual(take(), ['finger 60 -48 0 0', 'on 60', 'finger 64 0 0 0', 'on 64', 'finger 64 0 0 1'])
  midi([0xb0, 64, 0])
  midi([0x82, 64, 0])
  assert.deepEqual(take(), ['off 60', 'off 64'])
  // The wheel for all of them still is one.
  midi(wheel(0, 16383))
  assert.deepEqual(take(), ['wheels 1 0 0'])
})

test('an instrument that bends its notes together follows what the fingers have in common', async (t) => {
  const { live, midi, take, heard } = await rig(t)
  live.setTrack(3, false)
  midi([0xb1, 101, 0])
  midi([0xb1, 100, 0])
  midi([0xb1, 6, 2])
  midi([0x91, 60, 100])
  midi(wheel(1, 16383))
  assert.deepEqual(take(), ['on 60', 'wheels 1 0 0'])
  // A second finger at rest: they have nothing in common any more.
  midi([0x92, 64, 100])
  midi(wheel(2, 16383))
  assert.deepEqual(take(), ['wheels 0 0 0', 'on 64', 'wheels 1 0 0'])
  midi([0x81, 60, 0])
  midi([0x82, 64, 0])
  assert.deepEqual(take(), ['off 60', 'off 64'])
  assert.ok(!heard.some(([what]) => what === 'finger'))
  live.setTrack(4, false)
  assert.deepEqual(take(), ['wheels 0 0 0'])
})

test('ten fingers with a hundred messages a second each are recorded and remembered', async (t) => {
  const { live, midi, heard } = await rig(t)
  live.setTrack(3, true)
  for (let i = 1; i <= 10; i++) midi([0x90 | i, 50 + i, 100])
  for (let k = 0; k < 1000; k++) midi(wheel(1 + (k % 10), 8192 + 8 * k), 2500 + k)
  for (let i = 1; i <= 10; i++) midi([0x80 | i, 50 + i, 0], 3500)
  const sent = []
  const kept = []
  const take = createLiveTake({ rate: () => 48000, now: () => 9, keep: (events) => kept.push(...events), send() {}, turn() {}, touch: (...finger) => sent.push(finger) })
  await take.begin(Promise.resolve({ frame: 48000, latency: 0 }))
  let time = 0
  const last = createLastPlayed({ now: () => time, place: () => ({}), changed() {} })
  for (const [what, event] of heard) {
    take[what](event)
    last[what](event)
    time = event.time
  }
  // All but the first position, at rest, arrive.
  assert.equal(sent.length, 999)
  assert.ok(sent.every(([at, pitch, what]) => at >= 0.5 && at < 1.5 && pitch > 50 && what === 0))
  await new Promise((resolve) => setTimeout(resolve, 300))
  assert.equal(kept.filter(([what]) => what === 4).length, 999)
  // What is only remembered has fifty positions a second for each finger.
  const moves = last.offer().events.filter(([what]) => what === 4)
  assert.ok(moves.length > 450 && moves.length <= 510, String(moves.length))
  assert.equal(moves.at(-1)[3], sent.at(-1)[3])
  take.end()
})
