// Needs dist/app.wasm for what a set holds.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { gzipSync } from 'node:zlib'
import { createLiveSets, createSummary, listed, walk } from './live-sets.js'
import { instantiate } from './wasm.js'

const app = new WebAssembly.Module(readFileSync(new URL('../dist/app.wasm', import.meta.url)))

const clip = (path, size, at) =>
  `<AudioClip Time="${at}"><CurrentStart Value="${at}"/><CurrentEnd Value="${at + 4}"/><Loop><LoopStart Value="0"/><LoopEnd Value="4"/><LoopOn Value="false"/></Loop><SampleRef><FileRef><Path Value="${path}"/><OriginalFileSize Value="${size}"/></FileRef><DefaultDuration Value="441000"/><DefaultSampleRate Value="44100"/></SampleRef></AudioClip>`
const track = (clips) => `<AudioTrack><DeviceChain><MainSequencer><Sample><ArrangerAutomation><Events>${clips}</Events></ArrangerAutomation></Sample></MainSequencer></DeviceChain></AudioTrack>`
/** A packed set with a clip for each `[path, size]`. */
const set = (audio, more = '') => gzipSync(`<Ableton><LiveSet><Tracks>${track(audio.map(([path, size], i) => clip(path, size, i * 4)).join(''))}</Tracks></LiveSet>${more}</Ableton>`, { level: 1 })

const file = (name, data, time = 1e12) => new File([data], name, { lastModified: time })
/** A folder handle over nested objects. A leaf is a file, or a function that gives one. */
const folder = (name, entries) => ({
  kind: 'directory',
  name,
  async *values() {
    for (const [key, entry] of Object.entries(entries)) {
      if (entry instanceof File || typeof entry === 'function') yield { kind: 'file', name: key, getFile: async () => (typeof entry === 'function' ? entry() : entry) }
      else yield folder(key, entry)
    }
  },
})

/** Reads on this thread as the worker does, and notes how much memory the modules hold. */
function reading(seen = {}) {
  const made = []
  seen.memory = () => Math.max(0, ...made.map((x) => x.memory.buffer.byteLength))
  return () => {
    const summary = createSummary(() => {
      const x = instantiate(app)
      made.push(x)
      return x
    })
    const worker = {
      postMessage: ({ file, plugins }) =>
        summary(file, plugins).then(
          (summary) => worker.onmessage({ data: { summary } }),
          (error) => worker.onmessage({ data: { why: error.message } }),
        ),
      terminate() {},
    }
    return worker
  }
}

/** The list as the app sees it. */
function table(options = {}) {
  const rows = []
  const state = {}
  const sets = createLiveSets({
    send({ rows: some, ...rest }) {
      Object.assign(state, rest)
      for (const { at, row } of some) {
        assert.ok(at <= rows.length)
        rows[at] = structuredClone(row)
      }
    },
    start: reading(options.seen),
    parallel: 2,
    ...options,
  })
  const quiet = async () => {
    await pause(200)
    while (!state.stopped && (state.looking || state.waiting)) await pause(20)
    await pause(200)
  }
  return { rows, state, sets, quiet, row: (name) => rows.find((one) => one.name === name) }
}

