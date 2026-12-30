// Makes a large song and measures how quick the app is with it, in headless Chrome or Chromium.
// Usage, after building: node tools/large_song.mjs [--dist folder] [--seed n] [--only actions] [--save song.bloodline]
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { openWindow } from '../web/blood-ui/window.js'
import { packProject } from '../web/bundle.js'
import { Engine } from '../web/engine.js'
import { chunks, lend, pull } from '../web/wasm.js'
import { open } from './browser.mjs'
import { serve } from './serve.mjs'

const RATE = 48000, BPM = 120, BLOCK = 128
const GROUPS = 8, AUDIO_TRACKS = 60, NOTE_TRACKS = 20, CLIPS = 4000, LANES = 100
const NOTE_CLIPS = 50
const encode = (value) => new TextEncoder().encode(JSON.stringify(value))
const decode = (bytes) => JSON.parse(new TextDecoder().decode(bytes))

// Numbers from 0 to 1 that are the same for the same seed (mulberry32).
function random(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), state | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

// Quiet decaying hits: eight loops of eight seconds and one recording of three minutes.
function recordings(next) {
  return Array.from({ length: 9 }, (_, i) => {
    const long = i === 8
    const pitch = 0.01 + 0.03 * next()
    const channel = Float32Array.from({ length: RATE * (long ? 180 : 8) }, (_, at) =>
      0.1 * Math.sin(at * pitch) * Math.exp(-(at % 12000) / 4000))
    return { name: long ? 'Long take' : `Loop ${i + 1}`, rate: RATE, channels: long ? [channel] : [channel, channel] }
  })
}

// Instruments, effects and notes come from the app's own template, so their settings always fit this build.
async function template(wasm) {
  const ui = await openWindow(wasm, 1440, 900, false)
  const { exports: x, handle } = ui
  let now = 0
  const step = (...input) => ui.step(now += 20, ...input)
  step()
  const { rect: [left, top, w, h] } = step().controls.find((c) => c.name === 'Song')
  for (const kind of [3, 4, 5]) step(kind, 0, Math.round((left + w / 2) * 16), Math.round((top + h / 2) * 16))
  const save = () => decode(pull(x, Uint8Array, (p, n) => x.app_save(handle, p, n)))
  return { x, handle, save, close: () => ui.close() }
}

