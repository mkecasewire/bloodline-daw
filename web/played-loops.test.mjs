// Walk the real list, asking for exactly the previews the worker plays.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { renderBuiltin } from './builtin.js'
import { Engine } from './engine.js'
import { instantiate, lend, pull } from './wasm.js'
import { measureAudio, renderMix } from './wav.js'

const wasm = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const load = async (name) => instantiate(await wasm(name))

test('forty playable loops fill two bars, within 3 LU of each other and without clipping', async (t) => {
  const x = await load('app')
  const engine = await load('engine')
  const engineModule = await wasm('engine')
  const h = x.open_surface(1440, 900, 0)
  t.after(() => x.close_surface(h))
  let now = 0n
  function step(kind = 0, a = 0, b = 0) {
    now += 16_666_667n
    assert.ok(lend(x, [new Uint32Array(32)], (...out) => x.step_surface(h, now, kind, 0, a, b, ...out)))
  }
  step()
  assert.ok(lend(x, [new TextEncoder().encode('Playable loops')], (...text) => x.app_run(h, ...text)))
  step()
  // Click the first sound just below the heading, then use Down to scroll through the group.
  for (const kind of [3, 4, 5]) step(kind, 60 * 16, 168 * 16)
  const names = new Set()
  const levels = []
  let loudest = 0
  for (let i = 0; i < 40; i++) {
    if (i > 0) step(7, 63233)
    step()
    const text = pull(x, Uint8Array, (...out) => x.app_builtin_request(h, 0, ...out))
    const request = JSON.parse(new TextDecoder().decode(text))
    assert.ok(request.repeats && request.plan.length > 0)
    names.add(request.name)
    const { channels, rate } = renderBuiltin(engine, request, 48000)
    assert.deepEqual(channels.map(c => c.length), [4 * rate, 4 * rate])
    assert.ok(channels.every(c => c.every(Number.isFinite)), request.name)
    const { lufs, peak } = measureAudio({ blocks: [channels] }, rate)
    loudest = Math.max(loudest, peak)
    assert.ok(Number.isFinite(lufs) && peak > 0 && peak < 1, request.name)
    levels.push(lufs)
    // The preview is brought to one level. A loop that is dropped into the song has only the volume of its track.
    const track = measureAudio(await renderMix(new Engine(engineModule, 48000), Float64Array.from(request.plan), 48000, { endSec: 4 }), 48000)
    assert.ok(Math.abs(track.lufs + 24) < 1 && track.peak < 1, `${request.name} is at ${track.lufs} LUFS in the song and peaks at ${track.peak}`)
  }
  assert.equal(names.size, 40)
  t.diagnostic(`${Math.min(...levels).toFixed(2)} to ${Math.max(...levels).toFixed(2)} LUFS, highest peak ${loudest.toFixed(3)}`)
  assert.ok(Math.max(...levels) - Math.min(...levels) <= 3)
})
