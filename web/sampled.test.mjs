// Run with: node --test web/sampled.test.mjs. The tests that play need dist/app.wasm and dist/engine.wasm.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Engine } from './engine.js'
import { holdsInstrument, loadSampled, MAX_AUDIO, openZip, readHeader, readInstrument, readSf2 } from './sampled.js'
import { chunks, instantiate, lend, planSamples, pull } from './wasm.js'

const RATE = 48000
const LOW = 20000 // frames at 24 kHz
const text = (s) => new TextEncoder().encode(s)

const named = (path, parts) => {
  const file = new File([].concat(parts), path.split('/').at(-1))
  if (path.includes('/')) Object.defineProperty(file, 'webkitRelativePath', { value: path })
  return file
}

function join(...parts) {
  const out = new Uint8Array(parts.reduce((n, x) => n + x.byteLength, 0))
  let at = 0
  for (const x of parts) {
    out.set(x instanceof Uint8Array ? x : new Uint8Array(x.buffer, x.byteOffset, x.byteLength), at)
    at += x.byteLength
  }
  return out
}

const u16 = (...values) => Uint16Array.from(values)
const chunk = (id, body) => join(text(id), Uint32Array.of(body.byteLength), body, new Uint8Array(body.byteLength % 2))
const label = (name) => join(text(name), new Uint8Array(20 - name.length))
const tone = (hz, level, rate, frames) => Int16Array.from({ length: frames }, (_, i) => Math.round(32767 * level * Math.sin((2 * Math.PI * hz * i) / rate)))

// Four tones: two keys, each soft and loud. The pitch tells which one plays.
const TONES = [300, 500, 700, 900]
const REGIONS = [[0, 59, 0, 63], [0, 59, 64, 127], [60, 127, 0, 63], [60, 127, 64, 127]]

/** The checksum of an Ogg page, whose own place in the page counts as 0. */
function pageSum(page) {
  let sum = 0
  page.forEach((byte, i) => {
    sum ^= (i >= 22 && i < 26 ? 0 : byte) << 24
    for (let bit = 0; bit < 8; bit++) sum = (sum << 1) ^ (sum < 0 ? 0x04c11db7 : 0)
  })
  return sum >>> 0
}

/** An Ogg page. `ends` is how many frames there are up to its end. */
function oggPage(flags, number, ends, body) {
  const sizes = [...Array(Math.floor(body.length / 255)).fill(255), body.length % 255]
  const page = join(text('OggS'), Uint8Array.of(0, flags), Uint32Array.of(ends, 0, 7, number, 0), Uint8Array.of(sizes.length, ...sizes), body)
  new DataView(page.buffer).setUint32(22, pageSum(page), true)
  return page
}

/** Pages as in an SF3 file, except that they hold plain samples: Node cannot decode Vorbis. `EXTRA` frames fill the last block. */
const EXTRA = 100
function ogg(samples, rate) {
  const head = join(Uint8Array.of(1), text('vorbis'), new Uint8Array(4), Uint8Array.of(1), Uint32Array.of(rate), new Uint8Array(14))
  const all = join(samples, new Int16Array(EXTRA).fill(20000))
  const pages = [oggPage(2, 0, 0, head)]
  for (let at = 0; at < all.length; at += 60000) {
    const last = at + 60000 >= all.length
    pages.push(oggPage(last ? 4 : 0, pages.length, last ? samples.length : at / 2 + 30000, all.subarray(at, at + 60000)))
  }
  return join(...pages)
}

