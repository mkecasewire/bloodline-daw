// What tools/fuzz.mjs attacks. A case is always a few bytes, so that it can be saved and made smaller. A target has
//   units(bytes)       the case cut into the pieces that are left out to make it smaller
//   make(r)            a new case
//   run(bytes, beat)   true if it was accepted, false if refused; throws on a failure. `beat` is told each call
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { alloc, instantiate } from '../../web/wasm.js'
import { wholeEngine } from '../whole_engine.mjs'
import { decodeTrap } from '../../web/blood-ui/trap.js'
import { damageBytes, damageJson, damageLines, damageXml, HOSTILE_FLOATS, HOSTILE_INTS, randomFlac, randomMidi, randomSampled, randomWave } from './damage.mjs'
import { SOUNDS } from './sounds.mjs'
import { devicesTarget } from './devices.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
export const OUT = join(root, 'out/fuzz')
export const TARGETS = ['project', 'steps', 'plan', 'app', 'engine', 'devices', 'flac', 'midi', 'wave', 'ableton', 'reaper', 'reaper_song', 'sampled', 'dawproject', 'lmms', 'score', 'musescore', 'guitarpro', 'abc', 'audacity', 'aaf', 'ardour', 'tracker', 'renoise', 'sysex', 'mpc', 'vital', 'hydrogen', 'decent', 'stylefiles', 'spectro', 'captures', 'files', ...Object.keys(SOUNDS)]
const MODULES = { project: ['app', 'engine'], steps: ['app', 'engine'], plan: ['engine', 'app'], app: ['app', 'engine'], engine: ['engine', 'app'], devices: ['engine', 'readers'], flac: ['readers'], midi: ['readers'], wave: ['readers'], ableton: ['app', 'engine'], reaper: ['readers'], reaper_song: ['app', 'engine'], sampled: ['readers'], dawproject: ['readers'], lmms: ['readers'], score: ['readers'], musescore: ['readers'], tracker: ['readers'], guitarpro: ['readers'], abc: ['readers'], audacity: ['readers'], aaf: ['readers'], ardour: ['readers'], renoise: ['readers'], sysex: ['readers'], mpc: ['readers'], vital: ['readers'], hydrogen: ['readers'], decent: ['readers'], stylefiles: ['readers'], spectro: ['spectro'], ...Object.fromEntries(Object.keys(SOUNDS).map((name) => [name, [name]])), captures: ['readers'], files: ['app', 'engine'] }

// The packages behind tools/fuzz/readers.blood, by folder.
const READERS = { flac: 'flac_stream', midi: 'midi', wave: 'wave', reaper: 'reaper', dawproject: 'dawproject', renoise: 'renoise', lmms: 'lmms', hydrogen: 'hydrogen', scoreread: 'scoreread', ornaments: 'ornaments', tracker: 'tracker', guitarpro: 'guitarpro', abc: 'abc', audacity: 'audacity', aaf: 'aaf', ardour: 'ardour', sysex: 'sysex', multisample: 'multisample', vital: 'vital', synth: 'synth', catalog: 'catalog', captures: 'captures', stylefiles: 'stylefiles' }
const MB = 2 ** 20
const RATE = 48000

const LIVE = readFileSync(join(root, 'tools/fuzz/sample.xml'), 'utf8')
const SAMPLE_LMMS = readFileSync(join(root, 'tools/fuzz/sample.mmp'), 'utf8')
const SAMPLE_HYDROGEN = readFileSync(join(root, 'tools/fuzz/sample.h2song'), 'utf8')
const RENOISE = readFileSync(join(root, 'tools/fuzz/sample.renoise.xml'), 'utf8')
const CAPTURE = readFileSync(join(root, 'tools/fuzz/sample.nam'), 'utf8')
const FILM_CAPTURE = readFileSync(join(root, 'tools/fuzz/sample-film.nam'), 'utf8')
const LITTLE_LSTM = '{"architecture":"LSTM","config":{"input_size":1,"hidden_size":1,"num_layers":1},"weights":[0.5,0.1,0.4,0.2,0.3,0.6,0.7,0.1,0,1,0,0,0,0,1,0]}'
const REAPER = readFileSync(join(root, 'tools/fuzz/sample.rpp'), 'utf8')
const MPC = readFileSync(join(root, 'tools/fuzz/sample.xpm'), 'utf8')
const AUDACITY = new Uint8Array(readFileSync(join(root, 'tools/fuzz/sample.aupdoc')))
const AUDACITY_TEXT = readFileSync(join(root, 'tools/fuzz/sample.aup'), 'utf8')
const VITAL = readFileSync(join(root, 'tools/fuzz/sample.vital'), 'utf8')
const ABC = readFileSync(join(root, 'tools/fuzz/sample.abc'), 'utf8')
const ARDOUR = readFileSync(join(root, 'tools/fuzz/sample.ardour'), 'utf8')
const DECENT = readFileSync(join(root, 'tools/fuzz/sample.dspreset'), 'utf8')
const SCORE = readFileSync(join(root, 'tools/fuzz/sample.musicxml'), 'utf8')
const MUSESCORE = readFileSync(join(root, 'tools/fuzz/sample.mscx'), 'utf8')
const MUSESCORE_OLD = readFileSync(join(root, 'tools/fuzz/sample-old.mscx'), 'utf8')

export class Failure extends Error {}

export function check(ok, message) {
  if (!ok) throw new Failure(message)
}

