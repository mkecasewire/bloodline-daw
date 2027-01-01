import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Engine } from './engine.js'
import { packProject, unpackProject } from './bundle.js'
import { BEND, MODULATION, PEDAL, PRESSURE } from './played-stream.js'
import { CLOCK } from './plugin-clock.js'
import { STATUS, addRange, createPluginTracks, gapAfter, mayStart, movesIn, toBase64 } from './plugin-tracks.js'

const RATE = 8000
const FIRST = 2 ** 30
const module = new WebAssembly.Module(await readFile(new URL('../dist/engine.wasm', import.meta.url)))
// Ceiling and release.
const LIMITER = [-0.3, 100]
const noise = Float32Array.from({ length: RATE * 2 }, (_, i) => Math.sin(i * i) * 0.5)

/** One track with one clip of a sample over `seconds`. */
const input = (sample, seconds) => {
  const head = [2, 120, 4, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0]
  return Float64Array.from([...head, 1, 1, 0, 1, 0, 1, 0, sample, 0, 0, seconds, 1, 0, 0, 1, 0])
}

/** A companion whose plugins multiply by the first byte of their settings, `latency` frames late. */
function fakeCompanion(latency = 0) {
  const open = new Map()
  let last = 0
  return {
    open_: open,
    calls: [],
    async open(id) {
      open.set(++last, { id, gain: 1, late: Array.from({ length: latency }, () => [0, 0]) })
      return { plugin: last, latency, window: true }
    },
    async state(n) { return Uint8Array.of(open.get(n).gain) },
    async setState(n, bytes) { open.get(n).gain = bytes[0] },
    async reset(n) { open.get(n).late = Array.from({ length: latency }, () => [0, 0]) },
    async show(n) { this.calls.push(['show', n]) },
    async close(n) { open.delete(n) },
    async process(n, { left, right }) {
      const plugin = open.get(n)
      if (!plugin) throw Error('The plugin crashed.')
      const all = [...plugin.late, ...Array.from(left, (x, i) => [x * plugin.gain, right[i] * plugin.gain])]
      plugin.late = all.slice(left.length)
      const out = all.slice(0, left.length)
      return { left: Float32Array.from(out, (x) => x[0]), right: Float32Array.from(out, (x) => x[1]), count: 0 }
    },
  }
}

/** A companion with one instrument, whose sound is the sum of the velocities of its keys, `latency` frames late. */
function fakeKeys(latency = 0) {
  const held = new Map()
  let late = new Float32Array(latency)
  return {
    ...fakeCompanion(),
    held,
    notes: true,
    open: async () => ({ plugin: 1, latency, window: true }),
    state: async () => Uint8Array.of(1),
    reset: async () => void (held.clear(), (late = new Float32Array(latency))),
    async process(_, { left, notes }) {
      assert.ok(left.every((x) => x === 0))
      const all = [...late]
      let next = 0
      for (let i = 0; i < left.length; i++) {
        for (; next < notes.length && notes[next].at === i; next++) notes[next].velocity ? held.set(notes[next].key, notes[next].velocity) : held.delete(notes[next].key)
        all.push([...held.values()].reduce((sum, x) => sum + x, 0))
      }
      assert.equal(next, notes.length)
      late = Float32Array.from(all.slice(left.length))
      const out = Float32Array.from(all.slice(0, left.length))
      return { left: out, right: out.slice(), count: 0 }
    },
  }
}

/** One track with notes and a clip of sample 7. */
function song(notes) {
  const words = [...input(7, 2)]
  words.splice(35, 1, notes.length, ...notes.flat())
  words[16] = notes.length
  return Float64Array.from(words)
}

/** Stored results in memory. */
function memory() {
  const all = new Map()
  return { all, get: async (key) => all.get(key), put: async (key, sound) => all.set(key, sound), drop: async (key) => all.delete(key) }
}

/** One cell of sample 7 or with `notes`, `rounds` times in a row. */
function cellPlan(seconds, rounds, notes = []) {
  const words = [...input(7, seconds)]
  const clip = words.splice(26, 9)
  const all = Array.from({ length: notes.length ? 0 : rounds }, (_, k) => clip.map((x, i) => (i === 2 ? k * seconds : x)))
  const placed = Array.from({ length: rounds }, (_, k) => notes.map(([start, end, ...rest]) => [start + k * seconds, end + k * seconds, ...rest])).flat()
  words.splice(26, 1, ...all.flat(), placed.length, ...placed.flat())
  words[15] = all.length
  words[16] = placed.length
  return Float64Array.from(words)
}

function rig({ rows, portable, cells = [], most, openMs, flushMs, settings, fault, lacking, kept = memory(), playhead = { position: 0, playing: false }, recording = noise }) {
  const states = new Map()
  const log = { cells: new Map(), order: [], sounds: new Map(), status: new Map(), patches: [], dropped: [], reports: [], kept: [], live: [], sung: [], told: [], buses: [], turns: [], lanes: [], writing: false }
  const stamp = (device) => states.get(device) ?? ''
  const app = {
    list: () => rows.map((row) => ({ track: 1, level: row.track === 0 ? 1002 : 0, bus: row.track === 0, key: 0, plugin: 'A', name: 'Gain', end: 2, ...row, stamp: stamp(row.device), sound: log.sounds.get(row.device)?.[0] ?? 0 })),
    input: (device) => {
      const place = rows.findIndex((row) => row.device === device)
      if (rows[place].plays) return rows[place].plays((id) => log.sounds.get(id)?.[0])
      // The main track plays what the track plays, dry until its plugins have a sound.
      if (rows[place].track === 0) return log.sounds.has(5) ? input(log.sounds.get(5)[0], 12) : input(7, 2)
      if (rows[place].words) return rows[place].words
      const words = place ? input(FIRST, 12) : input(7, 2)
      words[21] = rows[place].gain ?? 1
      return words
    },
    keyInput: (device) => rows.find((row) => row.device === device).heard((id) => log.sounds.get(id)?.[0]),
    listens: (device, has) => log.told.push([device, 'listens', has]),
    state: (device) => states.get(device) ?? '',
    keep: (device, text) => (states.set(device, text), log.kept.push(device), true),
    sound: (device, id, seconds) => (seconds ? log.sounds.set(device, [id, seconds]) : log.sounds.delete(device), true),
    status: (device, status) => log.status.set(device, status),
    cells: () => cells.map((cell) => ({ track: 1, seconds: 1, once: false, ...cell, sound: log.cells.get(cell.cell)?.id ?? 0 })),
    cellInput: (id, device, bpm) => {
      const { seconds = 1, once, notes } = cells.find((cell) => cell.cell === id && cell.bpm === bpm)
      const plan = rows.findIndex((row) => row.device === device) ? input(FIRST, 12) : cellPlan(seconds, once ? 1 : 2, notes)
      if (bpm) plan[1] = bpm
      return plan
    },
    cellSound: (cell, device, id, seconds, ready, bpm) => {
      const key = bpm ? `${cell}@${bpm}` : cell
      log.order.push([key, ready])
      if (seconds) log.cells.set(key, { device, id, seconds, ready })
      else log.cells.delete(key)
      return true
    },
    settings: (device, all) => log.told.push([device, all]),
    texts: (device, setting, texts) => log.told.push([device, setting, texts.length, texts[250]]),
    moved: (device, setting) => log.told.push([device, 'moved', setting]),
    writes: () => !!log.writing,
    stays: () => !!log.staying,
    turned: (...turn) => (log.turns.push(turn), !!log.writing),
  }
  const audio = {
    sampleRate: () => RATE,
    load: async (id) => tracks.sample(id) ?? { rate: RATE, channels: [recording] },
    playhead: () => playhead,
    provide: async () => {},
    patch: async (id, at, parts) => void log.patches.push([id, at, parts[0].length]),
    dropSample: (id) => log.dropped.push(id),
    playStream: (stream) => log.live.push(stream),
    live: (...note) => log.live.push(note),
    streamNotes: (...song) => log.sung.push(song),
    blocks: () => 4,
    reach: (list) => log.buses.push(list),
    openBus: ({ device, lead, port, moves }) => log.buses.push(['open', device, lead, port, moves.length]),
    streamLanes: (change) => log.lanes.push(change),
    closeBus: (device) => log.buses.push(['close', device]),
  }
  const tracks = createPluginTracks({ app, audio, settings, fault, lacking, portable, newEngine: async () => new Engine(module, RATE), kept, most, openMs, flushMs, report: (text) => log.reports.push(text), later: (run) => setTimeout(run, 5) })
  const heard = (device) => tracks.sample(log.sounds.get(device)?.[0])?.channels[0]
  const cell = (id) => tracks.sample(log.cells.get(id)?.id)?.channels[0]
  return { tracks, audio, log, states, heard, cell }
}

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, `${a} is not ${b}`)
const list = [{ id: 'A' }, { id: 'B' }]

test('a track is processed whole, in time despite the delay of its plugins', async () => {
  const { tracks, log, states, heard } = rig({ rows: [{ device: 5 }, { device: 6, plugin: 'B' }] })
  states.set(5, toBase64(Uint8Array.of(3)))
  tracks.sync()
  assert.equal(log.status.get(5), STATUS.offline)
  tracks.use(fakeCompanion(700), list)
  await tracks.settled()
  assert.deepEqual([...log.sounds.keys()], [6])
  assert.deepEqual([log.status.get(5), log.status.get(6)], [STATUS.ready, STATUS.ready])
  for (const i of [100, 5000, 15900]) close(heard(6)[i], noise[i] * 3)
  close(heard(6)[RATE * 2 + 100], 0)
  assert.ok(log.sounds.get(6)[1] >= 2 && log.sounds.get(6)[1] < 2.1)
  assert.deepEqual([tracks.unheard(), log.reports], [[], []])
})

test('a track that changes during an export gets a sound of its own', async () => {
  const rows = [{ device: 5 }]
  const { tracks, log, heard } = rig({ rows })
  tracks.sync()
  tracks.use(fakeCompanion(), list)
  await tracks.settled()
  const id = log.sounds.get(5)[0]
  const turn = async (gain) => {
    rows[0].gain = gain
    tracks.sync()
    await tracks.settled()
    return log.sounds.get(5)[0]
  }
  // Without an export the same sound is changed.
  assert.equal(await turn(0.5), id)
  const lent = tracks.borrow()
  const before = lent.sample(id).channels[0].slice()
  const next = await turn(0.25)
  assert.notEqual(next, id)
  assert.deepEqual(lent.sample(id).channels[0], before)
  close(heard(5)[100], before[100] / 2)
  lent.done()
  assert.equal(await turn(0.75), next)
})

test('plugins of several tracks open at the same time, but not all at once', async () => {
  const rows = [1, 2, 3, 4, 5, 6].map((track) => ({ device: track + 10, track }))
  const { tracks, log } = rig({ rows })
  const companion = fakeCompanion()
  const { open } = companion
  let [now, most] = [0, 0]
  companion.open = async (id) => {
    most = Math.max(most, ++now)
    await new Promise((resolve) => setTimeout(resolve, 20))
    now--
    return open(id)
  }
  tracks.sync()
  tracks.use(companion, list)
  await tracks.settled()
  assert.equal(most, 4)
  assert.equal(companion.open_.size, 6)
  for (const { device } of rows) assert.equal(log.status.get(device), STATUS.ready)
})

test('opening favours the playhead, then later clips, then muted tracks, even on first sync', async () => {
  const rows = Array.from({ length: 6 }, (_, i) => ({
    device: i + 1, track: i + 1, plugin: String(i), muted: i === 0, words: input(7, 2),
  }))
  rows[1].words[28] = 4
  const { tracks, states } = rig({ rows, playhead: { position: 1, playing: false } })
  const companion = fakeCompanion()
  const opened = []
  const { open, setState } = companion
  companion.open = async (id) => {
    opened.push(id)
    return open(id)
  }
  let saved
  companion.setState = async (n, bytes) => {
    saved = bytes
    return setState(n, bytes)
  }
  const bytes = Uint8Array.from({ length: 65539 }, (_, i) => i + 1)
  states.set(1, toBase64(bytes))
  tracks.use(companion, rows.map(({ plugin: id }) => ({ id })))
  tracks.sync()
  await tracks.settled()
  assert.deepEqual(opened, ['2', '3', '4', '5', '1', '0'])
  assert.deepEqual(saved, bytes)
})

test('a stored track is heard while the companion opens its plugin', async () => {
  const kept = memory()
  kept.get = async () => ({ seconds: 2, rate: RATE, channels: [noise, noise] })
  const { tracks, heard, log } = rig({ rows: [{ device: 5 }], kept })
  const companion = fakeCompanion()
  const { open } = companion
  let resume
  companion.open = (id) => new Promise((resolve) => { resume = () => resolve(open(id)) })
  tracks.use(companion, list)
  tracks.sync()
  for (let i = 0; i < 100 && !heard(5); i++) await new Promise((resolve) => setTimeout(resolve, 5))
  const before = heard(5)
  resume()
  await tracks.settled()
  assert.equal(before?.[500], noise[500])
  assert.equal(log.status.get(5), STATUS.ready)
  assert.equal(heard(5), before)
})

