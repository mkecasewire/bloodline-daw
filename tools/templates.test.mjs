// Plays every template with the built app and engine. Run node tools/build.mjs first.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { openWindow } from '../web/blood-ui/window.js'
import { Engine } from '../web/engine.js'
import { pull } from '../web/wasm.js'
import { renderMix } from '../web/wav.js'

const read = (name) => readFile(new URL(`../dist/${name}.wasm`, import.meta.url))
const RATE = 44100

// The plan of a new song that the host filled with a template. That the buttons ask for it is tested in app/.
async function start(which) {
  const ui = await openWindow(await read('app'), 1280, 720, false)
  ui.step(20)
  assert.ok(ui.exports.app_template(ui.handle, which))
  const plan = pull(ui.exports, Float64Array, (p, n) => ui.exports.app_plan(ui.handle, 0, p, n))
  ui.close()
  return plan
}

for (const [i, [name, tracks, sounds]] of [['Beat', 2, true], ['Song', 7, true], ['Voice', 1, false], ['Loops', 6, false]].entries()) {
  test(`the ${name} template plays below full scale`, async () => {
    const plan = await start(i + 1)
    assert.equal(plan[8], tracks)
    const engine = new Engine(await WebAssembly.compile(await read('engine')), RATE)
    if (!sounds) {
      // Nothing to hear yet, but the engine takes the song with its effects and stays silent.
      assert.equal(engine.plan(plan), 0)
      engine.x.bl_play(engine.handle, 0)
      engine.render(4096)
      assert.ok(engine.left.every((v) => v === 0))
      return
    }
    const { peak, frames } = await renderMix(engine, plan, RATE)
    assert.ok(peak > 0.25 && peak < 0.9, `peak ${peak}`)
    assert.ok(frames > 20 * RATE)
  })
}