/** Builds `name` in a copy of the workspace, which also has the package `readers`. `edits` are [file, from, to]. */
export function buildCopy(name, out, edits = []) {
  const folder = mkdtempSync(join(tmpdir(), 'bloodline-fuzz-'))
  try {
    const workspace = readFileSync(join(root, 'workspace.blood'), 'utf8')
    for (const [, member] of workspace.match(/members: \[(.*?)\]/s)[1].matchAll(/"(.*?)"/g)) cpSync(join(root, member), join(folder, member), { recursive: true })
    cpSync(join(root, 'package.lock'), join(folder, 'package.lock'))
    writeFileSync(join(folder, 'workspace.blood'), workspace.replace('members: [', 'members: ["readers", '))
    mkdirSync(join(folder, 'readers'))
    cpSync(join(root, 'tools/fuzz/readers.blood'), join(folder, 'readers/readers.blood'))
    const deps = Object.values(READERS).map((dep) => `Dep { name: "${dep}", caps: [${dep === 'synth' ? '.Fs' : ''}] }`)
    writeFileSync(join(folder, 'readers/package.blood'), `Package { name: "readers", caps: [.Fs], deps: [${deps}], ffi: Ffi { symbols: ["read_*"] } }`)
    for (const [file, from, to] of edits) {
      const text = readFileSync(join(folder, file), 'utf8')
      if (text.split(from).length !== 2) throw Error(`${file} does not hold this once: ${from}`)
      writeFileSync(join(folder, file), text.replace(from, () => to))
    }
    const args = ['build', name, '--cdylib', '--target', 'wasm32-unknown-unknown', '-o', 'out.wasm']
    const env = { ...process.env, BLOOD_CC: process.env.BLOOD_CC ?? 'clang', BLOOD_WASM_LD: process.env.BLOOD_WASM_LD ?? 'wasm-ld' }
    const { error, status, stderr, stdout } = spawnSync('blood', args, { cwd: folder, env, encoding: 'utf8' })
    if (error || status !== 0) throw Error(`Building ${name} failed: ${error?.message ?? stdout + stderr}`)
    cpSync(join(folder, 'out.wasm'), `${out}.${process.pid}`)
    renameSync(`${out}.${process.pid}`, out)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

/** The file with a module. The readers are built when their source has changed. */
function moduleFile(name) {
  if (name !== 'readers') return join(root, `dist/${name}.wasm`)
  const hash = createHash('sha256')
  for (const file of Object.keys(READERS).flatMap((folder) => sources(folder)).concat('tools/fuzz/readers.blood')) hash.update(readFileSync(join(root, file)))
  const file = join(OUT, `readers-${hash.digest('hex').slice(0, 12)}.wasm`)
  mkdirSync(OUT, { recursive: true })
  if (!existsSync(file)) buildCopy('readers', file)
  return file
}

function sources(folder) {
  return readdirSync(join(root, folder)).filter((name) => name.endsWith('.blood') && !name.endsWith('_tests.blood')).map((name) => `${folder}/${name}`)
}

/** One fresh instance of a module whose calls are watched. */
export class Instance {
  // Bytes of audio that the engine was asked to hold; they do not count against the limit.
  held = 0
  constructor(module, beat, limit = 128 * MB) {
    this.x = instantiate(module)
    this.beat = beat
    this.limit = limit
  }
  /** Calls an export. A typed array becomes a pointer and a length, and holds what the call left there afterwards. */
  call(name, ...args) {
    const { x } = this
    const lent = args.filter(ArrayBuffer.isView).map((data) => [data.length ? alloc(x, data.byteLength) : 0, data])
    for (const [ptr, data] of lent) if (ptr) new data.constructor(x.memory.buffer, ptr, data.length).set(data)
    let next = 0
    const flat = args.flatMap((arg) => (ArrayBuffer.isView(arg) ? [lent[next][0], lent[next++][1].length] : [arg]))
    this.beat(name)
    let result
    try {
      result = x[name](...flat)
    } catch (error) {
      if (!(error instanceof WebAssembly.RuntimeError)) throw error
      const { kind, exprId, fnWord } = decodeTrap(x) ?? {}
      const named = error.stack.match(/at (?!wasm:)(\S+) \(wasm:/)?.[1]
      throw new Failure(`${name}: trap ${kind} in function ${named ?? fnWord}${exprId === 2 ** 32 - 1 ? '' : ` at ${exprId}`}`)
    }
    this.beat('')
    for (const [ptr, data] of lent) {
      if (!ptr) continue
      data.set(new data.constructor(x.memory.buffer, ptr, data.length))
      x.blood_free(ptr, data.byteLength)
    }
    check(x.memory.buffer.byteLength <= this.limit + 2 * this.held, `${name}: too much memory`)
    if (typeof result === 'number') check(Number.isFinite(result), `${name}: the result is not finite`)
    return result
  }
}

const finite = (name, data) => check(data.every(Number.isFinite), `${name}: the output is not finite`)

class App extends Instance {
  time = 0n
  header = new Uint32Array(32)
  constructor(modules, beat) {
    super(modules.app, beat)
    this.handle = this.call('open_surface', 1440, 900, 0)
    this.step()
  }
  step(kind = 0, mods = 0, a = 0, b = 0) {
    this.time += 16_666_667n
    return this.call('step_surface', this.handle, this.time, kind, mods, a, b, this.header)
  }
  plan() {
    // 0 asks for a whole plan.
    const words = new Float64Array(this.call('app_plan', this.handle, 0, new Float64Array(0)) >>> 0)
    this.call('app_plan', this.handle, 0, words)
    finite('app_plan', words)
    return words
  }
  save() {
    const bytes = new Uint8Array(this.call('app_save', this.handle, new Uint8Array(0)) >>> 0)
    this.call('app_save', this.handle, bytes)
    return bytes
  }
  load(bytes) {
    return this.call('app_load', this.handle, bytes)
  }
  /** Imports `seconds` of a quiet tone and returns its id. */
  sample(name, seconds) {
    const wave = Float32Array.from({ length: Math.floor(seconds * 8000) }, (_, i) => Math.sin(i) * Math.exp(-(i % 4000) / 2000))
    const id = this.call('app_import_begin', this.handle, new TextEncoder().encode(name), 8000, 2, wave.length)
    this.call('app_import_feed', this.handle, id, wave.slice(), wave.slice())
    return id
  }
}

/** Uses the project the way the page does: draws it, plays its plan, clicks about, saves it and opens it again. */
function useProject(modules, app, beat) {
  const engine = new Instance(modules.engine, beat)
  const handle = engine.call('bl_open', RATE)
  const accept = () => {
    const code = engine.call('bl_plan', handle, app.plan())
    check(code === 0, `bl_plan: refuses the app's own plan with code ${code}`)
  }
  accept()
  app.step()
  const saved = app.save()
  const again = new App(modules, beat)
  check(again.load(saved.slice()), 'app_load: refuses what app_save wrote')
  check(Buffer.compare(saved, again.save()) === 0, 'app_save: writes something else after loading')
  // Zooms in and out, picks a clip, drags it, plays far away and takes it all back.
  for (const [dx, dy, mods] of [[0, -900, 8], [1e4, 40, 0], [0, 5000, 8], [-1e6, -40, 0]]) {
    app.call('app_wheel', app.handle, 600, 200, dx, dy, mods)
    app.step()
  }
  for (const [kind, x, y] of [[3, 376, 105], [4, 376, 105], [3, 700, 160], [5, 700, 160]]) app.step(kind, 0, x * 16, y * 16)
  app.step(7, 1, 100)
  app.call('app_transport', app.handle, 1e5, 1)
  app.step()
  accept()
  for (let i = 0; i < 3; i++) app.step(7, 1, 122)
  accept()
}

function project(modules, seeds) {
  return {
    extension: 'json',
    units: (bytes) => Buffer.from(bytes).toString('latin1').match(/"(?:[^"\\]|\\.)*"|[-+.\w]+|[^]/g) ?? [],
    make: (r) => damageJson(r, r.pick(seeds.projects)),
    run(bytes, beat) {
      const app = new App(modules, beat)
      app.load(new TextEncoder().encode(seeds.projects[0]))
      const before = [app.call('app_revision', app.handle), app.save(), app.plan()]
      if (app.load(bytes.slice())) {
        useProject(modules, app, beat)
        return true
      }
      const after = [app.call('app_revision', app.handle), app.save(), app.plan()]
      const same = before[0] === after[0] && before.slice(1).every((data, i) => Buffer.compare(Buffer.from(data.buffer), Buffer.from(after[i + 1].buffer)) === 0)
      check(same, 'app_load: a refused file changed the project')
      return false
    },
  }
}

/** What a song can have or not have, for a song that lacks the ids from `id` on. Its undo steps say so in a way of their own. */
const optionalFields = (id, tracks) => ({
  tuning: { name: 'A', root: 0, keys: Array.from({ length: 128 }, (_, i) => i + 0.25) },
  video: { name: 'Film', size: 1000, start: 0 },
  key: { tonic: 2, scale: 0 },
  crossfader: { place: 0.2, curve: 'Cut' },
  links: [{ id, name: 'Both', colour: 1, tracks, gain: 0.5 }],
  chords: [{ beat: 0, length: 4, root: 0, kind: 0, bass: 0 }],
  lyrics: [{ text: 'La la', beat: 1 }, { text: 'Lo' }],
  details: { title: 'One', number: 3, year: '2026', explicit: false },
  credits: { artist: 'Me', people: [{ name: 'You', sang: true }], samples: [{ name: 'Tone', licence: 'CC0' }] },
  to_dos: [{ id: id + 1, beat: 2, text: 'Louder' }],
  sheet: { singer: tracks[0], letter: true },
  imports: [{ name: 'Old.als', lines: [{ part: 'Came', text: 'All of it' }] }],
})

/** Gives a song damaged undo steps the way the page does, and uses all that the app takes of them. */
function steps(modules) {
  const text = new TextEncoder()
  const run = (app, name) => app.call('app_run', app.handle, text.encode(name))
  // Whether there was a step to take. The command itself is always there.
  const moves = (app, name) => {
    const revision = app.call('app_revision', app.handle)
    run(app, name)
    return app.call('app_revision', app.handle) !== revision
  }
  const keep = (app) => {
    const bytes = new Uint8Array(app.call('app_steps_save', app.handle, new Uint8Array(0)) >>> 0)
    app.call('app_steps_save', app.handle, bytes)
    return { song: app.save(), steps: new TextDecoder().decode(bytes) }
  }
  const app = new App(modules, () => {})
  const ids = Uint32Array.from(['Drums', 'Bass', 'Chords', 'Lead'], (name) => app.sample(name, 9))
  check(app.call('app_demo', app.handle, ids), 'app_demo refuses its samples')
  const edits = ['Add group', 'Add return', 'Launcher: Add row', 'Launcher: New notes in the cell', 'Keep this mix', 'Crossfader: To side A', 'Metronome on or off', 'Loop on or off']
  for (const name of edits) run(app, name)
  // The same steps to take back, half of them to repeat, and all to repeat.
  const seeds = [keep(app)]
  for (let i = 0; i < 4; i++) run(app, 'Undo')
  seeds.push(keep(app))
  for (let i = 0; i < 9; i++) run(app, 'Undo')
  seeds.push(keep(app))
  // A step for each optional field that takes it away, and the same steps to repeat.
  const rich = JSON.parse(new TextDecoder().decode(seeds[0].song))
  const fields = optionalFields(rich.project.next_id, rich.project.tracks.slice(0, 2).map(({ id }) => id))
  Object.assign(rich.project, fields)
  rich.project.next_id += 2
  check(app.load(text.encode(JSON.stringify(rich))), 'a song with all optional fields is refused')
  run(app, 'Metronome on or off')
  const kept = JSON.parse(keep(app).steps)
  const { metronome, ...nothing } = kept.undos[0].deltas[0]
  kept.undos = Object.entries(fields).map(([name, value]) => ({ name: `Change ${name}`, deltas: [{ ...nothing, [name]: Array.isArray(value) ? [] : null }] }))
  check(app.load(text.encode(JSON.stringify(rich))), 'a song with all optional fields is refused')
  const whole = app.save()
  check(app.call('app_steps_load', app.handle, text.encode(JSON.stringify(kept)), ids.slice()) === kept.undos.length, 'app_steps_load: refuses the step of an optional field')
  seeds.push(keep(app))
  while (moves(app, 'Undo')) {}
  const { project: bare } = JSON.parse(new TextDecoder().decode(app.save()))
  check(!Object.keys(fields).some((name) => bare[name]?.length ?? bare[name]), 'Undo: leaves an optional field')
  seeds.push(keep(app))
  while (moves(app, 'Redo')) {}
  check(Buffer.compare(whole, app.save()) === 0, 'Redo: loses an optional field')
  return {
    extension: 'json',
    units: (bytes) => Buffer.from(bytes).toString('latin1').match(/"(?:[^"\\]|\\.)*"|[-+.\w]+|[^]/g) ?? [],
    // The first character says which song it is for.
    make(r) {
      const which = r.below(seeds.length)
      return Uint8Array.from([48 + which, ...damageJson(r, seeds[which].steps)])
    },
    run(bytes, beat) {
      const { song } = seeds[bytes[0] - 48] ?? seeds[0]
      const app = new App(modules, beat)
      check(app.load(song.slice()), 'app_load: refuses what app_save wrote')
      const revision = app.call('app_revision', app.handle)
      const count = app.call('app_steps_load', app.handle, bytes.slice(1), ids.slice())
      check(count <= 50, 'app_steps_load: too many steps')
      check(app.call('app_revision', app.handle) === revision && Buffer.compare(song, app.save()) === 0, 'app_steps_load: changed the song')
      const other = new App(modules, beat)
      const sound = (name) => check(other.load(app.save()), `${name}: leads to a song that app_load refuses`)
      let back = 0
      for (; back < count && moves(app, 'Undo'); back++) sound('Undo')
      for (let i = 0; i < count && moves(app, 'Redo'); i++) {
        sound('Redo')
        if (i + 1 === back) check(Buffer.compare(song, app.save()) === 0, 'Redo: does not lead back to the song')
      }
      if (count) useProject(modules, app, beat)
      return count > 0
    },
  }
}

/**
 * The small files of the person's own that people send each other: the first letter of a case says which kind it is, the rest is
 * the file. Each is opened where the page opens it.
 */
function sharedFiles(modules, seeds) {
  const text = new TextEncoder()
  const words = new TextDecoder()
  const run = (app, name) => app.call('app_run', app.handle, text.encode(name))
  const pull = (app, name, ...args) => {
    const out = new Uint8Array(app.call(name, app.handle, ...args, new Uint8Array(0)) >>> 0)
    app.call(name, app.handle, ...args, out)
    return words.decode(out)
  }
  const begin = (beat) => {
    const app = new App(modules, beat)
    app.load(text.encode(seeds.projects[0]))
    app.step()
    return app
  }
  // A song with instruments and effects, whose recordings are those of the first one.
  const rich = begin(() => {})
  for (const [instrument, ...effects] of [['Synth', 'Reverb', 'Compressor'], ['Drum machine', 'Equaliser'], ['Strings', 'Delay', 'Saturator']]) {
    for (const name of ['Add instrument track', `Use instrument: ${instrument}`, ...effects.map((effect) => `Add effect: ${effect}`)]) check(run(rich, name), `app_run: no ${name}`)
  }
  const whole = words.decode(rich.save())
  const song = JSON.parse(whole)
  const ids = Uint32Array.from(song.samples.flatMap((s) => [s.id, s.id]))
  const sounds = song.project.tracks.flatMap((t) => [[t.instrument], ...t.effects.map((d) => [d]), t.effects]).filter(([d]) => d).map((devices, i) =>
    ({ id: i + 1, name: `Sound ${i}`, chain: devices.length > 1, devices: devices.map((d) => ({ ...d, id: 0 })) }))
  const book = (list) => ({ version: 1, sounds: list, samples: [] })
  const groove = (app) => run(app, 'Select all clips') && run(app, 'Groove…')
  const hardware = (app) => run(app, 'Add instrument track') && run(app, 'Use instrument: Hardware synth')
  const first = begin(() => {})
  check(groove(first), 'app_run: no groove')
  const open = (name, ...rest) => (app, bytes) => app.call(name, app.handle, ...rest.map((x) => (typeof x === 'string' ? text.encode(x) : x)), bytes)
  const hear = (app) => {
    const plan = new Float64Array(app.call('app_sounds_hear', app.handle, new Float64Array(0)) >>> 0)
    app.call('app_sounds_hear', app.handle, plan)
    finite('app_sounds_hear', plan)
    return true
  }
  // How each kind is made, and how it is opened: what comes before that, and what the page does with one that was accepted.
  const KINDS = {
    g: { file: pull(first, 'app_groove', 0), damage: damageJson, before: groove, open: open('app_groove_open') },
    k: { file: 'Bloodline keys\n!set live\nUndo\tCtrl+Z\nPlay or stop\tK\nMute\t\n', damage: damageLines, open: open('app_open_key_file') },
    h: { file: '# Programs\nBank 0 32\n1 Grand piano\n5. Electric\nBank 3\n128: Pad\n', damage: damageLines, before: hardware, open: open('app_programs_open') },
    c: { file: 'bloodline-theme-1:dark:101820:-5:FF8800:334455:80', damage: (r, file) => damageBytes(r, text.encode(file)), open: open('app_own_theme') },
    m: { file: '! a.scl\nA scale\n7\n100.0\n9/8\n5/4\n498.\n3/2\n5/3\n2/1\n', damage: damageLines, open: (app, bytes) => app.call('app_tuning_file', app.handle, text.encode('A.scl'), bytes, new Uint8Array(0)) },
    n: { file: '12\n0\n127\n60\n69\n440.0\n12\n0\n1\n2\nx\n4\n5\n6\n7\n8\n9\n10\n11\n', damage: damageLines, open: (app, bytes) => app.call('app_tuning_file', app.handle, text.encode('A.scl'), text.encode('A\n12\n' + Array.from({ length: 12 }, (_, i) => `${i + 1}00.0\n`).join('')), bytes) },
    o: { file: JSON.stringify(book(sounds)), damage: damageJson, open: open('app_sounds_load'), then: (app) => app.call('app_sounds_load', app.handle, text.encode(pull(app, 'app_sounds'))) },
    s: { file: JSON.stringify({ name: 'A', sounds: sounds.slice(0, 4).map((x) => JSON.stringify(book([x]))) }), damage: damageJson, open: open('app_sounds_open'), then: hear },
    t: { file: whole, damage: damageJson, open: (app, bytes) => app.call('app_tracks_open', app.handle, text.encode('A'), bytes, ids.filter((_, i) => i % 2 === 0)), then: (app, bytes) => app.call('app_tracks_add', app.handle, bytes, ids) },
  }
  const kinds = Object.keys(KINDS)
  // A file that has grown old would only show that everything is refused.
  for (const { file, before, open } of Object.values(KINDS)) {
    const app = begin(() => {})
    before?.(app)
    if (!open(app, text.encode(file))) throw Error(`This whole file is refused, so it has to be made anew: ${file.slice(0, 80)}`)
  }
  return {
    extension: 'txt',
    units: (bytes) => Buffer.from(bytes).toString('latin1').match(/"(?:[^"\\]|\\.)*"|[-+.\w]+|[^]/g) ?? [],
    make(r) {
      const kind = r.pick(kinds)
      const { file, damage } = KINDS[kind]
      return Uint8Array.from([kind.charCodeAt(0), ...damage(r, file)])
    },
    run(bytes, beat) {
      const kind = KINDS[String.fromCharCode(bytes[0])]
      if (!kind) return false
      const app = begin(beat)
      if (kind.before) check(kind.before(app), 'app_run: the place to open this file does not open')
      const before = app.save()
      const same = (name) => check(Buffer.compare(before, app.save()) === 0, `${name}: a refused file changed the song`)
      if (!kind.open(app, bytes.slice(1))) {
        same(String.fromCharCode(bytes[0]))
        return false
      }
      app.step()
      if (kind.then && !kind.then(app, bytes.slice(1))) {
        check(bytes[0] === 116, 'app_sounds_load: refuses what app_sounds wrote')
        same('app_tracks_add')
      }
      app.step()
      useProject(modules, app, beat)
      return true
    },
  }
}

const tags = (bytes) => Buffer.from(bytes).toString('latin1').match(/<[^>]*>|[^<]+|</g) ?? []

/** Imports a Live set the way the page does, with a tone for each file it names. */
function ableton(modules, seeds) {
  const text = new TextEncoder()
  return {
    extension: 'xml',
    units: tags,
    make: (r) => damageXml(r, r.pick([LIVE, LIVE, '<Ableton><GroupDevicePreset><Device><Reverb/></Device></GroupDevicePreset></Ableton>'])),
    run(bytes, beat) {
      const app = new App(modules, beat)
      app.load(text.encode(seeds.projects[0]))
      const before = app.save()
      const same = () => Buffer.compare(before, app.save()) === 0
      const summary = new Uint8Array(app.call('app_live_summary', bytes.slice(), new Uint8Array(0), new Uint8Array(0)) >>> 0)
      app.call('app_live_summary', bytes.slice(), new Uint8Array(0), summary)
      const news = { rows: [{ at: 0, row: { name: 'Set', folder: 'D:/Sets', read: true, ...JSON.parse(new TextDecoder().decode(summary)) } }], waiting: 0, looking: false, stopped: false }
      check(app.call('app_live_sets', app.handle, text.encode(JSON.stringify(news))), 'app_live_sets: refuses what app_live_summary said')
      // Like the page. app_live_open does the same at once.
      const inSteps = () => {
        app.call('app_live_begin', app.handle, text.encode('Set'), bytes.length)
        app.call('app_live_add', app.handle, bytes.slice())
        let share = 0
        while (share >= 0 && share < 1) share = app.call('app_live_read', app.handle)
        return share === 1
      }
      // Half of them go into the open song, onto its lanes or below them.
      const at = [[], [600, 200], [], [-1, -1]][bytes.length % 4]
      if (at.length) {
        if (!app.call('app_live_clip', app.handle, text.encode('Clip'), bytes.slice(), ...at)) {
          check(same(), 'app_live_clip: a refused clip changed the project')
          return false
        }
      } else if (!inSteps()) {
        check(same(), 'app_live_read: a refused set changed the project')
        app.call('app_live_sound', text.encode('Sound'), bytes.slice(), new Uint8Array(4096))
        if (!app.call('app_live_preset', app.handle, text.encode('Sound'), bytes.slice(), -1, -1)) {
          check(same(), 'app_live_preset: a refused preset changed the project')
          return false
        }
      }
      const json = new Uint8Array(app.call('app_live_needs', app.handle, new Uint8Array(0)) >>> 0)
      app.call('app_live_needs', app.handle, json)
      const { files, sources } = JSON.parse(new TextDecoder().decode(json))
      check(app.call('app_live_found', app.handle, new Uint8Array(files.length).fill(1)), 'app_live_found: refuses one flag per file')
      check(app.call('app_live_unsure', app.handle, text.encode(JSON.stringify(files.map(() => 'B Project/Samples')))), 'app_live_unsure: refuses one place per file')
      app.step()
      // The page leaves out a file that it cannot convert; here that is one that lasts too long.
      const ids = sources.map(({ file, map }, i) => {
        const seconds = map.at(-1) ?? files[file].seconds
        return i < 20 && seconds * 8000 >= 1 && seconds <= 10 ? app.sample(`File ${file}`, seconds) : 0
      })
      const built = app.call('app_live_build', app.handle, Uint32Array.from(ids))
      // The open song may have no room for more.
      check(built || at.length, 'app_live_build: refuses the samples it asked for')
      if (!built) return false
      useProject(modules, app, beat)
      return true
    },
  }
}