test('a track is heard as soon as its own plugin is done, even if another takes long', async () => {
  const { tracks, log } = rig({ rows: [{ device: 5 }, { device: 6, track: 2, plugin: 'B' }] })
  const companion = fakeCompanion()
  const { open } = companion
  let slow
  companion.open = async (id) => {
    if (id === 'A') await new Promise((resolve) => (slow = resolve))
    return open(id)
  }
  tracks.sync()
  tracks.use(companion, list)
  while (!log.sounds.has(6)) await new Promise((resolve) => setTimeout(resolve, 5))
  assert.equal(log.sounds.has(5), false)
  assert.equal(log.status.get(6), STATUS.ready)
  slow()
  await tracks.settled()
  assert.equal(log.sounds.has(5), true)
})

test('plugins count as loading until their track has its sound, and not if they are missing, refused or without a companion', async (t) => {
  const rows = [{ device: 5 }, { device: 6, track: 2, plugin: 'B' }, { device: 7, track: 3, plugin: 'C' }]
  // The wait for the first plugin ends when the test says so. A real timer can be over before the second track has its sound.
  const openMs = 987654
  const { setTimeout } = globalThis
  const overdue = []
  t.mock.method(globalThis, 'setTimeout', (run, ms, ...rest) => (ms === openMs ? void overdue.push(run) : setTimeout(run, ms, ...rest)))
  const { tracks, log } = rig({ rows, openMs })
  const companion = fakeCompanion()
  const { open } = companion
  companion.open = async (id) => (id === 'A' ? new Promise(() => {}) : open(id))
  tracks.sync()
  assert.deepEqual([tracks.used(), tracks.loading()], [true, []])
  tracks.use(companion, list)
  assert.deepEqual(tracks.loading().map(({ key }) => key).slice(0, 2), ['plugin 5', 'plugin 6'])
  while (!log.sounds.has(6)) await new Promise((resolve) => setTimeout(resolve, 5))
  assert.deepEqual(tracks.loading().map(({ key, name }) => [key, name]), [['plugin 5', 'Gain']])
  for (const run of overdue) run()
  await tracks.settled()
  assert.equal(log.status.get(5), STATUS.refused)
  assert.deepEqual(tracks.loading(), [])
})

test('a plugin that never opens holds up neither the others nor the next song', async () => {
  const rows = [{ device: 5 }, { device: 6, track: 2, plugin: 'B', words: input(7, 2) }]
  const { tracks, log, heard } = rig({ rows, openMs: 20 })
  const companion = fakeCompanion()
  const { open } = companion
  let answer
  const given = []
  companion.open = (id, rate, signal) => (id === 'A' ? new Promise((resolve, reject) => {
    let asked = true
    answer = async () => ((asked = false), resolve(await open('A')))
    signal.addEventListener('abort', () => asked && (given.push(id), reject(Error('The plugin was closed.'))))
  }) : open(id))
  tracks.use(companion, list)
  tracks.sync()
  await tracks.settled()
  close(heard(6)[5000], noise[5000])
  assert.deepEqual([log.status.get(5), log.status.get(6), log.reports.length], [STATUS.refused, STATUS.ready, 1])
  // It has been asked to continue in its own window.
  await answer()
  await new Promise((resolve) => setTimeout(resolve, 5))
  await tracks.settled()
  assert.equal(log.status.get(5), STATUS.ready)
  assert.equal(companion.open_.size, 2)
  // The next song has the same devices, and must not get the sound or the plugins of this one.
  const before = log.sounds.get(6)[0]
  tracks.leave()
  assert.equal(companion.open_.size, 0)
  tracks.sync()
  assert.equal(log.status.get(6), STATUS.working)
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.deepEqual(given, [])
  tracks.leave()
  assert.deepEqual(given, ['A'])
  tracks.sync()
  await tracks.settled()
  assert.equal(log.status.get(6), STATUS.ready)
  assert.notEqual(log.sounds.get(6)[0], before)
})

test('effects that look ahead before a plugin do not make the track late', async () => {
  const words = [...input(7, 2)]
  // A limiter on the track, at its default settings.
  words.splice(26, 0, 9, 0, 0, 5, LIMITER.length, 0, ...LIMITER)
  words[9] = 1
  words[10] = LIMITER.length
  const { tracks, log, heard } = rig({ rows: [{ device: 5, words: Float64Array.from(words) }, { device: 6, plugin: 'B' }] })
  tracks.use(fakeCompanion(30), list)
  tracks.sync()
  await tracks.settled()
  assert.deepEqual(log.reports, [])
  for (const i of [100, 5000, 15900]) close(heard(6)[i], noise[i])
})

test('a turned knob is heard from just after the playhead, and its settings are kept', async () => {
  const { tracks, log, heard } = rig({ rows: [{ device: 5 }], playhead: { position: 1, playing: true } })
  const companion = fakeCompanion(64)
  tracks.sync()
  tracks.use(companion, list)
  await tracks.settled()
  const [id] = log.sounds.get(5)
  companion.open_.get(1).gain = 2
  tracks.onEvent({ event: 'edit', plugin: 1, count: 1 })
  await tracks.settled()
  assert.deepEqual(log.patches[0].slice(0, 2), [id, RATE * 1.01])
  assert.equal(log.sounds.get(5)[0], id)
  for (const i of [100, 12000]) close(heard(5)[i], noise[i] * 2)
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.deepEqual(log.kept, [5])
  // The settings that were just kept are not sent back.
  const before = log.patches.length
  tracks.sync()
  await tracks.settled()
  assert.equal(log.patches.length, before)
})

test('a knob that a hand writes is heard in place of its lane, and nothing is kept in the settings', async () => {
  const playhead = { position: 1, playing: true }
  const rows = [{ device: 5, moves: [{ setting: 3, points: [0, 0.5] }] }]
  const { tracks, log, heard } = rig({ rows, playhead })
  const companion = { ...fakeLed(), hands: true }
  tracks.use(companion, list)
  tracks.sync()
  await tracks.settled()
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const send = (event, value) => tracks.onEvent({ event, plugin: 1, count: 1, setting: 3, value })
  close(heard(5)[12000], noise[12000] * 0.5)
  log.writing = true
  send('touch', 0.5)
  send('edit', 0.9)
  await tracks.settled()
  close(heard(5)[12000], noise[12000] * 0.9)
  await wait(30)
  assert.deepEqual([log.kept, log.turns], [[], [[5, 3, 0, 0.5], [5, 3, 1, 0.9]]])
  // The app has written the lane by the time that it answers.
  rows[0].moves = [{ setting: 3, points: [0, 0.5, 1, 0.5, 1, 0.9, 1.2, 0.9, 1.2, 0.5] }]
  send('release', 0.9)
  await tracks.settled()
  for (const [at, level] of [[7000, 0.5], [9000, 0.9], [12000, 0.5]]) close(heard(5)[at], noise[at] * level)
  assert.deepEqual([log.kept, log.turns.length, log.reports], [[], 3, []])
  // One plugin does not say when the hand comes and goes, so a pause ends it.
  send('edit', 0.2)
  await wait(50)
  assert.deepEqual(log.turns.slice(3), [[5, 3, 1, 0.2], [5, 3, 2, 0.2]])
  // Without Write it is a setting as before.
  log.writing = false
  companion.open_.get(1).gain = 2
  send('touch', 0.5)
  send('edit', 0.6)
  send('release', 0.6)
  await wait(50)
  assert.deepEqual(log.kept, [5])
})

test('a knob whose value stays is heard after the hand lets go, until the song has stopped', async () => {
  const rows = [{ device: 5, moves: [{ setting: 3, points: [0, 0.5] }] }]
  const { tracks, log, heard } = rig({ rows, playhead: { position: 1, playing: true } })
  tracks.use({ ...fakeLed(), hands: true }, list)
  tracks.sync()
  await tracks.settled()
  const send = (event, value) => tracks.onEvent({ event, plugin: 1, count: 1, setting: 3, value })
  log.writing = log.staying = true
  send('touch', 0.5)
  send('edit', 0.9)
  send('release', 0.9)
  tracks.sync()
  await tracks.settled()
  close(heard(5)[12000], noise[12000] * 0.9)
  // The stop writes the lane.
  log.staying = false
  rows[0].moves = [{ setting: 3, points: [0, 0.25] }]
  tracks.sync()
  await tracks.settled()
  close(heard(5)[12000], noise[12000] * 0.25)
  assert.deepEqual([log.kept, log.turns.length], [[], 4])
})

test('open windows follow their lanes at the playhead, except for a knob in the hand', async () => {
  const playhead = { position: 0.5, playing: true }
  const line = (setting, to) => ({ setting, points: [0, 0, 1, to] })
  const { tracks, log } = rig({ rows: [{ device: 5, moves: [line(3, 1), line(4, 0.5)] }, { device: 6, plugin: 'B', moves: [line(3, 0.2)] }], playhead })
  const seen = []
  const companion = { ...fakeLed(), hands: true, follow: async (n, knobs) => void seen.push([n, ...knobs.map(({ setting, value }) => [setting, Math.round(value * 1000) / 1000])]) }
  tracks.use(companion, list)
  tracks.sync()
  await tracks.settled()
  const look = (position) => {
    playhead.position = position
    tracks.watch()
    return seen.splice(0)
  }
  assert.deepEqual(look(0.5), [])
  tracks.show(5)
  tracks.show(6)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(look(0.5), [[1, [3, 0.5], [4, 0.25]], [2, [3, 0.1]]])
  // Only what has moved is sent.
  assert.deepEqual(look(0.5), [])
  // What a plugin says again after that is not a hand.
  tracks.onEvent({ event: 'edit', plugin: 1, count: 1, setting: 3, value: 0.5 })
  assert.deepEqual(log.turns, [])
  tracks.onEvent({ event: 'touch', plugin: 1, setting: 3, value: 0.5 })
  assert.deepEqual(look(0.6), [[1, [4, 0.3]], [2, [3, 0.12]]])
  tracks.onEvent({ event: 'release', plugin: 1, setting: 3, value: 0.5 })
  assert.deepEqual(look(0.6), [[1, [3, 0.6]]])
  tracks.onEvent({ event: 'hidden', plugin: 1 })
  assert.deepEqual(look(0.7), [[2, [3, 0.14]]])
  playhead.playing = false
  assert.deepEqual(look(0.8), [])
  await tracks.settled()
})

test('a companion that does not know hands works as before, and that is said once', async () => {
  const { tracks, log } = rig({ rows: [{ device: 5, moves: [{ setting: 3, points: [0, 0.5] }] }], playhead: { position: 0, playing: true } })
  tracks.use(fakeLed(), list)
  tracks.sync()
  await tracks.settled()
  const turned = () => tracks.onEvent({ event: 'edit', plugin: 1, count: 1, setting: 3 })
  turned()
  assert.deepEqual(log.reports, [])
  log.writing = true
  turned()
  turned()
  tracks.show(5)
  await new Promise((resolve) => setTimeout(resolve, 20))
  tracks.watch()
  await tracks.settled()
  assert.match(log.reports.join(), /^Knobs in the windows of plugins[^,]*newer Bloodline Companion\.$/)
  assert.deepEqual(log.turns, [])
})

/** A companion whose plugins multiply by setting 3, on straight lines between the points it gets. */
function fakeLed(latency = 0) {
  const plain = fakeCompanion(latency)
  const { process, setState } = plain
  return {
    ...plain,
    settings: true,
    settingsOf: async () => [{ id: 3, name: 'Level', value: 1 }, { id: 4, name: ' ', value: 0 }],
    texts: async (n, setting, values) => values.map((x) => `${setting}: ${x}`),
    async setState(n, bytes) {
      this.calls.push(['state', n])
      return setState(n, bytes)
    },
    process(n, block) {
      const mine = block.moves.filter((x) => x.setting === 3)
      const level = (i) => {
        const next = mine.findIndex((x) => x.at > i)
        if (next < 0) return mine.at(-1)?.value ?? 1
        const [a, b] = [mine[next - 1], mine[next]]
        return a.value + ((b.value - a.value) * (i - a.at)) / (b.at - a.at)
      }
      return process.call(this, n, { ...block, left: block.left.map((x, i) => x * level(i)), right: block.right.map((x, i) => x * level(i)) })
    },
  }
}