/** An SF2 file with two sounds. The first plays the four tones at 24 kHz, the second one that must not be loaded. */
function sf2({ frames = LOW, packed = false, own = 24000, late = 0, bank = 0 } = {}) {
  const gap = packed ? 0 : 46
  const sounds = [...TONES, 1500].map((hz) => tone(hz, 0.5, 24000, frames))
  const pages = packed ? sounds.map((data) => ogg(data, own)) : []
  const smpl = packed ? join(...pages) : join(...sounds.flatMap((data) => [data, new Int16Array(gap)]))
  const presets = ['Test Keys', 'Other']
  const phdr = join(...[...presets, 'EOP'].map((name, i) => join(label(name), u16(i, bank, i), new Uint8Array(12))))
  const pbag = u16(0, 0, 1, 0, 2, 0)
  const pgen = u16(41, 0, 41, 1, 0, 0)
  const inst = join(...['Keys', 'Other', 'EOI'].map((name, i) => join(label(name), u16([0, 4, 5][i]))))
  const igen = []
  const ibag = []
  const zone = (sample, [k0, k1, v0, v1]) => {
    ibag.push(igen.length / 2, 0)
    // Key and velocity ranges, fixed pitch, loop always, the recording.
    igen.push(43, k0 | (k1 << 8), 44, v0 | (v1 << 8), 56, 0, 54, 1, 53, sample)
  }
  REGIONS.forEach((region, i) => zone(i, region))
  zone(4, [0, 127, 0, 127])
  ibag.push(igen.length / 2, 0)
  igen.push(0, 0)
  const shdr = [...sounds, null].map((_, i) => {
    if (packed) {
      // Places count in bytes, and the loop from the start of the recording.
      const at = pages.slice(0, i).reduce((n, x) => n + x.length, 0)
      const end = at + (pages[i]?.length ?? 0) - 1 + late
      return join(label(`s${i}`), Uint32Array.of(at, end, 2400, 2400 + 12000, 24000), Uint8Array.of(60, 0), u16(0, 0x11))
    }
    const at = i * (frames + gap)
    // Loops hold whole cycles of every tone.
    return join(label(`s${i}`), Uint32Array.of(at, at + frames, at + 2400, at + 2400 + 12000, 24000), Uint8Array.of(60, 0), u16(0, 1))
  })
  const body = join(
    text('sfbk'),
    chunk('LIST', join(text('INFO'), chunk('ifil', u16(packed ? 3 : 2, 1)))),
    chunk('LIST', join(text('sdta'), chunk('smpl', smpl))),
    chunk('LIST', join(text('pdta'), chunk('phdr', phdr), chunk('pbag', pbag), chunk('pmod', new Uint8Array(10)), chunk('pgen', pgen),
      chunk('inst', inst), chunk('ibag', Uint16Array.from(ibag)), chunk('imod', new Uint8Array(10)), chunk('igen', Uint16Array.from(igen)), chunk('shdr', join(...shdr)))),
  )
  return chunk('RIFF', body)
}

function wav(samples, rate, loop) {
  const format = join(u16(1, 1), Uint32Array.of(rate, rate * 2), u16(2, 16))
  const smpl = loop ? [chunk('smpl', Uint32Array.of(0, 0, 0, 60, 0, 0, 0, 1, 0, 0, 0, loop[0], loop[1] - 1, 0, 0))] : []
  return chunk('RIFF', join(text('WAVE'), chunk('fmt ', format), chunk('data', samples), ...smpl))
}

const SFZ = `// made by the test
<control> default_path=../Samples/
<global> pitch_keytrack=0 loop_mode=loop_continuous
<group> hikey=59
<region> hivel=63 sample=t0.wav
<region> lovel=64 sample=T1.WAV
<group> lokey=60
<region> hivel=63 sample=t2.wav
<region> lovel=64 sample=t3.wav
`

/** The same four tones as a folder, with a file that no zone plays. */
const sfzFolder = () => [
  named('Keys/Programs/Keys.sfz', text(SFZ)),
  ...TONES.map((hz, i) => named(`Keys/Samples/t${i}.wav`, wav(tone(hz, 0.5, 24000, LOW), 24000, [2400, 14400]))),
  named('Keys/Samples/unused.wav', wav(tone(50, 0.5, 24000, LOW), 24000)),
]

/** Decodes the WAVs above as a browser does: to its own rate, twice as high. */
async function decode(file) {
  const { rate, frames } = await readHeader(file)
  const words = new Int16Array((await file.arrayBuffer()).slice(44, 44 + 2 * frames))
  assert.equal(rate * 2, RATE)
  const at = (i) => (words[Math.min(i, frames - 1)] ?? 0) / 32768
  return { rate: RATE, channels: [Float32Array.from({ length: frames * 2 }, (_, i) => (at(i >> 1) + at((i + 1) >> 1)) / 2)] }
}

const load = async (name) => WebAssembly.compile(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))