/** Imports a REAPER project the way the page does, with a tone for each file it names. */
function reaperSong(modules, seeds) {
  const text = new TextEncoder()
  return {
    extension: 'rpp',
    units: (bytes) => Buffer.from(bytes).toString('latin1').match(/[^\n]*\n|[^\n]+/g) ?? [],
    make: (r) => damageLines(r, REAPER),
    run(bytes, beat) {
      const app = new App(modules, beat)
      app.load(text.encode(seeds.projects[0]))
      const before = app.save()
      const same = (name) => check(Buffer.compare(before, app.save()) === 0, `${name}: a refused project changed the song`)
      if (!app.call('app_reaper_open', app.handle, text.encode('Project'), bytes.slice())) {
        same('app_reaper_open')
        return false
      }
      const read = (name) => {
        const out = new Uint8Array(app.call(name, app.handle, new Uint8Array(0)) >>> 0)
        app.call(name, app.handle, out)
        return out
      }
      const files = JSON.parse(new TextDecoder().decode(read('app_reaper_needs')))
      check(read('app_reaper_backwards').length === files.length, 'app_reaper_backwards: not one flag per file')
      check(app.call('app_reaper_found', app.handle, new Uint8Array(files.length).fill(1)), 'app_reaper_found: refuses one flag per file')
      const ids = Uint32Array.from(files, (_, i) => (i < 20 ? app.sample(`File ${i}`, 2) : 0))
      // Presses Import. The panel in the middle grows with the number of its lines, so the button is in one of these places.
      // A click beside it closes the preview.
      let asked = 0
      for (let lines = 18; lines >= 0 && asked !== 153; lines--) {
        if (asked) app.call('app_reaper_open', app.handle, text.encode('Project'), bytes.slice())
        app.step()
        for (const kind of [3, 4, 5]) app.step(kind, 0, 999 * 16, (510 + 10 * lines) * 16)
        for (let next; (next = app.call('app_effect', app.handle)); ) asked = next
      }
      if (asked !== 153) throw Error('The button Import is somewhere else')
      check(app.call('app_reaper_build', app.handle, ids), 'app_reaper_build: refuses the samples it asked for')
      useProject(modules, app, beat)
      return true
    },
  }
}

function plan(modules, seeds) {
  const words = (bytes) => new Float64Array(bytes.slice(0, bytes.length - (bytes.length % 8)).buffer)
  /** Plays the first seed, sends `bad` in between, and returns its code and the audio. */
  const play = (bad, beat) => {
    const engine = new Instance(modules.engine, beat)
    const h = engine.call('bl_open', RATE)
    for (let id = 1; id <= 4; id++) {
      engine.call('bl_sample_begin', h, id, 2, RATE)
      for (const channel of [0, 1]) engine.call('bl_sample_write', h, id, channel, 0, Float32Array.from({ length: RATE }, (_, i) => Math.sin(i / 20)))
    }
    engine.call('bl_plan', h, seeds.plans[0].slice())
    engine.call('bl_play', h, 0)
    const heard = []
    const render = (n) => {
      const sides = [new Float32Array(n), new Float32Array(n)]
      engine.call('bl_render', h, ...sides)
      for (const side of sides) finite('bl_render', side)
      heard.push(...sides)
    }
    for (let i = 0; i < 3; i++) render(128)
    const code = bad ? engine.call('bl_plan', h, bad.slice()) : -1
    for (const n of [1, 128, 128, 4096]) render(n)
    if (code === 0) {
      // Every word that can be a time is a place to look at.
      for (const at of new Set([...bad].filter((x) => x > 0 && x <= 1e6).slice(0, 40))) {
        engine.call('bl_seek', h, Math.max(0, at - 0.002))
        for (const n of [300, 512]) render(n)
        finite('bl_meters', [engine.call('bl_position', h)])
      }
    }
    return { code, heard }
  }
  return {
    extension: 'f64',
    units: (bytes) => Array.from({ length: Math.floor(bytes.length / 8) }, (_, i) => Buffer.from(bytes.subarray(i * 8, i * 8 + 8)).toString('latin1')),
    make(r) {
      const list = [...r.pick(seeds.plans)]
      for (let left = r.below(4); left >= 0; left--) {
        const at = r.below(r.chance(0.3) ? Math.min(12, list.length) : list.length)
        const damage = [
          () => (list[at] = r.pick(HOSTILE_FLOATS)),
          () => (list[at] = r.pick(HOSTILE_FLOATS)),
          () => (list[at] *= r.pick([0.999, 1.001, 0.5, 2, 1000])),
          () => (list[at] = r.pick(list)),
          () => list.splice(at, r.pick([1, 6, 9])),
          () => list.splice(at, 0, ...list.slice(at, at + r.pick([1, 6, 9]))),
        ]
        r.pick(damage)()
      }
      return new Uint8Array(Float64Array.from(list).buffer)
    },
    run(bytes, beat) {
      const { code, heard } = play(words(bytes), beat)
      if (code === 0) return true
      const alone = play(null, beat).heard
      check(heard.every((side, i) => side.every((x, k) => x === alone[i][k])), 'bl_plan: a refused plan changed the sound')
      return false
    },
  }
}

