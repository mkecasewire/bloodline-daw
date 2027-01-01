// Run after `node tools/build.mjs`. The file readers are built when they have changed, which needs Blood.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fuzz } from './fuzz.mjs'
import { damageBytes, damageJson, damageLines, damageXml, Random, randomFlac, randomMidi, randomWave } from './fuzz/damage.mjs'
import { SIZE } from './fuzz/sounds.mjs'
import { open, TARGETS, unattacked } from './fuzz/targets.mjs'

const CASES = { project: 150, steps: 60, plan: 25, app: 15, engine: 15, sampled: 300, flac: 1000, midi: 2000, wave: 2000, ableton: 60, reaper: 1000, reaper_song: 60, dawproject: 500, lmms: 1000, score: 1000, musescore: 1000, tracker: 1000, guitarpro: 500, abc: 1000, audacity: 1000, aaf: 1000, ardour: 1000, renoise: 1000, sysex: 1000, mpc: 1000, vital: 1000, hydrogen: 1000, decent: 1000, stylefiles: 1000, spectro: 100,
  lab: 40, listen: 30, edits: 100, master: 50, play: 150, process: 150, repair: 80, advice: 25, stretch: 25, tune: 25, speechband: 20, beats: 35, reference: 50, align: 80, ride: 45, voice: 50, mp3: 20, sections: 25, alike: 200, captures: 1000, files: 150, unmix: 2, devices: 40 }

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

test('an instrument with more zones than the app loads counts as refused', () => {
  const zones = (count) => new TextEncoder().encode('<region> sample=a.wav\n'.repeat(count))
  const { run } = open('sampled')
  assert.equal(run(zones(2), () => {}), true)
  assert.equal(run(zones(4097), () => {}), false)
})

test('every module of the site has a target, and one without is named', (t) => {
  assert.deepEqual(unattacked(), [])
  const folder = mkdtempSync(join(tmpdir(), 'modules-'))
  t.after(() => rmSync(folder, { recursive: true }))
  for (const name of ['alike.wasm', 'later.wasm', 'later.js']) writeFileSync(join(folder, name), '')
  assert.deepEqual(unattacked(folder), ['later.wasm'])
})

test('the target alike reaches the descriptions and the search', () => {
  const { run } = open('alike')
  const lines = (...calls) => new TextEncoder().encode(calls.join('\n') + '\n')
  assert.equal(run(lines(`alike_describe 48000 48000*tone [] ${SIZE}*0`), () => {}), true)
  assert.equal(run(lines(`alike_nearest ${SIZE}*noise ${20 * SIZE}*noise 10*0`), () => {}), true)
})