test('a lane moves a setting at the same places from the start, after a jump and in every step', async () => {
  const playhead = { position: 0, playing: false }
  // Up to 0.5 s, down with a jump at 1 s, and level.
  const rows = [{ device: 5, moves: [{ setting: 3, points: [0, 0, 0.5, 1, 1, 0.5, 1, 0.8, 1.5, 0.2] }] }]
  const kept = memory()
  const { tracks, log, heard } = rig({ rows, playhead, kept })
  const companion = fakeLed(100)
  tracks.use(companion, list)
  tracks.sync()
  await tracks.settled()
  const course = (i) => (i <= 4000 ? i / 4000 : i < 8000 ? 1 - (i - 4000) / 8000 : i < 12000 ? 0.8 - ((i - 8000) * 0.6) / 4000 : 0.2)
  const check = (factor = 1) => {
    const off = noise.findIndex((x, i) => i < 15900 && Math.abs(heard(5)[i] - x * course(i) * factor) > 2e-4)
    assert.equal(off, -1)
  }
  check()
  assert.deepEqual(log.told, [[5, [{ id: 3, name: 'Level', value: 1 }, { id: 4, name: 'Setting 4', value: 0 }]], [5, 3, 1001, '3: 0.25']])
  // From the middle of a line.
  playhead.position = 0.7
  playhead.playing = true
  tracks.onEvent({ event: 'edit', plugin: 1, count: 1 })
  await tracks.settled()
  check()
  // Without the lane the plugin gets the project's settings again.
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(kept.all.size, 1)
  companion.calls.length = 0
  rows[0].moves = []
  tracks.sync()
  await tracks.settled()
  assert.deepEqual(companion.calls, [['state', 1]])
  close(heard(5)[8000], noise[8000])
})

test('a companion from before automation plays without it, says so once, and nothing of that is stored', async () => {
  const kept = memory()
  const { tracks, log, heard } = rig({ rows: [{ device: 5, moves: [{ setting: 3, points: [0, 0] }] }], kept })
  tracks.sync()
  tracks.use(fakeCompanion(), list)
  await tracks.settled()
  tracks.onEvent({ event: 'edit', plugin: 1, count: 1, setting: 3 })
  await tracks.settled()
  await new Promise((resolve) => setTimeout(resolve, 30))
  close(heard(5)[100], noise[100])
  assert.deepEqual([log.reports.length, kept.all.size], [1, 0])
  assert.match(log.reports[0], /newer Bloodline Companion/)
})

test('points of a lane are cut to a block, with jumps at its ends', () => {
  const at = (points, from, frames) => movesIn([{ setting: 9, points }], from, frames, 10).map((x) => [x.at, x.value])
  const line = [0, 0, 1, 1, 1, 0.5, 2, 0.5]
  assert.deepEqual(at(line, 0, 5), [[0, 0], [4, 0.4]])
  assert.deepEqual(at(line, 5, 6), [[0, 0.5], [4, 1], [5, 0.5]])
  assert.deepEqual(at(line, 10, 20), [[0, 0.5], [10, 0.5], [19, 0.5]])
  assert.deepEqual(at(line, 99, 1), [[0, 0.5]])
  assert.deepEqual(at([5, 0.25], 0, 3), [[0, 0.25], [2, 0.25]])
})

test('an instrument plays the notes and the clips of its track, in time and after a jump', async () => {
  const words = song([[0.1, 0.5, 60, 0.5], [0.3, 1.5, 60, 0.25], [1, 1.2, 64, 0.125]])
  const playhead = { position: 0, playing: false }
  const rows = [{ device: 5, instrument: true, words }]
  const { tracks, log, heard } = rig({ rows, playhead })
  const companion = fakeKeys(100)
  tracks.use(companion, list)
  tracks.sync()
  await tracks.settled()
  const keys = (at) => heard(5)[at] - noise[at]
  const check = () => {
    // The later note on key 60 takes over from the first.
    for (const [at, level] of [[799, 0], [800, 0.5], [2399, 0.5], [2400, 0.25], [7999, 0.25], [8000, 0.375], [9599, 0.375], [9600, 0.25], [11999, 0.25], [12000, 0]]) close(keys(at), level)
  }
  check()
  // From the middle of a note, and then again without a new start of the plugin.
  playhead.position = 0.5
  playhead.playing = true
  companion.reset = async () => {}
  companion.held.set(99, 1)
  for (let turn = 0; turn < 2; turn++) {
    tracks.onEvent({ event: 'edit', plugin: 1, count: 1 })
    await tracks.settled()
  }
  companion.held.delete(99)
  tracks.onEvent({ event: 'edit', plugin: 1, count: 1 })
  await tracks.settled()
  check()
  // Another note is played at once.
  rows[0].words = song([[0.1, 0.5, 60, 1]])
  tracks.sync()
  await tracks.settled()
  for (const [at, level] of [[800, 1], [3999, 1], [4000, 0]]) close(keys(at), level)
  assert.deepEqual(log.reports, [])
})

test('the key switch of a playing style goes to the plugin before its note, and again from the middle', async () => {
  const words = song([[0.1, 0.12, 24, 2], [0.11, 0.3, 60, 0.5], [0.4, 0.42, 26, 2], [0.41, 1.9, 64, 0.5]])
  const playhead = { position: 0, playing: false }
  const { tracks } = rig({ rows: [{ device: 5, instrument: true, words }], playhead })
  const companion = fakeKeys()
  const got = []
  const { process } = companion
  companion.process = (n, block) => {
    got.push(...block.notes.filter(({ velocity }) => velocity).map(({ at, key, velocity }) => [block.at + at, key, velocity]))
    return process(n, block)
  }
  tracks.use(companion, list)
  tracks.sync()
  await tracks.settled()
  assert.deepEqual(got.splice(0), [[800, 24, 1], [880, 60, 0.5], [3200, 26, 1], [3280, 64, 0.5]])
  Object.assign(playhead, { position: 1.5, playing: true })
  tracks.onEvent({ event: 'edit', plugin: 1, count: 1 })
  await tracks.settled()
  assert.deepEqual(got.slice(0, 2).map(([, key]) => key), [26, 64])
})

test('a companion from before instruments says that it is too old', async () => {
  const { tracks, log } = rig({ rows: [{ device: 5, instrument: true, words: song([[0, 1, 60, 1]]) }] })
  tracks.use(fakeCompanion(), list)
  tracks.sync()
  await tracks.settled()
  assert.equal(log.status.get(5), STATUS.refused)
  assert.match(log.reports.join(), /newer Bloodline Companion/)
})

test('undone settings go back to the plugin', async () => {
  const { tracks, states, heard } = rig({ rows: [{ device: 5 }] })
  const companion = fakeCompanion()
  states.set(5, toBase64(Uint8Array.of(4)))
  tracks.use(companion, list)
  tracks.sync()
  await tracks.settled()
  close(heard(5)[500], noise[500] * 4)
  states.delete(5)
  tracks.sync()
  await tracks.settled()
  close(heard(5)[500], noise[500])
})

test('missing and crashed plugins say so, and a removed one is closed', async () => {
  const rows = [{ device: 5, plugin: 'Z' }, { device: 6 }]
  const settings = new Map()
  const { tracks, log, heard } = rig({ rows, settings })
  const companion = fakeCompanion()
  tracks.sync()
  tracks.use(companion, list)
  await tracks.settled()
  assert.deepEqual([log.status.get(5), log.status.get(6)], [STATUS.missing, STATUS.ready])
  close(heard(6)[500], noise[500])
  // The last sound stays after a crash, until the user starts the plugin again.
  companion.open_.delete(1)
  tracks.onEvent({ event: 'gone', plugin: 1 })
  assert.equal(log.status.get(6), STATUS.stopped)
  assert.ok(heard(6))
  const [[id, when]] = settings.get('pluginFailureTimes')
  assert.equal(id, 'A')
  assert.ok(when > 0)
  tracks.show(6)
  assert.deepEqual(settings.get('pluginFailureTimes'), [[id, when]])
  await tracks.settled()
  assert.deepEqual([log.status.get(6), companion.calls], [STATUS.ready, [['show', 2]]])
  rows.length = 0
  tracks.sync()
  assert.deepEqual([companion.open_.size, log.sounds.size], [0, 0])
})

test('a stored result plays without the companion, until the track changes', async () => {
  const kept = memory()
  const rows = [{ device: 5 }]
  const first = rig({ rows, kept })
  first.states.set(5, toBase64(Uint8Array.of(3)))
  first.tracks.sync()
  first.tracks.sync()
  first.tracks.use(fakeCompanion(), list)
  await first.tracks.settled()
  await new Promise((resolve) => setTimeout(resolve, 60))
  assert.equal(kept.all.size, 1)

  const { tracks, log, states, heard } = rig({ rows, kept })
  states.set(5, toBase64(Uint8Array.of(3)))
  tracks.sync()
  await tracks.settled()
  assert.equal(log.status.get(5), STATUS.stored)
  assert.deepEqual(tracks.unheard(), [])
  close(heard(5)[500], noise[500] * 3)
  // Connecting later uses it as well.
  const companion = fakeCompanion()
  let processed = 0
  const { process } = companion
  companion.process = (...args) => (processed++, process(...args))
  tracks.use(companion, list)
  await tracks.settled()
  assert.deepEqual([log.status.get(5), processed], [STATUS.ready, 0])
  tracks.use(null)
  assert.equal(log.status.get(5), STATUS.stored)
  states.set(5, toBase64(Uint8Array.of(9)))
  tracks.sync()
  await tracks.settled()
  assert.deepEqual([log.status.get(5), log.sounds.size], [STATUS.offline, 0])
})

test('a track says that its stored sound went, and it is made and kept again once there is room and the companion', async () => {
  const kept = memory()
  const gone = new Set()
  let full = false
  const put = kept.put
  Object.assign(kept, {
    wasRemoved: (key) => gone.has(key),
    put: async (key, sound) => (full ? (gone.add(key), false) : (gone.delete(key), put(key, sound), true)),
  })
  const first = rig({ rows: [{ device: 5 }], kept })
  first.tracks.sync()
  first.tracks.use(fakeCompanion(), list)
  await first.tracks.settled()
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(kept.all.size, 1)
  // What went for another reason has no message.
  const told = []
  const lacking = (...lists) => told.push(lists)
  const [key] = kept.all.keys()
  kept.all.clear()
  const plain = rig({ rows: [{ device: 5 }], kept, lacking })
  plain.tracks.sync()
  await plain.tracks.settled()
  assert.ok(told.every((lists) => !lists.flat().length))
  gone.add(key)
  full = true
  const { tracks, heard } = rig({ rows: [{ device: 5 }], kept, lacking })
  tracks.sync()
  await tracks.settled()
  assert.deepEqual(told.at(-1), [[1], []])
  tracks.use(fakeCompanion(), list)
  await tracks.settled()
  assert.deepEqual(told.at(-1), [[], []])
  assert.ok(heard(5))
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual([told.at(-1), kept.all.size], [[[], [1]], 0])
  full = false
  tracks.keepAgain()
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual([told.at(-1), kept.all.size, gone.size], [[[], []], 1, 0])
})

test('every step of a turn is heard, although the plugin is slow to start afresh', async () => {
  const start = performance.now()
  const playhead = { playing: true, get position() { return 0.3 + (performance.now() - start) / 1000 } }
  const { tracks, heard } = rig({ rows: [{ device: 5 }], playhead })
  const companion = fakeCompanion()
  tracks.sync()
  tracks.use(companion, list)
  await tracks.settled()
  const { reset } = companion
  companion.reset = async (n) => (await new Promise((resolve) => setTimeout(resolve, 60)), reset(n))
  const plugin = companion.open_.get(1)
  const steps = new Set()
  for (let turn = 1; turn <= 40; turn++) {
    plugin.gain = 1 + turn / 10
    tracks.onEvent({ event: 'edit', plugin: 1, count: turn })
    await new Promise((resolve) => setTimeout(resolve, 10))
    let i = Math.floor(playhead.position * RATE)
    while (Math.abs(noise[i]) < 0.2) i++
    steps.add(Math.round((heard(5)[i] / noise[i]) * 10))
  }
  assert.ok(steps.size > 6, `${steps.size} of 40 steps were heard`)
  await tracks.settled()
  for (const i of [100, 12000]) close(heard(5)[i], noise[i] * 5)
})

const mastered = [{ device: 5 }, { device: 9, plugin: 'B', track: 0 }]

