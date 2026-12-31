// Run after `node tools/build.mjs`: node --test web/sample-folders.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createSampleFolders, treeOf } from './sample-folders.js'
import { instantiate, lend, pull } from './wasm.js'

const module = new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url)))
const bytes = (value) => new TextEncoder().encode(JSON.stringify(value))
const until = async (ready) => {
  for (let i = 0; !ready(); i++) {
    assert.ok(i < 2000, 'it never happened')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

/** A folder as Chrome gives it. `permission` is what it answers, and what it answers after a question. */
function folder(name, inside, permission = ['granted', 'granted']) {
  const entries = Object.entries(inside).map(([name, value]) =>
    value instanceof Blob ? { kind: 'file', name, getFile: async () => new File([value], name) } : folder(name, value))
  const find = (kind) => async (name) =>
    entries.find((one) => one.kind === kind && one.name === name) ?? Promise.reject(new DOMException('gone', 'NotFoundError'))
  return {
    kind: 'directory', name, permission, inside: entries, asked: 0,
    async *values() { yield* entries },
    getDirectoryHandle: find('directory'),
    getFileHandle: find('file'),
    isSameEntry: async (other) => other.name === name,
    async queryPermission() { return this.permission[0] },
    async requestPermission() {
      this.asked++
      return (this.permission[0] = this.permission[1])
    },
  }
}

const memory = () => {
  const kept = new Map()
  return { kept, all: async () => new Map(kept), put: async (key, value) => kept.set(key, value), remove: async (key) => kept.delete(key) }
}

/** The host around a real app. */
function host({ storage = memory(), playhead = { position: 0, playing: false }, ...options } = {}) {
  const x = instantiate(module)
  const handle = x.open_surface(1440, 900, 0)
  const log = { reports: [], news: [], heard: [], names: [], roots: [], stretched: 0 }
  const mine = createSampleFolders({
    app: {
      news(news) {
        log.news.push(news)
        for (const { first, names } of news.files) names.forEach((name, i) => (log.names[first + i] = name))
        log.roots = news.roots
        return lend(x, [bytes(news)], (...json) => x.app_samples(handle, ...json))
      },
      marks: () => pull(x, Uint8Array, (...out) => x.app_samples_marks(handle, ...out)),
      loadMarks: (json) => lend(x, [json], (...json) => x.app_samples_marks_load(handle, ...json)),
      heard: (...args) => x.app_samples_heard(handle, ...args),
      beat: (seconds) => x.app_samples_beat(handle, seconds),
      unkeyed: (...args) => x.app_samples_unkeyed(handle, ...args),
      key: (...args) => x.app_samples_key(handle, ...args),
      shift: (file) => x.app_samples_shift(handle, file),
    },
    pickFiles: async () => null,
    async decode(file) {
      const view = new DataView(await file.arrayBuffer())
      if (file.size < 44 || view.getUint32(0) !== 0x52494646) throw Error('no')
      return { rate: view.getUint32(24, true), channels: [new Float32Array((file.size - 44) / 4).fill(0.25)] }
    },
    findTempo: async () => 0,
    findKey: async () => ({ key: null, runnerUp: null }),
    async stretch({ rate, channels }, ratio, semitones) {
      log.stretched = ratio
      log.semitones = semitones
      return { rate, channels: [new Float32Array(Math.round(channels[0].length * ratio))] }
    },
    playhead: () => playhead,
    report: (text) => log.reports.push(text),
    inform() {},
    storage,
    ...options,
  })
  return { mine, log, storage, x, handle, ready: () => until(() => log.roots.length && log.roots.every(({ state }) => state === 0)) }
}

/** Something with the start of a WAV file. The decoder here looks at the rate and the size only. */
function wave(seconds) {
  const view = new DataView(new ArrayBuffer(44 + seconds * 8000 * 4))
  view.setUint32(0, 0x52494646)
  view.setUint32(8, 0x57415645)
  view.setUint32(24, 8000, true)
  return new Blob([view])
}

test('a chosen folder is listed in order without reading a file, and comes back at the next start', async () => {
  let opened = 0
  const packs = folder('Packs', { 'b 10.wav': wave(1), 'B 2.wav': wave(1), 'notes.txt': wave(1), '.hidden.wav': wave(1), Deep: { 'x.flac': wave(1) }, Empty: {} })
  for (const entry of packs.inside) if (entry.getFile) entry.getFile = async () => opened++
  const first = host({ pickFolder: async () => packs })
  await first.mine.open(0)
  await first.ready()
  assert.deepEqual([first.log.names, opened, first.log.reports], [['B 2.wav', 'b 10.wav', 'x.flac'], 0, []])
  first.log.names.length = 0
  await first.mine.open(0)
  assert.deepEqual([first.log.roots.length, first.log.names], [1, []], 'the same folder is not listed twice')

  // The browser asks again after a start, and the names are there meanwhile.
  packs.permission = ['prompt', 'granted']
  const second = host({ storage: first.storage })
  await second.mine.open(-1)
  await until(() => second.log.roots[0]?.state === 2)
  assert.deepEqual([second.log.names.length, packs.asked], [3, 0])
  await second.mine.open(second.log.roots[0].id)
  await second.ready()
  assert.deepEqual([packs.asked, second.log.news.some(({ again }) => again.length)], [1, false])

  // A new file shows at the next look.
  packs.inside.push({ kind: 'file', name: 'new.wav' })
  await second.mine.open(second.log.roots[0].id)
  await until(() => second.log.names.includes('new.wav'))
  await second.mine.forget(second.log.roots[0].id)
  assert.deepEqual([second.log.roots, [...first.storage.kept.keys()]], [[], []])
})

test('a refused permission, a folder that is gone and one without audio are told in words', async () => {
  const packs = folder('Packs', { 'a.wav': wave(1) }, ['prompt', 'denied'])
  const { mine, log } = host({ pickFolder: async () => packs })
  await mine.open(0)
  await until(() => log.roots[0]?.state === 2)
  assert.match(log.reports.pop(), /Bloodline has no permission to read “Packs”/)
  packs.permission = ['granted']
  packs.values = async function* () { throw new DOMException('gone', 'NotFoundError') }
  await mine.open(log.roots[0].id)
  await until(() => log.roots[0]?.state === 4)
  assert.match(log.reports.pop(), /“Packs” was not found/)

  const none = host({ pickFolder: async () => folder('Texts', { 'a.txt': wave(1) }) })
  await none.mine.open(0)
  assert.match(none.log.reports.pop(), /no audio files in “Texts”/)
  const cancelled = host({ pickFolder: async () => undefined })
  await cancelled.mine.open(0)
  assert.deepEqual([cancelled.log.roots, cancelled.log.reports], [[], []])
})

test('a loop is heard at the tempo of the song and in time with it, and placed as it is', async () => {
  const playhead = { position: 0, playing: false }
  const packs = folder('Packs', { 'Loop 100 BPM.wav': wave(4.8), 'Hit.wav': wave(0.5), 'Long 100 BPM.wav': wave(72), 'broken.wav': new Blob(['RIFF']), 'zero.wav': new Blob([]) })
  const { mine, log, ready } = host({ pickFolder: async () => packs, playhead })
  await mine.open(0)
  await ready()
  const make = (name, place = false) => mine.make({ file: log.names.indexOf(name), place })
  const loop = await make('Loop 100 BPM.wav')
  assert.deepEqual([loop.loop, loop.channels[0].length, loop.phase()], [true, 4 * 8000, 0])
  // Eight beats at 120 BPM; the song is in beat 11.
  Object.assign(playhead, { playing: true, position: 5.5 })
  assert.ok(Math.abs(loop.phase() - 1.5) < 1e-9)
  const placed = await make('Loop 100 BPM.wav', true)
  assert.deepEqual([placed.bpm, placed.channels[0].length], [100, 4.8 * 8000])
  const hit = await make('Hit.wav')
  assert.deepEqual([hit.loop, hit.channels[0].length], [undefined, 4000])
  assert.equal((await make('Long 100 BPM.wav')).channels[0].length, 72 * 8000)
  await assert.rejects(make('broken.wav'), /damaged, or the browser cannot read/)
  await assert.rejects(make('zero.wav'), /the file is empty/)
  packs.inside.length = 0
  await assert.rejects(make('Hit.wav'), /not there any more/)
})

test('without a folder that can be kept, the names stay and the folder is chosen again', async () => {
  const chosen = ['Packs/Deep/a.wav', 'Packs/b.wav', 'Packs/c.txt'].map((path) =>
    Object.defineProperty(new File([wave(1)], path.split('/').at(-1)), 'webkitRelativePath', { value: path }))
  const first = host({ pickFiles: async () => chosen })
  await first.mine.open(0)
  await first.ready()
  assert.deepEqual(first.log.names, ['b.wav', 'a.wav'])
  assert.equal((await first.mine.make({ file: 1 })).channels[0].length, 8000)
  const second = host({ storage: first.storage, pickFiles: async () => chosen })
  await second.mine.open(-1)
  await until(() => second.log.roots[0]?.state === 3)
  assert.deepEqual(second.log.names, ['b.wav', 'a.wav'])
  await assert.rejects(second.mine.make({ file: 0 }), /choose the folder “Packs” again first/)
  await second.mine.open(second.log.roots[0].id)
  await second.ready()
  assert.equal(second.log.roots.length, 1)
  assert.equal((await second.mine.make({ file: 1 })).channels[0].length, 8000)
})

test('the companion gives a folder for good', async () => {
  const forgotten = []
  const companion = {
    folders: true,
    chooseFolder: async () => ({ id: 'ab12', name: 'Packs' }),
    async samples(id, each) { each(['Deep/a.wav']); each(['b.wav']) },
    sample: async (id, path) => ({ size: 1, arrayBuffer: () => wave(path === 'Deep/a.wav' ? 2 : 1).arrayBuffer() }),
    forgetFolder: async (id) => forgotten.push(id),
  }
  let there = companion
  const first = host({ companion: () => there })
  await first.mine.open(0)
  await first.ready()
  assert.deepEqual(first.log.names, ['b.wav', 'a.wav'])
  assert.equal((await first.mine.make({ file: 1 })).channels[0].length, 16000)
  there = undefined
  const second = host({ storage: first.storage, companion: () => there })
  await second.mine.open(-1)
  await until(() => second.log.roots[0]?.state === 5)
  await assert.rejects(second.mine.make({ file: 0 }), /companion app is not running/i)
  there = companion
  await second.mine.connected()
  await second.ready()
  await second.mine.forget(second.log.roots[0].id)
  assert.deepEqual(forgotten, ['ab12'])
})

test('the request to choose in the window of the companion goes away with the answer, also after a cancel', async () => {
  const shown = new Set()
  const during = []
  const answers = [undefined, Error('The companion app has stopped.'), { id: 'ab12', name: 'Packs' }]
  const companion = {
    folders: true,
    async chooseFolder() {
      during.push(shown.size)
      const answer = answers.shift()
      if (answer instanceof Error) throw answer
      return answer
    },
    async samples(id, each) { each(['a.wav']) },
  }
  const { mine, ready } = host({ companion: () => companion, inform: (text) => shown.add(text), takeBack: (text) => shown.delete(text) })
  for (let i = 0; i < 3; i++) {
    await mine.open(0)
    assert.equal(shown.size, 0)
  }
  await ready()
  assert.deepEqual(during, [1, 1, 1])
})

test('a folder that was taken back in the companion says so and can be chosen again', async () => {
  let key = 'ab12'
  let there = true
  const companion = {
    folders: true,
    chooseFolder: async () => ({ id: key, name: 'Packs' }),
    async samples(id, each) {
      if (id !== key) throw Error('Choose this folder again')
      if (!there) throw Error('It is not there. Is its drive connected?')
      each(['a.wav', 'b.wav'])
    },
    async sample(id, path) {
      if (id !== key || !there || path === 'b.wav') throw Error('There is no such audio file on this computer')
      return { size: 1, arrayBuffer: () => wave(1).arrayBuffer() }
    },
  }
  const { mine, log, ready, storage } = host({ companion: () => companion })
  await mine.open(0)
  await ready()
  await assert.rejects(mine.make({ file: 1 }), /no such audio file/, 'only the file is gone')
  there = false
  await assert.rejects(mine.make({ file: 0 }), /Is its drive connected/)
  there = true
  key = 'cd34'
  await assert.rejects(mine.make({ file: 0 }), /choose the folder “Packs” again first/)
  await until(() => log.roots[0].state === 3)

  // The next start finds out by itself.
  const next = host({ storage, companion: () => companion })
  await next.mine.open(-1)
  await until(() => next.log.roots[0]?.state === 3)
  assert.deepEqual(next.log.reports, [])

  await mine.open(log.roots[0].id)
  await ready()
  assert.equal(log.roots.length, 1)
  assert.equal((await mine.make({ file: 0 })).channels[0].length, 8000)
})

test('fifty thousand files come in parts, quickly and in little memory', async () => {
  const paths = Array.from({ length: 50000 }, (_, i) => `All/Pack ${i % 500}/Some drum sound ${i}.wav`)
  const top = treeOf(paths)
  top.queryPermission = async () => 'granted'
  const { mine, log, x, ready } = host({ pickFolder: async () => top })
  const from = performance.now()
  await mine.open(0)
  await ready()
  const [took, size] = [performance.now() - from, x.memory.buffer.byteLength / 1e6]
  console.log(`50,000 files: ${Math.round(took)} ms, ${Math.round(size)} MB in the app`)
  assert.equal(log.names.length, 50000)
  assert.ok(log.news.length > 5 && took < 10000 && size < 150)
})

/** Gives the song of a host the key of A minor. */
function inAMinor({ x, handle }) {
  const song = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (...out) => x.app_save(handle, ...out))))
  song.project.key = { tonic: 9, scale: 1 }
  assert.ok(lend(x, [bytes(song)], (...json) => x.app_load(handle, ...json)))
}