/** The built app with what web/main.js connects to it. */
async function openApp() {
  const x = instantiate(await load('app'))
  const handle = x.open_surface(1440, 900, 0)
  const store = new Map()
  const read = (Type, name, ...args) => pull(x, Type, (ptr, length) => x[name](handle, ...args, ptr, length))
  const app = {
    x, handle, store,
    json: () => read(Uint8Array, 'app_save'),
    samples: () => JSON.parse(new TextDecoder().decode(app.json())).samples,
    plan: () => read(Float64Array, 'app_plan', 0),
    open: ({ name, kind, data, frames }) => lend(x, [text(name), data], (...slices) => x.app_sampled_open(handle, kind, ...slices, frames)),
    song: {
      rate: RATE,
      decode,
      needs() {
        const json = read(Uint8Array, 'app_sampled_needs')
        return json.length ? JSON.parse(new TextDecoder().decode(json)) : null
      },
      async add(name, { rate, channels }) {
        const id = lend(x, [text(name)], (ptr, length) => x.app_import_begin(handle, ptr, length, rate, channels.length, channels[0].length))
        assert(id)
        for (const { parts } of chunks(channels)) lend(x, [parts[0], parts[1] ?? parts[0]], (...slices) => assert(x.app_import_feed(handle, id, ...slices)))
        return id
      },
      cancel: (id) => x.app_import_cancel(handle, id),
      store: (id, sample) => store.set(id, sample),
      twin: (id, after) => x.app_sampled_twin(handle, id, after),
      read: async (id) => store.get(id),
      finish: (ids, about) => lend(x, [ids, about], (...slices) => x.app_sampled_add(handle, ...slices)),
      progress() {},
    },
  }
  return app
}

/** Plays a key by hand on the first track and returns the left side once it is steady. */
async function hear(app, key, velocity, block = 128) {
  const engine = new Engine(await load('engine'), RATE)
  const plan = app.plan()
  for (const id of planSamples(plan)) {
    const { rate, channels } = app.store.get(id)
    // The page converts recordings to the engine's rate.
    const parts = channels.map((data) => (rate === RATE ? data : Float32Array.from({ length: (data.length * RATE) / rate }, (_, i) => {
      const at = (i * rate) / RATE
      const next = data[Math.min(Math.floor(at) + 1, data.length - 1)]
      return data[Math.floor(at)] + (next - data[Math.floor(at)]) * (at % 1)
    })))
    assert(engine.begin(id, parts.length, parts[0].length))
    for (const { at, parts: some } of chunks(parts)) assert(engine.write(id, at, some))
  }
  assert.equal(engine.plan(plan), 0)
  assert(engine.x.bl_live(engine.handle, plan[20], key, velocity, true))
  const out = new Float32Array(RATE * 2)
  for (let at = 0; at < out.length; at += block) {
    const n = Math.min(block, out.length - at)
    engine.render(n)
    out.set(engine.left, at)
  }
  return out
}

/** The pitch of a tone, from how often it rises through zero in a second. */
function pitch(data) {
  let rises = 0
  for (let i = data.length - RATE; i < data.length; i++) if (data[i - 1] < 0 && data[i] >= 0) rises++
  return rises
}

async function checkTones(app) {
  for (const [i, [key, velocity]] of [[48, 0.2], [48, 0.9], [72, 0.2], [72, 0.9]].entries()) {
    // Long after the recording's own end, so the loop is heard too.
    assert.ok(Math.abs(pitch(await hear(app, key, velocity)) - TONES[i]) <= 2, `tone ${i}`)
  }
}

test('an SF2 file plays by key and loudness, and only its recordings for that sound are stored', async () => {
  const app = await openApp()
  const found = await readInstrument([named('test.sf2', sf2())])
  assert.ok(found.data.length < 2000)
  assert(app.open(found))
  // Two sounds, so nothing loads before one is chosen. The first row is the first program.
  assert.equal(app.song.needs(), null)
  const step = steps(app)
  step.click(720, step.top + 74 + 12)
  await loadSampled(found.source, app.song)
  assert.deepEqual(app.samples().map((s) => [s.name, s.rate, s.frames]), TONES.map((_, i) => [`Test Keys: s${i}`, 24000, LOW]))
  await checkTones(app)
  // The song opens in another app with the same instrument.
  const other = await openApp()
  assert(lend(other.x, [app.json()], (...slice) => other.x.app_load(other.handle, ...slice)))
  assert.deepEqual(planSamples(other.plan()), planSamples(app.plan()))
  assert.deepEqual(app.plan().subarray(20), other.plan().subarray(20))
})

test('a drum kit of a SoundFont names its keys as General MIDI has them, and another sound does not', async () => {
  for (const [bank, count] of [[128, 47], [0, 0]]) {
    const app = await openApp()
    const found = await readInstrument([named('test.sf2', sf2({ bank }))])
    assert(app.open(found))
    const step = steps(app)
    step.click(720, step.top + 74 + 12)
    await loadSampled(found.source, app.song)
    const names = JSON.parse(new TextDecoder().decode(app.json())).project.tracks[0].instrument.key_names ?? []
    assert.equal(names.length, count)
    if (count) assert.equal(names[1].name, 'Bass drum')
  }
})