test('1,000 sets are read quickly, in little memory, and one bad set does not stop the rest', async (t) => {
  const more = `<Other>${'<Value Value="1"/>'.repeat(20000)}</Other>`
  const data = set([['D:/Audio/there.wav', 5], ['D:/Audio/gone.wav', 5]], more)
  const entries = { Audio: { 'there.wav': file('there.wav', 'sound') } }
  let open = 0
  for (let i = 0; i < 1000; i++) {
    const make = () => (open++, file(`Song ${i}.als`, i % 100 === 7 ? data.subarray(0, 500) : i === 500 ? gzipSync(Buffer.alloc(129 * 1024 * 1024)) : data, i * 1e9))
    entries[`Song ${i} Project`] = { [`Song ${i}.als`]: make }
  }
  const seen = {}
  const { rows, sets, quiet, row } = table({ seen })
  const began = performance.now()
  await sets.look(walk(folder('Sets', entries)))
  const listedAfter = performance.now() - began
  await quiet()
  const all = performance.now() - began
  t.diagnostic(`listed after ${Math.round(listedAfter)} ms, all read after ${Math.round(all)} ms, ${seen.memory() >> 20} MB at most in one module`)
  assert.equal(rows.length, 1000)
  assert.equal(rows.filter((one) => one.why).length, 11)
  assert.equal(row('Song 500').why, 'the set is too large')
  assert.equal(row('Song 7').why, 'the file is damaged')
  const good = row('Song 999')
  assert.deepEqual([good.read, good.tracks, good.there, good.missing, good.bpm, good.seconds], [true, 1, 1, 1, 120, 4])
  assert.ok(rows.every((one) => one.read))
  assert.ok(seen.memory() < 128 * 1024 * 1024)
  assert.ok(all < 120_000)
})

test('stopping keeps what was read, and going on reads the rest', async () => {
  const data = set([])
  const entries = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`${i}.als`, file(`${i}.als`, data, i * 1e6)]))
  let read = 0
  const slow = () => {
    const worker = {
      postMessage: () => setTimeout(() => (read++, worker.onmessage({ data: { summary: { files: [], plugins: [], tracks: 1 } } })), 10),
      terminate() {},
    }
    return worker
  }
  const { rows, state, sets, quiet } = table({ start: slow })
  const looking = sets.look(walk(folder('Sets', entries)))
  await pause(180)
  await sets.stop(true)
  await pause(300)
  const before = rows.filter((one) => one.read).length
  assert.ok(state.stopped && before > 0 && before < 60)
  const soFar = read
  await pause(100)
  assert.equal(read, soFar)
  await sets.stop(false)
  await looking
  await quiet()
  assert.equal(rows.filter((one) => one.read).length, 60)
})

test('a set that hangs is given up, and its worker is replaced', async () => {
  let started = 0
  const start = () => {
    started++
    const worker = { postMessage: ({ file }) => file.name === 'b.als' || worker.onmessage({ data: { summary: { files: [], plugins: [], tracks: 2 } } }), terminate() {} }
    return worker
  }
  const { row, sets, quiet } = table({ start, parallel: 1, patience: 50 })
  await sets.look(walk(folder('Sets', { 'a.als': file('a.als', 'a'), 'b.als': file('b.als', 'b'), 'c.als': file('c.als', 'c') })))
  await quiet()
  assert.equal(row('b').why, 'reading it takes too long')
  assert.equal(row('c').tracks, 2)
  assert.equal(started, 2)
})

test('the list of files that Firefox gives works like a folder', async () => {
  const inside = (path, data) => Object.defineProperty(file(path.split('/').at(-1), data), 'webkitRelativePath', { value: path })
  const { row, sets, quiet } = table()
  await sets.look(listed([inside('Sets/One Project/One.als', set([['C:/Old/One Project/Samples/kick.wav', 0]])), inside('Sets/One Project/Samples/kick.wav', 'sound'), inside('Sets/notes.txt', 'x')]))
  await quiet()
  assert.deepEqual([row('One').folder, row('One').there, row('One').missing], ['Sets/One Project', 1, 0])
  const { file: opened, search } = await sets.open(0)
  assert.equal(opened.name, 'One.als')
  assert.equal((await search([{ path: 'C:/Old/One Project/Samples/kick.wav', size: 0 }]))[0].name, 'kick.wav')
})

test('backups belong to their set, and are read only when they are shown', async () => {
  const data = set([])
  const copy = (name, day) => [`${name} [2021-03-0${day} 123456].als`, file(`${name} [2021-03-0${day} 123456].als`, data, day * 1e9)]
  const { rows, row, sets, quiet } = table()
  await sets.look(walk(folder('Sets', { 'A.als': file('A.als', data), Backup: Object.fromEntries([copy('A', 1), copy('A', 2), copy('Lost', 1), copy('Lost', 3)]) })))
  await quiet()
  assert.equal(rows.length, 2)
  assert.equal(row('A').copies, 2)
  assert.deepEqual([row('Lost [2021-03-03 123456]').copy, row('Lost [2021-03-03 123456]').copies], [false, 1])
  sets.readCopies()
  await quiet()
  assert.equal(rows.length, 5)
  assert.equal(rows.filter((one) => one.copy && one.read).length, 3)
})

