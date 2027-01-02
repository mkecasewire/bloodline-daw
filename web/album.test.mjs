import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { albumFiles, assemble, coverNote, createAlbumPanel, readTrack } from './album.js'
import { Engine } from './engine.js'
import { instantiate, lend, pull } from './wasm.js'
import { convertChannels, tagsOf } from './wav.js'

const module = await WebAssembly.compile(await readFile(process.env.ALBUM_ENGINE || new URL('../dist/engine.wasm', import.meta.url)))
const rate = 48000
const track = (title, seconds = 0) => ({ title, seconds, trim: 0 })

function signal(frames, sample) {
  const blocks = []
  for (let at = 0; at < frames; at += 4096) {
    const left = Float32Array.from({ length: Math.min(4096, frames - at) }, (_, i) => sample(at + i))
    blocks.push([left, left.slice()])
  }
  return { blocks, frames }
}

test('order, exact pause, blend across blocks, tagged WAVs and the continuous copy', async () => {
  const tracks = [track('C', 3 / rate), track('A', -5 / rate), track('B')]
  const album = { name: 'Test', artist: 'Ada', tracks, format: 'wav', long: true }
  const stop = new AbortController().signal
  const files = albumFiles(album, stop)
  const starts = []
  const audio = []
  await assemble(album, module, stop, ({ title }) => signal(4098, () => title === 'B' ? 0.25 : 0.125), async row => {
    starts.push(row.start)
    for (const [left] of row.mix.blocks) audio.push(...left)
    await files.add(row)
  })
  assert.deepEqual(starts, [0, 4101, 8194])
  assert.deepEqual(audio.slice(4097, 4102), [0.125, 0, 0, 0, 0.125])
  assert.deepEqual(audio.slice(8194, 8199), [0.125, 0.15625, 0.1875, 0.21875, 0.25])
  const made = files.finish()
  assert.deepEqual(made.map(f => f.name), ['01 C.wav', '02 A.wav', '03 B.wav', 'Test.wav', 'Test.cue'])
  const whole = new DataView(await made[3].blob.arrayBuffer())
  assert.equal(whole.getUint32(40, true), audio.length * 6)
  assert.equal(whole.getUint32(4, true), whole.byteLength - 8)
  assert.match(await made[0].blob.text(), /IART.*Ada/s)
  assert.match(await made[4].blob.text(), /TRACK 03 AUDIO\s+TITLE "B"\s+INDEX 01 00:00:13/)
})

test('Even out lowers a loud song, leaves a quiet one quieter, limits peaks and writes FLAC', async () => {
  const tracks = [track('loud'), track('quiet'), { ...track('peak'), trim: 12 }]
  const album = { name: 'Pair', artist: 'Ada', format: 'flac', tracks, even: true }
  const stop = new AbortController().signal
  const files = albumFiles(album, stop)
  const measured = []
  const read = t => signal(rate, i => i === 1000 && t.title === 'peak' ? 1.1 : (t.title === 'loud' ? 0.7 : 0.01) * Math.sin(i * Math.PI / 24))
  await assemble(album, module, stop, read, async row => {
    measured.push(row.stats)
    if (row.index === 0) await files.add(row)
  })
  const [loud, quiet, peak] = measured
  assert.ok(loud.before > -10 && Math.abs(loud.after + 16) < 0.1)
  assert.ok(Math.abs(quiet.after - quiet.before - 6) < 0.1 && quiet.after < loud.after)
  assert.ok(peak.peak < -1 && peak.peak > -1.2)
  const [flac] = files.finish()
  assert.match(await flac.blob.slice(0, 300).text(), /^fLaC.*TRACKNUMBER=1/s)
})

test('a lost recording stops the export with the affected title', async () => {
  const host = { store: { wholeSong: async () => ({ missing: 1 }) } }
  const stop = new AbortController().signal
  await assert.rejects(assemble({ tracks: [track('Lost')] }, module, stop,
    (t, engine) => readTrack(t, host, engine, stop), assert.fail), /Lost.*recording is missing/)
})