// The exports that `app` and `engine` call in a random order, with the kind of each argument. A case is text: one call
// per line, `h` for the open handle, and slices as `[1,2]`, `4096*0.5`, `4096*noise`, "text" or `project`.
// The kinds in `OPENERS` are handles too: `new` for the one opened last and `old` for the one before it.
const CALLS = {
  engine: {
    bl_open: ['rate'],
    bl_close: ['h'],
    bl_plan: ['h', 'plan'],
    bl_sample_begin: ['h', 'id', 'channels', 'frames'],
    bl_sample_write: ['h', 'id', 'channel', 'at', 'f32'],
    bl_sample_drop: ['h', 'id'],
    bl_sample_release: ['h', 'id'],
    bl_sample_begin_paged: ['h', 'id', 'channels', 'frames', 'frames'],
    bl_sample_write_piece: ['h', 'id', 'channel', 'frames', 'at', 'f32'],
    bl_sample_piece_ready: ['h', 'id', 'frames'],
    bl_sample_drop_piece: ['h', 'id', 'frames'],
    bl_sample_missed: ['h'],
    bl_room_step: ['h'],
    bl_warm_step: ['h'],
    bl_play: ['h', 'time'],
    bl_stop: ['h'],
    bl_seek: ['h', 'time'],
    bl_count_in: ['h', 'time', 'beats'],
    bl_launch: ['h', 'id', 'channel', 'id', 'id', 'channel', 'time', 'out64'],
    bl_launches: ['h', 'out64'],
    bl_switches: ['h', 'out64'],
    bl_live: ['h', 'id', 'id', 'time', 'channel'],
    bl_wheels: ['h', 'id', 'time', 'time', 'time'],
    bl_express: ['h', 'id', 'channel', 'time', 'time', 'time'],
    bl_pedal: ['h', 'id', 'time'],
    bl_hand: ['h', 'channel'],
    bl_hand_waits: ['h'],
    bl_note_effects: ['h', 'words', 'out64'],
    bl_note_key: ['h', 'id', 'time', 'channel'],
    bl_note_keys: ['h', 'id', 'out64'],
    bl_held_notes: ['h', 'channel', 'out64'],
    bl_let_held_go: ['h', 'channel', 'id'],
    bl_repeat: ['h', 'time'],
    bl_repeat_key: ['h', 'id', 'time', 'channel'],
    bl_repeat_press: ['h', 'id', 'time'],
    bl_repeat_hits: ['h', 'frames', 'out64'],
    bl_live_at: ['h', 'frames', 'id', 'id', 'time', 'channel'],
    bl_latency: ['h'],
    bl_shed: ['h', 'level'],
    bl_hear: ['h', 'channel', 'id'],
    bl_input: ['h', 'channel', 'f32', 'same'],
    bl_played: ['h', 'id', 'f32', 'same'],
    bl_skip_late: ['h', 'channel'],
    bl_click: ['h', 'time', 'channel', 'channels', 'channel'],
    bl_second: ['h', 'channel', 'ids'],
    bl_second_read: ['h', 'out', 'same'],
    bl_outlet: ['h', 'channel', 'id', 'channel', 'frames'],
    bl_outlet_read: ['h', 'channel', 'out', 'same'],
    bl_outside: ['h', 'id', 'frames', 'channel'],
    bl_outside_give: ['h', 'id', 'f32', 'same'],
    bl_outside_take: ['h', 'id', 'out', 'same'],
    bl_mixes_live: ['h'],
    bl_render: ['h', 'out', 'same'],
    bl_position: ['h'],
    bl_playing: ['h'],
    bl_meters: ['h', 'out'],
    bl_watch: ['h', 'id'],
    bl_watched: ['h', 'out'],
    bl_view: ['h', 'ids'],
    bl_viewed: ['h', 'channel', 'out'],
    bl_cuts: ['h', 'out64'],
    bl_let_loops: ['h'],
    bl_loops: ['h', 'out64'],
    bl_loop_read: ['h', 'id', 'frames', 'out', 'same'],
    bl_loop_press: ['h', 'id', 'channel'],
    bl_loop_out: ['h', 'ids', 'out'],
    bl_loop_wants: ['h', 'ids'],
    bl_loop_in: ['h', 'id', 'id', 'f32'],
    bl_loop_layers: ['h', 'id', 'out64'],
    bl_loop_page: ['h', 'id', 'channel', 'id', 'out'],
    bl_demo_sample: ['channel', 'bpm', 'rate', 'out', 'same'],
    bl_tempo: ['f32', 'same', 'rate'],
    bl_sound: ['text', 'bpm', 'semitones', 'rate', 'out', 'same'],
    bl_stretch: ['rate', 'speed', 'semitones', 'f32', 'same', 'out', 'same'],
    bl_warp: ['map', 'semitones', 'rate', 'f32', 'same', 'out', 'same'],
    bl_wave_open: ['audio', 'size'],
    bl_wave_info: ['wave', 'out64'],
    bl_wave_decode: ['wave', 'bytes', 'channel', 'out'],
    bl_wave_close: ['wave'],
    bl_resample_open: ['rate', 'rate', 'revision', 'channels', 'channel'],
    bl_resample_loop_open: ['rate', 'rate', 'revision', 'revision'],
    bl_resample_out_frames: ['resampler'],
    bl_resample_next_frame: ['resampler'],
    bl_resample_feed: ['resampler', 'f32', 'same'],
    bl_resample_read: ['resampler', 'out', 'same'],
    bl_resample_close: ['resampler'],
    bl_flac_dec_open: [],
    bl_flac_dec_push: ['decoder', 'file'],
    bl_flac_dec_finish: ['decoder'],
    bl_flac_dec_step: ['decoder'],
    bl_flac_dec_info: ['decoder', 'ids'],
    bl_flac_dec_take: ['decoder', 'outi32'],
    bl_flac_dec_close: ['decoder'],
    bl_flac_open: ['rate', 'channels', 'bits'],
    bl_flac_write: ['encoder', 'i32'],
    bl_flac_finish: ['encoder'],
    bl_flac_take: ['encoder', 'out8'],
    bl_flac_take_sizes: ['encoder', 'outu32'],
    bl_flac_header: ['encoder', 'out8'],
    bl_flac_close: ['encoder'],
    bl_flac_fdec_open: ['header'],
    bl_flac_fdec_from: ['reader', 'frames'],
    bl_flac_fdec_frame_f32: ['reader', 'bytes', 'channel', 'out'],
    bl_flac_fdec_close: ['reader'],
    bl_dither_open: ['rate', 'bits', 'channel', 'revision'],
    bl_dither_process: ['dither', 'f32', 'same', 'fit', 'fit'],
    bl_dither_close: ['dither'],
    bl_ringing: ['h'],
    bl_measure: ['h', 'channel'],
    bl_measure_audio: ['h', 'f32', 'same'],
    bl_measured: ['h', 'out'],
  },
  app: {
    open_surface: ['px', 'px', 'channel'],
    close_surface: ['h'],
    app_measured: ['h', 'channel', 'levels'],
    app_preview_sample: ['h'],
    app_preview_state: ['h', 'id', 'time', 'channel'],
    app_drivers: ['h', 'channel', 'lines', 'lines'],
    app_driver_runs: ['h', 'ids', 'lines'],
    app_seconds: ['h', 'channel', 'channel', 'lines'],
    app_second: ['h', 'outu32'],
    app_marks: ['h', 'outu32'],
    app_use_marks: ['h', 'ids'],
    app_outputs: ['h', 'channel', 'channel', 'lines'],
    app_storage: ['h', 'size64', 'size64', 'channel'],
    app_folder_copies: ['h', 'channel', 'text'],
    app_revision: ['h'],
    app_plan: ['h', 'time', 'out64'],
    app_effect: ['h'],
    app_effect_arg: ['h'],
    app_transport: ['h', 'time', 'channel'],
    app_meters: ['h', 'f32'],
    app_ringing: ['h', 'channel'],
    app_loudest: ['h', 'out8'],
    app_loud_guard: ['h', 'channel'],
    app_effect_meters: ['h', 'id', 'f32'],
    app_view_sources: ['h', 'ids'],
    app_viewed: ['h', 'channel', 'f32'],
    app_effect_cuts: ['h', 'words'],
    app_loops: ['h', 'words'],
    app_loop_kept: ['h', 'id', 'ids'],
    app_loop_at_risk: ['h'],
    app_loop_stays: ['h', 'channel'],
    app_import_begin: ['h', 'text', 'rate', 'channels', 'frames'],
    app_import_feed: ['h', 'id', 'f32', 'same'],
    app_import_loop: ['h', 'id', 'bpm', 'id', 'id', 'bpm'],
    app_import_tempo: ['h', 'id', 'bpm'],
    app_import_recorded: ['h', 'id', 'time', 'channel'],
    app_stretch_next: ['h', 'out64'],
    app_stretch_map: ['h', 'id', 'out64'],
    app_stretch_started: ['h', 'id', 'frames'],
    app_stretch_done: ['h', 'id', 'frames'],
    app_stretch_drop: ['h', 'id'],
    app_stretches: ['h', 'ids'],
    app_import_end: ['h', 'id', 'px', 'px'],
    app_import_cancel: ['h', 'id'],
    app_steps_add: ['h', 'frames', 'id', 'beats', 'time', 'map'],
    app_clip_source: ['h', 'id', 'out64'],
    app_align_targets: ['h', 'out64'],
    app_align_progress: ['h', 'time'],
    app_align_apply: ['h', 'ids', 'ids', 'map', 'map', 'ids'],
    app_alike_clips: ['h', 'out64'],
    app_alike_found: ['h', 'map'],
    app_ride_clips: ['h', 'out64'],
    app_ride_progress: ['h', 'time'],
    app_ride_levels: ['h', 'id', 'f32'],
    app_ride_song: ['h', 'f32', 'f32'],
    app_speakers_clips: ['h', 'out64'],
    app_speakers_progress: ['h', 'time'],
    app_speakers_levels: ['h', 'id', 'f32', 'f32'],
    app_spectrum: ['h', 'out64'],
    app_support_clips: ['h', 'out64'],
    app_support_hits: ['h', 'id', 'map'],
    app_support_fit: ['h', 'id', 'map'],
    app_support_failed: ['h'],
    app_similar_ask: ['h', 'out8'],
    app_similar_found: ['h', 'id', 'map', 'map'],
    app_speech_notes: ['h', 'id', 'map'],
    app_beatbox_hits: ['h', 'id', 'map'],
    app_beatbox_group: ['h', 'id'],
    app_table_sound: ['h', 'text', 'rate', 'frames', 'f32'],
    app_table_over: ['h', 'px', 'px'],
    app_table_made: ['h', 'id', 'out'],
    app_table_wave: ['h', 'out'],
    app_table_rate: ['h', 'id'],
    app_table_picture: ['h', 'id', 'f32'],
    app_table_name: ['h', 'id', 'out8'],
    app_capture_open: ['h', 'text', 'text'],
    app_capture_over: ['h', 'px', 'px'],
    app_capture_made: ['h', 'id', 'out'],
    app_clip_replace: ['h', 'id', 'id', 'time', 'time'],
    app_listen: ['h', 'id', 'time', 'plan'],
    app_clip_trim: ['h', 'id', 'time', 'time'],
    app_job: ['h', 'time'],
    app_tune_notes: ['h', 'id', 'plan'],
    app_paint_found: ['h', 'id', 'map'],
    app_voice_found: ['h', 'id', 'map'],
    app_cover_found: ['h', 'id', 'map'],
    app_paint_view: ['h', 'out64'],
    app_pencil_want: ['h', 'out64'],
    app_pencil_wave: ['h', 'id', 'at', 'f32', 'same'],
    app_mix_check: ['h', 'time', 'text'],
    app_start_levels: ['h', 'time', 'text'],
    app_drum_ring_request: ['h', 'out8'],
    app_drum_ring_input: ['h', 'channel', 'out64'],
    app_drum_ring_heard: ['h', 'channel', 'rate', 'f32', 'same'],
    app_drum_ring_done: ['h', 'text'],
    app_blend_input: ['h', 'out64'],
    app_blend_heard: ['h', 'rate', 'f32', 'same'],
    app_blend_done: ['h', 'text'],
    app_clashes: ['h', 'json'],
    app_job_request: ['h', 'out8'],
    app_idea: ['h', 'time'],
    app_idea_request: ['h', 'out8'],
    app_idea_place: ['h', 'ids'],
    app_beats: ['h', 'id', 'time', 'map'],
    app_beats_hints: ['h', 'out64'],
    app_beats_clicks: ['h', 'out64'],
    app_beats_heard: ['h', 'time'],
    app_hear_mode: ['h'],
    app_hear_progress: ['h', 'time'],
    app_hear_place: ['h', 'map'],
    app_hits: ['h', 'id', 'map'],
    app_pauses_job: ['h', 'id', 'out64'],
    app_pauses: ['h', 'id', 'map'],
    app_parts_job: ['h', 'id', 'out64'],
    app_parts_found: ['h', 'id', 'time', 'map'],
    app_harmony_request: ['h', 'out8'],
    app_harmony: ['h', 'id', 'time', 'ids'],
    app_words_request: ['h', 'out8'],
    app_words_found: ['h', 'id', 'map'],
    app_words: ['h', 'time', 'ids'],
    app_swell_request: ['h', 'out8'],
    app_swell: ['h', 'time', 'ids'],
    app_two_songs_request: ['h', 'out8'],
    app_two_songs_file: ['h', 'channel', 'id', 'text'],
    app_two_songs: ['h', 'time', 'ids', 'json'],
    app_swap_pair: ['h', 'outu32'],
    app_swap_file: ['h', 'id'],
    app_swap_shift: ['h', 'id', 'id', 'time', 'channel'],
    app_builtin_request: ['h', 'id', 'out8'],
    app_builtin_state: ['h', 'time', 'channel'],
    app_builtin_place: ['h', 'id', 'id'],
    app_kits_coming: ['h', 'outu32'],
    app_kits_finish: ['h', 'ids'],
    app_sounds_coming: ['h', 'out8'],
    app_sounds_finish: ['h', 'json'],
    app_escape: ['h'],
    app_slice_preview: ['h', 'out64'],
    app_samples: ['h', 'json'],
    app_samples_marks: ['h', 'out8'],
    app_samples_marks_load: ['h', 'json'],
    app_sound_phrase: ['h', 'out64'],
    app_ear_best: ['h', 'time'],
    app_ear_rounds: ['h', 'out8'],
    app_ear_rounds_load: ['h', 'json'],
    app_sound_marks: ['h', 'out8'],
    app_sound_marks_load: ['h', 'json'],
    app_kit_drop: ['h', 'time', 'time', 'channel'],
    app_kit_files: ['h', 'id', 'id', 'json'],
    app_kit_next: ['h'],
    app_kit_heard: ['h', 'id', 'time', 'id', 'f32', 'f32'],
    app_kit_wants: ['h', 'out64'],
    app_kit_place: ['h', 'id', 'ids'],
    app_samples_heard: ['h', 'id', 'time', 'time'],
    app_samples_beat: ['h', 'time'],
    app_samples_unkeyed: ['h', 'id', 'time'],
    app_samples_key: ['h', 'id', 'channel', 'channel', 'time', 'time'],
    app_samples_shift: ['h', 'id'],
    app_pitch_source: ['h', 'id', 'out64'],
    app_clip_pitch: ['h', 'id', 'map'],
    app_loop_source: ['h', 'id', 'out64'],
    app_note_source: ['h', 'id', 'out64'],
    app_note_tones: ['h', 'id', 'map'],
    app_loop_found: ['h', 'id', 'map'],
    app_sample_wanted: ['h', 'out64'],
    app_sample_lent: ['h', 'id', 'frames', 'f32', 'same'],
    app_sample_strip: ['h', 'id', 'bytes'],
    app_save: ['h', 'out8'],
    app_save_apart: ['h', 'out8'],
    app_save_layers: ['h', 'out8'],
    app_setting: ['h', 'text', 'out8'],
    app_steps_save: ['h', 'out8'],
    app_fault: ['h', 'out8'],
    app_steps_load: ['h', 'json', 'ids'],
    app_load: ['h', 'json'],
    app_demo: ['h', 'ids'],
    app_reaper_open: ['h', 'text', 'text'],
    app_ardour_open: ['h', 'text', 'ardour', 'text', 'ids', 'midi'],
    app_ardour_rights: ['h', 'out8'],
    app_reaper_needs: ['h', 'out8'],
    app_reaper_backwards: ['h', 'out8'],
    app_reaper_found: ['h', 'out8'],
    app_reaper_build: ['h', 'ids'],
    app_audacity_open: ['h', 'channel', 'text', 'audacity'],
    app_audacity_needs: ['h', 'out8'],
    app_audacity_found: ['h', 'frames', 'frames'],
    app_audacity_build: ['h', 'ids', 'ids'],
    app_song_mix: ['h', 'json'],
    app_aaf_begin: ['h', 'frames', 'text'],
    app_aaf_wants: ['h', 'out64'],
    app_aaf_feed: ['h', 'aaf'],
    app_aaf_needs: ['h', 'out8'],
    app_aaf_found: ['h', 'frames', 'frames'],
    app_aaf_build: ['h', 'ids', 'ids'],
    app_lmms_open: ['h', 'text', 'lmms'],
    app_lmms_needs: ['h', 'out8'],
    app_lmms_found: ['h', 'out8'],
    app_lmms_build: ['h', 'ids'],
    app_hydrogen_open: ['h', 'text', 'hydrogen', 'channel'],
    app_hydrogen_needs: ['h', 'out8'],
    app_hydrogen_found: ['h', 'out8'],
    app_hydrogen_build: ['h', 'ids'],
    app_tracker_open: ['h', 'text', 'module'],
    app_tracker_needs: ['h', 'out8'],
    app_tracker_sound: ['h', 'channel', 'outf'],
    app_tracker_build: ['h', 'ids'],
    app_aaf_save_plan: ['h', 'rate', 'out8'],
    app_aaf_save_input: ['h', 'channel', 'out64'],
    app_aaf_save_made: ['h', 'out64'],
    app_aaf_save_file: ['h', 'channel', 'out8'],
    app_aaf_save_state: ['h', 'channel', 'time', 'text'],
    app_reaper_save_plan: ['h', 'out8'],
    app_reaper_save_input: ['h', 'channel', 'out64'],
    app_reaper_save_rendered: ['h', 'channel', 'time'],
    app_reaper_save_text: ['h', 'out8'],
    app_reaper_save_state: ['h', 'channel', 'time', 'text'],
    app_dawproject_open: ['h', 'text', 'xml'],
    app_dawproject_needs: ['h', 'out8'],
    app_dawproject_found: ['h', 'out8'],
    app_renoise_rates: ['h', 'map'],
    app_renoise_turns: ['h', 'out64'],
    app_dawproject_build: ['h', 'ids'],
    app_dawproject_export: ['h', 'out8'],
    app_dawproject_export_plan: ['h', 'out8'],
    app_sampled_open: ['h', 'id', 'text', 'text', 'frames'],
    app_tuning_file: ['h', 'text', 'scala', 'scala'],
    app_sampled_needs: ['h', 'out8'],
    app_sampled_twin: ['h', 'id', 'id'],
    app_sampled_place: ['h'],
    app_sampled_add: ['h', 'ids', 'out64'],
    app_recordings_wanted: ['h'],
    app_recordings_open: ['h', 'text'],
    app_recordings_unsure: ['h', 'ids'],
    app_recordings_heard: ['h', 'id', 'time', 'words'],
    app_recordings_place: ['h'],
    app_zones_job: ['h', 'out8'],
    app_zones_done: ['h', 'id', 'words'],
    app_zones_sfz: ['h', 'id', 'id', 'out8'],
    app_live_clip: ['h', 'text', 'xml', 'time', 'time'],
    app_live_preset: ['h', 'text', 'xml', 'time', 'time'],
    app_live_sound: ['text', 'xml', 'out8'],
    app_live_open: ['h', 'text', 'xml'],
    app_live_begin: ['h', 'text', 'id'],
    app_live_add: ['h', 'xml'],
    app_live_read: ['h'],
    app_live_drop: ['h'],
    app_live_needs: ['h', 'out8'],
    app_live_report: ['h', 'out8'],
    app_import_text: ['h', 'out8'],
    app_day: ['h', 'id', 'id', 'id'],
    app_lost_needs: ['h', 'out8'],
    app_lost_build: ['h', 'ids'],
    app_groove: ['h', 'id', 'out8'],
    app_groove_open: ['h', 'json'],
    app_key_names: ['h', 'out8'],
    app_key_list: ['text', 'out8'],
    app_key_names_set: ['h', 'text'],
    app_playing_styles: ['h', 'out8'],
    app_playing_styles_set: ['h', 'json', 'id'],
    app_styles_played: ['h', 'flag'],
    app_live_found: ['h', 'out8'],
    app_live_unsure: ['h', 'json'],
    app_live_looking: ['h', 'id'],
    app_live_converted: ['h', 'id', 'text'],
    app_live_settings: ['h', 'id', 'text'],
    app_live_build: ['h', 'ids'],
    app_file_ready: ['h'],
    app_file_saved: ['h', 'revision'],
    app_midi_import: ['h', 'text', 'midi', 'px', 'px', 'flag'],
    app_fm_bank_open: ['h', 'text', 'voices', 'px', 'px'],
    app_six_open: ['h', 'text', 'voices'],
    app_guitarpro_import: ['h', 'text', 'guitar', 'px', 'px', 'flag'],
    app_midi_file: ['h', 'out8'],
    app_abc_open: ['h', 'text', 'abc', 'px', 'px', 'flag'],
    app_abc_waits: ['h'],
    app_score_open: ['h', 'text', 'score', 'px', 'px', 'flag'],
    app_vital_read: ['text', 'vital', 'out8'],
    app_vital_open: ['h', 'said', 'f32', 'px', 'px'],
    app_sheet_file: ['h', 'out8'],
    app_sheet_paper: ['h', 'channel'],
    app_lyrics_open: ['h', 'lyricsname', 'lyrics'],
    app_lyrics_file: ['h', 'out8'],
    app_song_sheet: ['h', 'channel', 'id', 'channel', 'out8'],
    app_song_sheet_move: ['h', 'channel', 'channel', 'id'],
    app_song_sheet_follow: ['h'],
    app_tracks_json: ['h', 'out8'],
    app_tracks_open: ['h', 'text', 'json', 'ids'],
    app_tracks_audio: ['h', 'ids'],
    app_tracks_add: ['h', 'json', 'ids'],
    app_host_state: ['h', 'channel', 'channel', 'rate'],
    app_notice: ['h', 'text'],
    app_firefox: ['h'],
    app_news: ['h', 'text'],
    app_run: ['h', 'text'],
    app_tidy_job: ['h', 'out8'],
    app_tidy_done: ['h', 'ids'],
    app_versions_job: ['h', 'out8'],
    app_versions_show: ['h', 'channel'],
    app_versions_done: ['h'],
    app_song_files: ['h', 'json'],
    app_song_files_job: ['h', 'out8'],
    app_song_files_done: ['h', 'ids', 'words'],
    app_mix_job: ['h', 'out8'],
    app_mix_show: ['h', 'channel'],
    app_mix_done: ['h', 'f32'],
    app_wall: ['h', 'time'],
    app_versions: ['h', 'json'],
    app_version_name: ['h', 'out8'],
    app_version_compare: ['h', 'id', 'json'],
    app_compare_file: ['h', 'text', 'json'],
    app_songs: ['h', 'json'],
    app_reference_takes: ['h'],
    app_references: ['h', 'json'],
    app_space: ['h', 'json'],
    app_space_unused: ['h'],
    app_backup: ['h', 'text'],
    app_move_songs: ['h', 'channel'],
    app_song_name: ['h', 'out8'],
    app_song_folder: ['h', 'out8'],
    app_song_heard: ['h', 'time', 'channel'],
    app_caught: ['h', 'text'],
    app_appearance: ['h', 'channel', 'channel', 'percent', 'channel', 'channel'],
    app_own_theme: ['h', 'json'],
    app_track_colours: ['h', 'channel'],
    app_theme_text: ['h', 'channel', 'out8'],
    app_language: ['h', 'channel'],
    app_note_names: ['h', 'channel'],
    app_track_hues: ['h', 'time'],
    app_own_colour: ['h', 'channel'],
    app_template: ['h', 'channel'],
    app_template_heard: ['h'],
    app_own_templates: ['h', 'json'],
    app_own_request: ['h', 'out8'],
    app_own_make: ['h', 'text', 'channel'],
    app_companion: ['h', 'channel', 'frames', 'text'],
    app_system: ['h', 'channel'],
    app_controllers: ['h', 'channel', 'text'],
    app_control_snapshot: ['h', 'out8'],
    app_control_gesture: ['h', 'command', 'channel', 'id', 'time'],
    app_controller_learn: ['h', 'out8'],
    app_sync: ['h', 'channel', 'json'],
    app_sync_config: ['h', 'out8'],
    app_follow_tempo: ['h', 'bpm'],
    app_transport_state: ['h', 'out64'],
    app_plugin_tags: ['h', 'out8'],
    app_use_plugin_tags: ['h', 'json'],
    app_plugin_names: ['h', 'json'],
    app_midi_outputs: ['h', 'channel', 'json'],
    app_programs_open: ['h', 'text'],
    app_hardware: ['h', 'out8'],
    app_hand_style: ['h', 'id', 'out8'],
    app_live_sets: ['h', 'json'],
    app_live_missed: ['h', 'flag'],
    app_live_summary: ['xml', 'json', 'out8'],
    app_sounds: ['h', 'out8'],
    app_sounds_audio: ['h', 'ids'],
    app_sounds_load: ['h', 'json'],
    app_sounds_open: ['h', 'json'],
    app_sounds_chosen: ['h', 'out8'],
    app_sounds_hear: ['h', 'out64'],
    app_sounds_heard: ['h'],
    app_sounds_same: ['h', 'id', 'id'],
    app_sound_place: ['h', 'id', 'ids'],
    app_loading: ['h', 'channel', 'channel', 'channel', 'text'],
    app_loading_recordings: ['h', 'ids', 'ids'],
    app_copied: ['h', 'out8'],
    app_copied_place: ['h', 'ids'],
    app_plugin_list: ['h', 'out8'],
    app_stage_sheet: ['h', 'out8'],
    app_plugin_input: ['h', 'id', 'out64'],
    app_plugin_key_input: ['h', 'id', 'out64'],
    app_plugin_state: ['h', 'id', 'out8'],
    app_plugin_keep: ['h', 'id', 'text'],
    app_preset_track: ['h', 'time', 'time'],
    app_add_plugin_preset: ['h', 'id', 'text', 'text'],
    app_plugin_sound: ['h', 'id', 'id', 'time'],
    app_plugin_listens: ['h', 'id', 'channel'],
    app_plugin_status: ['h', 'id', 'channel'],
    app_plugin_cells: ['h', 'out8'],
    app_plugin_cell_input: ['h', 'id', 'id', 'time', 'out64'],
    app_plugin_cell_sound: ['h', 'id', 'id', 'id', 'time', 'channel', 'time'],
    app_plugin_settings: ['h', 'id', 'json'],
    app_plugin_texts: ['h', 'id', 'id', 'json'],
    app_plugin_moved: ['h', 'id', 'id'],
    app_stand_ins: ['h', 'out8'],
    app_use_stand_ins: ['h', 'json'],
    app_track_views: ['h', 'out8'],
    app_use_track_views: ['h', 'json'],
    app_folded: ['h', 'outu32'],
    app_use_folded: ['h', 'ids'],
    app_use_gaps: ['h', 'map'],
    app_sample_gaps: ['h', 'id', 'out64'],
    app_files_to_save: ['h', 'out8'],
    app_plugin_writes: ['h'],
    app_plugin_stays: ['h', 'id', 'id'],
    app_plugin_turned: ['h', 'id', 'id', 'channel', 'time'],
    app_render_request: ['h', 'out8'],
    app_render_input: ['h', 'channel', 'out64'],
    app_render_done: ['h', 'ids'],
    app_click_track_plan: ['h', 'time', 'out8'],
    app_click_track_sound: ['h', 'time', 'out'],
    app_click_track_place: ['h', 'id'],
    app_click_track_state: ['h', 'channel', 'time', 'text'],
    app_click_tracks: ['h', 'channel', 'outu32'],
    app_convert_files_takes: ['h'],
    app_convert_files_plan: ['h', 'out8'],
    app_convert_files_news: ['h', 'text'],
    app_album_takes: ['h'],
    app_album_plan: ['h', 'out8'],
    app_album_news: ['h', 'text'],
    app_loop_pack_plan: ['h', 'out8'],
    app_loop_pack_input: ['h', 'channel', 'out64'],
    app_loop_pack_midi: ['h', 'channel', 'out8'],
    app_loop_pack_state: ['h', 'channel', 'time', 'text'],
    app_copy_request: ['h', 'out8'],
    app_copy_notes: ['h', 'map', 'time'],
    app_copy_input: ['h', 'id', 'out64'],
    app_copy_plugins: ['h', 'out8'],
    app_copy_state: ['h', 'id', 'out8'],
    app_copy_sound: ['h', 'id', 'id', 'time'],
    app_copy_progress: ['h', 'channel', 'time'],
    app_copy_done: ['h', 'ids', 'map'],
    app_live_track: ['h'],
    app_live_octave: ['h'],
    app_plugin_outputs: ['h', 'id', 'names'],
    app_video: ['h', 'out8'],
    app_sing_guides: ['h', 'out8'],
    app_sing_practise: ['h', 'time'],
    app_video_put: ['h', 'text', 'time'],
    app_video_start: ['h', 'text'],
    app_video_covers: ['h'],
    app_video_sound: ['h', 'id'],
    app_video_strip: ['h', 'out64'],
    app_video_rate: ['h', 'time'],
    app_video_cuts: ['h', 'cuts'],
    app_note_effects: ['h', 'out64'],
    app_layers: ['h', 'out64'],
    app_layer_chain: ['h', 'id', 'out64'],
    app_spoken: ['h', 'out8'],
    app_shortcuts: ['h', 'out8'],
    app_key_changes: ['h', 'out8'],
    app_set_key_changes: ['h', 'text'],
    app_press_keys: ['h', 'text'],
    app_key_file: ['h', 'out8'],
    app_open_key_file: ['h', 'text'],
    app_settings_keys: ['h', 'text', 'out8'],
    app_settings_sounds: ['h'],
    app_settings_kept: ['h', 'channel'],
    app_desktop_updates: ['h', 'text', 'channel'],
    app_live_keys: ['h', 'channel', 'time'],
    app_held_notes: ['h', 'channel', 'words'],
    app_live_note: ['h', 'id', 'time', 'channel'],
    app_live_pedal: ['h', 'time'],
    app_panel_keys: ['h', 'channel'],
    app_auto_windows: ['h', 'channel'],
    app_face_space: ['h'],
    app_grip_plan: ['h', 'out64'],
    app_chord_pad: ['h', 'id', 'channel'],
    app_gamepad_wanted: ['h'],
    app_gamepad_button: ['h', 'channel', 'id', 'channel'],
    app_gamepad_track: ['h'],
    app_gamepad_choices: ['h', 'channel'],
    app_gamepad_choose: ['h', 'channel', 'id'],
    app_gamepad_moved: ['h', 'channel', 'channel', 'time', 'time', 'time', 'time', 'time', 'time'],
    app_step_note: ['h', 'id', 'time', 'channel'],
    app_ruler_mode: ['h', 'id'],
    app_tours: ['h', 'id'],
    app_live_midi: ['h', 'text'],
    app_midi_in: ['h', 'text'],
    app_midi_came: ['h', 'words'],
    app_live_fingers: ['h'],
    app_surface_keys: ['h'],
    app_surface_at: ['h', 'time', 'time', 'time', 'out64'],
    app_finger_mode: ['h', 'channel'],
    app_input: ['h', 'channel', 'channels'],
    app_input_routes: ['h', 'ids'],
    app_finish: ['h', 'channel', 'out64', 'text'],
    app_finish_file: ['h', 'out8'],
    app_match_plan: ['h', 'time', 'out64'],
    app_match: ['h', 'channel', 'out64', 'text'],
    app_export_formats: ['h', 'channel'],
    app_export_load: ['h', 'json'],
    app_listening_info: ['h', 'out8'],
    app_mix_sheet: ['h', 'out8'],
    app_credits: ['h', 'out8'],
    app_credits_set: ['h', 'json'],
    app_credits_leave: ['h'],
    app_leave_unheard: ['h', 'out64'],
    app_given_parts: ['h', 'id', 'out64'],
    app_song_video: ['h', 'out8'],
    app_fit_name: ['h', 'out8'],
    app_fit_length: ['h', 'channel'],
    app_listening_jump: ['h', 'time'],
    app_listening_notes: ['h', 'json'],
    app_export_settings: ['h', 'out8'],
    app_export_picture: ['h', 'text', 'channel'],
    app_export_film: ['h', 'time', 'text'],
    app_export_state: ['h', 'channel', 'time', 'time', 'time', 'frames', 'text'],
    app_inputs: ['h', 'text', 'channel'],
    app_input_levels: ['h', 'f32'],
    app_input_delay: ['h', 'time', 'time', 'channel'],
    app_take_note: ['h', 'time', 'id', 'channel', 'channels', 'id'],
    app_take_repeat: ['h', 'time', 'id', 'channel', 'channels', 'id'],
    app_take_wheels: ['h', 'time', 'time', 'time', 'time', 'id'],
    app_take_finger: ['h', 'time', 'channel', 'channel', 'time', 'id'],
    app_cell_take: ['h', 'out64'],
    app_cell_began: ['h', 'channel'],
    app_cell_loop: ['h', 'ids', 'time'],
    app_cell_ids: ['h', 'ids'],
    app_cell_done: ['h'],
    app_cell_frames: ['h', 'id', 'frames'],
    app_import_again: ['h', 'id'],
    app_take: ['h', 'ids', 'time', 'time', 'channels', 'channel'],
    app_wait_heard: ['h', 'channel'],
    app_wait_piece: ['h', 'ids'],
    app_wait_pieces: ['h', 'ids'],
    app_wait_stack: ['h', 'ids', 'time'],
    app_last_played: ['h', 'channel'],
    app_song_place: ['h', 'time', 'out64'],
    app_keep_played: ['h', 'id', 'channel', 'time', 'time', 'bpm', 'out64', 'out64'],
    app_rescue_notes: ['h', 'id', 'time', 'time', 'time', 'out64'],
    app_rescue_added: ['h', 'id', 'time', 'time', 'time', 'out64'],
    app_erase_keys: ['h', 'channels'],
    app_take_lift: ['h', 'time', 'id', 'channels', 'id'],
    app_note_tracks: ['h', 'outu32'],
    app_players: ['h', 'text'],
    app_player_ties: ['h', 'out8'],
    app_player_tracks: ['h', 'outu32'],
    app_rescue: ['h', 'ids', 'time', 'time', 'time', 'channels', 'channel', 'id'],
    app_idea_track: ['h'],
    app_cursor: ['h'],
    app_page_waits: ['h'],
    app_floating_panels: ['h', 'out64'],
    app_toasts_size: ['h'],
    app_face_info: ['h'],
    app_face_keys: ['h'],
    app_face_layout: ['h'],
    app_face_key: ['h', 'channel'],
    app_face_selected: ['h'],
    app_face_effect: ['h', 'id'],
    app_face_action: ['h', 'id'],
    app_face_drip: ['h', 'px', 'px', 'time', 'flag', 'outu32'],
    app_face_drip_pixels: ['h', 'px', 'px', 'px', 'px', 'outu32'],
    app_face_drip_look: ['h', 'id'],
    app_launch: ['h', 'out64'],
    app_launched: ['h', 'channel'],
    app_launches: ['h', 'map'],
    app_switches: ['h', 'map'],
    app_capture: ['h', 'channel', 'id', 'time', 'time', 'time'],
    app_capture_key: ['h', 'id', 'time', 'time', 'channel', 'time', 'channel'],
    app_practice_key: ['h', 'id', 'time', 'time', 'channel'],
    app_touch: ['h', 'channel'],
    app_pointer: ['h', 'level', 'px', 'px'],
    app_held: ['h'],
    app_view: ['h', 'channel'],
    app_carry: ['h', 'channel'],
    app_explain: ['h', 'channel'],
    app_explain_beside: ['h', 'channel'],
    app_room: ['h', 'channel'],
    app_clicks: ['h', 'out64'],
    app_use_clicks: ['h', 'time', 'channel', 'channels', 'channel'],
    app_notes_height: ['h', 'px'],
    app_instrument_height: ['h', 'px'],
    app_restore_view: ['h', 'px', 'time', 'px'],
    app_restore_track: ['h', 'id'],
    app_wheel: ['h', 'px', 'px', 'delta', 'delta', 'mods'],
    step_surface: ['h', 'kind', 'mods', 'corner', 'corner'],
    edit_surface: ['h', 'command', 'at', 'at', 'text'],
  },
  spectro: {
    spectro_plan_open: [],
    spectro_plan_close: ['h'],
    spectro_plan_levels: ['h', 'f32', 'rate', 'time', 'step', 'channel', 'columns', 'rows', 'scale', 'outrows'],
    spectro_plan_zoom: ['h', 'f32', 'rate', 'time', 'step', 'channel', 'columns', 'rows', 'hz', 'hz', 'outrows'],
    spectro_levels: ['f32', 'rate', 'time', 'step', 'channel', 'columns', 'rows', 'scale', 'outrows'],
    spectro_zoom: ['f32', 'rate', 'time', 'step', 'channel', 'columns', 'rows', 'hz', 'hz', 'outrows'],
  },
}