/** The JSON and the audio of the large song. The same seed gives the same song. */
export async function largeSong(wasm, seed = 1) {
  const next = random(seed)
  const app = await template(wasm)
  const { x, handle } = app
  const samples = new Map()
  for (const sample of recordings(next)) {
    const id = lend(x, [new TextEncoder().encode(sample.name)], (p, n) =>
      x.app_import_begin(handle, p, n, RATE, sample.channels.length, sample.channels[0].length))
    assert(id)
    for (const { parts: [l, r = l] } of chunks(sample.channels)) assert(lend(x, [l, r], (...at) => x.app_import_feed(handle, id, ...at)))
    samples.set(id, sample)
  }
  const saved = app.save()
  const { project } = saved
  const named = (name) => project.tracks.find((t) => t.name === name)
  const sources = ['Drums', 'Bass', 'Keys'].map((name) => {
    const track = named(name)
    return { track, clip: project.clips.find((c) => c.track === track.id) }
  })
  const [equaliser, compressor] = named('Voice').effects
  const plain = named('Voice'), room = named('Reverb'), group = named('Rhythm'), window = sources[0].clip

  let id = 1
  const newId = () => id++
  const device = (from) => ({ ...from, id: newId() })
  const tracks = [], clips = []
  const reverb = newId()
  const groups = Array.from({ length: GROUPS }, (_, i) => ({ ...group, id: newId(), name: `Group ${i + 1}`, colour: i }))
  const add = (i, track, group) => tracks.push({
    ...track, id: newId(), group: group.id, colour: i % 12, gain: 0.2 + 0.2 * next(), pan: next() - 0.5, lanes: [],
    sends: i % 3 ? [] : [{ id: newId(), to: reverb, gain: 0.2 * next() }],
  })
  const total = AUDIO_TRACKS + NOTE_TRACKS
  for (let g = 0; g < GROUPS; g++) {
    tracks.push(groups[g])
    for (let i = Math.ceil(g * total / GROUPS); i < Math.ceil((g + 1) * total / GROUPS); i++) {
      if (i % 4 === 3) {
        const { track } = sources[(i >> 2) % 3]
        add(i, { ...track, name: `${track.name} ${i + 1}`, instrument: device(track.instrument) }, groups[g])
      } else {
        const effects = i % 3 === 0 ? [device(equaliser), device(compressor)] : i % 3 === 1 ? [device(equaliser)] : []
        add(i, { ...plain, name: `Audio ${i + 1}`, effects }, groups[g])
      }
    }
  }
  tracks.push({ ...room, id: reverb, effects: room.effects.map(device) })

  // Two lanes on some tracks and one on others: volume and pan, 32 points each.
  const playing = tracks.filter((t) => t.kind === 0)
  for (let i = 0; i < LANES; i++) {
    const points = Array.from({ length: 32 }, (_, k) => ({ beat: 8 * k, value: i < playing.length ? 0.2 + 0.2 * next() : next() - 0.5 }))
    playing[i % playing.length].lanes.push({ target: 0, param: i < playing.length ? 0 : 1, points })
  }

  const audio = [...samples.keys()], long = audio.pop()
  const audioClips = (CLIPS - NOTE_TRACKS * NOTE_CLIPS) / AUDIO_TRACKS
  let n = 0
  for (const track of playing) {
    if (track.instrument) {
      const { clip } = sources[n++ % 3]
      for (let i = 0; i < NOTE_CLIPS; i++) clips.push({ ...clip, id: newId(), track: track.id, start: 8 * i, dur: 8 })
      continue
    }
    // Clips lie on a grid of six beats and last four to six, so that some touch. Six beats are three seconds.
    for (let i = 0; i < audioClips; i++) {
      const sample = i % 10 === 9 ? long : audio[Math.floor(next() * audio.length)]
      const dur = [2, 2.5, 3][Math.floor(next() * 3)]
      clips.push({
        ...window, id: newId(), track: track.id, sample, name: samples.get(sample).name, start: 6 * i,
        offset: Math.floor(next() * (sample === long ? 170 : 5)), dur, fade_in: 0.01, fade_out: 0.05, tempo: 0,
      })
    }
  }
  assert.equal(clips.length, CLIPS)
  Object.assign(project, { name: 'Large song', bpm: BPM, tracks, clips, next_id: id })
  const json = encode(saved)
  assert(lend(x, [json], (p, n) => x.app_load(handle, p, n)), 'The app refused the song')
  const plan = pull(x, Float64Array, (p, n) => x.app_plan(handle, 0, p, n))
  const whole = encode(app.save())
  app.close()
  return { json: whole, samples, plan }
}

function quantile(values, q) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor((sorted.length - 1) * q)]
}

/** The time of a block of 128 frames, as a percentage of what it may take. */
async function blocks(dist, { samples, plan }) {
  const engine = new Engine(await WebAssembly.compile(await readFile(join(dist, 'engine.wasm'))), RATE)
  for (const [id, { channels }] of samples) {
    assert(engine.begin(id, channels.length, channels[0].length))
    for (const { at, parts } of chunks(channels)) assert(engine.write(id, at, parts))
  }
  assert.equal(engine.plan(plan), 0)
  engine.x.bl_play(engine.handle, 0)
  const times = []
  for (let i = 0; i < 10 * RATE / BLOCK; i++) {
    const start = performance.now()
    engine.render(BLOCK)
    times.push((performance.now() - start) * RATE / BLOCK / 10)
  }
  assert(engine.meters()[0] > 0, 'The song is silent')
  return times
}