test('the main track gets what the plugins of the tracks made, in time', async () => {
  const kept = memory()
  const { tracks, log, states, heard } = rig({ rows: mastered, kept })
  states.set(5, toBase64(Uint8Array.of(3)))
  states.set(9, toBase64(Uint8Array.of(2)))
  tracks.sync()
  const companion = fakeCompanion(700)
  tracks.use(companion, list)
  await tracks.settled()
  assert.deepEqual([...log.sounds.keys()], [5, 9])
  for (const i of [100, 5000, 15900]) close(heard(9)[i], noise[i] * 6)
  // A change on the track goes into the main track as well.
  companion.open_.get(1).gain = 1
  tracks.onEvent({ event: 'edit', plugin: 1, count: 1 })
  await tracks.settled()
  for (const i of [100, 5000, 15900]) close(heard(9)[i], noise[i] * 2)
  await new Promise((resolve) => setTimeout(resolve, 100))
  await tracks.settled()
  assert.equal(kept.all.size, 2)
  assert.deepEqual(log.reports, [])

  // Both are found again, in this order, although their sounds have other numbers then.
  const later = rig({ rows: mastered, kept })
  for (const [device, state] of states) later.states.set(device, state)
  later.tracks.sync()
  await later.tracks.settled()
  assert.deepEqual([later.log.status.get(5), later.log.status.get(9)], [STATUS.stored, STATUS.stored])
  close(later.heard(9)[5000], noise[5000] * 2)
})

test('a turn on a track is heard through a plugin on the main track', async () => {
  const start = performance.now()
  const playhead = { playing: true, get position() { return 0.3 + (performance.now() - start) / 1000 } }
  const { tracks, heard } = rig({ rows: mastered, playhead })
  const companion = fakeCompanion(100)
  tracks.sync()
  tracks.use(companion, list)
  await tracks.settled()
  const steps = new Set()
  for (let turn = 1; turn <= 40; turn++) {
    companion.open_.get(1).gain = 1 + turn / 10
    tracks.onEvent({ event: 'edit', plugin: 1, count: turn })
    await new Promise((resolve) => setTimeout(resolve, 10))
    let i = Math.floor(playhead.position * RATE)
    while (Math.abs(noise[i]) < 0.2) i++
    steps.add(Math.round((heard(9)[i] / noise[i]) * 10))
  }
  assert.ok(steps.size > 6, `${steps.size} of 40 steps were heard`)
  await tracks.settled()
  for (const i of [100, 12000]) close(heard(9)[i], noise[i] * 5)
})

test('a moved fader in front of a plugin is heard as it goes', async () => {
  const start = performance.now()
  const playhead = { playing: true, get position() { return 0.3 + (performance.now() - start) / 1000 } }
  const rows = [{ device: 5, gain: 1 }]
  const { tracks, heard, log } = rig({ rows, playhead })
  const companion = fakeCompanion()
  tracks.sync()
  tracks.use(companion, list)
  await tracks.settled()
  const steps = new Set()
  for (let turn = 1; turn <= 40; turn++) {
    rows[0].gain = 1 + turn / 10
    tracks.sync()
    await new Promise((resolve) => setTimeout(resolve, 10))
    let i = Math.floor(playhead.position * RATE)
    while (Math.abs(noise[i]) < 0.2) i++
    steps.add(Math.round((heard(5)[i] / noise[i]) * 10))
  }
  assert.ok(steps.size > 6, `${steps.size} of 40 steps were heard`)
  await tracks.settled()
  for (const i of [100, 12000]) close(heard(5)[i], noise[i] * 5)
  assert.deepEqual(log.reports, [])
})

test('a result made without a missing plugin is stored, until that plugin is there', async () => {
  const kept = memory()
  const rows = [{ device: 5 }, { device: 6, plugin: 'C' }]
  const first = rig({ rows, kept })
  first.tracks.sync()
  first.tracks.sync()
  first.tracks.use(fakeCompanion(), list)
  await first.tracks.settled()
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(kept.all.size, 1)
  const alone = rig({ rows, kept })
  alone.tracks.sync()
  await alone.tracks.settled()
  close(alone.heard(6)[100], noise[100])
  assert.equal(alone.log.status.get(6), STATUS.stored)
  const restarted = fakeCompanion()
  let processed = false
  const { process } = restarted
  restarted.process = (...args) => { processed = true; return process(...args) }
  alone.tracks.use(restarted, [...list, { id: 'C' }])
  await alone.tracks.settled()
  assert.equal(processed, true)
  const later = rig({ rows, kept })
  later.tracks.sync()
  later.tracks.use(fakeCompanion(), [...list, { id: 'C' }])
  await later.tracks.settled()
  assert.equal(later.log.status.get(6), STATUS.ready)
})

test('a cell sounds as its clip does in the song, and its end rings on at its beginning', async () => {
  // An echo of one plugin that is 700 frames late: what it holds back at the end belongs to the next round.
  const { tracks, log, states, heard, cell } = rig({ rows: [{ device: 5 }, { device: 6, plugin: 'B' }], cells: [{ cell: 20 }] })
  states.set(5, toBase64(Uint8Array.of(3)))
  const companion = fakeCompanion(700)
  const { process } = companion
  const tails = new Map()
  // Adds what came 500 frames earlier.
  companion.process = async (n, data) => {
    const { left, right } = await process(n, data)
    const all = [...(tails.get(n) ?? new Float32Array(500)), ...left]
    tails.set(n, all.slice(-500))
    return { left: left.map((x, i) => x + all[i]), right }
  }
  const { reset } = companion
  companion.reset = async (n) => (tails.delete(n), reset(n))
  tracks.sync()
  await tracks.settled()
  // Nothing has a plugin yet, but the cell plays its recording.
  assert.equal(log.cells.get(20), undefined)
  tracks.use(companion, list)
  await tracks.settled()
  assert.deepEqual(log.reports, [])
  assert.deepEqual(log.order, [[20, false], [20, true]])
  assert.equal(cell(20).length, RATE)
  // Past what the seam changes it is the same as the song, where the clip goes on for longer.
  for (const i of [1100, 4000, 7900]) close(cell(20)[i], heard(6)[i])
  // The two echoes of the last frames of the round before.
  const at = (i) => noise[(i + RATE) % RATE] * 3
  for (const i of [20, 300, 700]) close(cell(20)[i], at(i) + 2 * at(i - 500) + at(i - 1000))
})

test('a turned knob goes into a cell in place, and what plays comes first', async () => {
  const { tracks, log, states, cell } = rig({ rows: [{ device: 5, end: 0 }], cells: [{ cell: 20 }, { cell: 21, seconds: 0.5 }, { cell: 22, once: true }] })
  const companion = fakeCompanion()
  tracks.use(companion, list)
  tracks.playCells([21])
  tracks.sync()
  await tracks.settled()
  assert.deepEqual(log.order.map(([id]) => id), [21, 20, 22, 21, 20, 22])
  close(cell(22)[7000], noise[7000])
  const before = log.cells.get(21).id
  companion.open_.get(1).gain = 4
  log.order.length = 0
  tracks.onEvent({ event: 'edit', plugin: 1 })
  await tracks.settled()
  assert.deepEqual(log.order, [[21, true], [20, true], [22, true]])
  assert.equal(log.cells.get(21).id, before)
  assert.ok(log.patches.some(([id, at, frames]) => id === before && at === 0 && frames === RATE / 2))
  close(cell(21)[3000], noise[3000] * 4)
  // Settings kept in the project afterwards change nothing.
  await new Promise((resolve) => setTimeout(resolve, 30))
  log.order.length = 0
  tracks.sync()
  await tracks.settled()
  assert.deepEqual([log.order, states.has(5)], [[], true])
})

test('an instrument plays the notes of a cell, which is silent until then', async () => {
  const { tracks, log, cell } = rig({ rows: [{ device: 5, instrument: true, end: 0 }], cells: [{ cell: 20, notes: [[0.25, 0.5, 60, 0.5], [0.75, 1, 64, 0.25]] }] })
  tracks.sync()
  await tracks.settled()
  assert.deepEqual([log.cells.get(20).ready, cell(20).some((x) => x !== 0)], [false, false])
  const keys = fakeKeys(100)
  tracks.use(keys, list)
  await tracks.settled()
  assert.equal(log.cells.get(20).ready, true)
  for (const [i, want] of [[100, 0], [2100, 0.5], [3990, 0.5], [4100, 0], [6100, 0.25], [7990, 0.25]]) close(cell(20)[i], want)
})

test('an instrument gets the wheels of its track and its cells, and those the song has left rest', async () => {
  const rows = [{ device: 5, instrument: true, words: song([[0, 1, 60, 0.5]]), moves: [{ setting: BEND, points: [0, 0.5, 1, 1] }, { setting: 3, points: [0, 0.7] }] }]
  const cells = [{ cell: 20, notes: [[0, 0.5, 60, 0.5]], moves: [{ setting: MODULATION, points: [0, 0.3] }] }]
  const { tracks, log } = rig({ rows, cells })
  const companion = { ...fakeKeys(), settings: true, wheels: true, settingsOf: async () => [], stream: () => 'port' }
  const { process } = companion
  let seen = new Map()
  let states = 0
  companion.setState = async () => void states++
  companion.process = function (number, block) {
    for (const { setting, value } of block.moves) seen.set(setting, [...(seen.get(setting) ?? []), value])
    if (!block.moves.some((x) => x.setting === 3)) seen.cell ??= new Map(block.moves.map((x) => [x.setting, x.value]))
    return process.call(this, number, block)
  }
  tracks.sync()
  tracks.use(companion, list)
  await tracks.settled()
  assert.equal(seen.get(BEND)[0], 0.5)
  assert.ok(seen.get(BEND).includes(1))
  // The cell has its own wheel, the bend of the song is at rest, and the knob is where the project has it.
  assert.deepEqual([...seen.cell], [[MODULATION, 0.3], [BEND, 0.5]])
  assert.equal(states, 1)
  seen = new Map()
  rows[0].moves = []
  tracks.sync()
  await tracks.settled()
  assert.deepEqual([...seen.keys()].sort(), [MODULATION, BEND].sort())
  assert.ok(seen.get(BEND).every((x) => x === 0.5) && seen.get(MODULATION).every((x) => x === 0))
  tracks.play(1, 64, 1, true)
  assert.deepEqual(log.live[0].wheels.sort(), [MODULATION, BEND].sort())
  // A companion that does not know them plays without.
  const old = { ...companion, wheels: false }
  rows[0].moves = [{ setting: BEND, points: [0, 1] }]
  tracks.played(1)
  tracks.use(old, list)
  tracks.sync()
  await tracks.settled()
  assert.match(log.reports.at(-1), /without its bends, modulation and pressure/)
})

test('pressure and pedal reach the shared track sound on their frames, with the pedal held beyond the key', async () => {
  const moves = [
    { setting: PRESSURE, points: [0, 0, 0.25, 0, 0.25, 0.5] },
    { setting: PEDAL, points: [0, 0, 0.375, 0, 0.375, 1, 0.625, 1, 0.625, 0] },
  ]
  const { tracks, heard, log } = rig({ rows: [{ device: 5, instrument: true, words: song([[0, 0.5, 60, 1]]), moves }] })
  const companion = { ...fakeKeys(), settings: true, wheels: true, stream: () => 'port' }
  const changes = []
  const values = new Map()
  let key = false
  companion.process = async (_, block) => {
    const left = new Float32Array(block.left.length)
    for (let i = 0; i < left.length; i++) {
      for (const { at, setting, value } of block.moves) {
        if (at !== i || values.get(setting) === value) continue
        changes.push([block.at + i, setting, value])
        values.set(setting, value)
      }
      for (const note of block.notes) if (note.at === i) key = !!note.velocity
      if (key || values.get(PEDAL)) left[i] = values.get(PRESSURE)
    }
    return { left, right: left, count: 0 }
  }
  tracks.sync()
  tracks.use(companion, list)
  await tracks.settled()
  assert.deepEqual(changes, [[0, PRESSURE, 0], [0, PEDAL, 0], [2000, PRESSURE, 0.5], [3000, PEDAL, 1], [5000, PEDAL, 0]])
  // Freeze and export read the same sample as playback, including the track's audio clip.
  for (const i of [1999, 2000, 4000, 4999, 5000]) close(heard(5)[i], noise[i] + (i >= 2000 && i < 5000 ? 0.5 : 0))
  tracks.play(1, 64, 1, true)
  assert.deepEqual(log.live[0].lanes, [[]])
  assert.deepEqual(log.live[0].wheels, [PRESSURE, PEDAL])
})

test('a plugin that is no longer in the project is closed, also when another song uses the number of its device', async () => {
  const rows = [{ device: 5 }, { device: 6 }]
  const { tracks, log } = rig({ rows })
  const open = new Map()
  let last = 0
  const companion = { ...fakeCompanion(), process: async (n, block) => ({ ...block, count: 0 }), setState: async () => {} }
  companion.open = async (id) => (open.set(++last, id), { plugin: last, latency: 0, window: true })
  companion.close = async (n) => void open.delete(n)
  companion.state = async (n) => {
    if (open.get(n) === 'B') throw Error('The plugin did not give its settings')
    return Uint8Array.of(1)
  }
  tracks.use(companion, [...list, { id: 'C' }])
  tracks.sync()
  await tracks.settled()
  assert.deepEqual([...open.values()], ['A', 'A'])
  // Another song.
  rows.splice(0, 2, { device: 5, plugin: 'C' })
  tracks.sync()
  await tracks.settled()
  assert.deepEqual([...open.values()], ['C'])
  // One that opens but does not answer is not left running.
  rows.push({ device: 6, plugin: 'B' })
  tracks.sync()
  await tracks.settled()
  assert.deepEqual([[...open.values()], log.status.get(6)], [['C'], STATUS.refused])
})

