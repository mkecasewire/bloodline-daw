// Benchmarks spectro.wasm, web/spectrogram.js paintStrip/cache, and app.wasm waveform drawing.
//
// Usage:
//   node tools/pictures_speed.mjs [options]
//     --spectro <path>          Path to spectro.wasm (default: dist/spectro.wasm)
//     --app <path>              Path to app.wasm (default: dist/app.wasm)
//     --compare-spectro <path>  Compare spectro output against a baseline module
//     --seconds <n>             Recording length in seconds for spectro (default: 600 = 10 min)
//     --rate <hz>               Sample rate in Hz (default: 48000)
//     --tracks <n>              Track count for app waveform bench (default: 50)
//     --clip-seconds <n>        Recording length in seconds for app waveform bench (default: 600)
//     --only <spectro|app|all>  Which benchmark to run (default: all)
//     --json                    Print machine-readable JSON summary
import { readFileSync } from 'node:fs'
import os from 'node:os'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { alloc, instantiate } from '../web/wasm.js'
import { paintStrip, renderTile, spectrogram } from '../web/spectrogram.js'

const args = process.argv.slice(2)
function flag(name, fallback) {
  const i = args.indexOf(name)
  return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback
}
const spectroPath = resolve(flag('--spectro', 'dist/spectro.wasm'))
const appPath = resolve(flag('--app', 'dist/app.wasm'))
const compareSpectroPath = flag('--compare-spectro', '')
const seconds = Number(flag('--seconds', 600))
const rate = Number(flag('--rate', 48000))
const tracks = Number(flag('--tracks', 50))
const clipSeconds = Number(flag('--clip-seconds', 600))
const only = flag('--only', 'all')
const asJson = args.includes('--json')

function rng(seed) {
  let x = seed >>> 0
  return () => {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    return ((x >>> 0) / 0x100000000) * 2 - 1
  }
}

function makeSignal(rate, frames) {
  const out = new Float32Array(frames)
  const rand = rng(0x2468ace1)
  const w1 = (Math.PI * 2 * 220) / rate
  const w2 = (Math.PI * 2 * 440) / rate
  const w3 = (Math.PI * 2 * 1320) / rate
  const beat = Math.max(1, Math.round(rate * 0.5))
  // Fill one 4-second block and repeat with deterministic variation so 10-min generation is fast.
  const block = Math.min(frames, rate * 4)
  const base = new Float32Array(block)
  for (let i = 0; i < block; i++) {
    const p = i % beat
    const env = p < 1500 ? Math.exp(-p / 300) : 0
    base[i] = 0.25 * Math.sin(w1 * i) + 0.15 * Math.sin(w2 * i) + 0.1 * Math.sin(w3 * i)
      + env * 0.35 * (p === 0 ? 1.0 : Math.sin(w3 * p)) + rand() * 0.02
  }
  for (let at = 0; at < frames; at += block) {
    const n = Math.min(block, frames - at)
    out.set(base.subarray(0, n), at)
  }
  return out
}

function makeSyncWorker(module, samples, rate) {
  const x = instantiate(module)
  const plan = x.spectro_plan_open ? x.spectro_plan_open() : 0n
  const frames = samples.length
  const source = alloc(x, frames * 4)
  new Float32Array(x.memory.buffer, source, frames).set(samples)
  let worker
  worker = {
    x,
    postMessage(data) {
      if (data.type !== 'tile') return
      const { rows, width, scale, step, low, high } = data
      const size = rows * Math.min(width, 16) * 4
      const out = alloc(x, size)
      renderTile(data, (col, count) => {
        const ok = high
          ? (plan ? x.spectro_plan_zoom(plan, source, frames, rate, 0, step, col, count, rows, low, high, out, count * rows)
                  : x.spectro_zoom(source, frames, rate, 0, step, col, count, rows, low, high, out, count * rows))
          : (plan ? x.spectro_plan_levels(plan, source, frames, rate, 0, step, col, count, rows, scale, out, count * rows)
                  : x.spectro_levels(source, frames, rate, 0, step, col, count, rows, scale, out, count * rows))
        if (!ok) throw Error('spectro failed')
        return new Float32Array(x.memory.buffer, out, count * rows)
      }, () => false, () => {}).then((pixels) => {
        x.blood_free(out, size)
        worker.onmessage({ data: { pixels } })
      }, (err) => {
        x.blood_free(out, size)
        worker.onmessage({ data: { error: err.message } })
      })
    },
    terminate() { if (plan) x.spectro_plan_close(plan) },
  }
  return worker
}