const SOUND_CHAINS = {}

// What gives each kind of handle, and what frees it.
const OPENERS = {
  bl_open: 'h', open_surface: 'h', bl_wave_open: 'wave', bl_resample_open: 'resampler', bl_resample_loop_open: 'resampler', bl_flac_dec_open: 'decoder', bl_flac_open: 'encoder',
  bl_flac_fdec_open: 'reader', bl_dither_open: 'dither', spectro_plan_open: 'h',
}
const CLOSERS = Object.fromEntries(Object.keys(OPENERS).map((name) => [name === 'open_surface' ? 'close_surface' : name.replace(/open$/, 'close'), true]))
// The codes for a handle that is not open. All others give nothing, 0 or -1.
const NOT_OPEN = { bl_plan: 1, bl_launch: 1, bl_flac_dec_step: 3 }
for (const [name, { calls, opens, closes, chains }] of Object.entries(SOUNDS)) {
  CALLS[name] = calls
  Object.assign(OPENERS, opens)
  for (const close of Object.values(closes)) CLOSERS[close] = true
  SOUND_CHAINS[name] = chains
}
const HANDLES = new Set(Object.values(OPENERS))

// Opens a panel by its name in the command search (Ctrl+K).
const panel = (name) => ['step_surface h 7 1 107 0', `edit_surface h 1 0 end "${name.replaceAll(' ', '\\u0020')}"`, 'step_surface h 0 0 0 0', 'step_surface h 7 0 13 0', 'step_surface h 0 0 0 0']

