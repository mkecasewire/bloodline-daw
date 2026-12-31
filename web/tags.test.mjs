import assert from 'node:assert/strict'
import { test } from 'node:test'
import { factsFromName, readTags } from './tags.js'

const bytes = (s) => [...s].map((c) => c.charCodeAt(0))
const utf = (s) => [...new TextEncoder().encode(s)]
const u32 = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const le = (n) => u32(n).reverse()
const safe = (n) => [n >>> 21, (n >>> 14) & 127, (n >>> 7) & 127, n & 127]
const zero = (n) => Array(n).fill(0)
const file = (b) => new Blob([Uint8Array.from(b)])
const am = { tonic: 9, minor: true }
const fm = { tonic: 5, minor: true }

test('filename hints require clear labels and an unambiguous answer', () => {
  const cases = [
    ['Bass_loop_128bpm_Fmin.mp3', { bpm: 128, key: fm }],
    ['Am 90 BPM.flac', { bpm: 90, key: am }],
    ['loop-bpm124.5-Cmaj.m4a', { bpm: 124.5, key: { tonic: 0, minor: false } }],
    ['(Db minor) [127 BPM]', { bpm: 127, key: { tonic: 1, minor: true } }],
    ['alt_118bpm_118BPM_Fm_Fmin', { bpm: 118, key: fm }],
    ['BPM-400_C#min', { bpm: 400, key: { tonic: 1, minor: true } }],
    ['am_bpm_20', { bpm: 20, key: am }],
    ['Dmaj_Gmin_85bpm', { bpm: 85 }],
    ['Ebmaj_99bpm_120bpm', { key: { tonic: 3, minor: false } }],
    ...[
      'Take 120',
      'Track 07',
      'A Song',
      '808',
      '8A',
      'C',
      'F#',
      'Bb',
      'C#7',
      'Fmaj7',
      'Gmoon',
      'Bass',
      'dream',
      '19bpm',
      '401bpm',
      '1000bpm',
      'x120bpm',
      '120bpms',
      'track101',
      '120-130',
      '1.120bpm',
      'Drum',
      'Bass_A',
      'Fminority',
      'folder/track',
      '120bpm/final',
      '12bpm',
      '160kHz',
      'take07',
      '000bpm',
      '123',
      'Amateur',
      'Song_in_A',
      'FMix',
      'party 08B',
      '',
    ].map((name) => [name, {}]),
  ]
  for (const [root, tonic] of [
    ['C', 0],
    ['C#', 1],
    ['Db', 1],
    ['D', 2],
    ['Eb', 3],
    ['E', 4],
    ['F', 5],
    ['F#', 6],
    ['Gb', 6],
    ['G', 7],
    ['Ab', 8],
    ['A', 9],
    ['Bb', 10],
    ['B', 11],
    ['D♭', 1],
    ['G♯', 8],
  ]) {
    cases.push(['Part_' + root + 'maj.ogg', { key: { tonic, minor: false } }])
    cases.push([root + 'min-loop.mp3', { key: { tonic, minor: true } }])
  }
  assert.ok(cases.length >= 60)
  for (const [name, expected] of cases) assert.deepEqual(factsFromName(name), expected, name)
})

function frame(v, name, body, flags = 0) {
  const n = body.length
  return [...bytes(name), ...(v === 2 ? u32(n).slice(1) : [...(v === 4 ? safe(n) : u32(n)), 0, flags]), ...body]
}
const tag = (v, payload, flags = 0) => [...bytes('ID3'), v, 0, flags, ...safe(payload.length), ...payload]
const escaped = (b) => b.flatMap((n) => (n === 255 ? [255, 0] : [n]))
const title22 = frame(2, 'TT2', [0, ...bytes('Café')])
const v22 = tag(2, [
  ...title22,
  ...frame(2, 'TP1', [0, ...bytes('Sam')]),
  ...frame(2, 'TBP', [0, 57, 48]),
  ...frame(2, 'TKE', [0, 65, 109]),
])
const v23 = tag(
  3,
  escaped([
    ...u32(6),
    ...zero(6),
    ...frame(3, 'TIT2', [1, 255, 254, 88, 0, 233, 0]),
    ...frame(3, 'TPE1', [1, 254, 255, 0, 89]),
    ...frame(3, 'TBPM', [0, 49, 50, 56]),
  ]),
  192,
)
const v24 = tag(
  4,
  [
    ...safe(6),
    1,
    0,
    ...frame(4, 'TIT2', [2, 0, 77, 0, 233]),
    ...frame(4, 'TPE1', [3, ...utf('Renée')]),
    ...frame(4, 'TKEY', [0, 56, 65]),
    ...frame(4, 'TBPM', [0, 49, 50, 51]),
  ],
  64,
)
const v1 = [...bytes('TAG'), ...bytes('Older'), ...zero(25), ...bytes('Ann'), ...zero(92)]