// Runs in the page before its own code: notes the time of every call that this tool asks about.
export function watch() {
  const seen = (window.seen = { step: [], app_save: [], app_plan: [], app_load: [], sound: 0 })
  const { instantiate } = WebAssembly
  WebAssembly.instantiate = async (...args) => {
    const made = await instantiate(...args)
    const instance = made.instance ?? made
    const x = instance.exports
    if (!x.step_surface || window.app) return made
    const exports = { ...x }
    for (const [name, list] of [['step_surface', seen.step], ['app_save', seen.app_save], ['app_plan', seen.app_plan], ['app_load', seen.app_load]]) {
      exports[name] = (handle, ...rest) => {
        window.app = { x, handle }
        const start = performance.now()
        const result = x[name](handle, ...rest)
        list.push(performance.now() - start)
        return result
      }
    }
    exports.app_meters = (handle, ptr, length) => {
      if (!seen.sound && new Float32Array(x.memory.buffer, ptr, length).some((v) => v > 0)) seen.sound = performance.now()
      return x.app_meters(handle, ptr, length)
    }
    return made.instance ? { module: made.module, instance: { exports } } : { exports }
  }
  // Sends one event before each of `count` frames and gives the time from frame to frame.
  window.frames = async (count, event) => {
    const frame = () => new Promise(requestAnimationFrame)
    // The work of a frame, from its start until the browser is ready for the next task.
    const { port1, port2 } = new MessageChannel()
    const works = []
    port1.onmessage = ({ data }) => works.push(performance.now() - data)
    await frame()
    const times = []
    let last = performance.now()
    for (let i = 0; i < count; i++) {
      event(i)
      port2.postMessage(await frame())
      const now = performance.now()
      times.push(now - last)
      last = now
    }
    await frame()
    return { times, works }
  }
  window.point = (type, x, y, more = {}) => {
    const surface = document.getElementById('surface')
    const { left, top } = surface.getBoundingClientRect()
    const pointer = type.startsWith('pointer')
    surface.dispatchEvent(new (pointer ? PointerEvent : WheelEvent)(type, {
      bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, button: type === 'pointermove' ? -1 : 0,
      buttons: type === 'pointerup' ? 0 : 1, clientX: left + x, clientY: top + y, ...more,
    }))
  }
}

async function until(what, probe, seconds = 60) {
  const end = Date.now() + 1000 * seconds
  while (Date.now() < end) {
    const value = await probe()
    if (value) return value
    await delay(50)
  }
  throw Error(`No ${what} within ${seconds} seconds`)
}

const CTRL = 2
const VIEW = { zoom: 24, left: 60, top: 0 }

