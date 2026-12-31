// Kits from a folder with the real app and engine: node --test web/kit-from-folder.test.mjs, after node tools/build.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { renderBuiltin } from './builtin.js'
import { createFolderKits } from './kit-from-folder.js'
import { chunks, drainEffects, instantiate, lend, pull } from './wasm.js'

const load = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const engine = instantiate(await load('engine'))
const appModule = await load('app')
const KIT = 305
const FORGET = 23
const RATE = 48000
const SOUNDS = [['Kick', 'kick-round'], ['Snare', 'snare-fat'], ['Clap', 'clap-room'], ['Closed Hat', 'hat-closed'], ['Open Hat', 'hat-live-open'], ['Tom', 'tom-low'], ['Crash', 'crash-dark'], ['Ride', 'ride'], ['Conga', 'conga-high']]
const STEREO = ['clap-room', 'hat-live-open', 'crash-dark', 'ride']

/** Sixty files, as `recordings` in sample-folders.js gives them. `log.opened` gets the names of those that are read. */
function folder(log, called) {
  return Array.from({ length: 60 }, (_, i) => {
    const path = `Pack/${called(i)}.wav`
    return {
      webkitRelativePath: path,
      async getFile() {
        log.opened.push(path)
        return new File([JSON.stringify([SOUNDS[i % 9][1], 1 - i / 200])], path.split('/')[1])
      },
    }
  })
}

function openApp(found = []) {
  const x = instantiate(appModule)
  const handle = x.open_surface(1440, 900, 0)
  const samples = new Map()
  const log = { opened: [], reports: [], cancelled: 0 }
  const open = { song: 1, ready: Promise.resolve() }
  let now = 0n
  const json = () => JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, length) => x.app_save(handle, ptr, length))))
  const step = () => {
    now += 16_666_667n
    lend(x, [new Uint32Array(32)], (ptr, length) => x.step_surface(handle, now, 0, 0, 0, 0, ptr, length))
  }
  const kits = createFolderKits({
    ui: () => ({ exports: x, handle, wake: step }),
    recordings: async () => { await open.listed; return found },
    async decode(file) {
      const [id, gain] = JSON.parse(await file.text())
      const { rate, channels } = renderBuiltin(engine, { id, bpm: 120, semitones: 0, stereo: STEREO.includes(id) }, RATE)
      return { rate, channels: channels.map((channel) => channel.map((v) => v * gain)) }
    },
    async importSample(name, { rate, channels }) {
      const id = lend(x, [new TextEncoder().encode(name)], (ptr, n) => x.app_import_begin(handle, ptr, n, rate, channels.length, channels[0].length))
      for (const { parts } of chunks(channels)) assert(lend(x, [parts[0], parts[1] ?? parts[0]], (...slices) => x.app_import_feed(handle, id, ...slices)))
      return id
    },
    cancel: (id) => { log.cancelled++; x.app_import_cancel(handle, id) },
    keep: (id, sample) => samples.set(id, sample),
    samples: () => json().samples,
    read: async (id) => samples.get(id),
    song: () => open.song,
    queue: (job) => open.ready.then(job),
    report: (text) => log.reports.push(text),
    status() {},
  })
  const run = (name) => {
    assert(lend(x, [new TextEncoder().encode(name)], (ptr, n) => x.app_run(handle, ptr, n)), `no command "${name}"`)
    step()
  }
  const work = async () => {
    for (let round = 0; round < 3; round++) {
      for (const [effect, argument] of drainEffects(x, handle)) {
        if (effect === KIT) await kits.open(argument)
        if (effect === FORGET) samples.delete(argument)
      }
      step()
    }
  }
  const kit = () => {
    const song = json()
    const drums = song.project.tracks.find((track) => track.instrument?.samples?.length === 128)
    return drums && Array.from({ length: 16 }, (_, pad) => song.samples.find((s) => s.id === drums.instrument.samples[pad * 8])?.name)
  }
  step()
  return { x, handle, kits, open, log, samples, json, step, run, work, kit }
}

