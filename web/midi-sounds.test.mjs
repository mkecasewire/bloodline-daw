// Imports a MIDI file with each of the 128 standard instruments into the real app and plays every part in the real engine.
import assert from 'node:assert/strict'
import test from 'node:test'
import { play, peak } from '../tools/sound_levels/midi.mjs'

for (const unavailable of [false, true]) {
  test(`all 128 standard instruments sound at similar levels ${unavailable ? 'without' : 'with'} blood-sound`, () => {
    const faults = []
    for (let program = 0; program < 128; program++) {
      const { track, out, family } = play(program, 57, 0, unavailable)
      if (program === 6) assert.equal(family, !unavailable, 'Harpsichord should use blood-sound when available')
      assert.ok(track.instrument.on && track.name.length > 2, `instrument ${program}`)
      const level = peak(out)
      if (!(level > 0.04 && level < 0.2)) faults.push(`instrument ${program} peaks at ${level}`)
    }
    assert.deepEqual(faults, [])
  })
}

test('drums sound with every kit', () => {
  const kicks = [0, 8, 16, 24, 25, 32, 40, 48, 127].map((kit) => play(kit, 36, 9).out)
  for (const kick of kicks) assert.ok(peak(kick) > 0.05)
  assert.notDeepEqual(kicks[0], kicks[4])
  assert.deepEqual(kicks[0], kicks[8])
})
