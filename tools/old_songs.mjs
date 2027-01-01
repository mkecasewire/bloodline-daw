// Opens a song from every saved version in the current build, and looks for anything that is lost or sounds different.
//
//   node tools/old_songs.mjs                             check them all; needs node tools/build.mjs first
//   node tools/old_songs.mjs check 22 35               check only these
//   node tools/old_songs.mjs show 22 > song.json         the project in a kept song
//   node tools/old_songs.mjs add song.json "what is new" keep a song of the version that the current build writes
//
// `add` also takes a .bloodline file. A project alone plays the recordings of the newest kept song. The build opens the song
// and writes the file itself, so what is kept is what a person would have. `--build folder` has another built checkout do it:
// the first files come from the last commit in main that wrote each version. Versions 4, 13, 14, 16, 18 to 21, 57, 59, 64, 65, 67, 84, 86, 98 to 100,
// 102, 103, 106 to 109, 111 to 114, 116 to 119, 121, 122, 124 and 134 are missing because main never wrote them; they were numbers of branches.
//
// Beside each file, its .json says where it comes from, what the song uses and how it sounded in the build that wrote it. If a
// sound changes on purpose, say so there, in seconds: "changed": [{ "from": 3.5, "to": 4.6, "why": "…" }].
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { wholeEngine } from './whole_engine.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const FOLDER = join(ROOT, 'tools/old_songs')
const RATE = 48000
// Levels are kept in whole dB for windows of 50 ms, and anything below the floor counts as silence.
const WINDOW = RATE / 20
const FLOOR = -60
const TOLERANCE = 1

const parse = (bytes) => JSON.parse(new TextDecoder().decode(bytes))
const encode = (project) => new TextEncoder().encode(JSON.stringify(project))
const same = (a, b) => Buffer.compare(a, b) === 0

/** A built checkout of any age: its own app, engine and page code. */
async function openBuild(root) {
  const web = (name) => import(pathToFileURL(join(root, 'web', name)).href)
  const compile = async (name) => new WebAssembly.Module(await readFile(join(root, 'dist', name)))
  const [app, engine, wasm, { Engine }, wav, bundle] = await Promise.all([
    compile('app.wasm'), WebAssembly.compile(wholeEngine(join(root, 'dist'))), web('wasm.js'), web('engine.js'), web('wav.js'), web('bundle.js'),
  ])
  // Since version 22 a cell can repeat stretched audio. Before that, all of a recording was stretched.
  const loop = await web('stretch-loop.js').catch(() => null)
  const stretch = loop?.stretchPart ?? wasm.stretch
  // Since version 80 the tempo may change under a clip.
  const stretcher = loop?.wayThrough && await compile('stretch.wasm')

  function bend({ semitones, from, dur, map }, { rate, channels }) {
    const { start, count } = loop.partFrames({ from, dur }, { rate, channels })
    const pieces = channels.map((data) => data.slice(start, start + count))
    return loop.openStretch({ module: stretcher, change: { semitones, map }, rate, sides: pieces.length, frames: count })(pieces)
  }

  /** The app without a page. `samples` stands for the audio in the browser's storage. */
  function openApp(samples = new Map()) {
    const x = wasm.instantiate(app)
    const handle = x.open_surface(1440, 900, 0)
    const read = (name, Type, ...args) => wasm.pull(x, Type, (ptr, length) => x[name](handle, ...args, ptr, length))
    return {
      x, handle, read, samples,
      load: (json) => !!wasm.lend(x, [json], (ptr, length) => x.app_load(handle, ptr, length)),
      save: () => read('app_save', Uint8Array),
      run: (name) => !!wasm.lend(x, [new TextEncoder().encode(name)], (ptr, length) => x.app_run(handle, ptr, length)),
      loadSteps: (steps, ids) => wasm.lend(x, [steps, Uint32Array.from(ids)], (...slices) => x.app_steps_load(handle, ...slices)),
    }
  }

  /** Makes what the page makes after opening a file, which holds no stretched audio. */
  function makeStretches({ x, handle, read, save, samples }) {
    if (!x.app_stretch_next) return
    for (const { id } of parse(save()).renders ?? []) if (!samples.has(id)) x.app_stretch_drop(handle, id)
    const worker = wasm.instantiate(engine)
    for (;;) {
      const [id, source, speed, semitones, from, dur, part] = read('app_stretch_next', Float64Array)
      if (!id) return
      const { rate, channels } = samples.get(source)
      const map = stretcher ? wasm.pull(x, Float64Array, (ptr, length) => x.app_stretch_map(handle, id, ptr, length)) : []
      const made = map.length ? bend({ semitones, from, dur, map }, { rate, channels }) : stretch(worker, { speed, semitones, from, dur, part }, { rate, channels })
      samples.set(id, { rate, channels: made })
      x.app_stretch_done(handle, id, made[0].length)
    }
  }

  /** The mix of the song, as two channels. */
  async function listen(song) {
    makeStretches(song)
    const plan = song.read('app_plan', Float64Array, 0)
    const player = new Engine(engine, RATE)
    for (const id of wasm.planSamples(plan)) {
      const { channels } = song.samples.get(id)
      if (!player.begin(id, channels.length, channels[0].length)) throw Error(`the engine refused recording ${id}`)
      for (let at = 0; at < channels[0].length; at += 16384) player.write(id, at, channels.map((data) => data.subarray(at, at + 16384)))
    }
    const { blocks } = await wav.renderMix(player, plan, RATE)
    return [0, 1].map((side) => Float32Array.from(blocks.flatMap((block) => [...block[side]])))
  }
  return { openApp, listen, pack: bundle.packProject, unpack: bundle.unpackProject }
}