test('ID3 revisions, extended headers, unsynchronisation, text encodings and tag precedence', async () => {
  assert.deepEqual(await readTags(file(v22)), { title: 'Café', artist: 'Sam', bpm: 90, key: am })
  assert.deepEqual(await readTags(file(v23)), { title: 'Xé', artist: 'Y', bpm: 128 })
  const blob = file([...v24, ...v1])
  blob.name = '90bpm_Gm.mp3'
  assert.deepEqual(await readTags(blob), { title: 'Mé', artist: 'Renée', bpm: 123, key: am })
  assert.deepEqual(await readTags(file(v1)), { title: 'Older', artist: 'Ann' })
  const b = tag(4, frame(4, 'TIT2', escaped([1, 255, 254, 65, 0]), 2))
  assert.deepEqual(await readTags(file(b)), { title: 'A' })
  const long = '😀'.repeat(49) + 'xy'
  assert.equal((await readTags(file(tag(4, frame(4, 'TIT2', [3, ...utf(long + '😀')]))))).title, long)
  assert.deepEqual(await readTags(file(tag(3, frame(3, 'TBPM', [0, ...bytes('999')])))), {})
})

function xing(id, mono, low) {
  const side = low ? (mono ? 9 : 17) : mono ? 17 : 32
  return [
    255,
    low ? 243 : 251,
    144,
    mono ? 192 : 0,
    ...zero(side),
    ...bytes(id),
    ...u32(15),
    ...u32(100),
    ...zero(108),
    ...bytes('LAME3.100'),
    ...zero(12),
    0x24,
    0x03,
    0x20,
  ]
}

test('Xing and Info include 12-bit delay and padding for both frame sizes', async () => {
  for (const mono of [true, false])
    for (const low of [true, false]) {
      const data = [...v22, ...xing(mono ? 'Info' : 'Xing', mono, low)]
      const { lead, padding, frames } = await readTags(file(data))
      assert.deepEqual([lead, padding, frames], [576, 800, (low ? 576 : 1152) * 100 - 1376])
    }
})

const atom = (name, ...payload) => [...u32(8 + payload.flat().length), ...bytes(name), ...payload.flat()]
const entry = (name, value) => atom(name, atom('data', u32(1), u32(0), utf(value)))
const free = atom(
  '----',
  atom('mean', u32(0), bytes('com.apple.iTunes')),
  atom('name', u32(0), bytes('iTunSMPB')),
  atom('data', u32(1), u32(0), bytes(' 00000000 00000400 00000080 0000000000017700')),
)
const meta = atom(
  'udta',
  atom(
    'meta',
    u32(0),
    atom(
      'ilst',
      entry('©nam', 'Lake'),
      entry('©ART', 'Mira'),
      free,
      atom('tmpo', atom('data', u32(21), u32(0), [0, 128])),
    ),
  ),
)
const m4a = [...atom('ftyp', bytes('M4A ')), ...atom('mdat', zero(12)), ...atom('moov', meta)]
function editList(wide) {
  const time = (n) => (wide ? [...u32(0), ...u32(n)] : u32(n))
  const head = [Number(wide), 0, 0, 0, ...time(0), ...time(0)]
  return atom(
    'moov',
    atom('mvhd', head, u32(1000), time(1000)),
    atom(
      'trak',
      atom('edts', atom('elst', [Number(wide), 0, 0, 0], u32(1), time(1000), time(1024), u32(65536))),
      atom('mdia', atom('mdhd', head, u32(48000), time(49152)), atom('hdlr', zero(8), bytes('soun'))),
    ),
  )
}

test('iTunes metadata, iTunSMPB and both edit-list versions', async () => {
  assert.deepEqual(await readTags(file(m4a)), {
    title: 'Lake',
    artist: 'Mira',
    bpm: 128,
    lead: 1024,
    padding: 128,
    frames: 96000,
  })
  for (const wide of [false, true]) {
    assert.deepEqual(await readTags(file(editList(wide))), { lead: 1024, padding: 128, frames: 48000 })
  }
})

function fields(...values) {
  return [...le(1), 65, ...le(values.length), ...values.flatMap((v) => [...le(utf(v).length), ...utf(v)])]
}
const info = fields('TITLE=Snow', 'ARTIST=Jo', 'BPM=99.5', 'INITIALKEY=F#min')
const flac = [
  ...bytes('fLaC'),
  ...u32(34),
  ...zero(14),
  ...u32(45678),
  ...zero(16),
  132,
  ...u32(info.length).slice(1),
  ...info,
]
const expected = { title: 'Snow', artist: 'Jo', bpm: 99.5, key: { tonic: 6, minor: true } }
function page(flags, granule, laces, body) {
  return [...bytes('OggS'), 0, flags, ...le(granule), ...le(0), ...le(17), ...zero(8), laces.length, ...laces, ...body]
}
function ogg(opus) {
  const header = opus ? [...bytes('OpusHead'), 1, 2, 56, 1, ...zero(7)] : [1, ...bytes('vorbis'), ...zero(23)]
  const magic = opus ? bytes('OpusTags') : [3, ...bytes('vorbis')]
  return [
    ...page(2, 0, [header.length], header),
    ...page(0, 0, [magic.length + info.length], [...magic, ...info]),
    ...page(4, 48312, [1], [0]),
  ]
}