test('a loop is heard in the key of the song, by its name, its tags or its sound', async () => {
  let looked = 0
  const findKey = async () => (looked++, { key: [4, 1, 0.9], runnerUp: [7, 0, 0.4] })
  const tagged = new Blob([Uint8Array.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 14, 0x54, 0x4b, 0x45, 0x59, 0, 0, 0, 4, 0, 0, 0, 0x47, 0x6d, 0x20])])
  const packs = folder('Packs', { 'Loop Dm.wav': wave(4), 'Loop.wav': wave(4), 'Tagged.mp3': tagged, 'Drum Loop.wav': wave(4) })
  const one = host({ pickFolder: async () => packs, findKey, decode: async () => ({ rate: 8000, channels: [new Float32Array(32000).fill(0.25)] }) })
  await one.mine.open(0)
  await one.ready()
  const hear = async (name) => {
    one.log.semitones = 0
    const made = await one.mine.make({ file: one.log.names.indexOf(name) })
    assert.equal(made.channels[0].length, 32000)
    return one.log.semitones
  }
  assert.equal(await hear('Loop Dm.wav'), 0, 'the song has no key')
  inAMinor(one)
  assert.deepEqual([await hear('Loop Dm.wav'), looked], [-5, 0])
  assert.deepEqual([await hear('Tagged.mp3'), looked], [2, 0])
  assert.deepEqual([await hear('Loop.wav'), await hear('Loop.wav'), looked], [5, 5, 1])
  assert.deepEqual([await hear('Drum Loop.wav'), looked], [0, 1])
})