// Calls that belong together, in the order in which a page makes them. `@` is the handle opened before, and
// `?` a value of the call's kind. `chain` leaves some out, repeats some, runs two at once, closes twice and goes on after closing.
const CHAINS = {
  engine: [
    ['bl_flac_open ? ? ?', 'bl_flac_write @ ?', 'bl_flac_take @ ?', 'bl_flac_write @ ?', 'bl_flac_finish @', 'bl_flac_header @ ?', 'bl_flac_take_sizes @ ?', 'bl_flac_take @ ?', 'bl_flac_close @'],
    // A valid frame after finish should be refused because the encoder has gone.
    ['bl_flac_open 48000 2 16', 'bl_flac_write @ 2*0', 'bl_flac_finish @', 'bl_flac_write @ 2*0', 'bl_flac_close @'],
    // Encodes, and reads that again in both ways.
    ['bl_flac_open 48000 2 16', 'bl_flac_write @ 30000*noise', 'bl_flac_finish @', 'bl_flac_header @ 42*0', 'bl_flac_take_sizes @ 9*0', 'bl_flac_take @ 200000*0', 'bl_flac_close @',
      'bl_flac_fdec_open header', ...Array(4).fill('bl_flac_fdec_frame_f32 @ frame ? 100000*0'), 'bl_flac_fdec_close @',
      'bl_flac_dec_open', 'bl_flac_dec_push @ stream', 'bl_flac_dec_finish @', ...Array(9).fill(['bl_flac_dec_step @', 'bl_flac_dec_take @ 100000*0']).flat(), 'bl_flac_dec_close @'],
    ['bl_flac_fdec_open header', 'bl_flac_fdec_from @ ?', 'bl_flac_fdec_frame_f32 @ frame ? 100000*0', 'bl_flac_fdec_from @ ?', 'bl_flac_fdec_close @'],
    ['bl_flac_dec_open', 'bl_flac_dec_push @ ?', 'bl_flac_dec_finish @', ...Array(3).fill(['bl_flac_dec_step @', 'bl_flac_dec_info @ ?', 'bl_flac_dec_take @ ?']).flat(), 'bl_flac_dec_close @'],
    ['bl_dither_open ? ? ? ?', 'bl_dither_process @ ? ? ? ?', 'bl_dither_process @ ? ? ? ?', 'bl_dither_close @'],
    ['bl_resample_open ? ? ? ? ?', 'bl_resample_out_frames @', ...Array(3).fill(['bl_resample_next_frame @', 'bl_resample_feed @ ? ?', 'bl_resample_read @ ? ?']).flat(), 'bl_resample_close @'],
    ['bl_wave_open ? ?', 'bl_wave_info @ ?', 'bl_wave_decode @ ? ? ?', 'bl_wave_decode @ ? ? ?', 'bl_wave_close @'],
    ['bl_measure h 1', 'bl_measure_audio h ? ?', 'bl_measured h ?', 'bl_play h 0', 'bl_render h ? ?', 'bl_measured h 128*0', 'bl_measure h ?', 'bl_measured h ?'],
    ['bl_play h ?', 'bl_render h ? ?', 'bl_stop h', 'bl_ringing h', 'bl_render h ? ?', 'bl_ringing h', 'bl_render h ? ?', 'bl_ringing h'],
    ['bl_open ?', 'bl_plan @ plan', 'bl_play @ ?', 'bl_render @ ? ?', 'bl_close @'],
  ],
  app: [
    [...panel('Loudness'), 'app_measured h 0 ?', 'step_surface h 0 0 0 0', 'app_measured h 1 ?', 'step_surface h 0 0 0 0', 'app_measured h ? ?', 'step_surface h 0 0 0 0'],
    [...panel('Preferences: Audio'), 'app_outputs h ? ? ?', 'step_surface h 0 0 0 0', 'app_outputs h 2 ? ?', 'step_surface h 0 0 0 0'],
    [...panel('Preferences: Audio'), 'app_drivers h ? ? ?', 'step_surface h 0 0 0 0', 'app_drivers h 1 "One" ?', 'app_driver_runs h [48000,128,180,196,384,2,0,1,1,1,48000,64,128] ?', 'step_surface h 0 0 0 0', 'app_driver_runs h ? ?', 'step_surface h 0 0 0 0'],
    [...panel('Preferences: Files'), 'app_storage h ? ? ?', 'step_surface h 0 0 0 0', 'app_storage h ? ? ?', 'step_surface h 0 0 0 0'],
    ['app_import_begin h ? 48000 2 4096', 'app_import_feed h 6 4096*noise 4096*noise', 'app_import_end h 6 ? ?', 'app_import_end h 6 ? ?', 'app_import_feed h 6 ? ?', 'app_import_cancel h 6', 'app_import_cancel h 6'],
    ['app_preview_sample h', 'app_preview_state h 5 ? 1', 'step_surface h 0 0 0 0', 'app_preview_state h ? ? ?', 'step_surface h 0 0 0 0', 'app_preview_sample h'],
    // A preset with five recordings, of which one is missing, and one with a loop of its own.
    ['app_sampled_open h 1 "Keys" presets 0', 'step_surface h 0 0 0 0', 'app_sampled_needs h 4096*0', 'app_sampled_add h [1,2,3,0,5] [48000,-1,-1,0,-1,-1,48000,10,900,0,-1,-1,8000,-1,-1]', 'step_surface h 0 0 0 0', 'app_plugin_outputs h player ?', 'step_surface h 0 0 0 0', 'app_save h ?', 'app_plan h 0 ?'],
    ['app_video_put h "film.mp4" 1000', 'step_surface h 0 0 0 0', 'app_video_strip h 4096*0', 'app_video_cuts h ?', 'step_surface h 0 0 0 0', 'app_video_start h ?', 'app_wheel h 600 200 0 ? 8', 'step_surface h 0 0 0 0', 'app_video_strip h ?', 'app_video_put h ? ?', 'step_surface h 0 0 0 0'],
    ['open_surface ? ? ?', 'step_surface @ 0 0 0 0', 'app_load @ project', 'app_plan @ ? ?', 'app_save @ ?', 'step_surface @ ? ? ? ?', 'close_surface @'],
  ],
  spectro: [
    // One picture after another from the same plan, as the page draws a tile.
    ['spectro_plan_open', 'spectro_plan_levels @ 48000*noise 48000 0 64 ? 16 128 ? 2048*0', 'spectro_plan_levels @ 48000*noise 48000 0 64 ? 16 128 ? 2048*0', 'spectro_plan_zoom @ 48000*noise 48000 0 ? ? 16 128 ? ? 2048*0', 'spectro_plan_levels @ ? ? ? ? ? ? ? ? 2048*0', 'spectro_plan_zoom @ ? ? ? ? ? ? ? ? ? 2048*0', 'spectro_plan_close @'],
  ],
}

/** Modules of the site that no target opens, so that new ones are noticed. */
export function unattacked(folder = join(root, 'dist')) {
  // Every engine here has families.wasm in it.
  const opened = new Set(['families', ...TARGETS.flatMap((target) => MODULES[target])])
  return readdirSync(folder).filter((file) => file.endsWith('.wasm') && !opened.has(file.slice(0, -5)))
}
/** Exports of the module that no table names, so that new ones are noticed. */
export function uncovered(modules) {
  return ['app', 'engine', 'spectro', ...Object.keys(SOUNDS)].flatMap((name) => {
    if (!modules[name]) return []
    const exports = WebAssembly.Module.exports(modules[name]).map((e) => e.name)
    return exports.filter((e) => (SOUNDS[name] ? !/^(blood|memory$|_)/.test(e) : /^(app|bl|spectro)_/.test(e)) && !CALLS[name][e])
  })
}

const LENGTHS = [0, 1, 2, 10, 128, 128, 512, 4096, 4097]
const SANE = {
  bits: [16, 24], size64: [-1, 0, 5e9, 1e12], level: [1, 2, 3, 8, 0, 9], id: [1, 2, 3, 4, 5, 6, 7], channels: [1, 2], channel: [0, 1, 2], percent: [80, 100, 150], frames: [128, 512, 4096, 4096, 48000], at: [0, 0, 128, 512],
  rate: [8000, 44100, 48000, 192000], bpm: [20, 112, 120, 399.9, 400], time: [0, 0.001, 0.5, 2, 1e5, 1e6], px: [-1, 0, 300, 600, 1400],
  speed: [0.25, 0.8, 1, 1.5, 4], semitones: [-12, 0, 0, 3.5, 12], delta: [0, 40, -40, 500, -500], mods: [0, 0, 1, 2, 4, 8, 10], kind: [0, 1, 3, 4, 5, 6, 7], beats: [1, 4, 8], command: [0, 1, 2, 3, 4, 5, 6, 7, 8],
  step: [0.5, 1, 7.3, 64, 1024, 48000], columns: [1, 2, 16], rows: [1, 8, 128], scale: [0, 1, 2], hz: [20, 110, 440, 4000, 24000],
  // For the modules in tools/fuzz/sounds.mjs.
  method: [0, 1, 2, 3, 4, 5, 6, 8, 12, 20], length: [1, 2, 128, 4096, 48000], piece: [0, 1, 7, 512, 4096, 65536], flag: [0, 1], bar: [0, 1, 3, 4, 6, 16], mask: [0, 1, 2741, 4095],
  amount: [0, 0.01, 0.3, 0.5, 0.9, 1], decibels: [-120, -14, -1, 0, 6], place: [0, 0.5, 1, 100, 4096], pitch: [0, 21, 36, 38, 60, 60, 64, 127], kbps: [128, 192, 256, 320],
  setting: [0, 0, 0.1, 0.5, 1, 1, 2, 3, 5, 10, 24, 100, 1000, 8000, 20000, -1, -6, -12, -24, -60],
  corner: [27, 32, 100, 101, 108, 122, 127, 63232, 63234, 1600, 4800, 6016, 9600, 14400],
}
const TEXT = ['a', '', ' ', '120', '-1', '1e999', 'nan', '0.0001', '99999999999999999999', '3/4', '\0', '\ud83d\ude00', '\u202e', 'é'.repeat(300)]
const WHOLE = ['bits', 'beats', 'id', 'channels', 'channel', 'frames', 'at', 'mods', 'kind', 'command', 'corner', 'columns', 'rows', 'scale', 'method', 'length', 'piece', 'flag', 'bar', 'mask', 'pitch', 'kbps']

