// Measures idle CPU, frames, page work and audio thread cost while nothing happens.
// Usage, after building: node tools/at_rest.mjs [--dist folder] [--seconds n] [--seed n]
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { cpus } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { packProject } from '../web/bundle.js'
import { Engine } from '../web/engine.js'
import { chunks, instantiate, lend, pull } from '../web/wasm.js'
import { open } from './browser.mjs'
import { largeSong } from './large_song.mjs'
import { serve } from './serve.mjs'

const RATE = 48000
const BLOCK = 128
const { values: opts } = parseArgs({
  options: {
    dist: { type: 'string', default: 'dist' },
    seconds: { type: 'string', default: '5' },
    seed: { type: 'string', default: '1' },
  },
})

const seconds = Math.max(1, Number(opts.seconds) || 5)
const seed = Number(opts.seed) || 1
const dist = opts.dist

// Instrumented before any page script runs.
function instrument() {
  const seen = (window.atRest = {
    raf: 0,
    steps: 0,
    stepMs: 0,
    draws: 0,
    appSave: 0,
    appPlan: 0,
    measuring: false,
    messages: 0,
  })
  const origRaf = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = (cb) => {
    if (seen.measuring) seen.raf++
    return origRaf(cb)
  }
  const origInstantiate = WebAssembly.instantiate
  WebAssembly.instantiate = async (...args) => {
    const made = await origInstantiate(...args)
    const instance = made.instance ?? made
    const x = instance.exports
    if (!x.step_surface || window.app) return made
    const exports = { ...x }
    exports.step_surface = (handle, ...rest) => {
      window.app = { x, handle }
      const t0 = performance.now()
      const res = x.step_surface(handle, ...rest)
      if (seen.measuring) {
        seen.steps++
        seen.stepMs += performance.now() - t0
      }
      return res
    }
    exports.read_surface_quads = (handle, ...rest) => {
      if (seen.measuring) seen.draws++
      return x.read_surface_quads(handle, ...rest)
    }
    exports.app_save = (handle, ...rest) => {
      if (seen.measuring) seen.appSave++
      return x.app_save(handle, ...rest)
    }
    exports.app_plan = (handle, ...rest) => {
      if (seen.measuring) seen.appPlan++
      return x.app_plan(handle, ...rest)
    }
    return made.instance ? { module: made.module, instance: { exports } } : { exports }
  }
}

async function measureAudioEngine(appBytes, engBytes) {
  const appMod = await WebAssembly.compile(appBytes)
  const engMod = await WebAssembly.compile(engBytes)
  const { json, samples } = await largeSong(appBytes, seed)
  const x = instantiate(appMod)
  const h = x.open_surface(1440, 900, 0)
  if (!lend(x, [json], (p, n) => x.app_load(h, p, n))) throw Error('app_load failed')
  const plan = pull(x, Float64Array, (p, n) => x.app_plan(h, 0, p, n))
  const eng = new Engine(engMod, RATE)
  for (const [id, s] of samples) {
    eng.begin(id, s.channels.length, s.channels[0].length)
    for (const { at, parts } of chunks(s.channels)) eng.write(id, at, parts)
  }
  const code = eng.plan(plan)
  if (code) throw Error(`engine.plan failed with code ${code}`)
  // Let all effect chains go to sleep (REST_S = 5.0 s).
  for (let i = 0; i < 375 * 6; i++) eng.render(BLOCK, true)
  const budgetMs = ((3750 * BLOCK) / RATE) * 1000
  const runs = []
  for (let r = 0; r < 3; r++) {
    const t0 = performance.now()
    for (let i = 0; i < 3750; i++) eng.render(BLOCK, true)
    runs.push(performance.now() - t0)
  }
  const medianMs = [...runs].sort((a, b) => a - b)[1]
  // Simulate 10 minutes at rest by fast-forwarding silence blocks? Wait: 600s = 225000 blocks.
  // With 7.8ms per 3750 blocks, 225000 blocks takes only ~470 ms!
  for (let i = 0; i < 375 * 600; i++) eng.render(BLOCK, true)
  let firstNonZero = -1
  let liveTrack = 0
  for (let t = 0; t < plan[8]; t++) {
    const kind = plan[20 + t * 6 + 4]
    const id = plan[20 + t * 6]
    if (kind === 0 && eng.x.bl_live(eng.handle, id, 60, 0.8, true)) {
      for (let b = 0; b < 10; b++) {
        eng.render(BLOCK, true)
        for (let i = 0; i < BLOCK; i++) {
          if (Math.abs(eng.left[i]) > 1e-6 || Math.abs(eng.right[i]) > 1e-6) {
            firstNonZero = b * BLOCK + i
            break
          }
        }
        if (firstNonZero >= 0) break
      }
      if (firstNonZero >= 0) {
        liveTrack = id
        break
      }
      eng.x.bl_live(eng.handle, id, 60, 0, false)
    }
  }
  return {
    tracks: plan[8],
    devices: plan[9],
    clips: plan[15],
    notes: plan[16],
    runsMs: runs.map((v) => Number(v.toFixed(1))),
    medianMs: Number(medianMs.toFixed(1)),
    cpuPct: Number(((medianMs / budgetMs) * 100).toFixed(3)),
    after10MinFirstSample: firstNonZero,
    liveTrack,
    json,
    samples,
  }
}

async function metricsMap(browser) {
  const { metrics } = await browser.send('Performance.getMetrics')
  return Object.fromEntries(metrics.map((m) => [m.name, m.value]))
}

