// Draws a fade with pointer events in dist/app.wasm and hears it in dist/engine.wasm, as an export renders it.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const RATE = 48000, BLOCK = 128, CTRL = 1, Z = 122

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

test('a volume fade drawn in the arrangement is heard in the export', async () => {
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
  const render = () => {
    const { x, lend } = engine
    const e = x.bl_open(RATE)
    assert(x.bl_sample_begin(e, id, 1, wave.length))
    for (let at = 0; at < wave.length; at += 4096) assert(lend(wave.slice(at, at + 4096), (p, n) => x.bl_sample_write(e, id, 0, at, p, n)).result)
    assert.equal(lend(plan(), (p, n) => x.bl_plan(e, p, n)).result, 0)
    assert(x.bl_play(e, 0))
    const l = x.blood_alloc(BLOCK * 4, 16) >>> 0, r = x.blood_alloc(BLOCK * 4, 16) >>> 0
    const out = new Float32Array(RATE * 8 - RATE * 8 % BLOCK)
    for (let at = 0; at < out.length; at += BLOCK) {
      assert.equal(x.bl_render(e, l, BLOCK, r, BLOCK), BLOCK)
      out.set(new Float32Array(x.memory.buffer, l, BLOCK), at)
    }
    return out
  }
  const level = (out, seconds) => Math.abs(out[Math.round(seconds * RATE)])

  const flat = render()
  assert(Math.abs(level(flat, 1) - level(flat, 7)) < 1e-4 && level(flat, 1) > 0.1)

  // The Automation button, then two points in the lane below the track. The lane is 208 to 1192 across and 164 to 268 down.
  click(1390, 82)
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