test('a song with a finished stretched clip is read, and one whose stretch was deleted is not called incomplete', async () => {
  const x = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url))))
  const encode = value => new TextEncoder().encode(value)
  const loadInto = (h, json) => !!lend(x, [json], (ptr, n) => x.app_load(h, ptr, n))
  const h = x.open_surface(800, 600, 0)
  const save = () => pull(x, Uint8Array, (ptr, n) => x.app_save(h, ptr, n))
  const tone = (value, seconds) => ({ rate, channels: [new Float32Array(seconds * rate).fill(value)] })
  const recording = tone(0.125, 2)
  const id = lend(x, [encode('Tone')], (name, n) => x.app_import_begin(h, name, n, rate, 1, 2 * rate))
  lend(x, recording.channels, (ptr, n) => x.app_import_feed(h, id, ptr, n, ptr, n))
  assert.ok(x.app_import_end(h, 1, -1, -1))
  const json = JSON.parse(new TextDecoder().decode(save()))
  json.project.clips[0].tempo = 60
  json.project.credits = { artist: 'Ada', people: [{ name: 'Grace', wrote: true, produced: false, sang: false, mixed: false, played: '' }],
    isrc: 'de-a1b-26-00001', iswc: '', copyright: '', samples: [], in_copies: true }
  json.project.bpm = 120
  assert.ok(loadInto(h, encode(JSON.stringify(json))))
  const [stretched] = pull(x, Float64Array, (ptr, n) => x.app_stretch_next(h, ptr, n))
  assert.ok(x.app_stretch_done(h, stretched, rate))

  const samples = new Map([[id, recording], [stretched, tone(0.25, 1)]])
  const song = { json: save(), missing: 0 }
  const host = {
    x, loadInto,
    withHiddenApp(use) {
      const app = x.open_surface(1, 1, 0)
      try { return use(app) } finally { x.close_surface(app) }
    },
    store: { wholeSong: async (_, version, name, { includeRenders } = {}) =>
      ({ ...song, samples: new Map([...samples].filter(([key]) => includeRenders || key === id)) }) },
  }
  const stop = new AbortController().signal
  const read = () => readTrack(track('Stretched'), host, new Engine(module, rate), stop)
  const { blocks, tags } = await read()
  assert.deepEqual([tags.isrc, tags.artist, tags.composer], ['DEA1B2600001', 'Ada', 'Grace'])
  // The clip plays the stretched audio: twice as loud as the recording.
  assert.ok(Math.abs(blocks[5][0][0] / 0.25 - 1) < 0.01, String(blocks[5][0][0]))
  samples.delete(stretched)
  await assert.rejects(read(), /stretched clips as a WAV first/)
})

test('each file carries the ISRC and the credits of its own song', async () => {
  const stop = new AbortController().signal
  const tags = { artist: 'Ada', composer: 'Grace', isrc: 'DEA1B2600001', title: 'Another name', album: 'Another album' }
  const album = { name: 'Test', artist: '', tracks: [track('One'), track('A file')], format: 'flac', long: true }
  const files = albumFiles(album, stop)
  await assemble(album, module, stop, ({ title }) => ({ ...signal(4096, () => 0.1), ...(title === 'One' && { tags }) }), row => files.add(row))
  const [one, other, , cue] = await Promise.all(files.finish().map(({ blob }) => blob.text()))
  for (const line of ['TITLE=One', 'ALBUM=Test', 'ARTIST=Ada', 'COMPOSER=Grace', 'ISRC=DEA1B2600001', 'TRACKNUMBER=1']) assert.ok(one.includes(line), line)
  assert.doesNotMatch(other, /ISRC|ARTIST/)
  assert.match(cue, /TITLE "One"\s+ISRC DEA1B2600001\s+INDEX 01/)
})

test('a recording at another rate is brought to that of the album with the better filter', async () => {
  const x = instantiate(module)
  const channels = [Float32Array.from({ length: 4410 }, (_, i) => Math.sin(2 * i))]
  // One device sample, recording 1.
  const plan = new Float64Array(200)
  plan[11] = plan[20] = 1
  const host = { x, withHiddenApp: () => ({ plan }), store: { wholeSong: async () => ({ missing: 0, samples: new Map([[1, { rate: 44100, channels }]]) }) } }
  let written
  // It has enough once it has heard the recording.
  const engine = { x, begin: () => true, write: (id, at, parts) => { written = parts[0].slice(); throw Error('enough') } }
  await assert.rejects(readTrack(track('Old'), host, engine, new AbortController().signal), /enough/)
  assert.deepEqual(written, (await convertChannels(x, channels, 44100, rate))[0])
})

test('stopping inside a read neither publishes the song nor starts the next one', async () => {
  const job = new AbortController()
  let reads = 0
  await assert.rejects(assemble({ tracks: [track('One'), track('Two')] }, module, job.signal, () => {
    reads++
    job.abort()
    return signal(8, () => 0)
  }, assert.fail), { name: 'AbortError' })
  assert.equal(reads, 1)
})