async function measure(dist, file, only) {
  const app = serve(dist)
  const server = createServer((request, response) => {
    if (request.url === '/large-song') response.end(file)
    else app.emit('request', request, response)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = `http://127.0.0.1:${server.address().port}/`
  const page = await open('about:blank')
  // Like `page.run`, for what may take longer than one command to Chrome.
  async function long(expression) {
    await page.run(`window.job = null; void (${expression}).then((value) => { window.job = { value } }, (error) => { window.job = { error: String(error) } })`)
    const { value, error } = await until('answer', () => page.run('window.job'))
    if (error) throw Error(error)
    return value
  }
  const rows = []
  try {
    await page.resize(1920, 1000)
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${watch})()` })
    await page.send('Performance.enable')
    const metrics = async () => Object.fromEntries((await page.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
    const settle = () => page.run('new Promise((done) => setTimeout(() => requestAnimationFrame(done), 1500))')
    const visit = () => page.send('Page.navigate', { url })
    const loaded = () => page.run('!!window.app && [...document.querySelectorAll("button")].some((b) => b.ariaLabel?.startsWith("Song map"))').catch(() => false)

    // Opening the file once stores the song, as for a person.
    await visit()
    await until('app', () => page.run('!!window.app').catch(() => false))
    await settle()
    await page.run(`fetch('/large-song').then((r) => r.blob()).then((blob) => {
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(new File([blob], 'large.bloodline'))
      window.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }))
    })`)
    await until('song', loaded, 120)
    await delay(3000)

    const wanted = (name) => !only || only.some((x) => name.toLowerCase().includes(x))
    async function smooth(name, count, event, before = '', after = '') {
      if (!wanted(name)) return
      await page.run(`app.x.app_restore_view(app.handle, ${VIEW.zoom}, ${VIEW.left}, ${VIEW.top}); point('pointermove', 900, 960)`)
      await settle()
      await page.run(before)
      const from = await metrics()
      const { times, works, step } = await long(`(async () => { seen.step.length = 0; const measured = await frames(${count}, ${event}); return { ...measured, step: seen.step } })()`)
      const work = 1000 * ((await metrics()).TaskDuration - from.TaskDuration) / count
      await page.run(after)
      rows.push({ name, work, most: quantile(works, 0.95), app: step.reduce((a, b) => a + b, 0) / count, middle: quantile(times, 0.5), slow: quantile(times, 0.95) })
    }

    if (wanted('opening')) {
      await visit()
      await delay(100)
      await until('song', loaded)
      const { shown, read } = await page.run('({ shown: performance.now(), read: Math.max(...seen.app_load) })')
      rows.push({ name: 'Opening the page with the song (to the first picture, within 50 ms)', once: shown })
      rows.push({ name: 'Opening: reading the song', once: read })
    }
    if (wanted('sound')) {
      await settle()
      const start = await page.run('seen.sound = 0; performance.now()')
      await page.press(' ')
      rows.push({ name: 'First sound after Space', once: await until('sound', () => page.run('seen.sound')) - start })
      await delay(1000)
      await page.press(' ')
    }

    // A clip strip under the pointer has cursor 1. The first track lies below its group.
    const clip = await long(`(async () => {
      app.x.app_restore_view(app.handle, ${VIEW.zoom}, ${VIEW.left}, ${VIEW.top})
      point('pointermove', 900, 960)
      for (let y = 100; y < 400; y += 4) for (const x of [700, 760, 820]) {
        point('pointermove', x, y)
        await new Promise(requestAnimationFrame)
        if (app.x.app_cursor(app.handle) === 1) return [x, y + 2]
      }
    })()`)
    assert(clip, 'No clip to drag')
    const [x, y] = clip
    const pick = `point('pointermove', ${x}, ${y}); point('pointerdown', ${x}, ${y})`
    // One beat of the grid for each frame, there and back, and down over the next track.
    const place = (i) => `${x} + ${VIEW.zoom} * (1 + Math.min(${i} % 40, 39 - ${i} % 40)), ${y} + ${i} % 60`
    const move = `(i) => point('pointermove', ${place('i')})`
    const drop = (count) => `point('pointerup', ${place(count - 1)})`
    const revision = () => page.run('String(app.x.app_revision(app.handle))')
    const at = await revision()
    await smooth('Dragging a clip', 80, move, pick, drop(80))
    if (wanted('Dragging a clip')) assert.notEqual(await revision(), at, 'The drag did not move the clip')

    if (wanted('undo')) {
      await settle()
      const before = await revision()
      const from = await metrics()
      await page.press('z', CTRL)
      await page.run('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))')
      assert.notEqual(await revision(), before, 'Nothing was undone')
      rows.push({ name: 'Undo (work of the page)', once: 1000 * ((await metrics()).TaskDuration - from.TaskDuration) })
    }
    if (wanted('saving')) {
      await settle()
      rows.push({ name: 'Saving: writing the song', once: await page.run('seen.app_save.length ? Math.max(...seen.app_save.slice(-4)) : 0') })
    }

    await smooth('Scrolling along the song', 80, `(i) => point('wheel', 900, 500, { deltaX: i < 40 ? 60 : -60 })`)
    await smooth('Scrolling through the tracks', 80, `(i) => point('wheel', 900, 500, { deltaY: i < 40 ? 60 : -60 })`)
    await smooth('Zooming', 60, `(i) => point('wheel', 900, 500, { deltaY: i < 30 ? 60 : -60, ctrlKey: true })`)
    await smooth('Showing the whole song, then zooming', 60, `(i) => point('wheel', 900, 500, { deltaY: i < 30 ? -30 : 30, ctrlKey: true })`,
      `app.x.app_restore_view(app.handle, 4, 0, 0)`)

    if (wanted('playing')) {
      await page.press(' ')
      await delay(2000)
      await smooth('Playing', 120, '() => {}')
      await smooth('Scrolling along while playing', 80, `(i) => point('wheel', 900, 500, { deltaX: i < 40 ? 60 : -60 })`)
      await smooth('Scrolling through while playing', 80, `(i) => point('wheel', 900, 500, { deltaY: i < 40 ? 60 : -60 })`)
      await smooth('Zooming while playing', 60, `(i) => point('wheel', 900, 500, { deltaY: i < 30 ? 60 : -60, ctrlKey: true })`)
      await smooth('Dragging a clip while playing', 80, move, pick, drop(80))
      await page.press(' ')
    }

    if (wanted('fader')) {
      await page.press('m')
      await settle()
      const fader = await long(`(async () => {
        for (let y = 100; y < 900; y += 6) for (let x = 40; x < 400; x += 12) {
          point('pointermove', x, y)
          await new Promise(requestAnimationFrame)
          if (app.x.app_cursor(app.handle) === 7) return [x, y + 40]
        }
      })()`)
      assert(fader, 'No fader to drag')
      await smooth('Dragging a fader', 80, `(i) => point('pointermove', ${fader[0]}, ${fader[1]} + i)`,
        `point('pointermove', ${fader}); point('pointerdown', ${fader})`, `point('pointerup', ${fader[0]}, ${fader[1]} + 79)`)
      await page.press('m')
    }
    if (wanted('mixer')) {
      const press = (name) => page.run(`[...document.querySelectorAll('button')].find((b) => (b.ariaLabel || b.textContent) === '${name}')?.click()`)
      await page.press('m')
      await page.press(' ')
      await delay(2000)
      await smooth('Playing with the mixer open', 120, '() => {}')
      await smooth('Scrolling through the mixer while playing', 80, `(i) => point('wheel', 900, 500, { deltaY: i < 40 ? 60 : -60 })`)
      await press('Narrow')
      await smooth('Playing with narrow strips in the mixer', 120, '() => {}')
      await page.press(' ')
      await page.press('m')
    }
    const memory = await page.run('app.x.memory.buffer.byteLength')
    rows.push({ name: 'Memory of the app (MB)', once: memory / 2 ** 20 })
    rows.push({ name: 'Memory of the page\'s JavaScript (MB)', once: (await metrics()).JSHeapUsedSize / 2 ** 20 })
    assert.deepEqual(page.errors, [])
  } finally {
    await page.close()
    server.close()
  }
  return rows
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values } = parseArgs({ options: {
    dist: { type: 'string', default: fileURLToPath(new URL('../dist', import.meta.url)) },
    seed: { type: 'string', default: '1' }, only: { type: 'string' }, save: { type: 'string' },
  } })
  const song = await largeSong(await readFile(join(values.dist, 'app.wasm')), Number(values.seed))
  const file = Buffer.from(await (await packProject(song.json, song.samples)).arrayBuffer())
  if (values.save) await writeFile(values.save, file)
  const only = values.only?.toLowerCase().split(',')
  const rows = await measure(values.dist, file, only)
  console.log('| Action | Work per frame (ms) | of it app.wasm | Start of frame to done, 95% (ms) | Frame, median (ms) | Frame, 95% (ms) |\n|---|---:|---:|---:|---:|---:|')
  for (const r of rows) if (!('once' in r)) console.log(`| ${r.name} | ${r.work.toFixed(1)} | ${r.app.toFixed(1)} | ${r.most.toFixed(1)} | ${r.middle.toFixed(1)} | ${r.slow.toFixed(1)} |`)
  console.log('\n| Once | ms, or as named |\n|---|---:|')
  for (const r of rows) if ('once' in r) console.log(`| ${r.name} | ${r.once.toFixed(1)} |`)
  if (!only) {
    const times = await blocks(values.dist, song)
    console.log(`| Audio block, median (% of its time) | ${quantile(times, 0.5).toFixed(1)} |`)
    console.log(`| Audio block, 99% (% of its time) | ${quantile(times, 0.99).toFixed(1)} |`)
  }
}
