// Run with: node --test tools/block_work.test.mjs. It needs both files in dist/.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { counters, dearest, meter, play, song, start } from './block_work.mjs'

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

// The browser prepares a function when it first runs, so this is what makes the first block after Play slow.
test('at rest the engine runs the effects and instruments of a song with 40 tracks once, and it sounds the same', async () => {
  const music = await song(dist, 'tracks')
  const [cold, warmed] = [false, true].map((warm) => {
    let steps = 0
    const engine = start(new WebAssembly.Module(metered.bytes), music, ({ x, handle }) => {
      while (warm && x.bl_warm_step(handle)) steps++
    })
    const read = counters(engine.x, metered.names)
    const before = read()
    const sound = []
    let first
    for (let i = 0; i < 100; i++) {
      engine.render(128, true)
      first ??= read().filter((work, k) => work && !before[k]).length
      sound.push(...engine.left, ...engine.right)
    }
    return { steps, first, sound }
  })
  assert.ok(warmed.steps > 0)
  assert.ok(warmed.first < 0.6 * cold.first, `${warmed.first} of ${cold.first} functions run for the first time after Play`)
  assert.ok(Math.max(...cold.sound) > 0.01)
  assert.deepEqual(warmed.sound, cold.sound)
})
