// Makes a large song and measures how quick the app is with it, in headless Chrome or Chromium.
// Usage, after building: node tools/large_song.mjs [--dist folder] [--seed n] [--only actions] [--save song.bloodline]
// With --notes it measures the note editor with a clip of 20,000 notes instead, without a browser: only the work of app.wasm.
// With --many the song has as many tracks, effects and cells as a project holds, and the mixer and the launcher are measured.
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
const MANY_TRACKS = 122, MANY_ROWS = 60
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

// Quiet decaying hits: eight loops of eight seconds, one recording of three minutes and as many more as `takes` says. Those
// have 16 bits like most recordings, so the app stores them as FLAC.
function recordings(next, takes) {
  return Array.from({ length: 9 + takes }, (_, i) => {
    const long = i >= 8
    const pitch = 0.01 + 0.03 * next()
    const channel = Float32Array.from({ length: RATE * (long ? 180 : 8) }, (_, at) => {
      const value = 0.1 * Math.sin(at * pitch) * Math.exp(-(at % 12000) / 4000)
      // Adding 0 turns -0 into 0, which FLAC does not have.
      return i > 8 ? Math.round(value * 32768) / 32768 + 0 : value
    })
    const name = i > 8 ? `Take ${i - 8}` : long ? 'Long take' : `Loop ${i + 1}`
    return { name, rate: RATE, channels: long ? [channel] : [channel, channel] }
  })
}

// Instruments, effects and notes come from the app's own template, so their settings always fit this build.
async function template(wasm) {
  const ui = await openWindow(wasm, 1440, 900, false)
  const { exports: x, handle } = ui
  ui.step(20)
  assert(x.app_template(handle, 2))
  const save = () => decode(pull(x, Uint8Array, (p, n) => x.app_save(handle, p, n)))
  return { x, handle, save, close: () => ui.close() }
}

/**
 * The JSON and the audio of the large song. The same seed gives the same song. As many of its first audio tracks as `takes` says
 * have one recording of three minutes each instead of their clips, like tracks that are frozen.
 */