/** Sends pointer events to the app's surface. */
function steps({ x, handle }) {
  const header = x.blood_alloc(128, 16) >>> 0
  let now = 0n
  const send = (kind, a = 0, b = 0) => assert(x.step_surface(handle, (now += 16_666_667n), kind, 0, a, b, header, 32))
  send(1)
  return {
    top: (900 - (118 + 2 * 24)) / 2,
    click(px, py) {
      send(1)
      for (const kind of [3, 4, 5]) send(kind, px * 16, py * 16)
      send(1)
    },
  }
}

/** Stands for the decoder of a browser: it gives the whole last block, and checks what it got. */
async function decodeOgg(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const view = new DataView(bytes.buffer)
  const found = []
  for (let at = 0; at < bytes.length;) {
    const parts = bytes[at + 26]
    const body = at + 27 + parts
    const next = bytes.subarray(at + 27, body).reduce((n, x) => n + x, body)
    assert.equal(view.getUint32(at + 22, true), pageSum(bytes.subarray(at, next)), 'the checksum of a page')
    // Chrome drops frames of short recordings at the mark for the end.
    assert.equal(bytes[at + 5] & 4, 0)
    if (at) found.push(bytes.slice(body, next))
    at = next
  }
  const words = new Int16Array(join(...found).buffer)
  const rate = view.getUint32(40, true)
  return { rate, channels: [Float32Array.from(words, (x) => x / 32768)] }
}

test('the made-up Ogg pages have the checksums of real ones', async () => {
  const file = await readFile(new URL('../tools/tone.sf3', import.meta.url))
  const at = file.indexOf('OggS')
  const end = at + 28 + file[at + 27]
  assert.equal(file.readUInt32LE(at + 22), pageSum(file.subarray(at, end)))
})

test('an SF3 file plays like the SF2 file it was made from, with its loops', async () => {
  const plain = await openApp()
  const compressed = await openApp()
  for (const [app, options] of [[plain, {}], [compressed, { packed: true }]]) {
    const found = await readInstrument([named(options.packed ? 'test.sf3' : 'test.sf2', sf2(options))])
    assert(app.open(found))
    const step = steps(app)
    step.click(720, step.top + 74 + 12)
    await loadSampled(found.source, { ...app.song, decode: decodeOgg })
  }
  assert.deepEqual(compressed.samples().map((s) => [s.name, s.rate, s.frames]), TONES.map((_, i) => [`Test Keys: s${i}`, 24000, LOW]))
  for (const [key, velocity] of [[48, 0.2], [72, 0.9]]) assert.deepEqual(await hear(compressed, key, velocity), await hear(plain, key, velocity))
})

test('an SF3 file counts in the rate of its tables, and its ends may lie a byte late', async () => {
  const app = await openApp()
  const found = await readInstrument([named('test.sf3', sf2({ packed: true, own: 48000, late: 1 }))])
  assert(app.open(found))
  const step = steps(app)
  step.click(720, step.top + 74 + 12)
  await loadSampled(found.source, { ...app.song, decode: decodeOgg })
  assert.deepEqual(app.samples().map((s) => [s.rate, s.frames]), TONES.map(() => [24000, LOW]))
  await checkTones(app)
})

test('an SF3 file that the browser cannot decode, or too large for memory, says so', async () => {
  const app = await openApp()
  const found = await readInstrument([named('test.sf3', sf2({ packed: true }))])
  const choose = () => {
    assert(app.open(found))
    const step = steps(app)
    step.click(720, step.top + 74 + 12)
  }
  choose()
  await assert.rejects(loadSampled(found.source, { ...app.song, decode: async () => Promise.reject(Error('no')) }), /compressed \(Ogg Vorbis\), and this browser cannot read them/)
  assert.deepEqual(app.samples(), [])
  choose()
  // The length is in the last page of each recording, so nothing is decoded to find out.
  let decoded = 0
  const huge = { ...app.song, rate: 1e9, decode: async () => decoded++ }
  await assert.rejects(loadSampled(found.source, huge), /was not loaded: its recordings need about \d+ MB/)
  assert.equal(decoded, 0)
})