test('a sound whose key cannot be looked for is still heard', async () => {
  const packs = folder('Packs', { 'Loop.wav': wave(4) })
  const { mine, ready } = host({ pickFolder: async () => packs, findKey: async () => { throw Error('Another analysis is running') } })
  await mine.open(0)
  await ready()
  assert.equal((await mine.make({ file: 0 })).channels[0].length, 32000)
})

test('the audio files of the list can be read by another part of the page, under names that stay', async () => {
  const page = host({ pickFolder: async () => folder('Pack', { 'Kick.wav': wave(1), Loops: { 'Beat.wav': wave(2) }, 'Song.mid': new Blob(['x']) }) })
  await page.mine.open(0)
  await page.ready()
  const files = await page.mine.files()
  assert.deepEqual(files.map(({ key, ready, costly }) => [key, ready, costly]), [['Pack/Kick.wav', true, false], ['Pack/Loops/Beat.wav', true, false]])
  assert.deepEqual(files.map(({ number }) => page.log.names[number]), ['Kick.wav', 'Beat.wav'])
  assert.equal((await page.mine.file(files[1].number)).name, 'Beat.wav')
})

test('the recordings of a folder are listed with their paths and read one by one', async () => {
  const packs = folder('Packs', { 'Kick.wav': wave(1), 'Kit.dspreset': wave(1), Hats: { 'Open.wav': wave(2) } })
  const { mine, log, ready } = host({ pickFolder: async () => packs })
  const found = await mine.recordings(0)
  await ready()
  assert.deepEqual(found.map((file) => file.webkitRelativePath), ['Packs/Kick.wav', 'Packs/Hats/Open.wav'])
  assert.equal((await found[1].getFile()).size, wave(2).size)
  assert.equal((await mine.recordings(log.roots[0].id)).length, 2, 'it is in the list of sounds from now on')
  assert.equal(await mine.recordings(99), undefined)
})
