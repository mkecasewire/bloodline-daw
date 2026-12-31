// Run with: node --test tools/block_work.test.mjs. It needs both files in dist/.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { dearest, meter, play, song } from './block_work.mjs'

const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const metered = meter(readFileSync(new URL('../dist/engine.wasm', import.meta.url)))

for (const [name, seconds] of [['demo', 60], ['tracks', 6]]) {
  test(`no block of the song "${name}" is more than three times as dear as the one in the middle`, async () => {
    const { middle, blocks: [most] } = dearest(play(metered, await song(dist, name), seconds))
    assert.ok(middle.work > 10_000)
    assert.ok(most.work <= 3 * middle.work, `${(most.work / middle.work).toFixed(1)} times at ${most.place.toFixed(2)} s, after: ${most.what || 'nothing'}`)
  })
}

test('the same work is counted again', async () => {
  const music = await song(dist, 'demo')
  const [a, b] = [0, 1].map(() => play(metered, music, 1).map(({ work }) => work))
  assert.deepEqual(a, b)
})
