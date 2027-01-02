// After building app, engine and families, run node tools/sound_levels/general.mjs [--write].
// Compare one note per part at the same velocity, before the track fader. Identical sounds on
// the same key need only one render. Include the original voices used offline.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { LIMITS, list, loudness, openPlayer, parts, peakOf } from '../sound_levels.mjs'
import { play as imported, peak } from './midi.mjs'

const table = new URL('../../app/midi_sounds.blood', import.meta.url)
const catalog = (name) => readFileSync(new URL(`../../catalog/${name}.blood`, import.meta.url), 'utf8')
const kinds = new Map(Array.from((catalog('catalog') + catalog('bloodsound')).matchAll(/pub const (\w+): u32 = (\d+)/g), m => [m[1], Number(m[2])]))
// A single note in a band needs 6 dB more headroom than a solo browser phrase.
// The quietest short plucks already reach the end of the Level control here.
const target = LIMITS.level - 6
// The import test also checks a two-beat A3 after the track fader. Keep a small
// margin for rounding the Level multiplier to three places.
const minPeak = 0.043
const maxPeak = 0.196
// These short attacks reach the A3 peak ceiling before the home note reaches
// the usual loudness. Allow the measured shortfall only near that ceiling.
const peakLimited = new Map([['Plucked wire', -27.5], ['Concert harp', -29], ['Timpani', -27.5]])
const write = process.argv.includes('--write')
const lines = readFileSync(table, 'utf8').split('\n')
const { sounds } = list()
const play = openPlayer()
const measured = new Map()
let program = 0
let faults = 0
for (const [i, line] of lines.entries()) {
  if (!line.trimStart().startsWith('GeneralSound {')) continue
  const voices = [...line.matchAll(/kind: catalog\.(\w+), sound: "([^"]+)", level: ([\d.]+)/g)]
  assert(voices.length > 0)
  // Work backwards so changing the last number leaves the earlier offsets intact.
  for (const voice of voices.toReversed()) {
    const [, kind, name, factor] = voice
    const sound = sounds.find(s => s.kind === kinds.get(kind) && s.name === name)
    assert(sound && sound.level >= 0, `${program} has no preset or Level: ${name}`)
    const key = sound.home || (program === 43 ? 40 : parts(sound.group).note[0][2])
    const scale = write ? 1 : Number(factor)
    const id = [kind, name, key, scale].join('/')
    if (!measured.has(id)) {
      const values = [...sound.values]
      values[sound.level] = Math.min(sound.top, values[sound.level] * scale)
      const sides = await play({ ...sound, values }, [[0, 2, key]])
      const db = loudness(sides)
      assert(Number.isFinite(db) && peakOf(sides) > -60, `${program} silent on key ${key}: ${name}`)
      measured.set(id, db)
    }
    const db = measured.get(id)
    // An out-of-range A3 may select the fallback even online. Only use a peak
    // for the voice actually heard. Non-family preferred voices also work offline.
    const fallback = voices.length === 2 && voice === voices[0]
    const { track, out } = imported(program, 57, 0, fallback)
    const level = track.instrument.kind === sound.kind ? peak(out) : undefined
    if (level !== undefined) assert(level > 0, `${program} silent on key 57: ${name}`)
    if (write) {
      let gain = 10 ** ((target - db) / 20)
      if (level !== undefined) {
        const unit = track.instrument.params[sound.level] / sound.values[sound.level] / level
        gain = Math.max(minPeak * unit, Math.min(maxPeak * unit, gain))
      }
      gain = Math.min(sound.top / sound.values[sound.level], gain)
      const at = voice.index + voice[0].length - factor.length
      lines[i] = lines[i].slice(0, at) + gain.toFixed(3) + lines[i].slice(at + factor.length)
      if (db + 20 * Math.log10(gain) < target - LIMITS.around) console.warn(program, name, 'reaches its level limit')
    } else if (level !== undefined && !(level > 0.04 && level < 0.2)) {
      console.error(program, name, 'peaks at', level, 'on key 57')
      faults++
    } else if (Math.abs(db - target) > LIMITS.around) {
      if (level >= 0.19 && db < target && db >= peakLimited.get(name)) {
        console.warn(program, name, db.toFixed(2), 'LUFS, limited by A3 peak', level.toFixed(3))
        continue
      }
      console.error(program, name, key, db.toFixed(2), 'LUFS')
      faults++
    }
  }
  program++
}
assert.equal(program, 128)
assert.equal(faults, 0, 'programs outside the allowed loudness')
if (write) writeFileSync(table, lines.join('\n'))
if (!write) console.log('Measured LUFS', Math.min(...measured.values()).toFixed(2), 'to', Math.max(...measured.values()).toFixed(2))
console.log(`${program} programs, ${measured.size} distinct loudness measurements. ${write ? 'Levels written.' : 'All audible and in range.'}`)