const decibels = (sum) => Math.max(FLOOR, Math.round(10 * Math.log10(sum / WINDOW + 1e-12)))

/** What is kept of a sound: its fingerprint, and for each channel its levels and those of its high notes. */
function describe(sides) {
  const hash = createHash('sha256')
  const levels = []
  for (const side of sides) {
    hash.update(side)
    const [all, high] = [[], []]
    for (let at = 0; at < side.length; at += WINDOW) {
      let [sum, steps] = [0, 0]
      for (let i = at; i < Math.min(at + WINDOW, side.length); i++) {
        sum += side[i] ** 2
        steps += (side[i] - (side[i - 1] ?? 0)) ** 2
      }
      all.push(decibels(sum))
      high.push(decibels(steps))
    }
    levels.push(all, high)
  }
  return { sha256: hash.digest('hex'), levels }
}

/** The seconds at which a song no longer sounds as it did, leaving out what was changed on purpose. */
function changes(before, after, changed = []) {
  const found = []
  const windows = Math.max(before.levels[0].length, after.levels[0].length)
  for (let i = 0; i < windows; i++) {
    const at = i * WINDOW / RATE
    if (changed.some(({ from, to }) => at >= from && at < to)) continue
    if (before.levels.some((levels, k) => Math.abs((levels[i] ?? FLOOR) - (after.levels[k][i] ?? FLOOR)) > TOLERANCE)) found.push(at)
  }
  return found
}

/** What `after` lacks of `before`. New fields are fine, and so are new settings behind those that a device had, and empty places for recordings. */
function lost(before, after, at = '') {
  if (Array.isArray(before) && Array.isArray(after)) {
    // An instrument without recordings may have got empty places for them.
    const grown = (at.endsWith('.params') && after.length > before.length) || (at.endsWith('.instrument.samples') && !before.length && after.every((id) => !id))
    if (before.length !== after.length && !grown) return [`${at} has ${after.length} entries instead of ${before.length}`]
    return before.flatMap((x, i) => lost(x, after[i], `${at}[${i}]`))
  }
  if (before && after && typeof before === 'object' && typeof after === 'object') {
    return Object.keys(before).flatMap((key) => lost(before[key], after[key], at ? `${at}.${key}` : key))
  }
  return isDeepStrictEqual(before, after) ? [] : [`${at} is ${JSON.stringify(after)} instead of ${JSON.stringify(before)}`]
}

// Instruments of recordings began with 4 settings, had 13 since version 48, and now have 37. The new ones stand in front of the zones,
// which are rows of 38 numbers, so `lost` cannot see them as new.
const SAMPLED = 110
const withSampled = (song) => ({
  ...song,
  project: { ...song.project, tracks: song.project.tracks.map((track) => {
    if (track.instrument?.kind !== SAMPLED) return track
    const { params } = track.instrument
    const had = params.length % 38
    return { ...track, instrument: { ...track.instrument, params: params.toSpliced(had, 0, ...Array(37 - had).fill(0)) } }
  }) },
})

// The list of an import stood beside the project up to version 135, and is the first of the project's lists since then.
const withImports = ({ imported, ...song }) => (imported ? { ...song, project: { ...song.project, imports: [imported] } } : song)

/** Repeatable numbers from 0 to 1. */
function random(seed) {
  let x = seed + 1
  return () => (x = x * 48271 % 2147483647) / 2147483647
}

