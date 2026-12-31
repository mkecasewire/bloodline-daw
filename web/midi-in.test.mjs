// What MIDI devices were told to do differently, and what the view hears.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { answer, createMidiIn } from './midi-in.js'
import { createNoteInput } from './note-input.js'

function rig(saved) {
  const kept = new Map([['midiDevices', saved]])
  const seen = { released: [], lines: [], came: [] }
  const midi = createMidiIn({
    settings: { get: (name) => kept.get(name), set: (name, value) => kept.set(name, value) },
    release: (id) => seen.released.push(id),
    devices: (lines) => seen.lines.push(lines),
    came: (words) => seen.came.push(words),
  })
  midi.connected([{ id: 'a', name: 'Keys' }, { id: 'b', name: 'Pads\tof mine' }])
  return { midi, kept, seen }
}

test('the curves of strength keep 1 and 127, never fall, and go the way they are called', () => {
  for (const curve of [0, 1, 2]) {
    const all = Array.from({ length: 127 }, (_, i) => answer(i + 1, curve))
    assert.equal(all[0], 1)
    assert.equal(all[126], 127)
    assert.ok(all.every((one, i) => Number.isInteger(one) && (!i || one >= all[i - 1])))
  }
  assert.ok(answer(64, 0) < 64 && answer(64, 1) === 64 && answer(64, 2) > 64)
})

test('settings count for their device only, and are found again', () => {
  const { midi, kept, seen } = rig()
  for (const asked of [1002, 1011, 1023]) midi.perform(asked)
  assert.deepEqual(seen.released, ['a', 'a', 'a'])
  assert.deepEqual(kept.get('midiDevices'), [{ id: 'a', curve: 2, turned: true, without: 2 }])
  const again = rig(kept.get('midiDevices')).midi
  assert.deepEqual(again.hear('a', { data: [0x90, 60, 64] }), [0x90, 60, answer(64, 2)])
  assert.deepEqual(again.hear('a', { data: [0x90, 60, 0] }), [0x90, 60, 0])
  assert.deepEqual(again.hear('a', { data: [0xb0, 64, 127] }), [0xb0, 64, 0])
  assert.equal(again.hear('a', { data: [0x92, 60, 64] }), null)
  assert.deepEqual(again.hear('b', { data: [0xb0, 64, 127] }), [0xb0, 64, 127])
  for (const asked of [1001, 1010, 1020]) midi.perform(asked)
  assert.equal(kept.get('midiDevices'), undefined)
  // No such device or setting.
  for (const asked of [9001, 1005, 1037, -5, NaN]) midi.perform(asked)
  assert.equal(kept.get('midiDevices'), undefined)
})

test('damaged settings do no harm, and no more than 32 devices are kept', () => {
  for (const saved of ['x', 7, [null, 3, { id: 4 }], [{ id: 'a', curve: 'length', turned: 1, without: 99 }]]) {
    const data = [0x90, 60, 64]
    assert.equal(rig(saved).midi.hear('a', { data }), data)
  }
  const { midi, kept } = rig(Array.from({ length: 500 }, (_, i) => ({ id: `old ${i}`, curve: 0, turned: false, without: -1 })))
  midi.perform(1002)
  assert.equal(kept.get('midiDevices').length, 32)
  assert.equal(kept.get('midiDevices').at(-1).id, 'a')
})

test('closed, the view hears nothing and nothing waits; open, it gets messages as they came', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const started = t.mock.method(globalThis, 'setTimeout')
  const { midi, seen } = rig()
  const data = [0x90, 60, 100]
  assert.equal(midi.hear('a', { data }), data)
  assert.equal(started.mock.callCount(), 0)
  assert.deepEqual([seen.lines, seen.came], [[], []])

  midi.perform(1)
  midi.perform(2010)
  midi.perform(2011)
  assert.deepEqual(seen.lines.at(-1), ['1\t0\t-1\tKeys', '1\t1\t-1\tPads of mine'])
  midi.hear('b', { data: [0xb0, 64, 127], timeStamp: 5 })
  midi.hear('b', { data: [0xf8], timeStamp: 6 })
  midi.hear('b', { data: [0xfe], timeStamp: 7 })
  for (let i = 0; i < 9999; i++) midi.hear('a', { data, timeStamp: 8 })
  assert.equal(started.mock.callCount(), 1)
  t.mock.timers.tick(100)
  assert.equal(seen.came.length, 1)
  assert.deepEqual(seen.came[0].slice(0, 15), [1, 5, 0xb0, 64, 127, 1, 6, 0xf8, 0, 0, 0, 8, 0x90, 60, 100])
  assert.equal(seen.came[0].length, 512 * 5)

  midi.hear('a', { data })
  midi.perform(0)
  t.mock.timers.tick(100)
  midi.hear('a', { data })
  t.mock.timers.tick(100)
  assert.equal(seen.came.length, 1)
})

test('a changed setting leaves no note and no pedal hanging', async (t) => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  // Node 20 has none.
  t.after(() => before ? Object.defineProperty(globalThis, 'navigator', before) : delete globalThis.navigator)
  const port = { id: 'a', name: 'Keys', type: 'input', state: 'connected' }
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { requestMIDIAccess: async () => ({ inputs: new Map([['a', port]]) }) } })
  const heard = []
  let input
  const midi = createMidiIn({ settings: { get() {}, set() {} }, release: (id) => input.releaseDevice(id), devices() {}, came() {} })
  input = createNoteInput({
    context: { currentTime: 0 },
    onNote: ({ type, pitch }) => heard.push(`${type} ${pitch}`),
    onControl: ({ type, down }) => heard.push(`${type} ${down}`),
    onDevices: midi.connected,
    tame: midi.hear,
  })
  await input.connectMidi()
  const send = (...data) => port.onmidimessage({ data })
  const take = () => heard.splice(0).join(', ')

  send(0x92, 60, 80)
  midi.perform(1023)
  assert.equal(take(), 'on 60, off 60')
  send(0x82, 60, 0)
  send(0x92, 62, 80)
  assert.equal(take(), '')

  // The pedal rests at 127. The key was let go with it down.
  send(0xb0, 64, 127)
  send(0x90, 64, 80)
  send(0x80, 64, 0)
  assert.equal(take(), 'sustain true, on 64')
  midi.perform(1011)
  assert.equal(take(), 'off 64, sustain false')
  send(0xb0, 64, 0)
  send(0x90, 65, 80)
  send(0x80, 65, 0)
  send(0xb0, 64, 127)
  assert.equal(take(), 'sustain true, on 65, sustain false, off 65')
  input.close()
})
