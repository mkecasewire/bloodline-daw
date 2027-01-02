import assert from 'node:assert/strict'
import test from 'node:test'
import { clicksOf, faults, lineLevel, lines, louder, measure, missing, offsetOf, parts, peakOf, ringOf, trimOf } from './sound_levels.mjs'

const RATE = 48000
// A tone of 220 Hz from 0.1 to 2.1 seconds that fades in and out over 5 ms, with something added.
const tone = (extra = () => 0) => {
  const side = Float32Array.from({ length: 3 * RATE }, (_, i) => {
    const at = i / RATE
    const fade = Math.max(0, Math.min(1, (at - 0.1) / 0.005, (2.1 - at) / 0.005 + 1))
    return 0.3 * fade * Math.sin(2 * Math.PI * 220 * (at - 0.1)) + extra(at)
  })
  return [side, side]
}

test('a clean tone has no clicks, no offset and its own peak', () => {
  const { start, release, end } = clicksOf(tone(), 0.1, 2.1)
  assert.ok(start < 3 && release < 3 && end < 3)
  assert.ok(offsetOf(tone()) < -80)
  assert.ok(Math.abs(peakOf(tone()) + 10.46) < 0.05)
  assert.ok(ringOf(tone(), 2.1) < 0.01)
})

test('a jump at the start, at the release and an offset are found', () => {
  assert.ok(clicksOf(tone((at) => (at >= 0.1 && at < 0.11 ? 0.2 * (1 - (at - 0.1) / 0.01) : 0)), 0.1, 2.1).start > 12)
  assert.ok(clicksOf(tone((at) => (at >= 2.1 && at < 2.11 ? 0.2 * (1 - (at - 2.1) / 0.01) : 0)), 0.1, 2.1).release > 12)
  assert.ok(Math.abs(offsetOf(tone((at) => (at > 0.1 && at < 2.1 ? 0.02 : 0))) + 34) < 1)
})

test('a sound is told what is wrong with it, and its trim stops at full level and at the end of its control', () => {
  const found = { lufs: -24, peak: -8, offset: -90, start: 0, release: 0, end: 0 }
  assert.deepEqual(faults({ group: 'Keys', found }), ['-24.0 LUFS instead of -18'])
  assert.deepEqual(faults({ group: 'Drums', found }), [])
  assert.equal(faults({ group: 'Keys', found: { lufs: -18, peak: 1, offset: -30, start: 20, release: 0, end: 0 } }).length, 3)
  const sound = { level: 0, top: 1, values: [0.4], trim: 1 }
  assert.equal(trimOf({ group: 'Keys', sound, found }), 7)
  assert.equal(trimOf({ group: 'Keys', sound, found: { ...found, peak: -3 } }), 3.9)
  assert.equal(trimOf({ group: 'Keys', sound: { ...sound, values: [0.8] }, found }), 2.9)
  // Near enough, a sound keeps the level that songs know it by. A new one has none yet, and one that is too loud must change.
  const near = { ...found, lufs: -18.3 }
  assert.equal(trimOf({ group: 'Keys', sound, found: near }), 1)
  assert.equal(trimOf({ group: 'Keys', sound: { ...sound, trim: 0 }, found: near }), 0.3)
  assert.equal(trimOf({ group: 'Keys', sound, found: { ...near, peak: 0.2 } }), 0.7)
  // A chord of Four sounds has a limit of its own, so these keep any level that is allowed.
  const four = { ...sound, instrument: 'Four sounds' }
  const low = { ...found, lufs: -19.6 }
  assert.deepEqual([sound, four].map((sound) => trimOf({ group: 'Pad', sound, found: low })), [2.6, 1])
  assert.equal(trimOf({ group: 'Pad', sound: four, found }), 7)
})