async function benchSpectro() {
  const frames = Math.round(seconds * rate)
  const samples = makeSignal(rate, frames)
  const module = await WebAssembly.compile(readFileSync(spectroPath))
  const x = instantiate(module)
  const plan = x.spectro_plan_open ? x.spectro_plan_open() : 0n
  const source = alloc(x, frames * 4)
  new Float32Array(x.memory.buffer, source, frames).set(samples)

  const rows = 200
  const tileW = 64
  const screenCols = 1024
  const fullStep = frames / screenCols
  const zoomSteps = [
    { name: 'whole', step: fullStep },
    { name: '8192', step: 8192 },
    { name: '2048', step: 2048 },
    { name: '256', step: 256 },
    { name: '16', step: 16 },
    { name: '1', step: 1 },
  ].filter((z) => z.step <= frames)

  const outBytes = tileW * rows * 4
  const outPtr = alloc(x, outBytes)
  const results = {
    frames,
    seconds,
    rate,
    wasmBytes: readFileSync(spectroPath).byteLength,
    wasmMemBytes: x.memory.buffer.byteLength,
    zooms: {},
    zoomedPitch: {},
    paintStripMs: 0,
    firstVsSecond: {},
  }

  for (const z of zoomSteps) {
    // Time one 64x200 tile via renderTile (which matches worker batching)
    const t0 = performance.now()
    const pixels = await renderTile({ first: 0, width: tileW, rows, step: z.step }, (col, count) => {
      const ok = plan
        ? x.spectro_plan_levels(plan, source, frames, rate, 0, z.step, col, count, rows, 1, outPtr, count * rows)
        : x.spectro_levels(source, frames, rate, 0, z.step, col, count, rows, 1, outPtr, count * rows)
      if (!ok) throw Error(`spectro_levels failed at step=${z.step}`)
      return new Float32Array(x.memory.buffer, outPtr, count * rows)
    }, () => false, () => {})
    const tileMs = performance.now() - t0
    // Also time 64 columns in a single call to measure per-strip overhead
    const t1 = performance.now()
    const ok = plan
      ? x.spectro_plan_levels(plan, source, frames, rate, 0, z.step, 0, tileW, rows, 1, outPtr, tileW * rows)
      : x.spectro_levels(source, frames, rate, 0, z.step, 0, tileW, rows, 1, outPtr, tileW * rows)
    if (!ok) throw Error(`spectro_levels single call failed at step=${z.step}`)
    const singleCallMs = performance.now() - t1
    // Scroll: 16 adjacent tiles = 1024 columns
    results.zooms[z.name] = {
      step: Math.round(z.step * 100) / 100,
      tileMs: Number(tileMs.toFixed(3)),
      singleCallMs: Number(singleCallMs.toFixed(3)),
      estScreenMs: Number((tileMs * (screenCols / tileW)).toFixed(2)),
      checksum: pixels ? pixels[100] + pixels[1000] : 0,
    }
  }

  // Zoomed pitch band (e.g. 200..2000 Hz)
  {
    const step = 256
    const t0 = performance.now()
    const ok = plan
      ? x.spectro_plan_zoom(plan, source, frames, rate, 0, step, 0, tileW, rows, 200, 2000, outPtr, tileW * rows)
      : x.spectro_zoom(source, frames, rate, 0, step, 0, tileW, rows, 200, 2000, outPtr, tileW * rows)
    if (!ok) throw Error('spectro_zoom failed')
    results.zoomedPitch = {
      step,
      singleCallMs: Number((performance.now() - t0).toFixed(3)),
    }
  }

  // Measure paintStrip alone (1000 strips of 16x200)
  {
    const stripLevels = new Float32Array(16 * rows)
    for (let i = 0; i < stripLevels.length; i++) stripLevels[i] = -96 + (i % 96)
    const dst = new Uint8ClampedArray(tileW * rows * 4)
    const t0 = performance.now()
    for (let i = 0; i < 1000; i++) {
      paintStrip(dst, tileW, (i % 4) * 16, stripLevels, 16, rows)
    }
    results.paintStripMs = Number((performance.now() - t0).toFixed(3))
  }

  // First open vs second open (using spectrogram() controller with sync worker)
  {
    const worker = makeSyncWorker(module, samples, rate)
    const view = spectrogram({ module, samples: samples.slice(0, 16), rate, width: tileW, worker })
    const waitTiles = (first, end, step) => new Promise((done) => {
      const want = new Set()
      for (let x = Math.floor(first / tileW) * tileW; x < end; x += tileW) want.add(x)
      view.show({ first, end, step, rows, scale: 1 }, (x) => {
        want.delete(x)
        if (want.size === 0) done()
      })
    })
    const panStep = fullStep / 2
    const tFirst = performance.now()
    await waitTiles(0, screenCols, panStep)
    const firstMs = performance.now() - tFirst

    const tSecond = performance.now()
    await waitTiles(0, screenCols, panStep)
    const secondMs = performance.now() - tSecond

    const tPan = performance.now()
    await waitTiles(tileW, screenCols + tileW, panStep)
    const panMs = performance.now() - tPan

    results.firstVsSecond = {
      firstMs: Number(firstMs.toFixed(3)),
      secondMs: Number(secondMs.toFixed(3)),
      panOneTileMs: Number(panMs.toFixed(3)),
      cachedBytes: view.cachedBytes(),
    }
    view.close()
  }

  // Optional accuracy comparison against baseline spectro.wasm
  if (compareSpectroPath) {
    const baseMod = await WebAssembly.compile(readFileSync(resolve(compareSpectroPath)))
    const bx = instantiate(baseMod)
    const bSrc = alloc(bx, frames * 4)
    new Float32Array(bx.memory.buffer, bSrc, frames).set(samples)
    const bOut = alloc(bx, outBytes)
    let maxDiff = 0
    for (const z of zoomSteps) {
      x.spectro_levels(source, frames, rate, 0, z.step, 0, tileW, rows, 1, outPtr, tileW * rows)
      bx.spectro_levels(bSrc, frames, rate, 0, z.step, 0, tileW, rows, 1, bOut, tileW * rows)
      const a = new Float32Array(x.memory.buffer, outPtr, tileW * rows)
      const b = new Float32Array(bx.memory.buffer, bOut, tileW * rows)
      for (let i = 0; i < a.length; i++) {
        const d = Math.abs(a[i] - b[i])
        if (d > maxDiff) maxDiff = d
      }
    }
    bx.blood_free(bOut, outBytes)
    bx.blood_free(bSrc, frames * 4)
    results.maxDiffDb = maxDiff
  }

  if (plan) x.spectro_plan_close(plan)
  x.blood_free(outPtr, outBytes)
  x.blood_free(source, frames * 4)
  return results
}