test('an open window goes on moving while other tracks are processed', async () => {
  let began = Date.now()
  const playhead = { playing: false, get position() { return this.playing ? 0.2 + (Date.now() - began) / 1000 : 0.2 } }
  const rows = [{ device: 5 }]
  const { tracks, log, heard } = rig({ rows, playhead })
  const companion = fakeCompanion()
  const { process } = companion
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const seen = []
  companion.process = async function (n, block) {
    if (n === 1) seen.push([block.at, block.at + block.left.length])
    else await wait(100)
    return process.call(this, n, block)
  }
  tracks.use(companion, list)
  tracks.sync()
  await tracks.settled()
  tracks.show(5)
  await wait(20)
  rows.push({ device: 6, track: 2, plugin: 'B', words: input(7, 2) })
  tracks.sync()
  seen.length = 0
  playhead.playing = true
  began = Date.now()
  for (const until = Date.now() + 600; Date.now() < until; await wait(20)) tracks.watch()
  assert.equal(log.status.get(6), STATUS.working)
  assert.ok(seen.length > 5, `${seen.length} pieces`)
  assert.ok(seen.slice(1).every(([from], i) => from === seen[i][1]))
  playhead.playing = false
  await tracks.settled()
  close(heard(6)[12000], noise[12000])
  assert.deepEqual(log.reports, [])
})

test('while a window is open, playing sound runs past its plugin in step, and the sound of the track stays', async () => {
  let began = Date.now()
  const playhead = { playing: false, get position() { return this.playing ? 0.5 + (Date.now() - began) / 1000 : 0.5 } }
  const { tracks, log, heard } = rig({ rows: [{ device: 5 }, { device: 6, plugin: 'B' }], playhead })
  const companion = fakeCompanion(64)
  const { process } = companion
  const seen = []
  companion.process = function (n, block) {
    if (n === 1) seen.push([block.at, block.at + block.left.length, playhead.position * RATE])
    return process.call(this, n, block)
  }
  tracks.use(companion, list)
  tracks.sync()
  await tracks.settled()
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const play = async (ms) => {
    seen.length = 0
    for (const until = Date.now() + ms; Date.now() < until; await wait(20)) tracks.watch()
  }
  playhead.playing = true
  await play(100)
  assert.equal(seen.length, 0)
  tracks.show(5)
  await wait(20)
  began = Date.now()
  await play(500)
  assert.ok(seen.length > 5)
  // It never runs far ahead, and each piece follows the one before.
  assert.ok(seen.every(([, to, at]) => to - at < 0.2 * RATE), JSON.stringify(seen))
  assert.ok(seen.slice(1).every(([from], i) => from === seen[i][1]))
  assert.ok(seen.at(-1)[1] >= seen.at(-1)[2] && seen.at(-1)[1] > 0.9 * RATE)
  assert.deepEqual([log.patches, log.reports], [[], []])
  // A turned knob goes first and is heard.
  companion.open_.get(1).gain = 2
  tracks.onEvent({ event: 'edit', plugin: 1, count: 1 })
  await play(300)
  assert.ok(log.patches.length > 0)
  // Nothing runs once the song has stopped or the window is closed.
  playhead.playing = false
  await tracks.settled()
  close(heard(6)[12000], noise[12000] * 2)
  await wait(50)
  await play(60)
  assert.equal(seen.length, 0)
  playhead.playing = true
  began = Date.now()
  tracks.onEvent({ event: 'hidden', plugin: 1 })
  await play(60)
  assert.equal(seen.length, 0)
})

test('with an open window a turned knob is processed at the playhead alone until the song stops, and other tracks go on', async (t) => {
  let began = 0
  const playhead = { playing: false, get position() { return this.playing ? 0.3 + (Date.now() - began) / 1000 : 0.3 } }
  // A song that plays on would keep a failed test from ending.
  t.after(() => { playhead.playing = false })
  const rows = [{ device: 5 }, { device: 9, plugin: 'B', track: 0 }]
  const { tracks, log, heard } = rig({ rows, playhead })
  const companion = fakeCompanion(64)
  const { process } = companion
  const seen = []
  companion.process = function (n, block) {
    if (n === 1) seen.push(block.at + block.left.length - playhead.position * RATE)
    return process.call(this, n, block)
  }
  tracks.use(companion, list)
  tracks.sync()
  await tracks.settled()
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const play = async (ms) => {
    for (const until = Date.now() + ms; Date.now() < until; await wait(20)) tracks.watch()
  }
  tracks.show(5)
  await wait(20)
  // The sound lasts two seconds, so what came before must not count.
  began = Date.now()
  playhead.playing = true
  await play(100)
  seen.length = 0
  companion.open_.get(1).gain = 2
  tracks.onEvent({ event: 'edit', plugin: 1, count: 1 })
  await play(200)
  companion.open_.get(1).gain = 3
  tracks.onEvent({ event: 'edit', plugin: 1, count: 2 })
  // Longer than a turn takes to end.
  await play(1300)
  assert.ok(seen.length > 20, `${seen.length} pieces`)
  assert.ok(seen.every((ahead) => ahead < 0.2 * RATE), `${Math.max(...seen)} frames ahead`)
  const now = Math.floor(playhead.position * RATE)
  let i = now - 200
  while (Math.abs(noise[i]) < 0.2) i++
  for (const device of [5, 9]) close(heard(device)[i], noise[i] * 3)
  close(heard(5)[100], noise[100])
  assert.equal(log.status.get(5), STATUS.ready)
  playhead.playing = false
  await wait(300)
  await tracks.settled()
  for (const device of [5, 9]) for (const i of [100, 15000]) close(heard(device)[i], noise[i] * 3)
  assert.deepEqual(log.reports, [])
})

test('a prepared cell is stored, for its copies too, and plays without the companion', async () => {
  const kept = memory()
  const first = rig({ rows: [{ device: 5, end: 0 }], cells: [{ cell: 20 }], kept })
  first.states.set(5, toBase64(Uint8Array.of(2)))
  first.tracks.use(fakeCompanion(), list)
  first.tracks.sync()
  await first.tracks.settled()
  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.equal(kept.all.size, 1)
  // Opened again, with a copy and one that has another length.
  const next = rig({ rows: [{ device: 5, end: 0 }], cells: [{ cell: 20 }, { cell: 21 }, { cell: 22, seconds: 0.5 }], kept })
  next.states.set(5, toBase64(Uint8Array.of(2)))
  next.tracks.sync()
  await next.tracks.settled()
  assert.deepEqual([20, 21, 22].map((id) => next.log.cells.get(id).ready), [true, true, false])
  close(next.cell(21)[5000], noise[5000] * 2)
  close(next.cell(22)[3000], noise[3000])
})

test('cells stay within the memory for them, and one that plays takes it from the others', async () => {
  const cells = [{ cell: 20 }, { cell: 21 }, { cell: 22 }]
  const { tracks, log } = rig({ rows: [{ device: 5, end: 0 }], cells, most: RATE * 8 * 2 })
  tracks.use(fakeCompanion(), list)
  tracks.sync()
  await tracks.settled()
  assert.deepEqual([...log.cells.keys()], [20, 21])
  tracks.playCells([22])
  await tracks.settled()
  assert.deepEqual([...log.cells].map(([id, { ready }]) => [id, ready]).sort(), [[21, true], [22, true]])
  // A cell that is deleted makes room, and its sound goes.
  cells.splice(1, 1)
  tracks.sync()
  tracks.playCells([20, 22])
  await tracks.settled()
  assert.deepEqual([...log.cells.keys()].sort(), [20, 21, 22])
  assert.deepEqual(log.reports, [])
})

test('a plugin that crashes on a cell is reported by its status alone, and the cell keeps its sound', async () => {
  const { tracks, log, cell } = rig({ rows: [{ device: 5, end: 0 }], cells: [{ cell: 20 }] })
  const companion = fakeCompanion()
  const { process } = companion
  companion.process = async () => {
    tracks.onEvent({ event: 'gone', plugin: 1 })
    throw Error('The plugin crashed.')
  }
  tracks.use(companion, list)
  tracks.sync()
  await tracks.settled()
  assert.deepEqual([log.status.get(5), log.reports, log.cells.get(20).ready], [STATUS.stopped, [], false])
  close(cell(20)[5000], noise[5000])
  companion.process = process
  tracks.show(5)
  await tracks.settled()
  assert.equal(log.cells.get(20).ready, true)
})

test('a cell that is new after its plugin crashed plays without it', async () => {
  const cells = [{ cell: 20 }]
  const { tracks, log, cell } = rig({ rows: [{ device: 5, end: 0 }], cells })
  const companion = fakeCompanion()
  companion.process = async () => {
    tracks.onEvent({ event: 'gone', plugin: 1 })
    throw Error('The plugin crashed.')
  }
  tracks.use(companion, list)
  tracks.sync()
  await tracks.settled()
  cells.push({ cell: 21 })
  tracks.sync()
  await tracks.settled()
  assert.deepEqual(log.reports, [])
  close(cell(21)[5000], noise[5000])
})

test('an instrument that is played by hand has its plugins to itself, and its track goes on after that', async () => {
  const { tracks, log, heard } = rig({ rows: [{ device: 5, instrument: true, words: song([[0, 1, 60, 0.5]]) }, { device: 6, plugin: 'B' }] })
  const companion = fakeKeys()
  const { process } = companion
  let last = 0
  companion.open = async () => ({ plugin: ++last, latency: 0, window: true })
  companion.stream = (chain) => ({ chain })
  // Played before there is a companion, it is silent.
  tracks.sync()
  assert.equal(tracks.play(1, 64, 1, true), true)
  assert.equal(tracks.play(2, 64, 1, true), false)
  assert.deepEqual(log.live, [])
  let calls = 0
  companion.process = async (number, block) => {
    calls++
    if (calls === 1) tracks.play(1, 64, 1, true)
    return number === 1 ? process(number, block) : { ...block, count: 0 }
  }
  tracks.use(companion, list)
  await tracks.settled()
  assert.equal(calls, 1)
  // Key 60 was down in the plugin when the hand took over.
  assert.deepEqual(log.live, [{ track: 1, port: { chain: [1, 2] }, bpm: 120, beatsPerBar: 4, clock: undefined, held: [60], wheels: undefined, lanes: [[], []] }, [1, 64, 1, true]])
  assert.equal(heard(6), undefined)
  tracks.play(1, 64, 1, false)
  tracks.onEvent({ event: 'edit', plugin: 1, count: 1 })
  await tracks.settled()
  assert.equal(calls, 1)
  tracks.played(1)
  await tracks.settled()
  assert.ok(calls > 1 && log.live.length === 3)
  close(heard(6)[100], noise[100] + 0.5)
})

test('what plays live follows the lanes, their changes and a hand that writes one', async () => {
  const lane = (value) => ({ setting: 3, points: [0, value] })
  const bend = { setting: BEND, points: [0, 1] }
  const rows = [{ device: 5, instrument: true, words: song([[0, 1, 60, 0.5]]), moves: [lane(0.5), bend] }, { ...mastered.at(-1), moves: [lane(0.1)] }]
  const { tracks, log } = rig({ rows, playhead: { position: 0, playing: true } })
  let last = 0
  const companion = { ...fakeLed(), notes: true, wheels: true, hands: true, stream: () => 'port', open: async () => ({ plugin: ++last, latency: 0, window: true }), state: async () => Uint8Array.of(1), setState: async () => {}, reset: async () => {}, process: async (n, block) => ({ ...block, count: 0 }) }
  tracks.use(companion, list)
  tracks.sync()
  await tracks.settled()
  tracks.play(1, 64, 1, true)
  assert.deepEqual(log.live[0].lanes, [[lane(0.5)]])
  await new Promise((resolve) => setTimeout(resolve, 10))
  rows[0].moves = [lane(0.75)]
  rows[1].moves = [lane(0.2)]
  tracks.sync()
  assert.deepEqual(log.lanes.splice(0), [{ track: 1, lanes: [[lane(0.75)]] }, { device: 9, lanes: [[lane(0.2)]] }])
  log.writing = true
  tracks.onEvent({ event: 'edit', plugin: 1, count: 1, setting: 3, value: 0.9 })
  assert.deepEqual(log.lanes.splice(0), [{ track: 1, lanes: [[lane(0.9)]] }])
})