test('twelve songs wait for each encoder and retain only an independent overlap', async () => {
  const tracks = Array.from({ length: 12 }, (_, i) => track(String(i), -10 / rate))
  let released = 0
  await assemble({ tracks }, module, new AbortController().signal, t => {
    assert.equal(Number(t.title), released)
    return signal(4096, () => 0.25)
  }, async ({ mix, index }) => {
    assert.equal(mix.blocks[0][0][0], 0.25)
    await Promise.resolve()
    // Reuse of the previous song's buffer must not corrupt the pending blend.
    for (const side of mix.blocks[0]) new Float32Array(side.buffer).fill(0)
    released++
    assert.equal(index + 1, released)
  })
  assert.equal(released, 12)
})

test('MP3 files are numbered, and a player finds their exact length', async (t) => {
  const { fetch } = globalThis
  t.after(() => { globalThis.fetch = fetch })
  globalThis.fetch = async () => new Response(await readFile(new URL('../dist/mp3.wasm', import.meta.url)))
  const album = { name: 'Pair', artist: 'Ada', format: 'mp3', tracks: [track('One')] }
  const stop = new AbortController().signal
  const files = albumFiles(album, stop)
  await assemble(album, module, stop, () => signal(rate, i => 0.1 * Math.sin(i * Math.PI / 24)), row => files.add(row))
  const [{ name, blob }] = files.finish()
  assert.equal(name, '01 One.mp3')
  const file = Buffer.from(await blob.arrayBuffer())
  const info = file.indexOf('Info')
  assert.ok(info > 0 && file.subarray(0, info).includes('TRCK'))
  const cut = file.readUIntBE(info + 141, 3)
  assert.equal(file.readUInt32BE(info + 8) * 1152 - (cut >> 12) - (cut & 4095), rate)
})

test('a WAV, FLAC and MP3 hold the copyright line of Credits, or that of Details if there is one', async () => {
  const x = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url))))
  const h = x.open_surface(800, 600, 0)
  const json = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, n) => x.app_save(h, ptr, n))))
  const stop = new AbortController().signal
  const credits = { artist: '', people: [], isrc: '', iswc: '', copyright: '2026 Zoe', samples: [], in_copies: true }
  for (const [details, line, other] of [[undefined, '2026 Zoe', '2025 Bo'], [{ copyright: '2025 Bo' }, '2025 Bo', '2026 Zoe']]) {
    const song = new TextEncoder().encode(JSON.stringify({ ...json, project: { ...json.project, credits, details } }))
    assert.ok(lend(x, [song], (ptr, n) => x.app_load(h, ptr, n)))
    const tags = tagsOf(JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, n) => x.app_export_settings(h, ptr, n)))))
    for (const format of ['wav', 'flac', 'mp3']) {
      const album = { name: 'Test', artist: '', tracks: [track('One')], format }
      const files = albumFiles(album, stop)
      await assemble(album, module, stop, () => ({ ...signal(4096, () => 0.1), tags }), row => files.add(row))
      // ID3 has two bytes for each character.
      const text = Buffer.from(await files.finish()[0].blob.arrayBuffer()).toString('latin1').replaceAll('\0', '')
      assert.ok(text.includes(line) && !text.includes(other), format)
    }
  }
})

test('a cover that is not square is explained', () => {
  assert.match(coverNote({ width: 1000, height: 600 }), /square picture, usually 3000 × 3000/)
  assert.equal(coverNote({ width: 1000, height: 1000 }) + coverNote(), '')
})

test('a choice made while the kept album is read does not write an empty list over it', async (t) => {
  const kept = { name: 'Mine', picture: { width: 9, height: 9 }, cover: 'mine.png', format: 'wav', tracks: [{ id: 4, title: 'One' }, { id: 5, title: 'Two' }] }
  let list = kept
  const request = (result) => { const r = { result }; queueMicrotask(() => r.onsuccess?.()); return r }
  const db = { close() {}, transaction: () => ({ objectStore: () => ({ get: () => request(list), put: (next) => { list = next } }) }) }
  const before = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: { open: () => request(db) } })
  t.after(() => before ? Object.defineProperty(globalThis, 'indexedDB', before) : delete globalThis.indexedDB)

  // The list as the app has it: empty until it is handed over.
  let shown = { name: '', format: 'flac', tracks: [] }
  let go
  const reading = new Promise((done) => { go = done })
  const panel = createAlbumPanel({
    store: { songs: async () => [], readSong: () => reading },
    app: { plan: () => shown, tell(news) { if (news.replace) shown = { ...news, tracks: news.tracks.map((x) => ({ ...x })) } } },
  })
  const opened = panel.perform(0)
  await new Promise((done) => setTimeout(done, 5))
  await panel.perform(7)
  assert.equal(list, kept)
  go(null)
  await opened
  await panel.perform(7)
  assert.deepEqual([list.name, list.cover, list.picture, list.tracks.map((x) => x.title)], ['Mine', 'mine.png', kept.picture, ['One', 'Two']])
})