test('a blood-sound instrument has the level of a line, and keeps one that songs know while it is near enough', () => {
  const found = { lufs: -23.9, peak: -8, offset: -90, start: 0, release: 0, end: 0 }
  const sound = { kind: 144, group: 'Strings', level: 0, top: 1, values: [0.2], trim: -4.5 }
  assert.deepEqual(faults({ group: 'Strings', sound, found }), [])
  assert.equal(trimOf({ group: 'Strings', sound, found }), -4.5)
  const low = { ...found, lufs: -27 }
  assert.deepEqual(faults({ group: 'Strings', sound, found: low }), ['-27.0 LUFS instead of -21'])
  assert.equal(trimOf({ group: 'Strings', sound, found: low }), 1.5)
  // Peaks leave it less room than it needs, and it takes that.
  assert.equal(trimOf({ group: 'Strings', sound, found: { ...low, peak: -2.1 } }), -2.5)
  // A pad keeps the level of its chord.
  assert.equal(faults({ group: 'Pad', sound: { ...sound, group: 'Pad' }, found }).length, 1)
  // Three strengths, each with the phrase that suits the instrument.
  assert.equal(lineLevel([[-30, -40], [-22, -20], [-10, -30]]), -20)
  const strengths = lines(60).map(([held, short]) => [...held, ...short].map(([, , pitch, strength]) => [pitch >= 60 && pitch <= 67, Math.round(strength * 127)]))
  assert.deepEqual(strengths.map((notes) => [...new Set(notes.map(String))]), [['true,45'], ['true,80'], ['true,115']])
})

test('an accepted sound may only be too quiet, and only by as much as is known', () => {
  const title = 'Struck: Thunder plate'
  const found = { lufs: -25.2, peak: -0.1, offset: -90, start: 0, release: 0, end: 0 }
  assert.deepEqual(faults({ title, group: 'Effect', found }), [])
  assert.equal(faults({ title, group: 'Effect', found: { ...found, lufs: -27 } }).length, 1)
  assert.equal(faults({ title, group: 'Effect', found: { ...found, lufs: -12 } }).length, 1)
  assert.equal(faults({ title, group: 'Effect', found: { ...found, peak: 1, offset: -30, start: 20 } }).length, 3)
  assert.deepEqual(faults({ title, group: 'Effect', found: { error: 'no sound' } }), ['no sound'])
})

test('clicks of a chain and the offset of drums are measured', async () => {
  const click = (at) => (at >= 0.1 && at < 0.11 ? 0.2 * (1 - (at - 0.1) / 0.01) : 0)
  const chain = await measure(async (_, rows, { effects = [] } = {}) => tone(effects.length ? click : undefined), { chain: { effects: [{}] }, source: { group: 'Keys' } })
  assert.ok(chain.start > 12)
  const drums = await measure(async () => tone((at) => (at > 0.1 && at < 2.1 ? 0.02 : 0)), { sound: { group: 'Drums' } })
  assert.ok(Math.abs(drums.offset + 34) < 1)
})

test('a sound that the list leaves out is named', () => {
  assert.deepEqual(missing([{ instrument: 'Drum machine', index: 0 }, { instrument: 'Drum machine', index: 2 }]), ['Drum machine 1'])
})

test('a sound with a home plays near it, and a single drum only there, without two notes at once', () => {
  assert.equal(parts('Bass').phrase[0][2], 36)
  const high = parts('Bass', 60)
  assert.deepEqual([high.phrase[0][2], high.note[0][2], high.chord[0][2]], [60, 60, 60])
  const { phrase, chord } = parts('Drums', 48)
  assert.ok(phrase.every(([start, length, pitch], i) => pitch === 48 && (i === 0 || phrase[i - 1][0] + phrase[i - 1][1] <= start) && length > 0))
  assert.equal(chord.length, 1)
})

test('a trim that the engine applies moves all levels by as much', () => {
  const found = { lufs: -24, alone: -23, chord: -20, peak: -8, offset: -90, start: 1, release: 2, end: 3 }
  const { sound, found: now } = louder({ group: 'Keys', sound: { level: -1, trim: 1, values: [] }, found })
  assert.equal(sound.trim, 7)
  assert.deepEqual(now, { lufs: -18, alone: -17, chord: -14, peak: -2, offset: -84, start: 1, release: 2, end: 3 })
})