test('FLAC comments and sample count, Ogg comments, pre-skip and EOS granules', async () => {
  assert.deepEqual(await readTags(file(flac)), { ...expected, frames: 45678 })
  assert.deepEqual(await readTags(file(ogg(true))), { ...expected, lead: 312, frames: 48000 })
  assert.deepEqual(await readTags(file(ogg(false))), { ...expected, frames: 48312 })
  const b = [...bytes('OpusTags'), ...fields('METADATA_BLOCK_PICTURE=' + 'A'.repeat(240), 'KEY=8B')]
  const pages = [
    ...ogg(true).slice(0, 47),
    ...page(0, 0, [255], b.slice(0, 255)),
    ...page(5, 1312, [b.length - 255], b.slice(255)),
  ]
  assert.deepEqual(await readTags(file(pages)), { lead: 312, frames: 1000, key: { tonic: 0, minor: false } })
})

test('a bare note is major only in an ID3 key field', async () => {
  const comment = fields('KEY=Bb')
  assert.deepEqual(await readTags(file([...bytes('fLaC'), 132, ...u32(comment.length).slice(1), ...comment])), {})
  const id3 = tag(4, frame(4, 'TKEY', [3, ...bytes('Bb')]))
  assert.deepEqual(await readTags(file(id3)), { key: { tonic: 10, minor: false } })
  assert.deepEqual(factsFromName('Bb.mp3'), {})
})

test('a 100 MB picture is skipped, even a 256 MiB claim cannot allocate that much', async () => {
  const size = 100_000_000
  const tail = frame(4, 'TIT2', [3, 65])
  const head = [...bytes('ID3'), 4, 0, 0, ...safe(size - 10), ...bytes('APIC'), ...safe(size - 20 - tail.length), 0, 0]
  let read = 0
  const virtual = {
    size,
    slice(start, end) {
      assert.ok(start >= 0 && end <= size && end - start <= 128)
      read += end - start
      return file(
        Array.from({ length: end - start }, (_, i) => head[start + i] ?? tail[start + i - size + tail.length] ?? 0),
      )
    },
  }
  assert.deepEqual(await readTags(virtual), { title: 'A' })
  assert.equal(read, 95)
  assert.deepEqual(
    await readTags(file([...bytes('ID3'), 4, 0, 0, 127, 127, 127, 127, ...bytes('APIC'), 127, 127, 127, 127, 0, 0])),
    {},
  )
})

test('corrupt ranges and unreadable slices preserve other facts', async () => {
  const blob = file(tag(4, [...frame(4, 'TIT2', [3, 65]), ...bytes('TPE1'), ...safe(4000), 0, 0]))
  blob.name = 'bpm120-Cmaj.mp3'
  assert.deepEqual(await readTags(blob), { title: 'A', bpm: 120, key: { tonic: 0, minor: false } })
  assert.deepEqual(
    await readTags({
      name: '125bpm.mp3',
      size: 999,
      slice() {
        throw Error('unavailable')
      },
    }),
    { bpm: 125 },
  )
  const extended = [...u32(1), ...bytes('ftyp'), ...u32(0), ...u32(16), ...atom('moov', meta)]
  assert.equal((await readTags(file(extended))).title, 'Lake')
})

test('every truncation and 10,000 seeded damaged files return safe fields', async () => {
  const examples = [
    v1,
    v22,
    v23,
    v24,
    xing('Info', false, false),
    m4a,
    editList(true),
    editList(false),
    flac,
    ogg(false),
    ogg(true),
  ]
  let seed = 103
  const random = (max) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % max
  async function verify(input) {
    const b = Uint8Array.from(input)
    const out = await readTags({ size: b.length, slice: (a, z) => ({ arrayBuffer: () => b.slice(a, z).buffer }) })
    for (const [k, v] of Object.entries(out)) {
      if (typeof v === 'string') assert.ok(utf(v).length <= 200)
      else if (k === 'key')
        assert.ok(Number.isInteger(v.tonic) && v.tonic >= 0 && v.tonic < 12 && typeof v.minor === 'boolean')
      else if (k === 'bpm') assert.ok(v >= 20 && v <= 400)
      else assert.ok(Number.isSafeInteger(v) && v >= 0)
    }
  }
  for (const sample of examples) for (let i = 0; i < sample.length; i++) await verify(sample.slice(0, i))
  for (let i = 0; i < 10000; i++) {
    const data = examples[random(examples.length)].slice()
    const edits = 1 + random(8)
    for (let j = 0; j < edits; j++) data[random(data.length)] = random(256)
    await verify(data)
  }
})