function benchApp() {
  const WIDTH = 1440, HEIGHT = 900, HEADER_WORDS = 32
  const moduleBytes = readFileSync(appPath)
  const module = new WebAssembly.Module(moduleBytes)
  const x = instantiate(module)

  function lend(data, use) {
    if (!data.length) return { result: use(0, 0), after: data }
    const ptr = alloc(x, data.byteLength)
    new data.constructor(x.memory.buffer, ptr, data.length).set(data)
    const result = use(ptr, data.length)
    const after = new data.constructor(x.memory.buffer, ptr, data.length).slice()
    x.blood_free(ptr, data.byteLength)
    return { result, after }
  }
  function pull(Type, read) {
    const need = read(0, 0) >>> 0
    const { result, after } = lend(new Type(need), read)
    if (result >>> 0 !== need) throw Error('pull length mismatch')
    return after
  }

  const app = x.open_surface(WIDTH, HEIGHT, 0)
  if (!app) throw Error('open_surface failed')
  const header = alloc(x, HEADER_WORDS * 4)
  let now = 0n
  function step(kind = 0, mods = 0, a = 0, b = 0) {
    now += 16_666_667n
    if (!x.step_surface(app, now, kind, mods, a, b, header, HEADER_WORDS)) throw Error('step_surface failed')
  }

  // Build one chunk of audio and reuse it to feed recordings quickly.
  const chunkLen = 16384
  const chunk = Float32Array.from({ length: chunkLen }, (_, i) =>
    0.5 * Math.sin(i * 0.05) + 0.3 * Math.sin(i * 0.013) * Math.exp(-(i % 4096) / 1000))
  const chunkPtr = alloc(x, chunk.byteLength)
  new Float32Array(x.memory.buffer, chunkPtr, chunkLen).set(chunk)

  const frames = Math.round(clipSeconds * rate)
  const tImport0 = performance.now()
  const sampleIds = []
  // Feed one 10-min sample per track (or share if clipSeconds is huge? Wait: brief says 50 stereo recordings of 10 min).
  // We import 50 distinct samples to stress memory and peak lookup realistically.
  for (let i = 0; i < tracks; i++) {
    const name = new TextEncoder().encode(`Rec ${i + 1}`)
    const id = lend(name, (p, n) => x.app_import_begin(app, p, n, rate, 2, frames)).result
    if (!id) throw Error(`app_import_begin failed at track ${i + 1}`)
    for (let at = 0; at < frames; at += chunkLen) {
      const n = Math.min(chunkLen, frames - at)
      if (!x.app_import_feed(app, id, chunkPtr, n, chunkPtr, n)) {
        throw Error(`app_import_feed failed at track ${i + 1} frame ${at}`)
      }
    }
    sampleIds.push(id)
  }
  x.blood_free(chunkPtr, chunk.byteLength)
  const importMs = performance.now() - tImport0

  // Place one clip per track via save/load JSON.
  step()
  const saved = JSON.parse(new TextDecoder().decode(pull(Uint8Array, (p, n) => x.app_save(app, p, n))))
  const { project } = saved
  const baseTrack = project.tracks[0]
  // If project has no tracks, add one via import_end first.
  const tLoad0 = performance.now()
  if (!baseTrack) {
    if (!x.app_import_end(app, sampleIds[0], 400, 200)) throw Error('app_import_end failed')
  }
  const saved2 = JSON.parse(new TextDecoder().decode(pull(Uint8Array, (p, n) => x.app_save(app, p, n))))
  const p2 = saved2.project
  const tmplTrack = p2.tracks[0]
  const tmplClip = p2.clips[0]
  p2.tracks = []
  p2.clips = []
  for (let i = 0; i < tracks; i++) {
    const tid = p2.next_id++
    const cid = p2.next_id++
    p2.tracks.push({ ...tmplTrack, id: tid, name: `Track ${i + 1}`, colour: i % 8 })
    p2.clips.push({ ...tmplClip, id: cid, track: tid, sample: sampleIds[i], name: `Clip ${i + 1}`, start: 0, offset: 0, dur: clipSeconds })
  }
  lend(new TextEncoder().encode(JSON.stringify(saved2)), (p, n) => {
    if (!x.app_load(app, p, n)) throw Error('app_load failed')
  })
  step()
  const firstFrameMs = performance.now() - tLoad0

  // Zoom frames via mouse wheel (kind 5: wheel? Let's just use scroll/zoom steps: idle redraws + resize + scroll).
  // Check step_surface with different zoom/scroll via keyboard/wheel events if available; first measure redraw & marker move.
  const idleTimes = []
  for (let i = 0; i < 10; i++) {
    const t0 = performance.now()
    step()
    idleTimes.push(performance.now() - t0)
  }
  // Force full lanes rebuild by clicking on timeline to move marker each frame
  const rebuildTimes = []
  for (let i = 0; i < 10; i++) {
    const t0 = performance.now()
    const px = 400 + i * 50
    step(1, 0, px, 150) // pointer move/down? Wait: kind 2=down, 3=up
    step(2, 0, px, 110)
    step(3, 0, px, 110)
    rebuildTimes.push(performance.now() - t0)
  }

  return {
    tracks,
    clipSeconds,
    rate,
    wasmBytes: moduleBytes.byteLength,
    wasmMemBytes: x.memory.buffer.byteLength,
    importMs: Number(importMs.toFixed(1)),
    firstFrameMs: Number(firstFrameMs.toFixed(2)),
    idleMedianMs: Number(idleTimes.sort((a, b) => a - b)[5].toFixed(3)),
    rebuildMedianMs: Number(rebuildTimes.sort((a, b) => a - b)[5].toFixed(3)),
  }
}