function argument(r, kind) {
  // Now and then a handle that is not one, or one of something else.
  if (HANDLES.has(kind)) return r.chance(0.95) ? (kind === 'h' ? 'h' : r.pick(['new', 'new', 'new', 'old'])) : String(r.pick([0, 1, 2, 4294967296, 2 ** 53, 'h', 'old']))
  if (kind === 'sound' || kind.startsWith('inout')) return `${r.pick([...LENGTHS, 48000])}*${r.chance(0.7) ? r.pick(ANY_SOUND) : r.pick(HOSTILE_FLOATS)}`
  if (kind === 'numbers') return r.pick(['[]', '[0]', '[1,2,3]', '[0,0,1,1]', '[0,0,0.5,1,1,1.5]', '[1,1,0,0]', '[-1,1e308,NaN,2]', `${r.pick([9, 20, 1000])}*${r.pick(HOSTILE_FLOATS)}`])
  // A whole song at once may take long.
  if (kind === 'piece') return String(r.pick(SANE.piece))
  if (kind === 'file' || kind === 'audio') return r.pick([...Array(6).fill(kind === 'audio' ? 'wave' : r.pick(['flac', 'stream'])), 'flac', 'wave', '"a"', '[]'])
  if (kind === 'header') return r.pick(['header', 'header', 'header', 'flac', '42*0', '[]'])
  if (kind === 'bytes') return r.pick(['frame', 'frame', 'taken', 'wave', `${r.pick(LENGTHS)}*noise`, '[]'])
  if (kind === 'size' && r.chance(0.8)) return 'size'
  if (kind === 'size') kind = 'revision'
  if (kind === 'i32') return `${r.pick([...LENGTHS, 100000, r.chance(0.2) ? 2 ** 20 + 8 : 8192])}*${r.chance(0.8) ? 'noise' : r.pick(HOSTILE_INTS)}`
  // The 43 numbers of `bl_measured`.
  if (kind === 'levels') return r.pick(['43*-23', '43*-23', '43*-120', `43*${r.pick(HOSTILE_FLOATS)}`, '42*0', '[]'])
  if (kind === 'lines') return r.pick(['"Speakers\\nHeadphones"', '"Speakers\\nHeadphones"', '"\\n\\n\\n"', '""', '[255,10,128]', argument(r, 'text')])
  if (kind === 'text') return r.chance(0.1) ? '[255,192,128]' : JSON.stringify(r.pick(TEXT)).replaceAll(' ', '\\u0020')
  // A scale, and the keyboard map that leaves out the second of three keys. Each may come in the place of the other.
  if (kind === 'scala') return r.pick(['"x\\n2\\n3/2\\n1200.0"', '"3\\n0\\n127\\n60\\n69\\n440.0\\n2\\n0\\nx\\n1"', '[]', '"x\\n1\\n1e308"', '[255]'])
  if (kind === 'json') return r.pick(['project', 'project', '"{}"', '"\\u0000"', '[255]'])
  if (kind === 'lmms') return r.pick(['lmms', 'lmms', '"<a/>"', '[255]'])
  if (kind === 'hydrogen') return r.pick(['hydrogen', 'hydrogen', '"<drumkit_info/>"', '[255]'])
  if (kind === 'xml') return r.pick(['live', 'live', '"<a/>"', '[255]'])
  if (kind === 'lyricsname') return r.pick(['"a.lrc"', '"a.srt"', '"a.vtt"', '"a.vtt"', '"a.srt"', '"a.cho"', '"a.cho"', '"a.txt"', '[255]'])
  if (kind === 'lyrics') return JSON.stringify(randomLyrics(r)).replaceAll(' ', '\\u0020')
  if (kind === 'abc') return r.pick(['abc', 'abc', 'abc', '[]', '[255]'])
  if (kind === 'score') return r.pick(['sheet', 'sheet', '"<score-partwise/>"', '[255]'])
  if (kind === 'vital') return r.pick(['vital', 'vital', '"{}"', '[255]'])
  // What `app_vital_read` may say of a sound, with too few settings and with enough.
  if (kind === 'said') return r.chance(0.2) ? '"[]"' : JSON.stringify(JSON.stringify([{ name: 'a', params: Array(r.pick([0, 1, 62, 62])).fill(r.pick([0, 1, -1e308, 1e308])), came: '', left_out: ['b'], tables: r.pick([[], [0, 0], [1, 0], [2 ** 32 - 1, 1]]), ...(r.chance(0.3) && { params: [], tables: [], noise: Array(r.pick([1, 16, 16])).fill(r.pick([0, 1, -1e308, 9000, 48000])) }) }]))
  if (kind === 'audacity') return r.pick(['packed', 'packed', '"<project/>"', '[0,2]'])
  if (kind === 'aaf') return r.pick(['aafhead', 'aafhead', '512*0', '[0,2]'])
  if (kind === 'ardour') return r.pick(['session', 'session', '"<Session/>"', '[255]'])
  if (kind === 'midi') return r.pick(['notes', 'notes', '"MThd"', '[255]'])
  if (kind === 'guitar') return r.pick(['guitar', 'guitar', '"FICHIER\\u0020GUITAR"', '[255]'])
  if (kind === 'voices') return r.pick(['voices', 'voices', '[240,67,0,9,32,0]', '[255]'])
  if (kind === 'module') return r.pick(['module', 'module', '"IMPM"', '[255]'])
  if (kind === 'map') return r.pick(['[0,0,1,1]', '[0,0,0.5,1,1,1.5]', '[0,0,1,0]', '[1,1,0,0]', '[0,0,1]', '[0,0,1e-9,1e6]', '[]', '4*NaN'])
  if (kind === 'plan') return r.pick(['plan', 'plan', 'plan', '[1]', '[]', '12*0', '4096*NaN'])
  // The first is a scale that moves each key up by one.
  if (kind === 'words') return r.pick(['[203,18,0,13,0,0,0,127,2,3,4,5,6,7,8,9,10,11,12,13,0]', '[206,1,0.5,1,0,3,0,0.25,4,9,4,1]', '[201,21,0,1,4,0,0.5,0,1,0,12,0,0,2,0,3,0,0,0,1,4,0,1,2,2,2,0,5,8,0,6,1,-4,1]', '[206,1,0.5,1,0,1e15,0,0]', '[212,42,2,5,16,0,4,0,0.8,25,0,1,1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0,1,9,2,0,1,2,3]', '[211,9,20,100,0.1,1,0,1,4,2,50,1,7,3,0,2,3,1,5,0]', '[210,9,30,2,50,20,8,10,20,50,0,1,0,2,0,0,4,200]', '[209,39,5,5,1,0.3,2,1,7,102399596,115199437,15999438,95999999,7999436,110399437,123199598,12799839,92799436,4799597,107199438,119999839,20799596,100799437,1599438,103999999,116799436,17599437,97599598,9599839,111999436,113599597,14399438,94399839,6399596,108799437,121599438,22399999,91199436,3199437,105599598,118399839,1,0,2,0,1,4,32]', '[]', '[203,18]', '[1,0]', '[203,18,99,99,9,99,-1,200,14,3,4,5,6,7,8,9,10,11,12,13]', '[213,5,1,40,48,1,1,2,1000,3,0,0,1,68719476735,2,30212620945,0,2,0,0,2,1]', '[214,13,1,2,80,2,4,-9,70,1,32,14,60,0,1,1,1000,2,0,68719476735,2,30212620945]', '[215,3,1,60,36,2,0,3,0,0,1000,2,1000,0,1,1,0,127]', '[216,11,3,0,0,2,3,1,0.5,36,5,100,50,1,1000,2,0,68719476735,2,30212620945]', '[217,5,40,70,1,3,1,2,0,2,0,30,2,90,4,2,0,0,2,1]', '[218,8,5,28,52,0,0.5,0.7,0,0.85,4,1000,1,0,68719476735,1002,2,0,3,6,75782,1001,2,0.5,1,2,1,0,4,2,5,2,0,6,0,6,5]', '20*NaN', '20*1e300'])
  if (kind === 'names') return r.pick(['"[\\"Main\\",\\"Drums\\"]"', '"[\\"Main\\",\\"Drums\\"]"', '"[]"', '"[\\"\\",\\"\\\\u0000\\"]"', `"[${Array(9).fill('\\"a\\"')}]"`, '"[1]"', '[255]'])
  if (kind === 'cuts') return r.pick(['[1,2.5,9]', '[0.04,0.08,86400]', '[5e-324,1e-9,1]', '8193*1', '[2,1]', '[1,NaN]', '[]'])
  // As much as the page asks for at once, 16 columns.
  if (kind === 'outrows') return `${r.pick([0, 1, 128, 2048, 2048, 2048])}*0`
  if (kind === 'ids') return r.pick(['[1,2,3,4]', '[1,1,1,1]', '[4,3,2,1]', '[1]', '[]', '[0,0,0,0]', '9*1'])
  if (kind === 'revision') return String(r.pick([0, 1, 2, 5, 10, 4096, 48000, 2 ** 53]))
  if (kind.startsWith('out')) return `${r.pick([...LENGTHS, 100000])}*0`
  if (kind === 'f32') return `${r.pick([...LENGTHS, 48000])}*${r.chance(0.7) ? 'noise' : r.pick(HOSTILE_FLOATS)}`
  if (r.chance(0.8)) return String(r.pick(SANE[kind]))
  // Object.is keeps the sign of -0, which String drops.
  const value = r.pick(WHOLE.includes(kind) ? HOSTILE_INTS : HOSTILE_FLOATS)
  return Object.is(value, -0) ? '-0' : String(value)
}

/** Lines of LRC and SubRip files, some of them impossible. */
function randomLyrics(r) {
  const pieces = ['[00:01.50]', '[00:03]la la', '[99999999999:99.99]x', '[offset:-1e308]', '[offset:+500]', '[-1:00]x', '[00:NaN]', '[', ']', '1', '2',
    '00:00:01,000 --> 00:00:02,500', '00:00:09,000 --> 00:00:01,000', '99999999999:00:00,000 --> 1:2:3,4', ' --> ', '<i>la</i>', '[C]la [F#m7/C#]la', '[Am]', '{sot}', '{soc: x}', '{capo: 99}', '{c:}', '\u0634\u0645\u0633', '\u65e5', '\ufeff', '\0', '', '', 'la '.repeat(600)]
  return Array.from({ length: r.below(30) }, () => r.pick(pieces) + (r.chance(0.2) ? r.pick(pieces) : '') + r.pick(['\n', '\n', '\r\n', '\r'])).join('')
}

let sines = new Float64Array(0)
/** The first `length` values of a noise that is always the same. */
function noise(length) {
  if (sines.length < length) sines = Float64Array.from({ length }, (_, i) => Math.sin(i * i))
  return sines.subarray(0, length)
}

/** Sounds that say more than noise: a sung tone, drums, and noise that is too loud for a file or almost for a number. */
const SHAPES = {
  noise: (i, x) => x,
  tone: (i) => 0.5 * Math.min(1, i / 500) * (Math.sin(i / 35 + Math.sin(i / 1500)) + 0.4 * Math.sin((2 * i) / 35) + 0.2 * Math.sin((3 * i) / 35)),
  hits: (i, x) => (0.6 * x + Math.sin(i / 90)) * Math.exp(-(i % 12000) / 900),
  loud: (i, x) => 1e6 * x,
  huge: (i, x) => 3e38 * x,
  // Four voiced syllables a second at 16 kHz.
  speech: (i) => (i % 4000 < 2600 ? 0.55 * Math.sin((Math.PI * (i % 4000)) / 2600) * Math.sin((i % 4000) * 0.07854) : 0),
}
// `speech` is only for what listens to it.
const ANY_SOUND = ['noise', 'tone', 'hits', 'loud', 'huge']

// Whether a kind is an array; the others are numbers and handles.
const isSlice = (kind) => /^(f32|i32|out|inout|sound|side|numbers|text|file|audio|header|bytes|levels|lines|scala|xml|score|vital|said|abc|lmms|hydrogen|module|midi|audacity|aaf|ardour|guitar|voices|lyrics|map|json|names|cuts|plan|ids|words|fit)/.test(kind)

/** The array for a token. `made` is what the encoder gave last: `header`, `taken` and the lengths of its frames in `sizes`. */
function slice(kind, token, seeds, made) {
  if (token === 'flac') return new Uint8Array(readFileSync(join(root, 'tools/fuzz/sample.flac')))
  if (token === 'wave') return new Uint8Array(readFileSync(join(root, 'tools/fuzz/sample.wav')))
  if (token === 'header' || token === 'taken') return made[token].slice()
  if (token === 'stream') return new Uint8Array([...made.header, ...made.taken])
  if (token === 'frame') {
    const size = made.sizes[made.frame++] ?? 0
    return made.taken.slice(made.at, (made.at += size))
  }
  const Type = { file: Uint8Array, audio: Uint8Array, header: Uint8Array, bytes: Uint8Array, lines: Uint8Array, i32: Int32Array, outi32: Int32Array, fit: Int32Array, outu32: Uint32Array, text: Uint8Array, lyricsname: Uint8Array, lyrics: Uint8Array, scala: Uint8Array, xml: Uint8Array, lmms: Uint8Array, hydrogen: Uint8Array, score: Uint8Array, vital: Uint8Array, said: Uint8Array, abc: Uint8Array, midi: Uint8Array, module: Uint8Array, audacity: Uint8Array, aaf: Uint8Array, ardour: Uint8Array, guitar: Uint8Array, voices: Uint8Array, map: Float64Array, numbers: Float64Array, inout64: Float64Array, cuts: Float64Array, words: Float64Array, json: Uint8Array, names: Uint8Array, out8: Uint8Array, plan: Float64Array, out64: Float64Array, ids: Uint32Array }[kind] ?? Float32Array
  if (token === 'notes') return new Uint8Array(readFileSync(join(root, 'tools/fuzz/sample.mid')))
  if (token === 'guitar') return new Uint8Array(readFileSync(join(root, 'tools/fuzz/sample.gp5')))
  if (token === 'voices') return new Uint8Array(readFileSync(join(root, 'tools/fuzz/sample.syx')))
  if (token === 'module') return new Uint8Array(readFileSync(join(root, 'tools/fuzz/sample.it')))
  if (token === 'aafhead') return new Uint8Array(readFileSync(join(root, 'tools/fuzz/sample.aaf'))).slice(0, 512)
  if (token === 'presets') return new TextEncoder().encode(JSON.stringify([{ path: 'Keys/Soft.dspreset', text: DECENT }]))
  if (token === 'live') return new TextEncoder().encode(LIVE)
  if (token === 'vital') return new TextEncoder().encode(VITAL)
  if (token === 'abc') return new TextEncoder().encode(ABC)
  if (token === 'sheet') return new TextEncoder().encode(SCORE)
  if (token === 'session') return new TextEncoder().encode(ARDOUR)
  if (token === 'lmms') return new TextEncoder().encode(SAMPLE_LMMS)
  if (token === 'hydrogen') return new TextEncoder().encode(SAMPLE_HYDROGEN)
  if (token === 'project') return new TextEncoder().encode(seeds.projects[0])
  // One clip of sample 1 from the start, so that the calls in `useful` are heard.
  if (token === 'plan') return seeds.plans[1].slice()
  if (token[0] === '"') return new TextEncoder().encode(JSON.parse(token))
  if (token[0] === '[') return Type.from(token.slice(1, -1).split(',').filter(Boolean).map(Number))
  const [length, value] = token.split('*')
  if (!SHAPES[value]) return new Type(Number(length)).fill(Number(value))
  const values = noise(Number(length)).map((x, i) => SHAPES[value](i, x))
  return Type === Float32Array ? new Type(values) : Type.from(values, (x) => x * 100)
}