test('loop metadata reads our exported WAV after its audio and distinguishes one-shots', async () => {
  const { wavPlace } = await import('./wav-place.js')
  const { wavTags } = await import('./file-tags.js')
  const wav = (loop) => {
    const chunks = [...bytes('WAVEdata'), ...le(2), 0, 0, ...wavTags({ key: 'Am' }),
      ...wavPlace({ rate: 48000, frames: 96000, start: 0, bpm: 118, loop, key: 'Am' })]
    return file([...bytes('RIFF'), ...le(chunks.length), ...chunks])
  }
  const tag = await readTags(wav(true))
  assert.equal(tag.loopBpm, 118)
  assert.deepEqual(tag.key, am)
  const shot = await readTags(wav(false))
  assert.equal(shot.oneShot, true)
  assert.equal(shot.loopBpm, undefined)
})

test('loop metadata reads basc from AIFF and CAF and uses the decoded length', async () => {
  const basic = (scale, type) => [...u32(1), ...u32(4), 0, 69, 0, scale, 0, 4, 0, 4, 0, type, ...zero(66)]
  const aiff = b => file([...bytes('FORM'), ...u32(12 + b.length), ...bytes('AIFFbasc'), ...u32(b.length), ...b])
  const caf = b => file([...bytes('caff'), 0, 1, 0, 0, ...bytes('basc'), ...zero(4), ...u32(b.length), ...b])
  for (const wrap of [aiff, caf]) {
    const blob = wrap(basic(1, 0))
    const tags = await readTags(blob, { seconds: 2 })
    assert.equal(tags.loopBpm, 120)
    assert.deepEqual(tags.key, am)
    assert.deepEqual(await readTags(blob, { seconds: 0.01 }), {})
    const major = Object.assign(wrap(basic(2, 0)), { name: 'Am 90 BPM.aif' })
    assert.deepEqual((await readTags(major, { seconds: 2 })).key, { tonic: 9, minor: false })
    assert.deepEqual(await readTags(wrap(basic(1, 1)), { seconds: 2 }), { oneShot: true })
    assert.deepEqual(await readTags(wrap(basic(1, 2)), { seconds: 2 }), {})
  }
})

test('loop metadata reads the Apple CAF UUID and ignores damaged sizes and tempos', async () => {
  const info = [...Buffer.from('29819273b5bf4aefb78d62d1ef90bb2c', 'hex'), ...u32(3),
    ...bytes('Beat Count\x008\0Key Signature\0A\0Key Type\0minor\0')]
  const caf = file([...bytes('caff'), 0, 1, 0, 0, ...bytes('uuid'), ...zero(4), ...u32(info.length), ...info])
  assert.deepEqual(await readTags(caf, { seconds: 4 }), { loopBpm: 120, bpm: 120, key: am })
  for (const blob of [caf.slice(0, -1), file([...bytes('FORM'), ...u32(32), ...bytes('AIFFbasc'), ...u32(20), ...zero(19)]),
    file([...bytes('RIFF'), ...le(36), ...bytes('WAVEacid'), ...le(24), ...zero(20), ...le(0x7f800000)])]) {
    assert.deepEqual(await readTags(blob, { seconds: 4 }), {})
  }
})

test('Sounds sends an embedded A major loop key despite an Am filename', async () => {
  const { createSampleFolders } = await import('./sample-folders.js')
  const basic = [...u32(1), ...u32(4), 0, 69, 0, 2, 0, 4, 0, 4, 0, 0, ...zero(66)]
  const loop = file([...bytes('FORM'), ...u32(12 + basic.length), ...bytes('AIFFbasc'), ...u32(basic.length), ...basic])
  Object.assign(loop, { name: 'Am 90 BPM.aif', webkitRelativePath: 'Packs/Am 90 BPM.aif' })
  const keys = []
  const sounds = createSampleFolders({
    app: {
      news: () => true, key: (...args) => keys.push(args), unkeyed: () => false,
      heard: () => 120, shift: () => 0,
    },
    storage: { all: async () => new Map(), put: async () => {} },
    decode: async () => ({ rate: 8000, channels: [new Float32Array(16000)] }),
    pickFiles: async () => [loop], report: message => assert.fail(message),
  })
  await sounds.open(0)
  await sounds.make({ file: 0, place: false })
  assert.equal((await sounds.make({ file: 0, place: true })).bpm, 120)
  assert.deepEqual(keys, [[0, 9, false, 1, -2], [0, 9, false, 1, -2]])
})