/** Opens damaged copies: each is refused and changes nothing, or opens as a song that can be saved and opened. */
async function checkDamage(build, file, json, version) {
  const next = random(version)
  const place = (length) => Math.floor(next() * length)
  const app = build.openApp()
  let before = app.save()
  const open = (copy) => {
    if (!app.load(copy)) return same(app.save(), before) || 'was refused, but changed the open song'
    before = app.save()
    app.read('app_plan', Float64Array, 0)
    return build.openApp().load(before) || 'opened as a song that does not open again'
  }
  const attempt = (what, run) => {
    let result
    try {
      result = run()
    } catch (error) {
      result = `stopped the app: ${error.message}`
    }
    if (result !== true) throw Error(`a copy ${what} ${result}`)
  }
  for (let i = 0; i < 15; i++) {
    const end = place(json.length)
    attempt(`cut off after byte ${end}`, () => !app.load(json.subarray(0, end)) && same(app.save(), before) || 'was not refused cleanly')
  }
  for (let i = 0; i < 150; i++) {
    const copy = json.slice()
    const at = place(copy.length)
    copy[at] = i % 3 ? 48 + place(10) : place(256)
    attempt(`with byte ${at} set to ${copy[at]}`, () => open(copy))
  }
  const { samples } = await build.unpack(new Blob([file]))
  for (let i = 0; i < 20; i++) {
    const at = place(file.length)
    const copy = i % 4 ? Buffer.from(file) : file.subarray(0, at)
    if (i % 4) copy[at] ^= 1 << place(8)
    const opened = await build.unpack(new Blob([copy])).catch(() => null)
    if (opened && !(same(opened.json, json) && isDeepStrictEqual(opened.samples, samples))) {
      throw Error(`a project file damaged at byte ${at} opened as a different song`)
    }
  }
}

// Commands that work in every song, each a different kind of change.
const EDITS = ['Metronome on or off', 'Loop on or off', 'Add group', 'Add return']

/** Changes one thing in a song, opens it again with its undo steps, and takes the change back. Nothing else may have changed. */
function checkUndo(build, saved) {
  for (const name of EDITS) {
    const app = build.openApp()
    app.load(saved)
    app.run(name)
    const [changed, steps] = [app.save(), app.read('app_steps_save', Uint8Array)]
    if (same(changed, saved)) throw Error(`the command "${name}" does nothing`)
    const again = build.openApp()
    again.load(changed)
    if (again.loadSteps(steps, parse(changed).samples.map(({ id }) => id)) !== 1) throw Error(`the undo step of "${name}" is not kept`)
    again.run('Undo')
    const gone = lost(parse(saved), parse(again.save()))
    if (gone.length || !same(again.save(), saved)) throw Error(`undoing "${name}" after opening changes something else: ${gone.slice(0, 5).join('; ')}`)
    again.run('Redo')
    if (!same(again.save(), changed)) throw Error(`"${name}" cannot be done again after opening`)
  }
}

/** Throws at the first thing that is wrong with a kept song. Returns how it sounds. */
async function check(build, file, about, own) {
  const { json, samples } = await build.unpack(new Blob([file]))
  const app = build.openApp(samples)
  const empty = app.save()
  if (parse(json).version !== about.version) throw Error('the file is of another version than its name says')
  if (app.load(encode({ ...parse(json), version: own + 1 }))) throw Error(`it opened as version ${own + 1}, which this build cannot know`)
  if (!same(app.save(), empty)) throw Error('a refused song changed the open one')
  if (!app.load(json)) throw Error('it does not open')

  const saved = app.save()
  const gone = lost({ ...withImports(withSampled(parse(json))), version: own }, parse(saved))
  if (gone.length) throw Error(`it opens with ${gone.length} differences: ${gone.slice(0, 5).join('; ')}`)
  const again = build.openApp()
  if (!again.load(saved) || !same(again.save(), saved)) throw Error('saved and opened again, it is not the same song')
  const repacked = await build.unpack(await build.pack(saved, samples))
  if (!same(repacked.json, saved) || !isDeepStrictEqual(repacked.samples, samples)) throw Error('a new project file of it holds another song')

  checkUndo(build, saved)
  await checkDamage(build, file, json, about.version)

  const sound = describe(await build.listen(app))
  if (sound.sha256 === about.sha256) return 'sounds the same to the last bit'
  const found = changes(about, sound, about.changed)
  if (found.length) throw Error(`it sounds different at ${found.slice(0, 8).join(', ')} s${found.length > 8 ? ' and later' : ''}`)
  return about.changed ? `sounds the same, except for: ${about.changed.map(({ why }) => why).join(' ')}` : 'sounds the same'
}