test('while a cell plays, a plugin on the main track is lent to the audio thread, and catches up afterwards', async () => {
  const playhead = { position: 0, playing: false }
  const { tracks, log, states, heard } = rig({ rows: mastered, playhead })
  states.set(9, toBase64(Uint8Array.of(2)))
  tracks.sync()
  const companion = { ...fakeCompanion(30), stream: (numbers) => numbers.join() }
  let resets = 0
  const { reset } = companion
  companion.reset = async (n) => (resets++, reset(n))
  tracks.use(companion, list)
  await tracks.settled()
  // Without cells and live notes nothing is held back.
  tracks.playCells([])
  assert.deepEqual(log.buses, [])
  tracks.launcher(true)
  assert.deepEqual(log.buses.splice(0), [[{ device: 9, frames: 7 * 128 + 30 }]])
  resets = 0
  tracks.playCells([70])
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.deepEqual([log.buses.splice(0), resets], [[['open', 9, 7, '2', 1]], 1])
  tracks.mix(true)
  // It belongs to what plays live now, so a changed track goes no further than its own sound.
  companion.open_.get(1).gain = 3
  tracks.onEvent({ event: 'edit', plugin: 1, count: 1 })
  await new Promise((resolve) => setTimeout(resolve, 50))
  close(heard(5)[5000], noise[5000] * 3)
  close(heard(9)[5000], noise[5000] * 2)
  // The engine still plays the last of it after the cell.
  tracks.playCells([])
  assert.deepEqual(log.buses, [])
  tracks.mix(false)
  assert.deepEqual(log.buses.splice(0), [['close', 9]])
  await tracks.settled()
  close(heard(9)[5000], noise[5000] * 6)
  // Answers that keep coming too late get more time, and that is said once.
  tracks.playCells([70])
  await new Promise((resolve) => setTimeout(resolve, 5))
  log.buses.length = 0
  for (const times of [1, 2, 3]) tracks.late(9, times)
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.deepEqual(log.buses.splice(0), [['close', 9], [{ device: 9, frames: 9 * 128 + 30 }], ['open', 9, 9, '2', 1]])
  assert.deepEqual(log.reports, ['Gain answers too late, so it is left out for a moment.'])
  // The next rest takes that back, once, and never goes below the usual size.
  for (const ids of [[], [], [70], []]) tracks.playCells(ids)
  assert.deepEqual(log.buses.splice(0).filter(([what]) => what.device), [[{ device: 9, frames: 7 * 128 + 30 }]])
  tracks.playCells([70])
  await new Promise((resolve) => setTimeout(resolve, 5))
  log.buses.length = 0
  // The companion goes away.
  tracks.use(null)
  assert.deepEqual(log.buses.splice(0), [['close', 9], []])
  assert.match(log.reports[1], /need the Bloodline Companion/)
  tracks.playCells([70])
  assert.equal(log.reports.length, 2)
})

test('a new engine gets the plugins of the main track again, also when the old one stopped while a cell played', async () => {
  const { tracks, log } = rig({ rows: mastered })
  tracks.sync()
  tracks.use({ ...fakeCompanion(), stream: () => 'port' }, list)
  await tracks.settled()
  tracks.launcher(true)
  const play = async () => {
    tracks.mix(true)
    tracks.playCells([70])
    await new Promise((resolve) => setTimeout(resolve, 5))
    return log.buses.splice(0).map(([what]) => what)
  }
  assert.equal((await play()).at(-1), 'open')
  // As the page hears of an engine that stopped.
  tracks.mix(undefined)
  tracks.playCells([])
  assert.deepEqual(log.buses.splice(0), [['close', 9]])
  assert.deepEqual(await play(), ['open'])
})

test('an export waits until the plugins of what plays live have caught up', async () => {
  const { tracks, log, heard } = rig({ rows: mastered })
  tracks.sync()
  const companion = { ...fakeCompanion(), stream: () => 'port' }
  tracks.use(companion, list)
  await tracks.settled()
  tracks.launcher(true)
  tracks.mix(true)
  await new Promise((resolve) => setTimeout(resolve, 5))
  companion.open_.get(2).gain = 4
  tracks.onEvent({ event: 'edit', plugin: 2, count: 1 })
  log.buses.length = 0
  await tracks.settled()
  close(heard(9)[5000], noise[5000] * 4)
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.deepEqual(log.buses.map(([what]) => what), ['close', 'open'])
})

/** Plugin B plays what comes in at its second input, `late` frames later, and A is that of `fakeCompanion`. */
function fakeListener(latency, late) {
  const companion = fakeCompanion(latency)
  const { process, open, reset } = companion
  const listeners = new Map()
  return Object.assign(companion, {
    sides: true,
    listeners,
    async open(id) {
      const opened = await open.call(companion, id)
      if (id !== 'B') return opened
      listeners.set(opened.plugin, { on: false, rest: new Float32Array(late) })
      return { ...opened, latency: late, side: true }
    },
    async listen(n, on) { listeners.get(n).on = on },
    async reset(n) { listeners.has(n) ? (listeners.get(n).rest = new Float32Array(late)) : await reset(n) },
    async process(n, block) {
      const listener = listeners.get(n)
      if (!listener) return process(n, block)
      const heard = block.side && listener.on ? block.side[0] : new Float32Array(block.left.length)
      const all = Float32Array.from([...listener.rest, ...heard])
      listener.rest = all.slice(heard.length)
      return { left: all.slice(0, heard.length), right: all.slice(0, heard.length), count: 0 }
    },
  })
}

/** The first track with a limiter after its plugin, as another one hears it. */
function limited(sample) {
  const words = [...input(sample, 2)]
  words.splice(26, 0, 9, 0, 0, 5, LIMITER.length, 0, ...LIMITER)
  words[9] = 1
  words[10] = LIMITER.length
  return Float64Array.from(words)
}

test('a plugin hears the track that it listens to on the exact frame, and every change there', async () => {
  for (const heardAs of [(sample) => input(sample, 2), limited]) {
    const playhead = { position: 0, playing: false }
    const rows = [{ device: 5 }, { device: 8, plugin: 'B', track: 2, level: 1, key: 1, words: input(9, 2), heard: (sound) => heardAs(sound(5) ?? 7) }]
    const { tracks, log, states, heard } = rig({ rows, playhead })
    const companion = fakeListener(700, 33)
    states.set(5, toBase64(Uint8Array.of(3)))
    tracks.sync()
    tracks.use(companion, list)
    await tracks.settled()
    const quiet = heardAs === limited ? 0.1 : 3
    if (heardAs === limited) {
      companion.open_.get(1).gain = 0.1
      tracks.onEvent({ event: 'edit', plugin: 1, count: 1 })
      await tracks.settled()
    }
    // A change fades in over the first frames, from which the limiter has to recover.
    for (let i = heardAs === limited ? 6000 : 0; i < 15900; i++) assert.ok(Math.abs(heard(8)[i] - noise[i] * quiet) < 1e-3, `frame ${i}: ${heard(8)[i]}, not ${noise[i] * quiet}, ${heardAs.name}`)
    // A knob on the other track, while the song plays.
    Object.assign(playhead, { position: 1, playing: true })
    companion.open_.get(1).gain = 0.5
    tracks.onEvent({ event: 'edit', plugin: 1, count: 2 })
    await tracks.settled()
    for (let i = 8200; i < 15900; i++) assert.ok(Math.abs(heard(8)[i] - noise[i] * 0.5) < 1e-3, `frame ${i} after the turn`)
    assert.deepEqual(log.reports, [])
    // It follows its own sound again, and the second input is off.
    rows[1].key = 0
    tracks.sync()
    await tracks.settled()
    assert.deepEqual([[...companion.listeners.values()][0].on, heard(8)[9000]], [false, 0])
  }
})

test('without a second input, or with an older companion, a plugin plays alone and that is said once', async () => {
  const rows = [{ device: 5, key: 2, heard: () => input(9, 2) }]
  for (const [more, text] of [[{ sides: true }, /no second input/], [{}, /newer Bloodline Companion/]]) {
    const kept = memory()
    const { tracks, log, heard } = rig({ rows, kept })
    const companion = { ...fakeCompanion(), ...more }
    tracks.use(companion, list)
    tracks.sync()
    await tracks.settled()
    close(heard(5)[5000], noise[5000])
    companion.open_.get(1).gain = 2
    tracks.onEvent({ event: 'edit', plugin: 1, count: 1 })
    await tracks.settled()
    close(heard(5)[5000], noise[5000] * 2)
    assert.equal(log.reports.length, 1)
    assert.match(log.reports[0], text)
    // The digest runs asynchronously, including on a busy build machine.
    const until = Date.now() + (more.sides ? 1500 : 40)
    while (!kept.all.size && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 10))
    assert.equal(kept.all.size, more.sides ? 1 : 0, 'an unfinished sound is not kept')
  }
})

test('tempo changes go to a companion that knows them, and are said to be missing from another', async () => {
  const words = [...input(7, 2)]
  words[14] = 6
  words.push(1, 0, 2, 90, 0)
  for (const sides of [true, false]) {
    const { tracks, log } = rig({ rows: [{ device: 5, words: Float64Array.from(words) }] })
    const companion = fakeCompanion()
    const { process } = companion
    const seen = []
    Object.assign(companion, { sides, process: (n, block) => (seen.push(...block.moves), process.call(companion, n, block)) })
    tracks.use(companion, list)
    tracks.sync()
    await tracks.settled()
    assert.equal(seen.some((move) => move.setting === CLOCK && move.value === 90), sides)
    assert.equal(log.reports.length, sides ? 0 : 1)
  }
})

test('a companion that takes short bars hears 3/16, also where an older one made the sound, and an older one hears no bar below a beat', async () => {
  const kept = memory()
  const words = [...input(7, 2)]
  words[2] = 3 + 256 * 16
  words[14] = 5
  words.push(0, 1, 4, 1 + 256 * 16)
  const told = async (shortBars, offline) => {
    const { tracks } = rig({ rows: [{ device: 5, words: Float64Array.from(words) }], kept })
    const seen = []
    const companion = fakeCompanion()
    const { process } = companion
    Object.assign(companion, { sides: true, shortBars, process: (n, block) => (seen.push(block.beatsPerBar, ...block.moves.filter((move) => move.setting === CLOCK + 3).map((move) => move.value)), process.call(companion, n, block)) })
    if (offline) {
      tracks.sync()
      await tracks.settled()
      assert.equal(tracks.unheard().length, 0, 'the kept sound plays without a companion')
    }
    tracks.use(companion, list)
    tracks.sync()
    await tracks.settled()
    await new Promise((resolve) => setTimeout(resolve, 50))
    return [...new Set(seen)].sort()
  }
  assert.deepEqual(await told(false), [1, 1.5])
  const [[key, old]] = kept.all
  assert.deepEqual(await told(true), [0.25, 0.75], 'the sound of an older companion is made again')
  kept.all.set(key, old)
  assert.deepEqual(await told(true, true), [0.25, 0.75], 'also when it was there first')
  assert.deepEqual(await told(true, true), [], 'and is then kept')
})

test('a crash while saving bypasses the middle plugin and keeps the last settings of all three', async () => {
  const rows = [{ device: 5 }, { device: 6, plugin: 'B', name: 'Middle' }, { device: 7, plugin: 'C' }]
  const plugins = [...list, { id: 'C' }]
  const saved = new Map()
  const notices = new Map()
  const fault = (device, name) => name ? notices.set(device, name) : notices.delete(device)
  const { tracks, states, heard, log } = rig({ rows, settings: saved, fault })
  const companion = fakeCompanion()
  const good = toBase64(Uint8Array.of(3))
  tracks.use(companion, plugins)
  tracks.sync()
  await tracks.settled()
  companion.open_.get(2).gain = 3
  tracks.onEvent({ event: 'edit', plugin: 2 })
  await tracks.flush()
  assert.equal(states.get(6), good)
  const state = companion.state
  companion.state = async n => {
    if (n !== 2) return state(n)
    companion.open_.delete(n)
    tracks.onEvent({ event: 'gone', plugin: n })
    throw Object.assign(Error('The plugin crashed.'), { crashed: true })
  }
  for (const [n, child] of companion.open_) {
    child.gain = n + 1
    tracks.onEvent({ event: 'edit', plugin: n })
  }
  await tracks.flush()
  await tracks.settled()
  close(heard(7)[500], noise[500] * 8)
  assert.deepEqual([...log.status.values()], [STATUS.ready, STATUS.stopped, STATUS.ready])
  assert.equal(notices.get(6), 'Middle')
  const file = await packProject(new TextEncoder().encode(JSON.stringify(rows.map(({ device }) => states.get(device)))), new Map())
  const { json } = await unpackProject(file)
  assert.deepEqual(JSON.parse(new TextDecoder().decode(json)), [toBase64(Uint8Array.of(2)), good, toBase64(Uint8Array.of(4))])

  // A companion restart brings back the surviving children with their settings.
  const next = fakeCompanion()
  tracks.use(null)
  tracks.use(next, plugins)
  await tracks.settled()
  assert.deepEqual([...next.open_.values()].map(x => x.gain), [2, 4])
  tracks.show(6)
  await tracks.settled()
  assert.equal(notices.size, 0)
  tracks.onEvent({ event: 'gone', plugin: 3 })
  await tracks.settled()
  tracks.leave()

  const other = rig({ rows: [{ device: 1, plugin: 'B' }], settings: saved })
  const last = fakeCompanion()
  other.tracks.use(last, plugins)
  other.tracks.sync()
  await other.tracks.settled()
  assert.equal(last.open_.size, 0)
  other.tracks.show(1)
  await other.tracks.settled()
  assert.equal(last.open_.size, 1)
})