test('a folder with telling names becomes a kit, and only the sixteen files on its pads are read and kept', async () => {
  const files = []
  const app = openApp(files)
  files.push(...folder(app.log, (i) => `${SOUNDS[i % 9][0]} ${i}`))
  app.run('Kit from a folder…')
  await app.work()
  const kit = app.kit()
  assert.match(kit[0], /^Kick/)
  assert.match(kit[2], /^Snare/)
  assert.match(kit[6], /^Closed Hat/)
  assert.match(kit[10], /^Open Hat/)
  assert.deepEqual([new Set(app.log.opened).size, app.log.opened.length, app.json().samples.length, app.samples.size], [16, 16, 16, 16])
  // Another kit reads only what is new, and undo brings the first one back.
  app.run('Another kit')
  await app.work()
  assert.notDeepEqual(app.kit(), kit)
  assert.equal(new Set(app.log.opened).size, app.log.opened.length)
  app.run('Undo')
  assert.deepEqual(app.kit(), kit)
  assert.deepEqual([app.log.reports, app.log.cancelled], [[], 0])
})

test('a file that cannot be read is passed over, and names that say nothing leave it to the sound', async () => {
  const files = []
  const app = openApp(files)
  files.push(...folder(app.log, (i) => `Take ${i}`))
  files[0].getFile = async () => { throw new DOMException('gone', 'NotFoundError') }
  files[9].getFile = async () => new File(['damaged'], 'Take 9.wav')
  app.run('Kit from a folder…')
  await app.work()
  const kit = app.kit()
  assert.deepEqual([kit[0], kit[2], kit[6], kit[10]], ['Take 18', 'Take 1', 'Take 3', 'Take 4'])
  assert(app.log.opened.length <= 60 && app.json().samples.length === 16)
})

test('several sounds or one folder let go on the drum machine are a kit, and anything else is left to the import', async () => {
  const files = []
  const app = openApp(files)
  files.push(...folder(app.log, (i) => `${SOUNDS[i % 9][0]} ${i}`))
  const loose = await Promise.all(files.slice(27, 30).map((file) => file.getFile()))
  assert.equal(app.kits.drop(loose, [], loose, [100, 800]), undefined, 'there is no drum machine')
  app.run('Kit from a folder…')
  await app.work()
  const before = app.kit()
  const [x, y] = [100, 800]
  assert.equal(app.kits.drop(loose.slice(1), [], loose.slice(1, 2), [x, y]), undefined, 'one file goes on the pad under it')
  assert.equal(app.kits.drop(loose, [], [...loose, new File([''], 'song.mid')], [x, y]), undefined)
  assert.equal(app.kits.drop(loose, [], loose, [x, 100]), undefined, 'on the lanes')
  await app.kits.drop(loose, [], loose, [x, y])
  await app.work()
  const kit = app.kit()
  assert.deepEqual([kit[0], kit[2], kit[3]], ['Kick 27', 'Snare 28', 'Clap 29'])
  assert.deepEqual([kit[6], kit[10]], [before[6], before[10]], 'what brings nothing keeps its sound')
  // A folder as the browser drops it, with a file that is no sound.
  const entry = (file) => ({ isFile: true, name: file.name, file: (resolve) => resolve(file) })
  const parts = [[...loose.slice(0, 1).map(entry), entry(new File([''], 'cover.jpg'))], []]
  const dropped = { isDirectory: true, name: 'Kicks', createReader: () => ({ readEntries: (resolve) => resolve(parts.shift()) }) }
  await app.kits.drop({ items: [{ kind: 'file', webkitGetAsEntry: () => dropped }] }, [dropped], [], [900, y])
  await app.work()
  assert.equal(app.kit()[0], 'Kick 27')
  assert.deepEqual(app.log.reports, [])
})

test('a folder that is listed after another song was opened makes no kit there, and reading waits while a song is being changed', async () => {
  const files = []
  const app = openApp(files)
  files.push(...folder(app.log, (i) => `${SOUNDS[i % 9][0]} ${i}`))
  let listed
  app.open.listed = new Promise((resolve) => (listed = resolve))
  const before = app.json()
  const late = app.kits.open(0)
  app.open.song = 2
  listed()
  await late
  await app.work()
  assert.deepEqual([app.log.opened, app.json()], [[], before])
  let ready
  app.open.ready = new Promise((resolve) => (ready = resolve))
  await app.kits.open(0)
  const reading = app.kits.open(-1)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(app.log.opened, [])
  ready()
  await reading
  app.step()
  assert.match(app.kit()[0], /^Kick/)
})
