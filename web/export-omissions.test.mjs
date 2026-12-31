import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createListenFirst, exportMix } from './listen-first.js'
import { saveExportPrefs } from './wav.js'

test('Include them brings back the marked track and respects the mix', () => {
  const plan = Float64Array.from([
    2, 120, 4, 0, 0, 0, 0, 1, 3, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0,
    1, 1, 0, 1, 0, 1,
    2, 1, 0, 0, 0, 1,
    3, 1, 0, 1, 0, 1,
  ])
  const audible = mix => [mix[23], mix[29], mix[35]]
  assert.deepEqual(audible(exportMix(plan, [1])), [0, 0, 1])
  assert.deepEqual(audible(exportMix(plan, [1], true)), [1, 0, 1])
  assert.deepEqual(audible(plan), [1, 0, 1])
})

test('each album song uses its own marks while a second output is chosen', () => {
  let second = 'phones'
  const listen = createListenFirst({
    song: () => 1, app: { marks: () => [3] }, settings: { get: () => second },
    storage: () => ({ getItem: key => key.endsWith(':2') ? '{"marks":[1]}' : null }),
  })
  assert.deepEqual(listen.forExport(1), [3])
  assert.deepEqual(listen.forExport(2), [1])
  second = null
  assert.deepEqual(listen.forExport(2), [])
})

test('export preferences keep neither names nor a choice to include cues', () => {
  let prefs
  saveExportPrefs(JSON.stringify({ format: 'wav', omissions: { marked: 'Cue' }, include_marked: true, finish_marked: true }),
    { setItem: (_, json) => { prefs = JSON.parse(json) } })
  assert.deepEqual(prefs, { format: 'wav' })
})