test('saving does not wait for a plugin that hangs, and keeps its last settings', async () => {
  const { tracks, states } = rig({ rows: [{ device: 5 }, { device: 6, plugin: 'B' }], flushMs: 5 })
  const companion = fakeCompanion()
  tracks.use(companion, list)
  tracks.sync()
  await tracks.settled()
  const { state } = companion
  companion.state = (n) => (n === 2 ? new Promise(() => {}) : state(n))
  states.set(6, toBase64(Uint8Array.of(7)))
  companion.open_.get(1).gain = 3
  for (const plugin of [1, 2]) tracks.onEvent({ event: 'edit', plugin })
  await tracks.flush()
  assert.deepEqual([states.get(5), states.get(6)], [3, 7].map((gain) => toBase64(Uint8Array.of(gain))))
  tracks.leave()
})

test('plugin output pairs share latency and go away with their tracks', async () => {
  const rows = [{ device: 5, instrument: true, words: song([[0.1, 0.5, 36, 0.5]]), outputs: [{ id: 12, pair: 2 }, { id: 17, pair: 7 }] }]
  const { tracks, log, heard } = rig({ rows })
  const companion = fakeKeys(100)
  const { open, process } = companion
  companion.open = async (...args) => ({ ...await open(...args), outputs: Array.from({ length: 8 }, (_, i) => 'Drum ' + i) })
  companion.process = async (id, request) => {
    const sound = await process(id, request)
    if (request.pairs === 1) return sound
    assert.equal(request.pairs, 8)
    return { ...sound, outputs: Array.from({ length: 8 }, (_, i) => [sound.left, sound.right].map((x) => x.map((v) => v * (i + 1)))) }
  }
  tracks.use(companion, list)
  tracks.sync()
  await tracks.settled()
  close(heard(5)[800] - noise[800], 0.5)
  close(heard(12)[799], 0)
  close(heard(12)[800], 1.5)
  close(heard(17)[800], 4)
  rows[0].outputs = []
  tracks.sync()
  await tracks.settled()
  assert.deepEqual([...log.sounds.keys()], [5])
})

test('an instrument that crashes takes its separate outputs with it, and they come back with it', async () => {
  const rows = [{ device: 5, instrument: true, words: song([[0.1, 0.5, 36, 0.5]]), outputs: [{ id: 12, pair: 1 }] }]
  const { tracks, log, heard } = rig({ rows })
  const companion = fakeKeys()
  const { open, process } = companion
  companion.open = async (...args) => ({ ...await open(...args), outputs: ['Kick', 'Snare'] })
  companion.process = async (id, request) => {
    const sound = await process(id, request)
    return request.pairs === 2 ? { ...sound, outputs: [1, 2].map((gain) => [sound.left, sound.right].map((x) => x.map((v) => v * gain))) } : sound
  }
  tracks.use(companion, list)
  tracks.sync()
  await tracks.settled()
  close(heard(12)[900], 1)
  tracks.onEvent({ event: 'gone', plugin: 1 })
  await tracks.settled()
  assert.deepEqual([...log.sounds.keys()], [])
  tracks.show(5)
  await tracks.settled()
  close(heard(12)[900], 1)
  tracks.leave()
})

test('plugin output pairs on an older companion explain stereo fallback once', async () => {
  const rows = [{ device: 5, instrument: true, words: song([[0.1, 0.5, 36, 0.5]]), outputs: [{ id: 12, pair: 2 }] }]
  const { tracks, log, heard } = rig({ rows })
  tracks.use(fakeKeys(), list)
  tracks.sync()
  await tracks.settled()
  tracks.sync()
  await tracks.settled()
  assert.equal(log.reports.filter((message) => message.includes('first stereo pair')).length, 1)
  close(heard(5)[800] - noise[800], 0.5)
  assert.equal(heard(12), undefined)
})

test('portable plugin audio goes through FLAC for three plugins, expires on edit and yields to installed plugins', async () => {
  const { createInProcessFlacStorage } = await import('./flac-storage.js')
  const { compressSounds, extraBytes, restoreSound } = await import('./plugin-sounds.js')
  const { packProject, unpackProject } = await import('./bundle.js')
  const { packTracks, unpackTracks } = await import('./exchange.js')
  const flac = createInProcessFlacStorage(module)
  const rows = [{ device: 5 }, { device: 6, plugin: 'B' }, { device: 8 }]
  const first = rig({ rows })
  first.tracks.sync()
  first.tracks.use(fakeCompanion(), list)
  await first.tracks.settled()
  const sounds = await first.tracks.portableSounds()
  assert.equal(sounds.length, 1)
  assert.deepEqual(await first.tracks.portableSounds(new Set([2])), [])
  const { records } = await compressSounds(sounds, flac)
  const json = new TextEncoder().encode(JSON.stringify({ samples: [], project: { tracks: [{ id: 1 }] } }))
  const plain = await packProject(json, new Map())
  const copy = await packProject(json, new Map(), records)
  assert.equal(copy.size - plain.size, extraBytes(records))
  assert.equal((await unpackProject(plain)).plugins, undefined)
  const { plugins } = await unpackProject(copy)
  const sent = await packTracks(json, async () => {}, records)
  assert.deepEqual((await unpackTracks(sent.file)).plugins, plugins)
  console.log('Plugin audio added', extraBytes(records), 'bytes for', records[0].frames, 'stereo frames')
  const portable = { read: async () => plugins, decode: (row) => restoreSound(row, flac), remember: async () => {} }
  const second = rig({ rows, portable })
  second.tracks.sync()
  await second.tracks.settled()
  assert.equal(second.log.status.get(5), STATUS.stored)
  const original = first.heard(8)
  const heard = second.heard(8)
  assert.ok(heard.every((sample, i) => Math.abs(sample - original[i]) < 2e-7))
  second.states.set(6, toBase64(Uint8Array.of(2)))
  second.tracks.sync()
  await second.tracks.settled()
  assert.equal(second.log.status.get(5), STATUS.offline)
  assert.match(second.log.reports.at(-1), /changed/)
  const third = rig({ rows, portable })
  third.tracks.sync()
  await third.tracks.settled()
  third.tracks.use(fakeCompanion(), list)
  await third.tracks.settled()
  assert.equal(third.log.status.get(5), STATUS.ready)
  const bad = await packProject(json, new Map(), [{ ...records[0], frames: -1 }])
  await assert.rejects(unpackProject(bad), /damaged/)
  const broken = new Uint8Array(await copy.arrayBuffer())
  const marker = broken.findIndex((v, i) => v === 102 && broken[i + 1] === 76 && broken[i + 2] === 97 && broken[i + 3] === 67)
  assert.ok(marker > 0)
  broken[marker + 7] ^= 1
  await assert.rejects(unpackProject(new Blob([broken])), /damaged|checksum|CRC/i)
})

test('ranges are joined where they meet, and gaps are found from a place on', () => {
  assert.deepEqual(addRange([[0, 10], [30, 40]], 10, 20), [[0, 20], [30, 40]])
  assert.deepEqual(addRange([[0, 10], [30, 40]], 5, 35), [[0, 40]])
  assert.deepEqual(addRange([[30, 40]], 0, 10), [[0, 10], [30, 40]])
  assert.deepEqual(gapAfter([[0, 20], [30, 40]], 5, 100), [20, 30])
  assert.deepEqual(gapAfter([[0, 20], [30, 40]], 35, 100), [40, 100])
  assert.deepEqual(gapAfter([[30, 100]], 35, 100), [0, 30])
  assert.equal(gapAfter([[0, 100]], 35, 100), undefined)
})

test('a song starts early only if the rest is made before it is heard', () => {
  assert.equal(mayStart(10, 300, 0), false)
  assert.equal(mayStart(10, 300, 5), true)
  assert.equal(mayStart(4, 300, 5), false)
  // As fast as it plays: only once nearly all is there.
  assert.equal(mayStart(100, 300, 1), false)
  assert.equal(mayStart(200, 300, 1), true)
})

const LONG = 60
const hour = Float32Array.from({ length: RATE * LONG }, (_, i) => Math.sin((i % 9973) ** 2) * 0.4)
/** Track 1 with a long recording, and the main track with that. Both have a plugin. */
const longRows = () => [
  { device: 5, end: LONG, words: input(7, LONG) },
  { device: 9, track: 0, end: LONG, plays: (sound) => input(sound(5) ?? 7, LONG) },
]
/** A companion that leaves time for others between its answers. */
function slowCompanion(latency) {
  const companion = fakeCompanion(latency)
  const { process } = companion
  return Object.assign(companion, { process: async (...all) => (await new Promise((resolve) => setTimeout(resolve, 1)), process(...all)) })
}
const until = async (done) => {
  for (let i = 0; !done(); i++) {
    assert.ok(i < 2000, 'took too long')
    await new Promise((resolve) => setTimeout(resolve, 2))
  }
}
function sameAs(sound, gain) {
  let worst = 0
  // The clip ends with a short fade.
  for (let i = 0; i < hour.length - 64; i++) worst = Math.max(worst, Math.abs(sound[i] - hour[i] * gain))
  assert.ok(worst < 1e-4, `off by ${worst}`)
}

test('a long song is heard with its first seconds, and is whole in the end', async () => {
  const { tracks, log, states, heard } = rig({ rows: longRows(), recording: hour })
  states.set(5, toBase64(Uint8Array.of(2)))
  states.set(9, toBase64(Uint8Array.of(1)))
  // Play would start here.
  tracks.loading(20)
  tracks.sync()
  tracks.use(slowCompanion(700), list)
  await until(() => log.sounds.has(9))
  for (const at of [21, 25]) close(heard(9)[at * RATE + 7], hour[at * RATE + 7] * 2)
  assert.equal(heard(5)[50 * RATE + 7], 0)
  assert.equal(log.status.get(5), STATUS.working)
  await tracks.settled()
  sameAs(heard(5), 2)
  sameAs(heard(9), 2)
  assert.deepEqual([log.status.get(5), tracks.loading(20), log.reports], [STATUS.ready, [], []])
})

test('a long song goes on where it is started, and with what changes meanwhile', async () => {
  const { tracks, log, states, heard } = rig({ rows: longRows(), recording: hour })
  tracks.sync()
  tracks.use(slowCompanion(), list)
  await until(() => log.sounds.has(9))
  tracks.loading(45)
  await until(() => heard(9)[46 * RATE + 7])
  assert.equal(heard(9)[35 * RATE + 7], 0)
  states.set(5, toBase64(Uint8Array.of(3)))
  tracks.sync()
  await tracks.settled()
  sameAs(heard(5), 3)
  sameAs(heard(9), 3)
})

test('a plugin that crashes half way through a long track leaves it heard without plugins', async () => {
  const { tracks, log } = rig({ rows: longRows().slice(0, 1), recording: hour })
  const companion = slowCompanion()
  tracks.sync()
  tracks.use(companion, list)
  await until(() => log.sounds.has(5))
  companion.open_.clear()
  tracks.onEvent({ event: 'gone', plugin: 1 })
  await tracks.settled()
  assert.deepEqual([log.sounds.has(5), log.status.get(5), tracks.loading()], [false, STATUS.stopped, []])
})

test('a plugin that does not open does not keep the other long tracks short', async () => {
  const rows = [{ device: 5, end: LONG, words: input(7, LONG) }, { device: 6, track: 2, plugin: 'B', end: LONG, words: input(7, LONG) }]
  const { tracks, log, heard } = rig({ rows, recording: hour })
  const companion = slowCompanion()
  const { open } = companion
  let answer
  companion.open = async (id) => (id === 'B' && (await new Promise((resolve) => (answer = resolve))), open(id))
  tracks.sync()
  tracks.use(companion, list)
  await until(() => heard(5)?.[(LONG - 1) * RATE + 7])
  assert.equal(log.sounds.has(6), false)
  answer()
  await tracks.settled()
  sameAs(heard(5), 1)
  sameAs(heard(6), 1)
})

