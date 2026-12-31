// "Between two sounds…" from end to end: the real app makes the relatives and the real engine plays them.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createBlendRelatives } from './between-sounds.js'
import { A11Y, STRIDE } from './blood-ui/abi.js'
import { createPlayer } from './capture-worker.js'
import { drainEffects, instantiate, lend, pull } from './wasm.js'

const RATE = 48000
const LISTEN = 410
const wasm = await readFile(new URL('../dist/engine.wasm', import.meta.url))
const appModule = new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url)))
const encode = (text) => new TextEncoder().encode(text)
const decode = (bytes) => new TextDecoder().decode(bytes)

// The app makes the same relatives in every new window, so each note is played only once.
const known = new Map()

function open() {
  const x = instantiate(appModule)
  const handle = x.open_surface(1440, 900, 0)
  // What the app takes, and the plans and sounds that went by.
  const plays = []
  const player = async (options) => {
    const real = await createPlayer(options)
    return { play(plan, frames) {
      const key = plan.join()
      if (!known.has(key)) known.set(key, real.play(plan, frames))
      plays.push(known.get(key))
      return known.get(key)
    } }
  }
  const relatives = createBlendRelatives({
    ui: () => ({ exports: x, handle, wake() {} }), audio: { sampleRate: () => RATE, load: async () => null }, wasm: async () => wasm, player,
  })
  let now = 0n
  const step = (kind = 0, a = 0, b = 0) => {
    now += 16_666_667n
    lend(x, [new Uint32Array(32)], (ptr, n) => x.step_surface(handle, now, kind, 0, a, b, ptr, n))
  }
  function controls() {
    step()
    const names = x.blood_alloc(65536, 16) >>> 0
    const nodes = x.blood_alloc(500 * STRIDE.control, 16) >>> 0
    const length = x.read_surface_names(handle, names, 65536)
    const count = x.read_surface_controls(handle, nodes, 500)
    const view = new DataView(x.memory.buffer, nodes)
    const text = new Uint8Array(x.memory.buffer, names, length)
    const all = Array.from({ length: count }, (_, i) => {
      const at = i * STRIDE.control
      const [left, top, w, h] = [0, 4, 8, 12].map((k) => view.getFloat32(at + A11Y.x + k, true))
      const from = view.getUint32(at + A11Y.labelAt, true)
      return { name: decode(text.slice(from, from + view.getUint32(at + A11Y.labelLen, true))), x: left + w / 2, y: top + h / 2 }
    })
    x.blood_free(names, 65536)
    x.blood_free(nodes, 500 * STRIDE.control)
    return all
  }
  return {
    plays, relatives,
    names: () => controls().map(({ name }) => name),
    press(name) {
      const found = controls().findLast((one) => one.name === name)
      assert(found, `there is no "${name}"`)
      for (const kind of [3, 4, 5]) step(kind, found.x * 16, found.y * 16)
      now += 1_000_000_000n
      step()
    },
    run: (name) => assert(lend(x, [encode(name)], (ptr, n) => x.app_run(handle, ptr, n)), name),
    asked: () => drainEffects(x, handle).filter(([effect]) => effect === LISTEN).map(([, argument]) => argument),
  }
}

const relativesOf = (app) => app.names().filter((name) => /^Relative \d$/.test(name))
/** Weighted by how loud the ear finds it, with the two filters of ITU-R BS.1770 for 48 kHz. */
function weighted(data) {
  for (const [b0, b1, b2, a1, a2] of [[1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585], [1, -2, 1, -1.99004745483398, 0.99007225036621]]) {
    let [x1, x2, y1, y2] = [0, 0, 0, 0]
    data = Float64Array.from(data, (x) => {
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      [x2, x1, y2, y1] = [x1, x, y1, y]
      return y
    })
  }
  return data
}

/** The loudest 400 ms, in dB. */
function level(sides) {
  const [left, right] = sides.map(weighted)
  const part = RATE / 10
  const parts = Array.from({ length: Math.floor(left.length / part) }, (_, i) => {
    let sum = 0
    for (let k = i * part; k < (i + 1) * part; k++) sum += left[k] ** 2 + right[k] ** 2
    return sum / part
  })
  return 10 * Math.log10(Math.max(...parts.slice(3).map((_, i) => (parts[i] + parts[i + 1] + parts[i + 2] + parts[i + 3]) / 4)))
}

test('twenty surprises are heard, finite and as loud as the sound they come from', async () => {
  let checked = 0
  for (const kind of ['Synth', 'FM synth', 'Wavetable', 'Struck', 'Six operators']) {
    const search = async () => {
      const app = open()
      app.run('Add instrument track')
      app.run(`Use instrument: ${kind}`)
      app.run('Between two sounds…')
      app.press('Very different')
      await app.relatives.start(app.asked()[0])
      return app
    }
    const count = relativesOf(await search()).length
    assert(count > 0, `${kind} has no relatives`)
    for (let i = 0; i < Math.min(count, 5); i++) {
      const app = await search()
      const before = level(app.plays[0])
      app.press(relativesOf(app)[i])
      // The next search begins with the sound that was just chosen, at its corrected level.
      app.press('A little different')
      app.plays.length = 0
      await app.relatives.start(app.asked().at(-1))
      const [sound] = app.plays
      assert(sound.every((channel) => channel.every(Number.isFinite)))
      const off = level(sound) - before
      assert(Math.abs(off) < 1.1, `relative ${i + 1} of ${kind} lies ${off.toFixed(1)} dB off`)
      checked++
    }
  }
  assert(checked >= 20, `only ${checked} relatives`)
})