test('a damaged recording of an SF3 file is left out, and the others play', async () => {
  const app = await openApp()
  const file = sf2({ packed: true })
  // The first recording is no Ogg file any more.
  file[Buffer.from(file).indexOf('OggS')] = 0
  const found = await readInstrument([named('test.sf3', file)])
  assert(app.open(found))
  const step = steps(app)
  step.click(720, step.top + 74 + 12)
  await loadSampled(found.source, { ...app.song, decode: decodeOgg })
  assert.deepEqual(app.samples().map((s) => s.name), [1, 2, 3].map((i) => `Test Keys: s${i}`))
})

test('an SFZ folder plays by key and loudness with the loops of its recordings', async () => {
  const app = await openApp()
  const found = await readInstrument(sfzFolder())
  assert(app.open(found))
  await loadSampled(found.source, app.song)
  assert.deepEqual(app.samples().map((s) => s.name), ['Keys: t0', 'Keys: T1', 'Keys: t2', 'Keys: t3'])
  await checkTones(app)
  const blocks = await Promise.all([128, 1, 7, 64, 4096].map((block) => hear(app, 72, 0.9, block)))
  for (const other of blocks.slice(1)) assert.deepEqual(other, blocks[0])
})

test('the same instrument on two tracks is stored once', async () => {
  const app = await openApp()
  for (let i = 0; i < 2; i++) {
    const found = await readInstrument(sfzFolder())
    assert(app.open(found))
    await loadSampled(found.source, app.song)
  }
  assert.equal(app.samples().length, 4)
  assert.equal(app.store.size, 4)
})

test('a refused, cancelled or failed load leaves the song as it was', async () => {
  const app = await openApp()
  const before = app.json()
  for (const change of [{ finish: () => false }, { add: async () => Promise.reject(Error('full')) }, { rate: 1e9 }]) {
    const found = await readInstrument(sfzFolder())
    assert(app.open(found))
    await loadSampled(found.source, { ...app.song, ...change }).catch((error) => assert.match(error.message, /full|MB of memory/))
    const now = JSON.parse(new TextDecoder().decode(app.json()))
    assert.deepEqual(now.samples, [])
    assert.deepEqual(now.project.tracks, JSON.parse(new TextDecoder().decode(before)).project.tracks)
  }
  let asked = 0
  const found = await readInstrument(sfzFolder())
  assert(app.open(found))
  await loadSampled(found.source, { ...app.song, needs: () => (asked++ < 2 ? app.song.needs() : null) })
  assert.deepEqual(app.samples(), [])
})

test('an instrument without its recordings, or too large for memory, says so before it loads', async () => {
  const app = await openApp()
  const found = await readInstrument(sfzFolder().slice(0, 1))
  assert(app.open(found))
  await assert.rejects(loadSampled(found.source, app.song), /are not in the selection/)
  const loaded = []
  const song = { ...app.song, needs: () => ({ name: 'Big', recordings: [{ name: 'a', at: 0, rate: 44100, frames: MAX_AUDIO }] }), add: async () => loaded.push(1) }
  await assert.rejects(loadSampled({ file: named('big.sf2', sf2()) }, song), /Big was not loaded: its recordings need about \d+ MB/)
  assert.deepEqual(loaded, [])
})

test('damaged files are refused without a trap', async () => {
  const app = await openApp()
  const good = sf2({ frames: 2400 })
  await assert.rejects(readSf2(named('a.sf2', text('MZ this is no sound font'))), /not an SF2 file/)
  await assert.rejects(readSf2(named('a.sf2', good.slice(0, good.length / 2))), /ends too early/)
  const step = steps(app)
  let refused = 0
  // Every part of the tables in turn, with values that point far away.
  for (let at = 40; at < good.length; at += at < 48 || at > good.length - 1200 ? 3 : 997) {
    const bad = good.slice()
    bad[at] = 255
    try {
      const found = await readInstrument([named('a.sf2', bad)])
      if (!app.open(found)) refused++
      else step.click(720, step.top + 74 + 12)
      await loadSampled(found.source, { ...app.song, finish: () => false })
    } catch (error) {
      assert.ok(!(error instanceof WebAssembly.RuntimeError), error.stack)
      refused++
    }
  }
  assert.ok(refused > 0)
  for (const broken of ['<region> sample=', '<region> sample=../../x.wav', '#include "a.sfz"', '\0\xff<region']) {
    const found = await readInstrument([named('a/a.sfz', Uint8Array.from(broken, (c) => c.charCodeAt(0)))])
    app.open(found)
    assert.equal(app.song.needs(), null)
  }
  assert.deepEqual(app.samples(), [])
})

