import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { heavyParams, loadCatalog } from './effect_costs.mjs'

test('every effect is measured with all its settings, each within its range', () => {
  const effects = loadCatalog(fileURLToPath(new URL('..', import.meta.url)))
  const count = (sym) => effects.find((e) => e.sym === sym).params.length
  // One of each way to write them: a list, a match, and what is worked out from the place.
  assert.deepEqual(['GLITCH', 'ROOM', 'RESONATORS', 'LARGE_EQ', 'STEP_FX', 'VOLUME_SHAPE'].map(count), [10, 9, 32, 59, 110, 25])
  for (const e of effects) {
    heavyParams(e).forEach((x, i) => assert(x >= e.params[i].min && x <= e.params[i].max, `${e.name}: ${e.params[i].name}`))
  }
})
