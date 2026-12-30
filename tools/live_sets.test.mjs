// The import of Live sets in the built app. Needs node tools/build.mjs.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { checkSet, clipsOf, differences, openBuild, shared, summary, withoutNames } from './live_sets.mjs'
import { madeUpSets, SECRET } from './live_sets/sets.mjs'

const build = await openBuild()
const sets = [...madeUpSets()]
const results = sets.map(({ name, xml }) => ({ set: name, ...checkSet(build, xml) }))
const kind = (name) => name.replace(/^Live \d+, /, '')

test('every made-up set comes in as it is, and the same from each version of Live', () => {
  assert.ok(results.length >= 30)
  for (const { set, refused, faults, numbers, changed, leftOut } of results) {
    assert.deepEqual({ refused, faults }, { refused: undefined, faults: [] }, set)
    const newest = results.find((other) => other.set === `Live 12, ${kind(set)}`)
    assert.deepEqual({ numbers, changed, leftOut }, { numbers: newest.numbers, changed: newest.changed, leftOut: newest.leftOut }, set)
  }
})

test('the report has no name that a person wrote', () => {
  for (const { name, xml } of sets) assert.ok(xml.includes(SECRET) || name.endsWith('empty song'), name)
  const text = summary(results) + JSON.stringify(results)
  assert.ok(!text.includes(SECRET) && !/\.wav/.test(text))
  assert.ok(/Old Synth/.test(text), 'the name of a plugin is kept')
  assert.ok(!sets.some(({ xml }) => withoutNames(xml).includes(SECRET)))
})

test('a clip that is lost or moved is a fault', () => {
  const { xml } = sets.find(({ name }) => name === 'Live 11, warped loops')
  assert.deepEqual(clipsOf(xml).map((track) => track.map(({ start, end }) => [start, end])), [[[0, 16], [16, 21.5], [32, 40]], [[1.5, 65.5]]])
  // An app that reads another tag than Live writes.
  const faults = (from, to) => {
    const encode = TextEncoder.prototype.encode
    TextEncoder.prototype.encode = function (text) { return encode.call(this, text.includes('<Ableton') ? text.replace(from, to) : text) }
    try { return checkSet(build, xml).faults } finally { TextEncoder.prototype.encode = encode }
  }
  assert.deepEqual(faults('', ''), [])
  assert.deepEqual(faults('<CurrentStart Value="16" />', '<CurrentStart Value="17" />'), ['Clips begin at another place than in the set.'])
  assert.deepEqual(faults('<CurrentStart Value="16" /><CurrentEnd Value="21.5" />', '<CurrentStart Value="80" /><CurrentEnd Value="85.5" />'), ['Clips are missing, and the report does not say so.', 'Clips lie where the set has none.'])
})

test('sentences of different sets are counted together', () => {
  assert.equal(shared('Name, Name and 3 more: The effect Echo.'), 'The effect Echo.')
  assert.equal(shared('1 note clip that is switched off.'), shared('12 note clips that are switched off.'))
  assert.equal(shared('1 audio clip that plays nothing.'), shared('12 audio clips that play nothing.'))
  const [a, b] = [results[0], { ...results[0], leftOut: ['The effect Echo.'], numbers: { ...results[0].numbers, tracks: 0 } }]
  assert.equal(differences([a], [{ ...a, ms: 9e9 }]), 'No set came out differently.')
  assert.match(differences([a], [b]), /1 {2}new, left out: The effect Echo\.[^]*fewer tracks/)
})

test('a folder of sets, from the command line', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'bloodline-sets-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  writeFileSync(join(folder, `${SECRET}.als`), gzipSync(sets[0].xml))
  writeFileSync(join(folder, `${SECRET} broken.als`), 'nothing')
  const run = (...options) => execFileSync(process.execPath, [new URL('live_sets.mjs', import.meta.url).pathname, folder, ...options], { encoding: 'utf8' })
  const kept = join(folder, 'kept.json')
  const text = run('--save', kept)
  assert.match(text, /^2 sets: 1 read, 1 refused, 0 with a fault\./)
  assert.ok(!text.includes(SECRET) && !readFileSync(kept, 'utf8').includes(SECRET))
  assert.match(run('--compare', kept), /No set came out differently\./)
  assert.ok(run('--paths').includes(`${SECRET} broken.als`))
})