test('a damaged SF3 file is refused without a trap', async () => {
  const app = await openApp()
  const good = sf2({ frames: 2400, packed: true })
  const step = steps(app)
  for (let at = 20; at < good.length; at += at > good.length - 1200 ? 3 : 499) {
    const bad = good.slice()
    bad[at] = 255
    try {
      const found = await readInstrument([named('a.sf3', bad)])
      if (app.open(found)) step.click(720, step.top + 74 + 12)
      await loadSampled(found.source, { ...app.song, decode: async () => ({ rate: RATE, channels: [new Float32Array(4800)] }), finish: () => false })
    } catch (error) {
      assert.ok(!(error instanceof WebAssembly.RuntimeError) && !(error instanceof RangeError), error.stack)
    }
  }
  assert.deepEqual(app.samples(), [])
})

test('WAV sampler headers name a root key without a loop', async () => {
  const header = Uint32Array.of(0, 0, 0, 57, 0, 0, 0, 0, 0)
  const file = named('key.wav', chunk('RIFF', join(text('WAVE'), chunk('smpl', header))))
  const { root, loop } = await readHeader(file)
  assert.equal(root, 57)
  assert.equal(loop, null)
})

test('headers tell the rate, length and loop of a recording', async () => {
  assert.deepEqual(await readHeader(named('a.wav', wav(new Int16Array(100), 44100, [10, 90]))), { rate: 44100, frames: 100, channels: 1, loop: [10, 90], root: 60 })
  const flac = join(text('fLaC'), Uint8Array.of(0, 0, 0, 34, 16, 0, 16, 0, 0, 0, 0, 0, 0, 0, 0x0a, 0xc4, 0x42, 0xf0, 0, 1, 0x86, 0xa0), new Uint8Array(20))
  assert.deepEqual(await readHeader(named('a.flac', flac)), { rate: 44100, frames: 100000, channels: 2, loop: null })
  assert.equal((await readHeader(named('a.mp3', new Uint8Array(1000)))).rate, 0)
})

test('an instrument is told from audio and from a REAPER project', async () => {
  const files = (...names) => names.map((name) => named(name, text('x')))
  assert.ok(holdsInstrument(files('a.wav', 'b.SF2')) && holdsInstrument(files('a.sfz')))
  assert.ok(!holdsInstrument(files('a.wav')) && !holdsInstrument(files('song.rpp', 'a.sfz')))
  const loose = files('a.wav', 'b.wav')
  assert.equal(await openZip(loose), loose)
  await assert.rejects(readInstrument(files('a.sf2', 'b.sf2')), /one SF2 file/)
})

test('a MIDI file offers to play all its parts with the open SoundFont, in one undo step', async () => {
  const app = await openApp()
  const found = await readInstrument([named('test.sf2', sf2())])
  assert(app.open(found))
  // Parts with the programs 0, 1, 0 and 5, of which the file has the first two.
  const bytes = (id, body) => [...text(id), 0, 0, 0, body.length, ...body]
  const part = (program, channel) => bytes('MTrk', [0, 0xc0 + channel, program, 0, 0x90 + channel, 72, 100, 96, 0x80 + channel, 72, 0, 0, 0xff, 0x2f, 0])
  const file = Uint8Array.from([...bytes('MThd', [0, 1, 0, 4, 0, 96]), ...part(0, 0), ...part(1, 1), ...part(0, 2), ...part(5, 3)])
  assert(lend(app.x, [text('Four'), file], (...slices) => app.x.app_midi_import(app.handle, ...slices, -1, -1)))
  const kinds = () => JSON.parse(new TextDecoder().decode(app.json())).project.tracks.map((t) => t.instrument.kind)
  const before = kinds()
  steps(app).click(720, (900 - (118 + 3 * 24)) / 2 + 74 + 12)
  const needs = app.song.needs()
  assert.deepEqual([needs.name, needs.recordings.length], ['test.sf2', 5])
  await loadSampled(found.source, app.song)
  assert.deepEqual(kinds(), [110, 110, 110, before[3]])
  assert.equal(app.samples().length, 5)
  // Ctrl+Z
  const header = app.x.blood_alloc(128, 16) >>> 0
  // A frame without the panel, the key, and the frame after it.
  for (const [i, event] of [[0, 0, 0], [7, 1, 122], [0, 0, 0]].entries()) assert(app.x.step_surface(app.handle, 10n ** 12n + BigInt(i) * 10n ** 9n, ...event, 0, header, 32))
  assert.deepEqual(kinds(), before)
})
