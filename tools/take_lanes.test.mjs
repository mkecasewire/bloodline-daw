// Builds one take out of three with the built app and compares every frame that the engine plays. Run node tools/build.mjs first.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { openWindow } from '../web/blood-ui/window.js'
import { Engine } from '../web/engine.js'
import { chunks, lend, pull } from '../web/wasm.js'
import { renderMix } from '../web/wav.js'

const RATE = 48000
const PASS = 2 * RATE
const FADE = 0.01 * RATE
const TAKES = 3
const read = (name) => readFile(new URL(`../dist/${name}.wasm`, import.meta.url))

// Three takes of two seconds. No two frames near each other are alike, so a frame of the wrong take or place shows.
const recording = Float32Array.from({ length: TAKES * PASS }, (_, i) => ((i * 7919 + Math.floor(i / PASS) * 101) % 2003) / 4006 - 0.25)

async function open() {
  const ui = await openWindow(await read('app'), 1440, 900, false)
  const { exports: x, handle: h } = ui
  let now = 0
  const step = (...input) => ui.step(now += 20, ...input)
  step()
  const id = lend(x, [new TextEncoder().encode('Voice')], (p, n) => x.app_import_begin(h, p, n, RATE, 1, recording.length))
  for (const { parts: [data] } of chunks([recording])) assert(lend(x, [data, data], (...args) => x.app_import_feed(h, id, ...args)))
  assert(x.app_import_end(h, id, -1, -1))
  const load = (change) => {
    const saved = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (p, n) => x.app_save(h, p, n))))
    change(saved.project)
    assert(lend(x, [new TextEncoder().encode(JSON.stringify(saved))], (p, n) => x.app_load(h, p, n)))
    step()
  }
  // The same clip as after recording with the loop on, on beats 0 to 4 at 120 bpm.
  const use = (take) => load((p) => Object.assign(p.clips[0], { start: 0, offset: 2 * take, dur: 2, takes: { count: TAKES, take, pass: 2 } }))
  const mouse = (kind, x, y) => step(kind, 0, Math.round(x * 16), Math.round(y * 16))
  const control = (name) => step().controls.find((c) => c.name === name)?.rect
  const drag = (from, to) => {
    mouse(3, ...from), mouse(4, ...from)
    mouse(3, (from[0] + to[0]) / 2, to[1]), mouse(3, ...to), mouse(5, ...to)
    now += 1000
    step()
  }
  const click = (name) => {
    const [x, y, w, h] = control(name)
    drag([x + w / 2, y + h / 2], [x + w / 2, y + h / 2])
  }
  const pieces = () => {
    const saved = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (p, n) => x.app_save(h, p, n))))
    return saved.project.clips.sort((a, b) => a.start - b.start).map((c) => [c.start, c.takes?.take])
  }
  const plan = () => pull(x, Float64Array, (p, n) => x.app_plan(h, 0, p, n))
  return { use, click, drag, control, step, pieces, plan, id }
}

async function render(plan, id) {
  const engine = new Engine(await WebAssembly.compile(await read('engine')), RATE)
  assert(engine.begin(id, 1, recording.length))
  for (const { at, parts } of chunks([recording])) assert(engine.write(id, at, parts))
  const { blocks } = await renderMix(engine, plan, RATE)
  const out = []
  for (const [left] of blocks) out.push(...left)
  return out
}

test('three takes and five seams play the right frame of the right take everywhere', async () => {
  const app = await open()
  const whole = []
  for (let take = 0; take < TAKES; take++) {
    app.use(take)
    whole.push(await render(app.plan(), app.id))
  }
  app.use(0)
  const LEFT = 208
  const [, top] = app.control('Voice menu')
  // The lanes need the clip selected: a press on its name strip.
  app.drag([LEFT + 20, top - 1], [LEFT + 20, top - 1])
  app.click('Show takes')
  const lane = (take) => {
    const [, y, , h] = app.control(`Listen to take ${take + 1} of Voice`)
    return y + h / 2
  }
  // W shows the four beats, and 4 percent more, between the files and the track headers.
  app.step(7, 0, 119)
  const x = (b) => LEFT + b * (1440 - 208 - 248) / (4 * 1.04)
  // From a little inside, because a press on a seam moves it.
  const choose = (take, from, to) => app.drag([x(from) + 6, lane(take)], [x(to), lane(take)])
  for (const args of [[1, 0.5, 1], [2, 1, 2], [1, 2.5, 3], [2, 3, 4]]) choose(...args)
  const want = [[0, 0], [0.5, 1], [1, 2], [2, 0], [2.5, 1], [3, 2]]
  assert.deepEqual(app.pieces(), want)
  compare(await render(app.plan(), app.id), whole, want)

  // One seam over another: the take between them is gone.
  app.drag([x(1), lane(0)], [x(2.5), lane(0)])
  const less = [[0, 0], [0.5, 1], [3, 2]]
  assert.deepEqual(app.pieces(), less)
  compare(await render(app.plan(), app.id), whole, less)

  // Listening to a take plays all of it, without a trace of the seams.
  app.click('Listen to take 3 of Voice')
  assert.deepEqual(app.pieces(), less)
  compare(await render(app.plan(), app.id), whole, [[0, 2]], 1e-6)
})

// Every frame has to be that of its take, or around a seam the blend of the two.
function compare(mix, whole, pieces, slack = 0) {
  assert.equal(mix.length, PASS)
  for (let i = 0; i < mix.length; i++) {
    const k = pieces.findLastIndex(([beat]) => i >= beat * RATE / 2)
    let want = whole[pieces[k][1]][i], allowed = slack
    for (const n of [k, k + 1]) {
      const at = i - (pieces[n]?.[0] * RATE / 2 - FADE / 2)
      if (!(n > 0 && at >= 0 && at < FADE)) continue
      const g = Math.PI / 2 * at / FADE
      want = whole[pieces[n - 1][1]][i] * Math.cos(g) + whole[pieces[n][1]][i] * Math.sin(g)
      // The engine reads its sine from a table.
      allowed = 1e-4
    }
    if (Math.abs(mix[i] - want) > allowed) assert.fail(`frame ${i}: ${mix[i]} instead of ${want}`)
  }
}
