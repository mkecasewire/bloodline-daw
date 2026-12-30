// Draws a fade with pointer events in dist/app.wasm and hears it in dist/engine.wasm, as an export renders it.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const RATE = 48000, BLOCK = 128, CTRL = 1, Z = 122
// Where the buttons above the tracks and the first track's volume are.
const AUTOMATION = [1280, 82], WRITE = [1408, 82], SLIDER = [1319, 152]

async function open(name) {
  const { instance } = await WebAssembly.instantiate(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)), {})
  const x = instance.exports
  x.__wasm_call_ctors?.()
  const lend = (data, use) => {
    if (!data.length) return { result: use(0, 0), after: data }
    const ptr = x.blood_alloc(data.byteLength, 16) >>> 0
    new data.constructor(x.memory.buffer, ptr, data.length).set(data)
    const result = use(ptr, data.length)
    const after = new data.constructor(x.memory.buffer, ptr, data.length).slice()
    x.blood_free(ptr, data.byteLength)
    return { result, after }
  }
  return { x, lend }
}

// The app with eight seconds of a steady level on a track of its own, and the engine.
async function song() {
  const app = await open('app'), engine = await open('engine')
  const h = app.x.open_surface(1440, 900, 0), header = app.x.blood_alloc(128, 16) >>> 0
  let now = 0n
  const step = (kind = 0, mods = 0, a = 0, b = 0) => {
    now += 16_666_667n
    assert(app.x.step_surface(h, now, kind, mods, kind === 7 ? a : Math.round(a * 16), Math.round(b * 16), header, 32))
  }
  const click = (x, y, mods = 0) => {
    step(3, mods, x, y); step(4, mods, x, y); step(5, mods, x, y)
    now += 1_000_000_000n
    step()
  }
  step()
  // Eight seconds of a steady level, on a track of its own.
  const wave = new Float32Array(RATE * 8).fill(0.5)
  const id = app.lend(new TextEncoder().encode('steady'), (p, n) => app.x.app_import_begin(h, p, n, RATE, 2, wave.length)).result
  for (let at = 0; at < wave.length; at += 16384) app.lend(wave.slice(at, at + 16384), (p, n) => assert(app.x.app_import_feed(h, id, p, n, p, n)))
  assert(app.x.app_import_end(h, id, -1, 0))
  step()

  const plan = () => {
    const need = app.x.app_plan(h, 0, 0, 0) >>> 0
    return app.lend(new Float64Array(need), (p, n) => app.x.app_plan(h, 0, p, n)).after
  }
  const load = () => {
    const { x, lend } = engine
    const e = x.bl_open(RATE)
    assert(x.bl_sample_begin(e, id, 1, wave.length))
    for (let at = 0; at < wave.length; at += 4096) assert(lend(wave.slice(at, at + 4096), (p, n) => x.bl_sample_write(e, id, 0, at, p, n)).result)
    assert.equal(lend(plan(), (p, n) => x.bl_plan(e, p, n)).result, 0)
    assert(x.bl_play(e, 0))
    return e
  }
  // Renders the song. `before` is called with the engine and the frame before every block.
  const render = before => {
    const { x } = engine
    const e = load()
    const l = x.blood_alloc(BLOCK * 4, 16) >>> 0, r = x.blood_alloc(BLOCK * 4, 16) >>> 0
    const out = new Float32Array(RATE * 8 - RATE * 8 % BLOCK)
    for (let at = 0; at < out.length; at += BLOCK) {
      before?.(e, at)
      assert.equal(x.bl_render(e, l, BLOCK, r, BLOCK), BLOCK)
      out.set(new Float32Array(x.memory.buffer, l, BLOCK), at)
    }
    return out
  }
  return { app, engine, h, step, click, plan, render }
}

const level = (out, seconds) => Math.abs(out[Math.round(seconds * RATE)])

test('a volume fade drawn in the arrangement is heard in the export', async () => {
  const { step, click, render } = await song()
  const flat = render()
  assert(Math.abs(level(flat, 1) - level(flat, 7)) < 1e-4 && level(flat, 1) > 0.1)

  // The Automation button, then two points in the lane below the track. The lane is 208 to 1192 across and 164 to 268 down.
  click(...AUTOMATION)
  click(228, 184)
  click(480, 256)
  const faded = render()
  const levels = [0.5, 3, 5, 7.5].map(s => level(faded, s))
  assert(levels.every((v, i) => i === 0 || v < 0.9 * levels[i - 1]), `no fade: ${levels}`)
  // Undo takes back one point at a time.
  step(7, CTRL, Z)
  step(7, CTRL, Z)
  assert.deepEqual(render(), flat)
})

test('a slider moved while the song plays is exported as it was heard', async () => {
  const { app, engine, h, step, click, plan, render } = await song()
  // Write, then the volume slider of the track, which is held from the first to the fifth second.
  click(...WRITE)
  const FRAME = 6 * BLOCK
  let revision = app.x.app_revision(h), held = 0
  const heard = render((e, at) => {
    if (at % FRAME) return
    const seconds = at / RATE
    app.x.app_transport(h, seconds, 1)
    const x = SLIDER[0] - 50 * Math.min(1, Math.max(0, (seconds - 1) / 3))
    if (seconds < 1) step()
    else if (seconds < 5) {
      if (!held++) { step(3, 0, x, SLIDER[1]); step(4, 0, x, SLIDER[1]) }
      step(3, 0, x, SLIDER[1])
    } else if (held > 0) { step(5, 0, x, SLIDER[1]); held = -1e9 } else step()
    const now = app.x.app_revision(h)
    if (now === revision) return
    revision = now
    assert.equal(engine.lend(plan(), (p, n) => engine.x.bl_plan(e, p, n)).result, 0)
  })
  app.x.app_transport(h, 8, 0)
  step()
  const exported = render()
  assert(level(heard, 4.5) < 0.6 * level(heard, 0.5), 'the slider was not heard')
  for (let s = 0.1; s < 7.9; s += 0.05) {
    assert(Math.abs(level(heard, s) - level(exported, s)) < 0.03 * level(heard, 0.5), `at ${s}: heard ${level(heard, s)}, exported ${level(exported, s)}`)
  }
})
