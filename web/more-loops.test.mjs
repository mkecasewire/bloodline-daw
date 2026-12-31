// Run after `node tools/build.mjs engine`: node --test web/more-loops.test.mjs
// The later sets of built-in loops (sounds/more_loops.blood), as the app has them made.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { renderBuiltin } from './builtin.js'
import { instantiate } from './wasm.js'

const RATE = 48000
const TEMPOS = [80, 97.3, 120, 140, 175]
const PARTS = { drums: true, bass: false, chords: true, texture: true }
const OLD = ['attic', 'harbour', 'undertow', 'slipstream', 'boulevard', 'courtyard']
const NEW = ['foundry', 'stairwell', 'lagoon', 'skyline', 'glacier', 'mirrorball']
const engine = await instantiate(new WebAssembly.Module(await readFile(new URL('../dist/engine.wasm', import.meta.url))))

const make = (id, bpm) => renderBuiltin(engine, { id, bpm, semitones: 0, stereo: PARTS[id.split('-')[1]] }, RATE).channels
const loopsOf = (set) => [...Object.keys(PARTS), 'drums-calm', 'bass-calm'].map((part) => `${set}-${part}`)
const beatsOf = (id) => id.includes('drums') && !id.startsWith('glacier') ? 8 : 16

/** Loudness of a whole loop as in ITU-R BS.1770, in dB. It goes round twice, so the filters are settled. */
function loudness(channels) {
  let sum = 0
  for (const x of [channels[0], channels[1] ?? channels[0]]) {
    let a = 0, b = 0, c = 0, d = 0
    for (let i = 0; i < x.length * 2; i++) {
      const v = x[i % x.length]
      const y = 1.53512485958697 * v + a
      a = -2.69169618940638 * v + 1.69065929318241 * y + b
      b = 1.19839281085285 * v - 0.73248077421585 * y
      const z = y + c
      c = -2 * y + 1.99004745483398 * z + d
      d = y - 0.99007225036621 * z
      if (i >= x.length) sum += z * z / x.length
    }
  }
  return 10 * Math.log10(sum) - 0.691
}

function largestStep(x, from, to) {
  let step = 0
  for (let i = from + 1; i < to; i++) step = Math.max(step, Math.abs(x[i] - x[i - 1]))
  return step
}

for (const set of NEW) {
  test(`${set}: exact lengths and no click at the seam at five tempos`, () => {
    for (const id of loopsOf(set)) {
      for (const bpm of TEMPOS) {
        const channels = make(id, bpm)
        for (const x of channels) {
          assert.equal(x.length, Math.round(beatsOf(id) * 60 / bpm * RATE), `${id} at ${bpm}`)
          assert.ok(x.every((v) => Math.abs(v) <= 0.89126), `${id} at ${bpm}: too loud or not a number`)
          const beside = Math.max(largestStep(x, 0, 200), largestStep(x, x.length - 200, x.length))
          assert.ok(Math.abs(x[0] - x.at(-1)) <= beside * 1.5, `${id} at ${bpm}: the seam clicks`)
        }
      }
    }
  })

  test(`${set}: the same again, and all of it together stays below full scale`, () => {
    for (const bpm of [80, 175]) {
      for (const calm of ['', '-calm']) {
        const mix = new Float32Array(Math.round(16 * 60 / bpm * RATE) * 2)
        for (const id of [`${set}-drums${calm}`, `${set}-bass${calm}`, `${set}-chords`, `${set}-texture`]) {
          const channels = make(id, bpm)
          make(id, bpm).forEach((x, i) => assert.ok(Buffer.from(x.buffer).equals(Buffer.from(channels[i].buffer)), `${id} at ${bpm} differs`))
          for (let i = 0; i < mix.length; i++) mix[i] += (channels[i % 2] ?? channels[0])[(i >> 1) % channels[0].length]
        }
        const peak = mix.reduce((most, v) => Math.max(most, Math.abs(v)), 0)
        assert.ok(peak < 1, `${set}${calm} at ${bpm}: ${peak}`)
      }
    }
  })
}

test('each kind of loop is as loud as those of the first sets', () => {
  for (const part of Object.keys(PARTS)) {
    const old = OLD.map((set) => loudness(make(`${set}-${part}`, 120)))
    for (const set of NEW) {
      for (const id of loopsOf(set).filter((id) => id.split('-')[1] === part)) {
        const level = loudness(make(id, 120))
        assert.ok(level > Math.min(...old) - 0.5 && level < Math.max(...old) + 0.5, `${id}: ${level.toFixed(1)} dB beside ${old.map((x) => x.toFixed(1))}`)
      }
    }
  }
})

test('no loop takes more than a second to make', () => {
  for (const id of NEW.flatMap(loopsOf)) {
    // The slowest tempo is the longest loop. Processor time does not count the waiting for other programs.
    let best = Infinity
    for (let i = 0; i < 3 && best > 1000; i++) {
      const start = process.cpuUsage()
      make(id, TEMPOS[0])
      const { user, system } = process.cpuUsage(start)
      best = Math.min(best, (user + system) / 1000)
    }
    assert.ok(best < 1000, `${id}: ${Math.round(best)} ms`)
  }
})
