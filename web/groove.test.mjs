// A cell of the launcher gets a groove while it plays: the real app makes the plans, and the real engine plays on from one to
// the other.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { A11Y, STRIDE } from './blood-ui/abi.js'
import { Engine } from './engine.js'
import { instantiate, lend, pull } from './wasm.js'

const RATE = 8000
const wasm = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const engineModule = await wasm('engine')
const x = instantiate(await wasm('app'))
const h = x.open_surface(1440, 900, 0)
const header = x.blood_alloc(128, 16) >>> 0
const encode = (value) => new TextEncoder().encode(value)
const save = () => JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, length) => x.app_save(h, ptr, length))))
const plan = () => pull(x, Float64Array, (ptr, length) => x.app_plan(h, 0, ptr, length))
let now = 0n
function step(kind = 0, mods = 0, a = 0, b = 0) {
  now += 16_666_667n
  assert.ok(x.step_surface(h, now, kind, mods, a, b, header, 32))
}

/** The middle of the last control with this name. */
function control(name) {
  const plane = (read, stride, most) => {
    const ptr = x.blood_alloc(stride * most, 16) >>> 0
    const count = read(h, ptr, most)
    const bytes = new Uint8Array(x.memory.buffer, ptr, stride * count).slice()
    x.blood_free(ptr, stride * most)
    return bytes
  }
  const cells = plane(x.read_surface_controls, STRIDE.control, 1000)
  const names = plane(x.read_surface_names, 1, 40000)
  const data = new DataView(cells.buffer)
  let found = null
  for (let at = 0; at < cells.length; at += STRIDE.control) {
    const from = data.getUint32(at + A11Y.labelAt, true)
    if (new TextDecoder().decode(names.subarray(from, from + data.getUint32(at + A11Y.labelLen, true))) !== name) continue
    const [left, top, w, tall] = [0, 4, 8, 12].map((k) => data.getFloat32(at + A11Y.x + k, true))
    found = [left + w / 2, top + tall / 2]
  }
  assert.ok(found, `no control ${name}`)
  return found
}

function click(name) {
  const [left, top] = control(name)
  for (const kind of [3, 4, 5]) step(kind, 0, Math.round(left * 16), Math.round(top * 16))
  now += 1_000_000_000n
  step()
}

/** Plays the cell for eight beats. The second plan comes at frame `swap`, between two blocks. */
function render(first, second, cell, swap) {
  const engine = new Engine(engineModule, RATE)
  const use = (words) => assert.equal(lend(engine.x, [words], (ptr, length) => engine.x.bl_plan(engine.handle, ptr, length)), 0)
  use(first)
  engine.x.bl_play(engine.handle, 0)
  lend(engine.x, [new Float64Array(2)], (ptr, length) => assert.equal(engine.x.bl_launch(engine.handle, 1, 0, cell, 0, 0, 0, ptr, length), 0))
  const size = 128
  const heard = new Float32Array(4 * RATE + size)
  const ptr = engine.x.blood_alloc(size * 8, 16) >>> 0
  for (let at = 0; at < 4 * RATE; at += size) {
    if (at === swap) use(second)
    engine.x.bl_render(engine.handle, ptr, size, ptr + size * 4, size)
    heard.set(new Float32Array(engine.x.memory.buffer, ptr, size), at)
  }
  return heard
}

test('a playing cell goes on without a gap when its notes get a groove', () => {
  const load = (song) => {
    assert.ok(lend(x, [encode(JSON.stringify(song))], (ptr, length) => x.app_load(h, ptr, length)))
    step()
  }
  const key = (code, mods = 0) => { step(7, mods, code); step() }
  const menu = () => key(63245, 2)
  step()
  click('Instrument track')
  let song = save()
  song.project.rows.push({ id: song.project.next_id++, name: 'Row' })
  load(song)
  key(103)
  menu()
  click('Edit')
  click('New notes')
  // A long low note and four short high ones, of which every second moves.
  song = save()
  song.notes[0].notes = [[0, 3.9, 40], ...[0, 0.25, 0.5, 0.75].map((at) => [at, 0.2, 72])].flatMap((x) => [...x, 0.8, 0])
  load(song)
  // To the song and back gives the grid the keys.
  key(103)
  key(103)
  const before = plan()
  menu()
  click('Notes')
  click('Groove…')
  const after = plan()
  assert.notDeepEqual(after, before)
  const cell = song.project.cells[0].clip.id
  const swapped = render(before, after, cell, 3 * 128)
  const old = render(before, before, cell, -1)
  const next = render(after, after, cell, -1)
  const peak = (from, to, value) => { let most = 0; for (let i = from; i < to; i++) most = Math.max(most, Math.abs(value(i))); return most }
  // A beat is 4,000 frames. Up to the first note that moves, the held notes go on as if nothing had happened.
  const held = peak(400, 1000, (i) => old[i])
  assert.ok(held > 0.01, `peak ${held}`)
  assert.equal(peak(0, 1000, (i) => swapped[i] - old[i]), 0)
  // The moved note comes at its new place only, and the next round of the cell is that of the new notes.
  assert.ok(peak(1000, 1300, (i) => swapped[i] - old[i]) > 0.01)
  // Its first notes still have the last of the old ones under them.
  assert.equal(peak(18000, 32000, (i) => swapped[i] - next[i]), 0)
})