export async function largeSong(wasm, seed = 1, many = false, takes = 0) {
  const next = random(seed)
  const app = await template(wasm)
  const { x, handle } = app
  const samples = new Map()
  for (const sample of recordings(next, takes)) {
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
  function finish(changes) {
    Object.assign(project, changes, { next_id: id })
    const json = encode(saved)
    assert(lend(x, [json], (p, n) => x.app_load(handle, p, n)), 'The app refused the song')
    const plan = pull(x, Float64Array, (p, n) => x.app_plan(handle, 0, p, n))
    const whole = encode(app.save())
    app.close()
    return { json: whole, samples, plan }
  }
  if (many) return finish(manyTracks())

  // 122 tracks with four effects each, one with the longest chain and three returns: 507 of the 512 devices of a project.
  // Three sends for each track, and 60 rows in which seven of eight cells are filled.
  function manyTracks() {
    const returns = [1, 2, 3].map((i) => ({ ...room, id: newId(), name: `Return ${i}`, effects: room.effects.slice(0, 1).map(device) }))
    const chain = (count) => Array.from({ length: count }, (_, i) => device(i % 2 ? compressor : equaliser))
    const tracks = Array.from({ length: MANY_TRACKS + 1 }, (_, i) => ({
      ...plain, id: newId(), name: `Audio ${i + 1}`, group: 0, colour: i % 12, gain: 0.02, pan: next() - 0.5, lanes: [],
      sends: returns.map((to) => ({ id: newId(), to: to.id, gain: 0.02 })), effects: chain(i ? 4 : 16),
    }))
    const loops = [...samples.keys()].slice(0, -1)
    const rows = Array.from({ length: MANY_ROWS }, (_, i) => ({ id: newId(), name: `Scene ${i + 1}`, tempo: 0, then: null }))
    const cells = rows.flatMap((row, i) => tracks.flatMap((track, k) => (i + k) % 8 === 7 ? [] : [{ row: row.id, track: track.id, clip: {
      id: newId(), sample: loops[(i + k) % loops.length], name: `Loop ${i + 1}.${k + 1}`, offset: 0, dur: 2 + 2 * (k % 3),
      gain: 1, fade_in: 0, fade_out: 0, once: false,
    } }]))
    const clips = tracks.map((track, i) => ({
      ...window, id: newId(), track: track.id, sample: loops[i % loops.length], name: 'Loop', start: 0, offset: 0, dur: 8, tempo: 0,
    }))
    return { name: 'Many tracks', bpm: BPM, tracks: [...tracks, ...returns], clips, rows, cells }
  }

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

  const audio = [...samples.keys()], whole = audio.splice(9), long = audio.pop()
  const audioClips = (CLIPS - NOTE_TRACKS * NOTE_CLIPS) / AUDIO_TRACKS
  let n = 0
  for (const track of playing) {
    if (track.instrument) {
      const { clip } = sources[n++ % 3]
      for (let i = 0; i < NOTE_CLIPS; i++) clips.push({ ...clip, id: newId(), track: track.id, start: 8 * i, dur: 8 })
      continue
    }
    const take = whole.shift()
    if (take) {
      clips.push({ ...window, id: newId(), track: track.id, sample: take, name: samples.get(take).name, start: 0, offset: 0, dur: 180, tempo: 0 })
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
  if (!takes) assert.equal(clips.length, CLIPS)
  return finish({ name: 'Large song', bpm: BPM, tracks, clips })
}

/** A song with 20,000 notes, their bend, modulation and pressure in one clip, and 5,000 notes on each of three other tracks. */
function noteSong({ save }, next) {
  const song = save(), { project } = song
  const BEATS = 2000, POINTS = 5000
  const keys = project.tracks.find((t) => t.name === 'Keys'), clip = project.clips.find((c) => c.track === keys.id)
  const others = project.tracks.filter((t) => t.instrument && t !== keys).slice(0, 3)
  const curve = () => Array.from({ length: POINTS }, (_, i) => [i * BEATS / POINTS, next()]).flat()
  let id = project.next_id
  song.notes = [], project.clips = []
  for (const track of [keys, ...others]) {
    const count = track === keys ? 20000 : 5000
    const list = { id: id++, notes: Array.from({ length: count }, (_, i) =>
      [i * BEATS / count, BEATS / count * (4 + 4 * next()), 40 + (i * 7) % 36, 0.3 + 0.6 * next(), 0]).flat() }
    if (track === keys) Object.assign(list, { bend: curve(), modulation: curve(), pressure: curve() })
    song.notes.push(list)
    project.clips.push({ ...clip, id: id++, track: track.id, sample: list.id, start: 0, offset: 0, dur: BEATS })
  }
  project.next_id = id
  return song
}

/** The time of each action in the note editor, in ms. */
async function noteEditor(wasm, seed) {
  const ui = await openWindow(wasm, 1600, 1000, false)
  const { exports: x, handle } = ui
  let now = 20
  const step = (kind = 0, mods = 0, a = 0, b = 0) => ui.step(now += 16, kind, mods, a, b)
  const [MOVE, DOWN, UP] = [3, 4, 5]
  const at = (kind, [px, py]) => step(kind, 0, Math.round(px * 16), Math.round(py * 16))
  const key = (code, mods = 0) => step(7, mods, code)
  const box = (name) => step().controls.filter((c) => c.name.startsWith(name)).at(-1)?.rect ?? assert.fail(`No control "${name}"`)
  function press(name) {
    // Apart, or two are one double-click.
    now += 1000
    const [left, top, width, height] = box(name)
    for (const kind of [MOVE, DOWN, UP]) at(kind, [left + Math.min(20, width / 2), top + Math.min(5, height / 2)])
  }
  step()
  assert(x.app_template(handle, 2))
  step()
  const song = noteSong({ save: () => decode(pull(x, Uint8Array, (p, n) => x.app_save(handle, p, n))) }, random(seed))
  assert(lend(x, [encode(song)], (p, n) => x.app_load(handle, p, n)), 'The app refused the song')

  const rows = []
  function time(name, count, action) {
    const times = []
    for (let i = 0; i < count; i++) {
      const start = performance.now()
      action(i)
      times.push(performance.now() - start)
    }
    rows.push({ name, middle: quantile(times, 0.5), slow: quantile(times, 0.95) })
  }
  // As `time` for one action, which has to change the song.
  function change(name, action) {
    const before = x.app_revision(handle)
    time(name, 1, action)
    step()
    assert.notEqual(x.app_revision(handle), before, `${name} changed nothing`)
  }
  press('Chords, note clip on Keys')
  time('Opening', 1, () => key(13))
  const [left, top, width, height] = box('Notes'), middle = [left + width / 2, top + height / 2]
  const wheel = (dx, dy, mods = 0) => { x.app_wheel(handle, ...middle, dx, dy, mods); step() }
  const there = (i, by) => (i < 10 ? by : -by)
  time('Whole clip: zooming', 20, (i) => wheel(0, i % 2 ? 30 : -30, 1))
  for (let i = 0; i < 10; i++) wheel(0, -200, 1)
  time('Scrolling along', 20, (i) => wheel(there(i, 60), 0))
  time('Scrolling up and down', 20, (i) => wheel(0, there(i, 20)))
  time('Zooming', 20, (i) => wheel(0, there(i, 10), 1))
  function note() {
    for (let py = top + 8; py < top + height; py += 16) for (let px = left + 20; px < left + width - 200; px += 5) {
      at(MOVE, [px, py])
      if (x.app_cursor(handle) === 1) return [px, py]
    }
    assert.fail('No note to drag')
  }
  const [CTRL_KEY, A, D, V] = [1, 97, 100, 118]
  for (const many of [false, true]) {
    if (many) key(A, CTRL_KEY)
    const [px, py] = note()
    at(DOWN, [px, py])
    time(many ? 'Dragging all notes' : 'Dragging a note', 20, (i) => at(MOVE, [px + 4 * i, py + i]))
    change(many ? 'Dropping all notes' : 'Dropping a note', () => at(UP, [px + 76, py + 19]))
  }
  key(D)
  const columns = box('Velocities')
  const [sx, sy] = [columns[0] + 40, columns[1] + 10]
  at(MOVE, [sx, sy])
  at(DOWN, [sx, sy])
  time('Painting strength', 20, (i) => at(MOVE, [sx + 20 * i, sy + i]))
  change('Ending the painting', () => at(UP, [sx + 380, sy + 19]))
  key(V)
  time('Quantising', 1, () => press('Quantise'))
  change('Applying it', () => press('Apply'))
  press('Other parts')
  time('Scrolling along with other parts', 20, (i) => wheel(there(i, 60), 0))
  const { count } = step()
  ui.close()
  return { rows, count }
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
// Where the first cell of the launcher begins.
const LAUNCHER = { x: 352, y: 112 }

async function measure(dist, file, only, busy) {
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
      let grab = 0, release = 0
      if (before) {
        grab = await long(`(async () => { const t0 = performance.now(); ${before}; await new Promise(requestAnimationFrame); return performance.now() - t0 })()`)
      }
      const from = await metrics()
      const { times, works, step } = await long(`(async () => { seen.step.length = 0; const measured = await frames(${count}, ${event}); return { ...measured, step: seen.step } })()`)
      const work = 1000 * ((await metrics()).TaskDuration - from.TaskDuration) / count
      if (after) {
        release = await long(`(async () => { const t0 = performance.now(); ${after}; await new Promise(requestAnimationFrame); return performance.now() - t0 })()`)
      }
      rows.push({ name, work, most: quantile(works, 0.95), app: step.reduce((a, b) => a + b, 0) / count, middle: quantile(times, 0.5), slow: quantile(times, 0.95), grab, release })
    }

    const press = (name) => page.run(`[...document.querySelectorAll('button')].find((b) => (b.ariaLabel || b.textContent) === '${name}')?.click()`)
    const findFader = () => long(`(async () => {
      for (let y = 100; y < 900; y += 6) for (let x = 40; x < 400; x += 12) {
        point('pointermove', x, y)
        await new Promise(requestAnimationFrame)
        if (app.x.app_cursor(app.handle) === 7) return [x, y + 40]
      }
    })()`)

    if (busy) {
      await page.press('g')
      await smooth('Launcher at rest, the pointer moves', 60, `(i) => point('pointermove', 700 + i, 500)`)
      await smooth('Launcher: scrolling across', 60, `(i) => point('wheel', 900, 500, { deltaX: i < 30 ? 140 : -140 })`)
      await smooth('Launcher: scrolling down', 60, `(i) => point('wheel', 900, 500, { deltaY: i < 30 ? 50 : -50 })`)
      const cell = [LAUNCHER.x + 90, LAUNCHER.y + 10]
      await smooth('Launcher: dragging a cell', 60, `(i) => point('pointermove', ${cell[0]} + 5 * i, ${cell[1]} + 5 * i)`,
        `point('pointermove', ${cell}); point('pointerdown', ${cell})`, `point('pointerup', ${cell})`)
      const mute = [LAUNCHER.x + 70, 955]
      await smooth('Launcher: muting a track, every other frame', 40, `(i) => point(i % 2 ? 'pointerup' : 'pointerdown', ${mute})`)
      const go = [LAUNCHER.x - 22, LAUNCHER.y + 24]
      await smooth('Launcher: starting a row', 90, '() => {}', `point('pointerdown', ${go}); point('pointerup', ${go})`)
      await smooth('Launcher: playing a row', 120, '() => {}')
      await smooth('Launcher: scrolling across while playing', 60, `(i) => point('wheel', 900, 500, { deltaX: i < 30 ? 140 : -140 })`)
      await page.press('g')
      await page.press('m')
      await smooth('Mixer: playing', 120, '() => {}')
      await smooth('Mixer: scrolling while playing', 60, `(i) => point('wheel', 900, 500, { deltaY: i < 30 ? 60 : -60 })`)
      const fader = await findFader()
      assert(fader, 'No fader to drag')
      await smooth('Mixer: dragging a fader while playing', 60, `(i) => point('pointermove', ${fader[0]}, ${fader[1]} + i)`,
        `point('pointermove', ${fader[0]}, ${fader[1]}); point('pointerdown', ${fader[0]}, ${fader[1]})`,
        `point('pointerup', ${fader[0]}, ${fader[1]} + 59)`)
      await page.press('m')
      await press('Effects of Audio 1')
      await smooth('A chain of 16 effects: playing', 120, '() => {}')
      assert.deepEqual(page.errors, [])
      return rows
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

    // Dragging a clip between tracks (vertical move across multiple track rows).
    const betweenMove = `(i) => point('pointermove', ${x} + ${VIEW.zoom}, ${y} + (Math.min(i % 40, 39 - i % 40)) * 6)`
    const betweenDrop = (count) => `point('pointerup', ${x} + ${VIEW.zoom}, ${y} + (Math.min(${count - 1} % 40, 39 - ${count - 1} % 40)) * 6)`
    await smooth('Dragging a clip between tracks', 80, betweenMove, pick, betweenDrop(80))

    // Trimming a clip right edge (cursor 2).
    const edge = wanted('trim') || wanted('fade') ? await long(`(async () => {
      app.x.app_restore_view(app.handle, ${VIEW.zoom}, ${VIEW.left}, ${VIEW.top})
      for (let dx = 0; dx < 200; dx += 2) {
        point('pointermove', ${x} + dx, ${y})
        await new Promise(requestAnimationFrame)
        if (app.x.app_cursor(app.handle) === 2) return [${x} + dx, ${y}]
      }
    })()`) : null
    if (wanted('trim')) {
      assert(edge, 'No clip edge to trim')
      const [ex, ey] = edge
      const trimPick = `point('pointermove', ${ex}, ${ey}); point('pointerdown', ${ex}, ${ey})`
      const trimMove = `(i) => point('pointermove', ${ex} - Math.min(i % 20, 19 - i % 20) * 2, ${ey})`
      const trimDrop = (count) => `point('pointerup', ${ex} - Math.min(${count - 1} % 20, 19 - ${count - 1} % 20) * 2, ${ey})`
      await smooth('Trimming a clip', 60, trimMove, trimPick, trimDrop(60))
    }

    // Fading a clip (cursor 3).
    const fade = wanted('fade') && edge ? await long(`(async () => {
      app.x.app_restore_view(app.handle, ${VIEW.zoom}, ${VIEW.left}, ${VIEW.top})
      for (let dy = 8; dy <= 28; dy += 2) for (let dx = 2; dx <= 24; dx += 2) {
        point('pointermove', ${edge[0]} - dx, ${edge[1]} + dy)
        await new Promise(requestAnimationFrame)
        if (app.x.app_cursor(app.handle) === 3) return [${edge[0]} - dx, ${edge[1]} + dy]
      }
    })()`) : null
    if (wanted('fade')) {
      assert(fade, 'No fade handle to drag')
      const [fx, fy] = fade
      const fadePick = `point('pointermove', ${fx}, ${fy}); point('pointerdown', ${fx}, ${fy})`
      const fadeMove = `(i) => point('pointermove', ${fx} - Math.min(i % 20, 19 - i % 20) * 2, ${fy})`
      const fadeDrop = (count) => `point('pointerup', ${fx} - Math.min(${count - 1} % 20, 19 - ${count - 1} % 20) * 2, ${fy})`
      await smooth('Dragging a clip fade', 60, fadeMove, fadePick, fadeDrop(60))
    }

    // Helper to select ~200 clips across visible tracks by Shift+clicking clip headers.
    const select200 = () => long(`(async () => {
      const hits = []
      for (let top = 0; top <= 3600 && hits.length < 200; top += 450) {
        app.x.app_restore_view(app.handle, ${VIEW.zoom}, ${VIEW.left}, top)
        await new Promise(requestAnimationFrame)
        for (let py = 120; py < 820 && hits.length < 200; py += 6) {
          let row = 0
          for (let px = 420; px < 1680 && hits.length < 200; px += 144) {
            point('pointermove', px, py)
            await new Promise(requestAnimationFrame)
            if (app.x.app_cursor(app.handle) === 1) {
              point('pointerdown', px, py, { shiftKey: true })
              point('pointerup', px, py, { shiftKey: true })
              hits.push([top, px, py])
              row++
            }
          }
          if (row) py += 40
        }
      }
      if (!hits.length) return null
      const [top, cx, cy] = hits[0]
      app.x.app_restore_view(app.handle, ${VIEW.zoom}, ${VIEW.left}, top)
      await new Promise(requestAnimationFrame)
      return { count: hits.length, top, cx, cy }
    })()`)

    const many = wanted('200') ? await select200() : null
    if (wanted('200')) {
      assert(many && many.count > 1, 'Could not select clips for 200-clip drag')
      const { top, cx, cy, count } = many
      const pickMany = `app.x.app_restore_view(app.handle, ${VIEW.zoom}, ${VIEW.left}, ${top}); point('pointermove', ${cx}, ${cy}); point('pointerdown', ${cx}, ${cy})`
      const moveMany = `(i) => point('pointermove', ${cx} + ${VIEW.zoom} * (1 + Math.min(i % 20, 19 - i % 20)), ${cy})`
      const dropMany = (n) => `point('pointerup', ${cx} + ${VIEW.zoom} * (1 + Math.min(${n - 1} % 20, 19 - ${n - 1} % 20)), ${cy})`
      await smooth(`Dragging ${count} clips`, 40, moveMany, pickMany, dropMany(40))
    }

    // Automation: first audio track in largeSong has volume & pan lanes (32 points each).
    await smooth('Dragging a clip with automation', 60, move, pick, drop(60))

    if (wanted('dense')) {
      // Open automation lanes on the selected tracks and measure scroll, zoom, and drag inside a lane.
      await page.press('a')
      await settle()
      await smooth('Scrolling with automation lanes open', 60, `(i) => point('wheel', 900, 500, { deltaX: i < 30 ? 60 : -60 })`)
      await smooth('Zooming with automation lanes open', 60, `(i) => point('wheel', 900, 500, { deltaY: i < 30 ? 60 : -60, ctrlKey: true })`)
      await smooth('Range-selecting in an automation lane', 40,
        `(i) => point('pointermove', 700 + i * 6, 260)`,
        `point('pointermove', 700, 260); point('pointerdown', 700, 260, { shiftKey: true })`,
        `point('pointerup', 940, 260, { shiftKey: true })`)
      await page.press('a')
    }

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
      await smooth('Dragging a clip between tracks while playing', 80, betweenMove, pick, betweenDrop(80))
      if (wanted('trim') && edge) {
        const [ex, ey] = edge
        await smooth('Trimming a clip while playing', 60, `(i) => point('pointermove', ${ex} - Math.min(i % 20, 19 - i % 20) * 2, ${ey})`,
          `point('pointermove', ${ex}, ${ey}); point('pointerdown', ${ex}, ${ey})`,
          `point('pointerup', ${ex} - Math.min(59 % 20, 19 - 59 % 20) * 2, ${ey})`)
      }
      if (wanted('fade') && fade) {
        const [fx, fy] = fade
        await smooth('Dragging a clip fade while playing', 60, `(i) => point('pointermove', ${fx} - Math.min(i % 20, 19 - i % 20) * 2, ${fy})`,
          `point('pointermove', ${fx}, ${fy}); point('pointerdown', ${fx}, ${fy})`,
          `point('pointerup', ${fx} - Math.min(59 % 20, 19 - 59 % 20) * 2, ${fy})`)
      }
      if (wanted('200') && many) {
        const { top, cx, cy, count } = many
        await smooth(`Dragging ${count} clips while playing`, 40,
          `(i) => point('pointermove', ${cx} + ${VIEW.zoom} * (1 + Math.min(i % 20, 19 - i % 20)), ${cy})`,
          `app.x.app_restore_view(app.handle, ${VIEW.zoom}, ${VIEW.left}, ${top}); point('pointermove', ${cx}, ${cy}); point('pointerdown', ${cx}, ${cy})`,
          `point('pointerup', ${cx} + ${VIEW.zoom} * (1 + Math.min(39 % 20, 19 - 39 % 20)), ${cy})`)
      }
      await smooth('Dragging a clip with automation while playing', 60, move, pick, drop(60))
      await page.press(' ')
    }

    if (wanted('fader')) {
      await page.press('m')
      await settle()
      const fader = await findFader()
      assert(fader, 'No fader to drag')
      await smooth('Dragging a fader', 80, `(i) => point('pointermove', ${fader[0]}, ${fader[1]} + i)`,
        `point('pointermove', ${fader}); point('pointerdown', ${fader})`, `point('pointerup', ${fader[0]}, ${fader[1]} + 79)`)
      await page.press('m')
    }
    if (wanted('mixer')) {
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
    notes: { type: 'boolean', default: false },
    many: { type: 'boolean', default: false },
  } })
  if (values.notes) {
    const { rows, count } = await noteEditor(await readFile(join(values.dist, 'app.wasm')), Number(values.seed))
    console.log('| In the note editor | Median (ms) | 95% (ms) |\n|---|---:|---:|')
    for (const { name, middle, slow } of rows) console.log(`| ${name} | ${middle.toFixed(1)} | ${slow.toFixed(1)} |`)
    console.log(`\nRectangles on the page at the end: ${count}`)
    process.exit()
  }
  const song = await largeSong(await readFile(join(values.dist, 'app.wasm')), Number(values.seed), values.many)
  const file = Buffer.from(await (await packProject(song.json, song.samples)).arrayBuffer())
  if (values.save) await writeFile(values.save, file)
  const only = values.only?.toLowerCase().split(',')
  const rows = await measure(values.dist, file, only, values.many)
  console.log('| Action | Work per frame (ms) | of it app.wasm | Start of frame to done, 95% (ms) | Frame, median (ms) | Frame, 95% (ms) | Grab (ms) | Release (ms) |\n|---|---:|---:|---:|---:|---:|---:|---:|')
  for (const r of rows) if (!('once' in r)) console.log(`| ${r.name} | ${r.work.toFixed(1)} | ${r.app.toFixed(1)} | ${r.most.toFixed(1)} | ${r.middle.toFixed(1)} | ${r.slow.toFixed(1)} | ${(r.grab ?? 0).toFixed(1)} | ${(r.release ?? 0).toFixed(1)} |`)
  console.log('\n| Once | ms, or as named |\n|---|---:|')
  for (const r of rows) if ('once' in r) console.log(`| ${r.name} | ${r.once.toFixed(1)} |`)
  if (!only) {
    const times = await blocks(values.dist, song)
    console.log(`| Audio block, median (% of its time) | ${quantile(times, 0.5).toFixed(1)} |`)
    console.log(`| Audio block, 99% (% of its time) | ${quantile(times, 0.99).toFixed(1)} |`)
  }
}
