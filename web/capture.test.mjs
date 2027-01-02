// Captures a performance with the built modules, then plays the song it made next to what was heard.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Engine } from './engine.js'
import { instantiate, lend, pull } from './wasm.js'

const RATE = 8000
const BEAT = RATE / 2
const BLOCK = 128
const [appModule, engineModule] = await Promise.all(['app', 'engine'].map(async (name) =>
  WebAssembly.compile(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))))

test('a captured performance sounds like it did live', () => {
  const x = instantiate(appModule)
  const app = x.open_surface(1440, 900, 0)
  const header = x.blood_alloc(128, 16) >>> 0
  let now = 0n
  const step = (kind = 0, mods = 0, a = 0, b = 0) => {
    now += 1_000_000n
    assert.ok(x.step_surface(app, now, kind, mods, a, b, header, 32))
  }
  const click = (px, py) => { for (const kind of [3, 4, 5, 0]) step(kind, 0, px * 16, py * 16) }
  step()

  // Three beats of noise for the song and loops of 3 and 1.5 beats, each a different sound.
  const engine = new Engine(engineModule, RATE)
  const sounds = [16, 3, 1.5].map((beats, k) => {
    const data = Float32Array.from({ length: beats * BEAT }, (_, i) => 0.3 * Math.sin(i * (0.05 + 0.03 * k)) + 0.1 * Math.sin(i * i))
    const id = lend(x, [new TextEncoder().encode(`Sound ${k}`)], (p, n) => x.app_import_begin(app, p, n, RATE, 1, data.length))
    assert.ok(id)
    assert.ok(engine.begin(id, 1, data.length))
    for (let at = 0; at < data.length; at += 16384) {
      const part = data.slice(at, at + 16384)
      lend(x, [part], (p, n) => assert.ok(x.app_import_feed(app, id, p, n, p, n)))
      assert.ok(engine.write(id, at, [part]))
    }
    return id
  })

  // Two tracks with a clip each. Row 20 has a loop for both, row 21 a cell played once and a stop.
  const saved = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (p, n) => x.app_save(app, p, n))))
  const { project } = saved
  assert.ok(x.app_import_end(app, sounds[0], 400, 200))
  const track = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (p, n) => x.app_save(app, p, n)))).project.tracks[0]
  const window = { offset: 0, gain: 0.5, fade_in: 0, fade_out: 0 }
  const clip = (id, on) => ({ ...window, id, track: on, sample: sounds[0], name: 'Song', start: 0, dur: 8, tempo: 0 })
  const cell = (row, on, id, sample, dur, once = false) => ({ row, track: on, clip: { ...window, id, sample, name: 'Cell', dur, once } })
  Object.assign(project, {
    tracks: [{ ...track, id: 1 }, { ...track, id: 2 }],
    clips: [clip(10, 1), clip(11, 2)],
    rows: [{ id: 20, name: 'A' }, { id: 21, name: 'B' }],
    cells: [cell(20, 1, 30, sounds[1], 1.5), cell(20, 2, 31, sounds[2], 0.75), cell(21, 1, 32, sounds[2], 0.75, true), { row: 21, track: 2, clip: null }],
    next_id: 40,
  })
  lend(x, [new TextEncoder().encode(JSON.stringify(saved))], (p, n) => assert.ok(x.app_load(app, p, n)))
  const plan = () => pull(x, Float64Array, (p, n) => x.app_plan(app, 0, p, n))
  assert.equal(engine.plan(plan()), 0)
  step(7, 0, 103)
  step()
  click(208 + 106, 40 + 14)

  // Actions of `bl_launch` and the frames at which they are asked for: a row, a cell, the other row, back, stop all.
  const asks = [[1, 20, 2], [0, 30, 1], [1, 21, 2], [3, 1, 1], [4, 0, 0]].map((ask, i) => [...ask, [1, 4.3, 7.1, 9.2, 12.6][i] * BEAT])
  const record = (length, live) => {
    const out = new Float32Array(length)
    engine.x.bl_play(engine.handle, 0)
    let seq = 0
    const answer = engine.x.blood_alloc(16, 16) >>> 0
    for (let at = 0; at < length; at += BLOCK) {
      while (live && seq < asks.length && asks[seq][3] <= at) {
        const [action, id, grid] = asks[seq++]
        assert.equal(engine.x.bl_launch(engine.handle, seq, action, id, 0, grid, 0, answer, 2), 0)
        const [wait, beat] = new Float64Array(engine.x.memory.buffer, answer, 2)
        assert.ok(x.app_capture(app, action, id, 1e6 + at + wait, 1e6 + at, beat))
      }
      engine.render(BLOCK)
      out.set(engine.left, at)
    }
    engine.x.bl_stop(engine.handle)
    engine.render(4096)
    return out
  }
  // A little over 14 beats, in whole blocks.
  const frames = 448 * BLOCK
  x.app_transport(app, 0, true)
  const heard = record(frames, true)
  // The song stops, and the question is answered.
  x.app_transport(app, frames / RATE, true)
  step()
  x.app_transport(app, frames / RATE, false)
  step()
  const before = plan()[15]
  // "Add to song" in the lower right corner of the question, which is 440 by 236.
  click(1440 / 2 + 220 - 14 - 55, (900 - 236) / 3 + 236 - 14 - 13)
  const words = plan()
  assert.equal(before, 2)
  assert.ok(words[15] > 10, 'the performance is not in the song')
  assert.equal(engine.plan(words), 0)
  engine.render(4096)
  const song = record(frames, false)

  // Around a switch a clip has its own short fades instead of the launcher's.
  const switches = [4, 5, 8, 10].map((beat) => beat * BEAT).concat(asks.map((ask) => ask[3]))
  let compared = 0
  for (let i = 0; i < frames - BLOCK; i++) {
    if (switches.some((at) => i > at - 0.002 * RATE && i < at + BLOCK + 0.006 * RATE)) continue
    compared++
    assert.ok(Math.abs(heard[i] - song[i]) < 1e-5, `frame ${i}: ${heard[i]} live, ${song[i]} in the song`)
  }
  assert.ok(compared > frames * 0.9 && heard.some((s) => Math.abs(s) > 0.2))
})