function calls(name, modules, seeds) {
  const table = CALLS[name]
  const names = Object.keys(table)
  /** A call with the values of `given`, and one of the call's kind for each `?` or when nothing is given. */
  const line = (r, call, given = []) => {
    const tokens = []
    let before
    for (const [i, kind] of table[call].entries()) {
      if (kind !== 'same' && kind !== 'side') before = kind
      if (given[i] && given[i] !== '?') tokens.push(given[i])
      // The right side is usually as long as the left.
      else if (kind === 'same' && r.chance(0.9)) tokens.push(tokens.at(-1))
      else if (kind === 'side' && r.chance(0.9)) tokens.push(r.chance(0.6) ? tokens.at(-1) : '[]')
      // An output that has to be as long as the input.
      else if (kind === 'fit') tokens.push(r.chance(0.9) ? `${tokens.at(-1).split('*')[0]}*0` : argument(r, 'outi32'))
      else tokens.push(argument(r, before))
    }
    return [call, ...tokens].join(' ')
  }
  /** One of the chains, or two of the same at once, with a few steps left out, repeated or done after closing. */
  const chain = (r) => {
    const steps = (SOUNDS[name] ? r.pick(SOUND_CHAINS[name])(r) : r.pick(CHAINS[name])).map((step) => step.split(' '))
    const opens = steps.some(([call]) => OPENERS[call])
    const handles = opens && r.chance(0.3) ? ['new', 'old'] : ['new']
    const lines = []
    const add = ([call, ...given]) => {
      for (const handle of handles) lines.push(line(r, call, given.map((token) => (token === '@' ? handle : token))))
    }
    for (const [i, step] of steps.entries()) {
      if (!OPENERS[step[0]] && r.chance(0.07)) continue
      add(step)
      if (r.chance(CLOSERS[step[0]] ? 0.5 : 0.1)) add(step)
    }
    if (opens) for (let left = r.below(3); left > 0; left--) add(r.pick(steps))
    return lines
  }
  // What a page does in order, so that random calls meet samples and plans that are really there.
  const useful = {
    engine: ['bl_sample_begin h 1 2 48000', 'bl_sample_write h 1 0 0 48000*noise', 'bl_sample_write h 1 1 0 48000*noise', 'bl_plan h plan', 'bl_play h 0', 'bl_render h 512*0 512*0'],
    app: ['app_load h project', 'app_import_begin h "a" 48000 2 4096', 'app_import_feed h 5 4096*noise 4096*noise', 'app_import_end h 5 400 200', 'step_surface h 0 0 0 0'],
    spectro: ['spectro_plan_levels h 48000*noise 48000 0 1024 0 16 128 1 2048*0'],
  }[name] ?? []
  return {
    extension: 'txt',
    units: (bytes) => Buffer.from(bytes).toString('latin1').match(/.*\n/g) ?? [],
    make(r) {
      const lines = r.chance(0.8) ? [...useful] : []
      // Audio that cannot be played, in samples that are.
      if (r.chance(0.3)) for (const i in lines) lines[i] = lines[i].replaceAll('*noise', () => `*${r.pick(HOSTILE_FLOATS)}`)
      // A call alone says little where every one needs a job.
      for (let left = SOUNDS[name] ? 1 + r.below(4) : 5 + r.below(40); left > 0; left--) {
        if (r.chance(name === 'app' ? 0.05 : SOUNDS[name] ? 0.7 : 0.15)) lines.push(...chain(r))
        else if (name === 'app' && r.chance(0.3)) {
          // A click or a drag somewhere, often twice for a double click.
          const [x, y, to] = [r.below(1440) * 16, r.pick([r.below(60), r.below(900)]) * 16, r.pick([0, 0, r.below(20000)])]
          const mods = r.pick(SANE.mods)
          const press = [`step_surface h 3 0 ${x} ${y}`, `step_surface h 4 ${mods} ${x} ${y}`, `step_surface h 3 ${mods} ${x + to} ${y}`, `step_surface h 5 ${mods} ${x + to} ${y}`]
          lines.push(...press, ...(r.chance(0.4) ? press : []))
          if (r.chance(0.3)) lines.push(`edit_surface h 0 0 end ""`, `edit_surface h 1 0 end ${argument(r, 'text')}`, `edit_surface h 8 0 0 ""`)
        } else lines.push(line(r, r.pick(names)))
      }
      return new TextEncoder().encode(lines.join('\n') + '\n')
    },
    run(bytes, beat) {
      const it = name === 'app' ? new App(modules, beat) : new Instance(modules[name], beat, SOUNDS[name]?.limit)
      if (name === 'engine') it.handle = it.call('bl_open', RATE)
      if (name === 'spectro') it.handle = it.call('spectro_plan_open')
      const samples = new Map()
      // What each open handle is, and the last two of each kind.
      const live = new Map(it.handle ? [[it.handle, 'h']] : [])
      const slots = { h: [it.handle] }
      let wanted = 0
      // Resamplers between equal rates. They keep every bit, so what is not finite comes out again (convert/convert_tests.blood).
      const copying = new Set()
      const made = { header: new Uint8Array(0), taken: new Uint8Array(0), sizes: [], frame: 0, at: 0 }
      let accepted = false
      for (const text of new TextDecoder().decode(bytes).split('\n').filter(Boolean)) {
        const [call, ...tokens] = text.split(' ')
        const kinds = table[call]
        if (!kinds || tokens.length !== kinds.length) throw Error(`This is not a call: ${text}`)
        let before = kinds[0]
        const args = tokens.map((token, i) => {
          const kind = kinds[i] === 'same' || kinds[i] === 'side' ? before : (before = kinds[i])
          if (HANDLES.has(kind)) return token === 'h' ? (it.handle ?? 0n) : token === 'new' || token === 'old' ? (slots[kind]?.at(token === 'new' ? -1 : -2) ?? 0n) : BigInt(token)
          if (kind === 'revision') return BigInt(token)
          // The first instrument of the song.
          if (token === 'player') return JSON.parse(new TextDecoder().decode(it.save()) || 'null')?.project.tracks.find((t) => t.instrument)?.instrument.id ?? 0
          if (token === 'end') return it.header[25]
          return isSlice(kind) ? slice(kind, token.replace('wanted', wanted), seeds, made) : Number(token)
        })
        if (call === 'bl_wave_open') args[1] = tokens[1] === 'size' ? BigInt(args[0].length) : BigInt(tokens[1])
        if (call === 'step_surface') args.splice(1, 0, (it.time += 16_666_667n)) && args.push(it.header)
        if (call === 'edit_surface') {
          const header = new DataView(it.header.buffer)
          args.splice(1, 0, header.getBigUint64(56, true), it.time, header.getBigUint64(88, true))
        }
        // The engine may hold the samples it was given, and one more while it replaces one.
        const sample = `${args[0]} ${args[1]}`
        if (call === 'bl_sample_begin') samples.set(sample, args[2] * args[3] * 4)
        if (call === 'bl_sample_begin' && args[2] * args[3] * 4 <= 2 ** 31) it.held = Math.max(it.held, [...samples.values()].reduce((a, b) => a + b, 0))
        // What a job makes room for from the start.
        const length = kinds.indexOf('length')
        if (length >= 0) it.held += 12 * Math.min(args[length], 2 ** 25)
        const pure = !kinds.some((kind) => kind.startsWith('inout')) || args.every((arg) => !ArrayBuffer.isView(arg) || arg.every(Number.isFinite))
        const result = it.call(call, ...args)
        if (call === 'parts_length' || call === 'unmix_length') wanted = result >>> 0
        if (HANDLES.has(kinds[0]) && live.get(args[0]) !== kinds[0]) {
          // Nothing but a failure may come back for a handle that was closed, never given or is of another kind.
          check(call in NOT_OPEN ? result === NOT_OPEN[call] : !result || Number(result) === -1, `${call}: takes a handle that is not open`)
        } else if (CLOSERS[call]) {
          check(result !== 0, `${call}: refuses an open handle`)
          live.delete(args[0])
          // Goes on with the other engine or window, if there is one. `new` is still the closed one.
          if (args[0] === it.handle) it.handle = slots.h.findLast((h) => live.has(h)) ?? it.handle
        }
        if (call === 'bl_sample_begin' && !result) samples.delete(sample)
        if (OPENERS[call] && result) {
          const kind = OPENERS[call]
          check(!live.has(result), `${call}: gives a handle that is in use`)
          live.set(result, kind)
          if ((call === 'bl_resample_open' && args[0] === args[1]) || (call === 'bl_resample_loop_open' && args[2] === args[3])) copying.add(result)
          const slot = (slots[kind] ??= [])
          slot.push(result)
          if (kind === 'h') {
            it.handle = result
            // Two engines or windows are enough at once.
            const oldest = slot.length > 2 ? slot.shift() : 0n
            if (live.delete(oldest)) it.call({ app: 'close_surface', engine: 'bl_close', spectro: 'spectro_plan_close' }[name], oldest)
            for (const key of samples.keys()) if (key.startsWith(`${oldest} `)) samples.delete(key)
          }
        }
        if (call === 'bl_flac_header' && result === 42 && args[1].length >= 42) made.header = args[1].slice(0, 42)
        if (call === 'bl_flac_take' && result && args[1].length >= result) Object.assign(made, { taken: args[1].slice(0, result), frame: 0, at: 0 })
        if (call === 'bl_flac_take_sizes' && result && args[1].length >= result) Object.assign(made, { sizes: [...args[1].slice(0, result)], frame: 0, at: 0 })
        accepted ||= !!result
        if (call === 'bl_resample_read' && copying.has(args[0])) continue
        for (const [i, kind] of kinds.entries()) if (/^out/.test(kind) || (/^inout/.test(kind) && pure) || ((kind === 'same' || kind === 'side') && (/^out/.test(kinds[i - 1]) || (kinds[i - 1] === 'inout' && pure)))) finite(call, args[i])
      }
      if (name === 'app' && live.has(it.handle)) useProject(modules, it, beat)
      return accepted
    },
  }
}

const letters = (data) => Buffer.from(data).toString('latin1').split('')

/** The chunks of a WAV or AIFF file. Leaving out single bytes would only make its lengths wrong. */
function chunksOf(data) {
  const text = Buffer.from(data)
  const units = [text.toString('latin1', 0, 12)]
  for (let at = 12, next; at < text.length; at = next) {
    const size = at + 8 > text.length ? 0 : text[0] === 0x46 ? text.readUInt32BE(at + 4) : text.readUInt32LE(at + 4)
    next = at + 8 + size + (size % 2)
    units.push(text.toString('latin1', at, next))
  }
  return units
}

function reader(name, modules, extension, random, units = letters) {
  const sample = readFileSync(join(root, `tools/fuzz/sample.${extension}`))
  const bytes = new Uint8Array(sample)
  return {
    extension,
    units,
    make(r) {
      const file = random && r.chance(0.7) ? random(r) : bytes
      return r.chance(file === bytes ? 0.98 : 0.3) ? damageBytes(r, file, bytes) : file
    },
    run(data, beat) {
      const it = new Instance(modules.readers, beat)
      // The size of the pieces depends on the file, so that the same file is always read in the same way.
      const args = name === 'flac' ? [[1, 7, 1000, 2 ** 31][data.length % 4], 4_000_000] : name === 'sampled' ? [0] : []
      const code = it.call(`read_${name}`, data.slice(), ...args)
      check(code < 1000, `read_${name}: impossible output (${code})`)
      return code === 0
    },
  }
}

/** Loads the modules a target needs. `files` replaces some of them, for a test with faults built in. */
export function open(target, files = {}) {
  const modules = Object.fromEntries(MODULES[target].map((name) => [name, new WebAssembly.Module(name === 'engine' && !files[name] ? wholeEngine(join(root, 'dist')) : readFileSync(files[name] ?? moduleFile(name)))]))
  if (target === 'flac') return { ...reader('flac', modules, 'flac', randomFlac), modules }
  if (target === 'midi') return { ...reader('midi', modules, 'mid', randomMidi), modules }
  if (target === 'sampled') return { ...reader('sampled', modules, 'sfz', randomSampled), modules }
  if (target === 'reaper') return { ...reader('reaper', modules, 'rpp', (r) => damageLines(r, REAPER)), modules }
  if (target === 'dawproject') return { ...reader('dawproject', modules, 'dawproject.xml'), modules }
  if (target === 'renoise') return { ...reader('renoise', modules, 'renoise.xml', (r) => damageXml(r, RENOISE), tags), modules }
  if (target === 'captures') return { ...reader('captures', modules, 'nam', (r) => damageJson(r, r.pick([LITTLE_LSTM, CAPTURE, FILM_CAPTURE]))), modules }
  if (target === 'audacity') return { ...reader('audacity', modules, 'aupdoc', (r) => (r.chance(0.5) ? AUDACITY : new Uint8Array(Buffer.from(damageXml(r, AUDACITY_TEXT))))), modules }
  if (target === 'aaf') return { ...reader('aaf', modules, 'aaf'), modules }
  if (target === 'ardour') return { ...reader('ardour', modules, 'ardour', (r) => damageXml(r, ARDOUR)), modules }
  if (target === 'lmms') return { ...reader('lmms', modules, 'mmp', (r) => damageXml(r, SAMPLE_LMMS)), modules }
  if (target === 'hydrogen') return { ...reader('hydrogen', modules, 'h2song', (r) => damageXml(r, SAMPLE_HYDROGEN)), modules }
  if (target === 'mpc') return { ...reader('mpc', modules, 'xpm', (r) => damageXml(r, r.chance(0.5) ? MPC : MPC.replace('type="Drum"', 'type="Keygroup"')), tags), modules }
  if (target === 'score') return { ...reader('score', modules, 'musicxml', (r) => damageXml(r, SCORE), tags), modules }
  if (target === 'musescore') return { ...reader('score', modules, 'mscx', (r) => damageXml(r, r.pick([MUSESCORE, MUSESCORE_OLD])), tags), modules }
  if (target === 'vital') return { ...reader('vital', modules, 'vital', (r) => damageJson(r, VITAL)), modules }
  if (target === 'guitarpro') return { ...reader('guitarpro', modules, 'gp5', (r) => new Uint8Array(readFileSync(join(root, `tools/fuzz/sample.${r.pick(['gp3', 'gp4', 'gp5', 'gpif', 'gpx'])}`)))), modules }
  if (target === 'abc') return { ...reader('abc', modules, 'abc', (r) => damageLines(r, ABC)), modules }
  if (target === 'decent') return { ...reader('decent', modules, 'dspreset', (r) => damageXml(r, DECENT), tags), modules }
  if (target === 'stylefiles') {
    const expr = '<InstrumentMap><list name="slots" type="obj"><obj class="PSoundSlot"><string name="name" value="Long"/><list name="output" type="obj"><obj class="POutputEvent"><int name="status" value="144"/><int name="data1" value="24"/><int name="data2" value="100"/><int name="hold" value="1"/></obj></list></obj></list></InstrumentMap>'
    const plist = '<plist><dict><key>Articulations</key><array><dict><key>Name</key><string>Short</string><key>Output</key><array><dict><key>Status</key><string>Note On</string><key>MB1</key><integer>25</integer><key>Mode</key><string>Permanent</string></dict></array></dict></array></dict></plist>'
    const reabank = 'Bank 0 0 Strings\n//! c=long n="Long" o=note-hold:24,95/ch:2\n1 Long\n//! c=short n="Stacc" o=cc:32,4/program:7\n2 Stacc\n'
    const plain = 'Long | hold 24 100 | channel 1\nShort | key 25 90 | cc 32 4\n'
    return { ...reader('stylefiles', modules, 'expressionmap', (r) => r.pick([damageXml(r, expr), damageXml(r, plist), damageLines(r, reabank), damageLines(r, plain)])), modules }
  }
  if (target === 'spectro' || SOUNDS[target]) return { ...calls(target, modules), modules }
  if (target === 'tracker') return { ...reader('tracker', modules, 'it', (r) => new Uint8Array(readFileSync(join(root, `tools/fuzz/sample.${r.pick(['mod', 's3m', 'xm', 'it'])}`)))), modules }
  if (target === 'sysex') return { ...reader('sysex', modules, 'syx'), modules }
  if (target === 'devices') return { ...devicesTarget(modules, { Instance, Failure, check }), modules }
  if (target === 'wave') return { ...reader('wave', modules, 'wav', randomWave, chunksOf), modules }
  return { ...{ project, steps, plan, ableton, reaper_song: reaperSong, files: sharedFiles, app: calls.bind(null, 'app'), engine: calls.bind(null, 'engine') }[target](modules, startingPoints(modules)), modules }
}

/** Valid projects and their plans. The app itself makes them, so they always have the current format. */
function startingPoints(modules) {
  const apps = [new App(modules, () => {}), new App(modules, () => {})]
  const ids = ['Drums', 'Bass', 'Chords', 'Lead'].map((name) => apps[0].sample(name, 9))
  check(apps[0].call('app_demo', apps[0].handle, Uint32Array.from(ids)), 'app_demo refuses its samples')
  apps[1].call('app_import_end', apps[1].handle, apps[1].sample('One', 1), -1, 0)
  const projects = apps.map((app) => new TextDecoder().decode(app.save()))
  const changing = JSON.parse(projects[1])
  changing.project.bpm = [{ beat: 0, bpm: 120 }, { beat: 2, bpm: 60 }, { beat: 6, bpm: 150, ramp: true }]
  changing.project.beats_per_bar = [{ bar: 0, beats: 4 }, { bar: 1, beats: 3 }]
  projects.push(JSON.stringify(changing))
  apps.push(new App(modules, () => {}))
  apps[2].sample('One', 1)
  check(apps[2].load(new TextEncoder().encode(projects[2])), 'a song with tempo changes is refused')
  return { projects, plans: apps.map((app) => app.plan()) }
}
