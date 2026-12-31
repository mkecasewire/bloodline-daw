import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { openWindow } from '../../web/blood-ui/window.js'
import { Engine } from '../../web/engine.js'
import { lend, pull } from '../../web/wasm.js'
import { plan } from '../bench.mjs'
import { largeSong } from '../large_song.mjs'

function time(action) {
  const start = performance.now()
  action()
  return performance.now() - start
}

export function percentile(values, p) {
  assert(values.length > 0)
  return [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1]
}

// A short loop with one active clip on every track and the other clips later in the plan.
export async function engine(dir, add) {
  const rate = 48000, block = 128, tracks = 128, clips = 5000
  const data = [2, 120, 4, 0, 1, 0, 0.125, 1, tracks, 0, 0, 0, 0, 1, 1, clips, 0, 0, 0, 0]
  for (let i = 0; i < tracks; i++) data.push(i + 1, 0.01, 0, 1, 0, 128)
  for (let i = 0; i < clips; i++) data.push(i % tracks, 1, Math.floor(i / tracks), 0, 0.25, 1, 0, 0, 1)
  data.push(...Array(tracks).fill(0))
  const sound = new Engine(new WebAssembly.Module(await readFile(join(dir, 'engine.wasm'))), rate)
  try {
    const tone = Float32Array.from({ length: 12000 }, (_, i) => 0.1 * Math.sin(i * 0.03))
    assert(sound.begin(1, 1, tone.length))
    assert(sound.write(1, 0, [tone]))
    assert.equal(sound.plan(Float64Array.from(data)), 0)
    assert(sound.x.bl_play(sound.handle, 0))
    const render = () => sound.render(block)
    for (let i = 0; i < 32; i++) render()
    assert(sound.meters()[0] > 0, 'No sound')
    const costs = Array.from({ length: 128 }, () => time(render) * rate / (10 * block))
    add('128 tracks, 5,000 clips (median block)', percentile(costs, 0.5), 100)
    add('128 tracks, 5,000 clips (p99 block)', percentile(costs, 0.99), 100)
  } finally {
    sound.x.bl_close(sound.handle)
  }
}

export async function surface(dir, visit) {
  const ui = await openWindow(await readFile(join(dir, 'app.wasm')), 1440, 900, false)
  const { exports: x, handle: h } = ui
  let now = 0
  const step = () => ui.step(now += 16)
  const save = () => pull(x, Uint8Array, (p, n) => x.app_save(h, p, n))
  try {
    step()
    return await visit({ x, h, step, save })
  } finally {
    ui.close()
  }
}

function playing({ x, h, step }, scroll = false) {
  const times = Array.from({ length: 24 }, (_, i) => time(() => {
    x.app_transport(h, i / 60, 1)
    if (scroll) assert(x.app_wheel(h, 600, 300, i % 2 ? -40 : 40, 0, 0))
    step()
  }))
  x.app_transport(h, 0, 0)
  step()
  return percentile(times.slice(4), 0.95)
}

export async function app(dir, add) {
  await surface(dir, ui => {
    const { x, h, step } = ui
    assert(x.app_template(h, 2))
    step()
    const command = name => {
      assert(lend(x, [new TextEncoder().encode(name)], (p, n) => x.app_run(h, p, n)), name)
      return step()
    }
    add('Play (p95 frame)', playing(ui), 16)
    let frame
    add('Open mixer', time(() => { frame = command('Mixer or arrangement') }), 100)
    assert(frame.controls.some(c => c.name === 'Arrangement'), 'Mixer did not open')
    add('Play in mixer (p95 frame)', playing(ui), 16)
    command('Mixer or arrangement')
    const notes = new Float64Array(8 * 32 * 4).fill(0.6)
    assert(lend(x, [notes], (p, n) => x.app_steps_add(h, 32, 4, 4, 0, p, n)))
    step()
    add('Edit 1,024 notes', time(() => { frame = command('Edit notes') }), 100)
    assert(frame.controls.some(c => c.name === 'Draw'), 'Editor did not open')
    add('Play in editor (p95 frame)', playing(ui), 16)
  })
}

export async function large(dir, add, cache) {
  if (!cache.has(dir)) cache.set(dir, (await largeSong(await readFile(join(dir, 'app.wasm')))).json)
  await surface(dir, ui => {
    const { x, h, step, save } = ui
    add('Load 4,000 clips and draw', time(() => {
      assert(lend(x, [cache.get(dir)], (p, n) => x.app_load(h, p, n)))
      step()
    }), 1000)
    add('Scroll while playing (p95 frame)', playing(ui, true), 16)
    add('Write project JSON', time(() => assert(save().length)), 100)
  })
}

export async function mix(dir, add) {
  const { exportMix } = await import(pathToFileURL(join(dir, 'wav.js')))
  const module = new WebAssembly.Module(await readFile(join(dir, 'engine.wasm')))
  const song = await surface(dir, ({ x, h }) => {
    assert(x.app_template(h, 2))
    return plan(x, h)
  })
  const start = performance.now()
  const result = await exportMix({
    module, plan: song, samples: new Map(), projectRate: 48000,
    settings: { range: 'selection', start_s: 0, end_s: 1, format: 'wav' },
  })
  add('Export one second to WAV', performance.now() - start, 1000)
  assert(result.bytes > 0)
}
