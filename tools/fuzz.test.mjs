// Run after `node tools/build.mjs`. The file readers are built when they have changed, which needs Blood.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fuzz } from './fuzz.mjs'
import { damageBytes, damageJson, damageLines, damageXml, Random, randomFlac, randomMidi, randomWave } from './fuzz/damage.mjs'
import { TARGETS } from './fuzz/targets.mjs'

<<<<<<< HEAD
const CASES = { project: 150, plan: 25, app: 15, engine: 15, sampled: 300, flac: 1000, midi: 2000, wave: 2000, ableton: 60, reaper: 1000, reaper_song: 60, dawproject: 500, lmms: 1000, score: 1000, musescore: 1000, tracker: 1000, guitarpro: 500, audacity: 1000, renoise: 1000, mpc: 1000 }
=======
const CASES = { project: 150, plan: 25, app: 15, engine: 15, sampled: 300, flac: 1000, midi: 2000, wave: 2000, ableton: 60, reaper: 1000, reaper_song: 60, dawproject: 500, lmms: 1000, score: 1000, musescore: 1000, tracker: 1000, guitarpro: 500, audacity: 1000, aaf: 1000, renoise: 1000 }
>>>>>>> origin/import/aaf

test('the readers and exports survive a short attack', async () => {
  for (const name of TARGETS) {
    const { cases, accepted, failures } = await fuzz(name, { seed: 1, cases: CASES[name] })
    assert.deepEqual(failures.map((f) => `${f.failure}, see ${f.file}`), [], name)
    assert.equal(cases, CASES[name], name)
    assert.ok(accepted > 0, `${name}: no case was accepted, so little was tried`)
  }
})

test('a seed always makes the same cases', () => {
  const bytes = Uint8Array.from({ length: 300 }, (_, i) => i)
  for (const make of [randomFlac, randomMidi, randomWave, (r) => damageBytes(r, bytes), (r) => damageJson(r, '{"a":[1,2,{"b":"c"}]}'), (r) => damageXml(r, '<a><b Value="1" /></a>'), (r) => damageLines(r, '<A\nB 1 2\n>')]) {
    for (let seed = 0; seed < 50; seed++) assert.deepEqual(make(new Random(seed)), make(new Random(seed)))
  }
})

test('damage that cuts the mark of an earlier one still gives a case', () => {
  const text = '{"a":[1,2,{"b":"c","d":"e"}],"f":"g","h":["i","j"]}'
  for (const seed of [22347, 41061]) assert.ok(damageJson(new Random(seed), text).length > 0)
})