const read = async (version) => ({
  file: await readFile(join(FOLDER, `${version}.bloodline`)),
  about: JSON.parse(await readFile(join(FOLDER, `${version}.json`), 'utf8')),
})

async function versions() {
  const names = await readdir(FOLDER)
  return names.filter((name) => name.endsWith('.bloodline')).map((name) => parseInt(name)).sort((a, b) => a - b)
}

/** Checks songs, or all of them, a part in each of a few processes. */
async function checkAll() {
  const kept = await versions()
  const parts = Array.from({ length: Math.min(4, availableParallelism()) }, () => [])
  // The newest songs hold the most, so they are spread first.
  kept.toReversed().forEach((version, i) => parts[i % parts.length].push(version))
  const ends = await Promise.all(parts.filter((part) => part.length).map((part) => new Promise((done) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'check', ...part.toReversed()], { stdio: 'inherit' })
    child.on('error', () => done(1))
    child.on('exit', done)
  })))
  const own = parse((await openBuild(ROOT)).openApp().save()).version
  if (!kept.includes(own)) {
    console.error(`
Songs are now saved as version ${own}, and no song of that version is kept. Keep one that uses what is new:
  node tools/old_songs.mjs show ${kept.at(-1)} > song.json
  Write what is new into song.json, or make a small song in the app and save it with Ctrl+S.
  node tools/old_songs.mjs add song.json "what is new in it"`)
  }
  if (!kept.includes(own) || ends.some((code) => code !== 0)) process.exitCode = 1
}

async function checkSongs(kept) {
  const build = await openBuild(ROOT)
  const own = parse(build.openApp().save()).version
  let failed = false
  for (const version of kept) {
    const { file, about } = await read(version)
    try {
      console.log(`Version ${version}: opens complete, ${await check(build, file, about, own)}.`)
    } catch (error) {
      failed = true
      console.error(`Version ${version}: ${error.message}.`)
    }
  }
  if (failed) {
    console.error(`
People have songs like these. Mend what reads them in session/json.blood. If only the sound is different, and on
purpose, say so under "changed" in tools/old_songs/<version>.json.`)
  }
  if (failed) process.exitCode = 1
}

async function add(path, uses, root) {
  const build = await openBuild(root)
  const bytes = await readFile(path)
  const { json, samples } = path.endsWith('.json')
    ? { json: bytes, samples: (await build.unpack(new Blob([(await read((await versions()).at(-1))).file]))).samples }
    : await build.unpack(new Blob([bytes]))
  const app = build.openApp(samples)
  if (!app.load(json)) throw Error('The app does not open this song.')
  const saved = app.save()
  const { version, samples: used } = parse(saved)
  const missing = used.find(({ id }) => !samples.has(id))
  if (missing) throw Error(`The recording "${missing.name}" is not in the newest kept song. Save the song in the app instead.`)
  const file = await build.pack(saved, new Map(used.map(({ id }) => [id, samples.get(id)])))
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()
  const [commit, date] = git('log', '-1', '--format=%H %cs').split(' ')
  const { sha256, levels } = describe(await build.listen(app))
  await writeFile(join(FOLDER, `${version}.bloodline`), Buffer.from(await file.arrayBuffer()))
  const lines = levels.map((row) => `    ${JSON.stringify(row)}`).join(',\n')
  const about = JSON.stringify({ version, commit, date, uses, sha256 }, null, 2).slice(0, -2)
  await writeFile(join(FOLDER, `${version}.json`), `${about},\n  "levels": [\n${lines}\n  ]\n}\n`)
  console.log(`Kept as tools/old_songs/${version}.bloodline (${Math.round(file.size / 1024)} KB).`)
}

const { values, positionals: [command, ...args] } = parseArgs({ allowPositionals: true, options: { build: { type: 'string' } } })
if (!command) await checkAll()
else if (command === 'check' && args.length) await checkSongs(args)
else if (command === 'show' && args.length === 1) {
  const { file } = await read(args[0])
  const { unpackProject } = await import('../web/bundle.js')
  console.log(JSON.stringify(parse((await unpackProject(new Blob([file]))).json), null, 2))
} else if (command === 'add' && args.length === 2) await add(...args, values.build ?? ROOT)
else {
  console.error('Usage: node tools/old_songs.mjs [check version… | show version | add song "what it uses" [--build folder]]')
  process.exitCode = 1
}