test('a second folder brings missing recordings, and no set twice', async () => {
  const sets1 = folder('Sets', { 'A Project': { 'A.als': file('A.als', set([['D:/Drums/kick.wav', 5]])) } })
  const { rows, row, sets, quiet } = table()
  await sets.look(walk(sets1))
  await quiet()
  assert.equal(row('A').missing, 1)
  await sets.look(walk(sets1))
  await sets.look(walk(folder('Drums', { 'kick.wav': file('kick.wav', 'sound') })))
  await quiet()
  assert.equal(rows.length, 1)
  assert.deepEqual([row('A').there, row('A').missing], [1, 0])
})

test('a file of another project is not taken for one that is missing', async () => {
  const wanted = 'K:/Old/A Project/Samples/Imported/kick.wav'
  const { rows, row, sets, quiet } = table()
  await sets.look(
    walk(
      folder('Sets', {
        'A renamed': { 'A.als': file('A.als', set([[wanted, 0]])) },
        'C renamed': { 'C.als': file('C.als', set([[wanted, 0]])), Samples: { Imported: { 'kick.wav': file('kick.wav', 'its own') } } },
        'B Project': { 'B.als': file('B.als', set([[wanted, 9]])), Samples: { Imported: { 'kick.wav': file('kick.wav', 'others') } } },
      }),
    ),
  )
  await quiet()
  assert.deepEqual([row('A').there, row('C').there, row('B').there], [0, 1, 1])
  // The usual import asks the same list, with only the file of the set.
  const ask = async (name) => {
    const { file: opened } = await sets.open(rows.indexOf(row(name)))
    const unsure = []
    const [found] = await sets.search([{ path: wanted, size: 0 }], { set: opened, onUnsure: (_, place) => unsure.push(place) })
    return found ? await found.text() : unsure[0]
  }
  assert.equal(await ask('C'), 'its own')
  assert.match(await ask('A'), /^Sets\/. (renamed|Project)\/Samples\/Imported$/)
})

test('a folder that cannot be read is left out', async () => {
  const bad = { kind: 'directory', name: 'Bad', values: () => ({ [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(new DOMException('No', 'NotAllowedError')) }) }) }
  const root = { name: 'Sets', async *values() { yield bad; yield { kind: 'file', name: 'A.als' } } }
  const names = []
  for await (const one of walk(root)) names.push(one.name)
  assert.deepEqual(names, ['A.als'])
})

test('the companion lists the sets of the computer and says which recordings are there', async () => {
  const data = set([['E:/Gone/A Project/Samples/kick.wav', 0], ['D:/Audio/snare.wav', 0], ['K:/none.wav', 0]])
  const disk = { 'D:/Sets/A Project/A.als': data, 'D:/Sets/A Project/Samples/kick.wav': 'x', 'D:/Audio/snare.wav': 'x' }
  const companion = {
    sets: true,
    files: true,
    async findSets(onFiles) {
      onFiles([{ path: 'D:/Sets/A Project/A.als', size: data.length, time: 1e12 }])
    },
    stopSets: async () => {},
    async file(path) {
      if (!(path in disk)) throw Error('there is no such audio file')
      const own = new File([disk[path]], path.split('/').at(-1))
      return { name: own.name, size: own.size, arrayBuffer: () => own.arrayBuffer() }
    },
  }
  const { row, sets, quiet } = table({ companion: () => companion })
  await sets.lookOnComputer()
  await quiet()
  assert.deepEqual([row('A').folder, row('A').there, row('A').missing], ['D:/Sets/A Project', 2, 1])
})