async function measureCase(browser, name, setup, windowSeconds) {
  if (setup) await setup()
  await delay(800)
  await browser.run(`(() => {
    const s = window.atRest;
    s.raf = 0; s.steps = 0; s.stepMs = 0; s.draws = 0; s.appSave = 0; s.appPlan = 0;
    s.measuring = true;
  })()`)
  const m0 = await metricsMap(browser)
  const t0 = performance.now()
  await delay(windowSeconds * 1000)
  const wallS = (performance.now() - t0) / 1000
  const m1 = await metricsMap(browser)
  const s = await browser.run(`(() => {
    const s = window.atRest;
    s.measuring = false;
    return { raf: s.raf, steps: s.steps, stepMs: s.stepMs, draws: s.draws, appSave: s.appSave, appPlan: s.appPlan };
  })()`)
  const scale = 60 / wallS
  const delta = (key) => Math.max(0, (m1[key] ?? 0) - (m0[key] ?? 0))
  return {
    case: name,
    wallS: Number(wallS.toFixed(2)),
    rafPerMin: Math.round(s.raf * scale),
    stepsPerMin: Math.round(s.steps * scale),
    drawsPerMin: Math.round(s.draws * scale),
    stepMs: Number(s.stepMs.toFixed(1)),
    taskMsPerMin: Number((delta('TaskDuration') * 1000 * scale).toFixed(1)),
    scriptMsPerMin: Number((delta('ScriptDuration') * 1000 * scale).toFixed(1)),
    layoutMsPerMin: Number((delta('LayoutDuration') * 1000 * scale).toFixed(1)),
    appSavePerMin: Math.round(s.appSave * scale),
    appPlanPerMin: Math.round(s.appPlan * scale),
  }
}

const appBytes = await readFile(join(dist, 'app.wasm'))
const engBytes = await readFile(join(dist, 'engine.wasm'))
console.log(`CPU: ${cpus()[0].model} (${cpus().length} logical cores)`)
const audio = await measureAudioEngine(appBytes, engBytes)
console.log('audio:', JSON.stringify({
  tracks: audio.tracks,
  devices: audio.devices,
  clips: audio.clips,
  notes: audio.notes,
  runsMs: audio.runsMs,
  medianMs: audio.medianMs,
  cpuPct: audio.cpuPct,
  after10MinFirstSample: audio.after10MinFirstSample,
}))

const packed = await packProject(audio.json, audio.samples)
const { writeFile, mkdtemp, rm } = await import('node:fs/promises')
const { tmpdir } = await import('node:os')
const workDir = await mkdtemp(join(tmpdir(), 'bl-at-rest-'))
const songPath = join(workDir, 'large.bloodline')
await writeFile(songPath, Buffer.from(await packed.arrayBuffer()))

const server = serve(dist)
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = `http://127.0.0.1:${server.address().port}/`

const browser = await open('about:blank')
try {
  await browser.send('Performance.enable')
  await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${instrument})()` })
  await browser.send('Page.navigate', { url })
  const end = Date.now() + 30000
  while (Date.now() < end) {
    if (await browser.run('Boolean(window.app)')) break
    await delay(100)
  }
  if (!await browser.run('Boolean(window.app)')) throw Error('App did not start')

  // Open the large song via drag-and-drop and confirm it loaded.
  await browser.drop(songPath, 720, 450)
  const loadDeadline = Date.now() + 20000
  let loadedInfo = null
  while (Date.now() < loadDeadline) {
    loadedInfo = await browser.run(`(() => {
      if (!window.app) return null;
      const { x, handle } = window.app;
      const need = x.app_save(handle, 0, 0) >>> 0;
      if (!need) return null;
      const ptr = x.blood_alloc(need, 16) >>> 0;
      try {
        x.app_save(handle, ptr, need);
        const bytes = new Uint8Array(x.memory.buffer, ptr, need).slice();
        const saved = JSON.parse(new TextDecoder().decode(bytes));
        return { name: saved.project?.name, tracks: saved.project?.tracks?.length ?? 0 };
      } finally {
        x.blood_free(ptr, need);
      }
    })()`)
    if (loadedInfo && loadedInfo.tracks >= 80) break
    await delay(200)
  }
  console.log('loaded:', JSON.stringify(loadedInfo))

  // Also test after pressing Play then Stop so the audio thread has woken and gone back to rest.
  await browser.press(' ')
  await delay(600)
  await browser.press(' ')
  await delay(1000)

  const results = []
  results.push(await measureCase(browser, 'after_stop_1', null, seconds))
  results.push(await measureCase(browser, 'after_stop_2', null, seconds))
  results.push(await measureCase(browser, 'hidden', async () => {
    await browser.run(`Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange'));`)
  }, seconds))
  results.push(await measureCase(browser, 'visible_again', async () => {
    await browser.run(`Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange'));`)
  }, seconds))
  results.push(await measureCase(browser, 'mixer_open', async () => {
    await browser.press('m')
  }, seconds))
  results.push(await measureCase(browser, 'after_live_key', async () => {
    await browser.press('z')
    await delay(100)
    await browser.run(`window.dispatchEvent(new KeyboardEvent('keyup', { key: 'z', bubbles: true }));`)
  }, seconds))

  console.table(results)
} finally {
  await browser.close()
  server.close()
  await rm(workDir, { recursive: true, force: true }).catch(() => {})
}