const report = {
  cpu: os.cpus()[0]?.model ?? 'unknown',
  cpus: os.cpus().length,
  node: process.version,
}
if (only === 'all' || only === 'spectro') report.spectro = await benchSpectro()
if (only === 'all' || only === 'app') report.app = benchApp()

if (asJson) {
  console.log(JSON.stringify(report, null, 2))
} else {
  console.log(`CPU: ${report.cpu} (${report.cpus} cores), Node ${report.node}`)
  if (report.spectro) {
    const s = report.spectro
    console.log(`\n=== spectro (${s.seconds}s @ ${s.rate}Hz = ${s.frames} frames, wasm ${Math.round(s.wasmBytes / 1024)} KB, mem ${Math.round(s.wasmMemBytes / 1048576)} MB) ===`)
    for (const [k, v] of Object.entries(s.zooms)) {
      console.log(`  zoom ${k.padEnd(6)} step=${String(v.step).padEnd(9)} tile64=${v.tileMs.toFixed(2)}ms  call64=${v.singleCallMs.toFixed(2)}ms  est1024=${v.estScreenMs.toFixed(1)}ms`)
    }
    console.log(`  zoomedPitch(200..2000Hz, step=256) call64=${s.zoomedPitch.singleCallMs.toFixed(2)}ms`)
    console.log(`  paintStrip 1000x(16x200): ${s.paintStripMs.toFixed(2)}ms`)
    console.log(`  open 1st=${s.firstVsSecond.firstMs.toFixed(1)}ms  2nd=${s.firstVsSecond.secondMs.toFixed(2)}ms  pan+1tile=${s.firstVsSecond.panOneTileMs.toFixed(1)}ms  cache=${Math.round(s.firstVsSecond.cachedBytes / 1024)} KB`)
    if (s.maxDiffDb !== undefined) console.log(`  maxDiffDb vs baseline: ${s.maxDiffDb}`)
  }
  if (report.app) {
    const a = report.app
    console.log(`\n=== app (${a.tracks} stereo tracks x ${a.clipSeconds}s @ ${a.rate}Hz, wasm ${Math.round(a.wasmBytes / 1024)} KB, mem ${Math.round(a.wasmMemBytes / 1048576)} MB) ===`)
    console.log(`  import: ${a.importMs}ms  firstFrame: ${a.firstFrameMs}ms  idleMed: ${a.idleMedianMs}ms  rebuildMed: ${a.rebuildMedianMs}ms`)
  }
}