test('a clip that moves while a long song is still in pieces leaves nothing out', async () => {
  const rows = longRows()
  const { tracks, log, states, heard } = rig({ rows, recording: hour })
  states.set(5, toBase64(Uint8Array.of(2)))
  tracks.sync()
  tracks.use(slowCompanion(), list)
  await until(() => log.sounds.has(9))
  assert.equal(heard(9)[50 * RATE + 7], 0)
  // The recording now starts later, and what was before it is silent.
  rows[0].words = input(7, LONG)
  rows[0].words[28] = 15
  tracks.sync()
  await tracks.settled()
  for (const at of [3, 12, 14]) assert.equal(heard(9)[at * RATE + 7], 0)
  for (const at of [16, 30, 50, 59]) for (const id of [5, 9]) close(heard(id)[at * RATE + 7], hour[(at - 15) * RATE + 7] * 2)
  assert.deepEqual(log.reports, [])
})

test('a long song that grows while it is in pieces is heard to its new end', async () => {
  const rows = longRows()
  const { tracks, log, heard } = rig({ rows, recording: hour })
  tracks.sync()
  tracks.use(slowCompanion(), list)
  await until(() => log.sounds.has(9))
  rows[0].words = input(7, LONG)
  rows[0].words[28] = 15
  for (const row of rows) row.end = LONG + 15
  tracks.sync()
  await tracks.settled()
  close(heard(5)[74 * RATE + 7], hour[59 * RATE + 7])
  for (const id of [5, 9]) assert.ok(log.sounds.get(id)[1] >= LONG + 15, `${id} ends after ${log.sounds.get(id)[1]} s`)
})

test('moving a late clip keeps the earlier sound, even with a slow answer, and matches a full mix', async () => {
  const row = { device: 5, words: input(7, 2), end: 24 }
  row.words[28] = 20
  const { tracks, log, heard } = rig({ rows: [row] })
  const companion = fakeCompanion()
  let first = Infinity
  let late = false
  companion.process = async (_, { left, right, at }) => {
    first = Math.min(first, at)
    if (late) {
      late = false
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    return { left, right }
  }
  tracks.sync()
  tracks.use(companion, list)
  await tracks.settled()
  const full = heard(5).slice()
  const clip = full.slice(20 * RATE, 22 * RATE)
  // A track this long came in pieces. Only the moves count here.
  log.patches.length = 0
  first = Infinity
  late = true
  let seed = 10
  for (let i = 0; i < 200; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const start = 20 * RATE + (seed % (2 * RATE))
    row.words = input(7, 2)
    row.words[28] = start / RATE
    tracks.sync()
    await tracks.settled()
    full.fill(0)
    full.set(clip, start)
    assert.ok(Buffer.from(heard(5).buffer).equals(Buffer.from(full.buffer)), 'move ' + i)
  }
  assert.deepEqual(log.reports, [])
  assert.ok(first > 9 * RATE)
  assert.ok(log.patches.every(([, at]) => at >= 20 * RATE - 65))
  tracks.leave()
})

test('a live side input is included in a cached cell and removed when the key disappears', async () => {
  const rows = [{ device: 5, plugin: 'B', key: 2, heard: () => input(9, 2) }]
  const { tracks, log, cell } = rig({ rows, cells: [{ cell: 20 }] })
  tracks.sync()
  tracks.use(fakeListener(0, 0), list)
  await tracks.settled()
  assert.equal(log.cells.get(20).ready, true)
  close(cell(20)[1200], noise[RATE + 1200])
  rows[0].key = 0
  tracks.sync()
  await tracks.settled()
  close(cell(20)[1200], 0)
})

test('plugin cycles keep pitch at 90, 120 and 140 and prepare the next row first', async () => {
  const row = (cell, bpm, preferred) => ({ cell, bpm, preferred, seconds: 120 / bpm, playing: bpm === 120 })
  const cells = [row(20, 120, true), row(21, 120, false), row(21, 90, true)]
  const { tracks, log, cell } = rig({ rows: [{ device: 5, end: 0 }], cells })
  const companion = fakeCompanion()
  const seen = new Set()
  const process = companion.process.bind(companion)
  companion.process = (id, block) => {
    seen.add(block.bpm)
    if (block.bpm === 140) assert.ok(log.cells.get('20@120')?.ready)
    return process(id, block)
  }
  tracks.use(companion, list)
  tracks.playCells([20], [21])
  tracks.sync()
  await tracks.settled()
  assert.deepEqual(log.order.filter(([, ready]) => ready).map(([key]) => key), ['21@90', '20@120', '21@120'])
  for (const bpm of [90, 120, 140]) {
    if (bpm === 140) {
      tracks.playCells([20])
      cells[0] = row(20, 140, true)
      tracks.sync()
      await tracks.settled()
      assert.ok(!log.cells.has('20@120'))
    }
    const data = cell(bpm === 140 ? '20@140' : `21@${bpm}`)
    assert.equal(data.length, Math.round(RATE * 120 / bpm))
    for (const i of [500, 501, 3000]) close(data[i], noise[i])
  }
  assert.deepEqual([...seen].sort(), [120, 140, 90])
  assert.deepEqual(log.reports, [])
})

test('a plugin preset patches the playing mix, rejects other versions, and rolls back refusal', async () => {
  const playhead = { position: 0, playing: false }
  const { tracks, states, heard, log } = rig({ rows: [{ device: 5 }], playhead })
  const companion = fakeCompanion()
  tracks.use(companion, list)
  tracks.sync()
  await tracks.settled()
  const original = log.sounds.get(5)[0]
  const sound = { id: 'A', name: 'Gain', state: toBase64(Uint8Array.of(3)) }
  await assert.rejects(tracks.preset(5, { ...sound, id: 'B' }), /different version/)
  playhead.playing = true
  await tracks.preset(5, sound)
  await tracks.settled()
  assert.equal(log.sounds.get(5)[0], original)
  assert.deepEqual(log.dropped, [])
  close(heard(5)[1000], noise[1000] * 3)
  const change = companion.setState
  companion.setState = async (n, bytes) => {
    await change(n, bytes)
    if (bytes[0] === 4) throw Error('Refused')
  }
  await assert.rejects(tracks.preset(5, { ...sound, state: toBase64(Uint8Array.of(4)) }), /Refused/)
  assert.equal(companion.open_.get(1).gain, 3)
  assert.equal(states.get(5), sound.state)
  assert.deepEqual(log.kept, [5])
  playhead.playing = false
  states.delete(5)
  tracks.sync()
  await tracks.settled()
  close(heard(5)[1000], noise[1000])
})

test('separate outputs of a long song are heard with its first seconds, and are whole in the end', async () => {
  const beats = Array.from({ length: LONG - 1 }, (_, i) => [i, i + 0.9, 36, 0.5])
  const rows = [{ device: 5, instrument: true, end: LONG, words: song(beats), outputs: [{ id: 12, pair: 2 }] }]
  const { tracks, log, heard } = rig({ rows })
  const companion = fakeKeys(100)
  const { open, process } = companion
  companion.open = async (...args) => ({ ...await open(...args), outputs: ['Kick', 'Snare', 'Hats'] })
  companion.process = async (id, request) => {
    await new Promise((resolve) => setTimeout(resolve, 1))
    const sound = await process(id, request)
    return { ...sound, outputs: [1, 2, 3].map((gain) => [sound.left, sound.right].map((side) => side.map((v) => v * gain))) }
  }
  // What each output has in the middle of every note.
  const levels = () => beats.map(([at]) => Math.round(heard(12)[(at + 0.5) * RATE] * 100) / 100)
  tracks.use(companion, list)
  tracks.sync()
  await until(() => log.sounds.has(12))
  assert.deepEqual(levels().slice(0, 8), Array(8).fill(1.5))
  assert.equal(levels().at(-1), 0)
  await tracks.settled()
  assert.deepEqual(levels(), beats.map(() => 1.5))
  // No gap or fade where two pieces meet.
  const [from, to] = [0.1, 0.8].map((at) => at * RATE)
  for (const [at] of beats) for (let i = from; i < to; i++) assert.ok(Math.abs(heard(12)[at * RATE + i] - 1.5) < 1e-4, `second ${at}, frame ${i}`)
  assert.deepEqual(log.reports, [])
  rows[0].outputs = []
  tracks.sync()
  await tracks.settled()
  assert.deepEqual([...log.sounds.keys()], [5])
})

test('a lane that repeats in parts has the points of one that is written out', () => {
  const swing = (from, length) => [from, 0, from + length / 2, 1, from + length, 0]
  const points = [swing(1, 2), swing(9, 1), swing(12, 2)].flat()
  const long = [0, 1, 2, 3].flatMap((i) => swing(1 + 2 * i, 2)).concat([9, 10, 11].flatMap((at) => swing(at, 1)), [12, 14].flatMap((at) => swing(at, 2)))
  const lane = (at, row) => movesIn([{ setting: 1, ...row }], at, 1, 100)[0].value
  for (const frames of [64, 1600]) {
    for (let at = 0; at < 1600; at += frames) {
      const made = movesIn([{ setting: 1, points, round: [12, 2, 1, 2, 9, 9, 1, 12] }], at, frames, 100)
      for (const move of made) assert.ok(Math.abs(move.value - lane(at + move.at, { points: long })) < 1e-9, `frame ${at + move.at}`)
      for (let i = 1; i < made.length; i++) assert.ok(made[i].at > made[i - 1].at)
    }
  }
})

test('a lane with a round goes on without an end and without a jump', () => {
  // Up and down between seconds 1 and 3, at 10 frames a second.
  const row = { setting: 9, points: [0, 0.5, 1, 0, 2, 1, 3, 0], round: [1, 2] }
  const at = (from, frames) => movesIn([row], from, frames, 10).map((x) => [x.at, Math.round(x.value * 1e6) / 1e6])
  assert.deepEqual(at(10005, 1), at(25, 1))
  assert.deepEqual(at(2e6 + 28, 5), [[0, 0.2], [1, 0.1], [2, 0], [4, 0.2]])
  assert.deepEqual(at(0, 12), movesIn([{ setting: 9, points: row.points }], 0, 12, 10).map((x) => [x.at, Math.round(x.value * 1e6) / 1e6]))
})

test('a stream that ends at once, as after a crash of the engine, is opened again only by the next change', async () => {
  const row = { device: 5, instrument: true, words: song([[0, 1, 60, 0.5]]) }
  const { tracks, audio, log } = rig({ rows: [row] })
  tracks.use({ ...fakeKeys(100), stream: () => 'port' }, list)
  tracks.sync()
  await tracks.settled()
  const { playStream } = audio
  let opened = 0
  audio.playStream = ({ track }) => {
    opened++
    tracks.played(track)
  }
  row.adds = [0, 2]
  tracks.sync()
  assert.equal(opened, 1)
  assert.deepEqual(log.sung, [])
  // The engine is back.
  audio.playStream = playStream
  tracks.sync()
  assert.equal(log.live.length, 1)
  assert.equal(log.sung.length, 1)
})

test('while a take adds notes its instrument gets those of the song, and after it the track is processed again', async () => {
  const row = { device: 5, instrument: true, words: song([[0, 1, 60, 0.5]]) }
  const { tracks, log, heard } = rig({ rows: [row] })
  tracks.use({ ...fakeKeys(100), stream: () => 'port' }, list)
  tracks.sync()
  await tracks.settled()
  assert.deepEqual(log.sung, [])
  row.adds = [0, 2]
  tracks.sync()
  assert.equal(log.live.length, 1)
  const press = (at, key, velocity) => ({ at, key, velocity })
  const first = [press(0, 60, 0.5), press(RATE, 60, 0)]
  const told = ([track, { presses, ...rest }]) => [track, presses.map(({ at, key, velocity }) => press(at, key, velocity)), rest]
  const rest = { loop: { start: 0, end: 2 * RATE }, early: 100 }
  assert.deepEqual(log.sung.splice(0).map(told), [[1, first, rest]])
  // The same again needs no word, one note more does.
  tracks.sync()
  assert.deepEqual(log.sung, [])
  row.words = song([[0, 1, 60, 0.5], [1, 1.5, 62, 0.25]])
  tracks.sync()
  assert.deepEqual(log.sung.splice(0).map(told), [[1, [...first, press(RATE, 62, 0.25), press(1.5 * RATE, 62, 0)], rest]])
  // The companion stalls, which ends the stream. The next change opens another one.
  tracks.played(1)
  tracks.sync()
  assert.equal(log.live.length, 2)
  assert.equal(log.sung.splice(0).length, 1)
  delete row.adds
  tracks.sync()
  assert.deepEqual(log.sung, [[1, null]])
  tracks.played(1)
  await tracks.settled()
  close(heard(5)[1.2 * RATE], noise[1.2 * RATE] + 0.25)
  assert.equal(log.live.length, 2)
})
