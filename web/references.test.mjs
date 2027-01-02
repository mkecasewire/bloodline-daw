import assert from 'node:assert/strict'
import test from 'node:test'
import { createReferences } from './references.js'
import { ReferenceMonitor } from './reference-monitor.js'
import { measureAudio, resampleChannels } from './wav.js'

test('eight files keep their marks and measurements but only one decoded song goes to the speakers', async () => {
  let saved = [], sent, state, matched, at = 1
  const files = Array.from({ length: 9 }, (_, i) => ({ name: 'Song ' + i }))
  const library = createReferences({
    pickFile: () => files,
    store: async songs => songs ? (saved = structuredClone(songs)) : structuredClone(saved),
    decode: file => ({ rate: 8000, channels: [new Float32Array(32000).fill(files.indexOf(file))] }),
    measure: ({ channels }) => [0, 0, 0, 0, -10 - channels[0][0]],
    position: () => at,
    show: value => { state = value },
    monitor: value => { sent = value },
    match: (name, profile) => { matched = [name, profile[4]] },
  })
  await library.perform(1)
  assert.equal(saved.length, 8)
  assert.equal(saved.some(song => song.channels), false)
  assert.equal(sent.channels[0].byteLength, 128000)
  assert.equal(state.chosen, 7)
  await library.perform(22)
  assert.equal(sent.channels[0][0], 2)
  await library.perform(4)
  at = 3
  await library.perform(5)
  await library.perform(6)
  await library.perform(1200)
  assert.deepEqual([sent.start, sent.end, sent.looped, sent.hearing, sent.delay], [1, 3, true, true, 0.2])
  assert.equal(sent.channels, undefined)
  assert.equal(saved[2].end, 3)
  await library.perform(7)
  assert.equal(sent, null)
  assert.deepEqual(matched, ['Song 2', -12])
  await library.perform(8)
  assert.equal(saved.length, 7)
})

test('a 44.1 kHz song matches the 48 kHz mix within half a LU and fades at the requested boundary', () => {
  const rate = 48000
  const tone = (hz, level) => Float32Array.from({ length: hz }, (_, i) => level * Math.sin(2 * Math.PI * 440 * i / hz))
  const [song] = resampleChannels([tone(44100, 0.4)], 44100, rate)
  const mix = tone(rate, -0.1)
  const loudness = side => measureAudio({ blocks: [[side, side]] }, rate).lufs
  const monitor = new ReferenceMonitor(rate, { channels: [song], lufs: loudness(song) })
  monitor.mix = loudness(mix)
  monitor.select({ hearing: true, band: 0, delay: 0.1, looped: true, start: 0.25, end: 0.5 })
  const out = mix.slice()
  const right = mix.slice()
  for (let i = 0; i < out.length; i += 128) monitor.apply(out.subarray(i, i + 128), right.subarray(i, i + 128), i / rate, true)
  assert.deepEqual(out.slice(0, 4800), mix.slice(0, 4800))
  assert.ok(out[6010] * mix[6010] < 0)
  assert.ok(Math.abs(loudness(out.slice(6000)) - loudness(mix)) < 0.5)
  assert.ok(out.every((v, i) => !i || Math.abs(v - out[i - 1]) < 0.007))
})

test('an export plays at the same place and loudness as the mix, also in a quiet part, and ends where it ends', () => {
  const rate = 48000
  // Quiet for two seconds, then loud. The export is 6 dB louder, inverted so that one can tell them apart.
  const mix = Float32Array.from({ length: 5 * rate }, (_, i) => (i < 2 * rate ? 0.02 : 0.3) * Math.sin(2 * Math.PI * 440 * i / rate))
  const song = mix.subarray(0, 4 * rate).map((x) => -2 * x)
  const monitor = new ReferenceMonitor(rate, { channels: [song], once: true })
  const loudness = (side) => measureAudio({ blocks: [[side, side]] }, rate).lufs
  const play = (from, to, hearing) => {
    monitor.select({ hearing, band: 0, delay: 0 })
    const out = mix.slice(from * rate, to * rate), right = out.slice()
    for (let i = 0; i < out.length; i += 128) monitor.apply(out.subarray(i, i + 128), right.subarray(i, i + 128), from + i / rate, true)
    return out.subarray(rate / 5)
  }
  for (const [from, to] of [[0, 1], [2, 3]]) {
    const before = play(from, to, false)
    const after = play(to, to + 1, true)
    assert.ok(Math.abs(loudness(before) - loudness(after)) < 0.5)
    // Sample for sample the same place: only the sign differs.
    assert.ok(after.every((x, i) => Math.abs(x + mix[(to + 0.2) * rate + i]) < 0.01))
  }
  assert.ok(play(4, 5, true).every((x) => x === 0))
})

function withExports({ random, tempo } = {}) {
  const states = [], sent = []
  let rows = [{ id: 'new', name: 'Song', date: 2e12, file: 'new' }, { id: 'old', name: 'Song', date: 1e12, file: 'old', tempo: '120' }]
  const library = createReferences({
    store: async () => [{ file: { name: 'Own' }, profile: [0, 0, 0, 0, -9], seconds: 4 }],
    kept: { list: () => rows, tempo, remove: async (id) => { rows = rows.filter((x) => x.id !== id) } },
    decode: async () => ({ rate: 8000, channels: [new Float32Array(8)] }),
    position: () => 1, random,
    show: (state) => states.push(state),
    monitor: (settings) => sent.push(settings),
  })
  return { library, states, sent, add: (row) => { rows = [row, ...rows] } }
}

test('exports of the open song come after the own songs, switch with one key and can be removed', async () => {
  const { library, states, sent } = withExports()
  await library.perform(0)
  assert.equal(states.at(-1).exports, 2)
  assert.match(states.at(-1).names[1], /^Song, .*2033/)
  await library.perform(22)
  await library.perform(2)
  assert.deepEqual([sent.at(-1).once, sent.at(-1).hearing, states.at(-1).hearing], [true, true, true])
  await library.perform(8)
  assert.deepEqual([states.at(-1).names.length, states.at(-1).exports, sent.at(-1)], [2, 1, null])
  library.reset()
  assert.equal(states.at(-1).exports, 0)
})

test('the list after a blind test has what was exported since', async () => {
  const { library, states, add } = withExports()
  await library.perform(0)
  await library.perform(21)
  await library.perform(40)
  for (let i = 0; i < 5; i++) await library.perform(43)
  add({ id: 'newest', name: 'Song', date: 3e12, file: 'newest' })
  await library.perform(45)
  assert.deepEqual([states.at(-1).blind, states.at(-1).exports, states.at(-1).names.length], [undefined, 3, 4])
})

test('an export made at another tempo is marked, and one of which that is not known is not', async () => {
  let tempo = '120'
  const { library, states } = withExports({ tempo: () => tempo })
  await library.perform(0)
  assert.ok(!states.at(-1).names.some((name) => name.includes('tempo')))
  tempo = '96'
  await library.perform(0)
  assert.deepEqual(states.at(-1).names.map((name) => name.endsWith(', at another tempo')), [false, false, true])
})

test('a blind test reports the same whichever side is the export, and tells after five choices', async () => {
  const runs = []
  for (const value of [0.1, 0.9]) {
    const { library, states, sent } = withExports({ random: () => value })
    await library.perform(0)
    await library.perform(21)
    const from = states.length
    await library.perform(40)
    const first = sent.at(-1).hearing
    await library.perform(2)
    assert.equal(sent.at(-1).hearing, !first)
    await library.perform(41)
    assert.equal(sent.at(-1).hearing, first)
    for (let i = 0; i < 4; i++) await library.perform(43)
    runs.push({ first, secret: JSON.stringify(states.slice(from)) })
    await library.perform(43)
    const end = states.at(-1)
    assert.equal(end.blind, 'end')
    assert.equal(end.rounds.length, 5)
    assert.match(end.rounds[0], first ? /the export/ : /the mix now/)
    assert.match(end.note, first ? /export better 5 times/ : /mix now better 5 times/)
    assert.equal(sent.at(-1).hearing, false)
    await library.perform(45)
    assert.equal(states.at(-1).blind, undefined)
  }
  assert.notEqual(runs[0].first, runs[1].first)
  assert.equal(runs[0].secret, runs[1].secret)
})

test('a song dropped on Reference songs joins the library without opening the picker', async () => {
  let saved, state
  const file = { name: 'Reference.wav' }
  const library = createReferences({
    pickFile: () => assert.fail('unexpected picker'),
    store: async songs => songs ? (saved = songs) : [],
    decode: f => {
      assert.equal(f, file)
      return { rate: 8000, channels: [new Float32Array(8000)] }
    },
    measure: () => [0, 0, 0, 0, -12],
    show: value => { state = value },
    monitor() {},
    position: () => 0,
  })
  await library.perform(0)
  await library.perform(1, [file])
  assert.equal(saved[0].file, file)
  assert.deepEqual(state.names, ['Reference.wav'])
})

test('the panel compares the actual monitor gain and both dry inputs without interrupting playback', async () => {
  let state
  const channels = [new Float32Array(8000).fill(0.5)]
  const library = createReferences({
    store: async () => [], decode: () => ({ rate: 8000, channels }), measure: () => [0, 0, 0, 0, -12],
    monitor: () => {}, show: value => { state = value },
  })
  await library.perform(1, [{ name: 'Reference' }])
  await library.perform(50.25)
  await library.perform(52.75)
  assert.deepEqual([state.start, state.end], [0.25, 0.75])
  const monitor = new ReferenceMonitor(8000, { channels, lufs: -12 })
  monitor.select({ hearing: true, delay: 0, band: 0 })
  const left = new Float32Array(1024).fill(0.25)
  monitor.apply(left, left.slice(), 0, true)
  assert.ok(left.every(x => x > 0))
  library.compare(monitor.comparison())
  assert.ok(Math.abs(state.offset + 6) < 1e-6)
  assert.equal(state.mine[0], -18)
  assert.equal(state.mine.length, 35)
  assert.equal(state.other[2], 0)
  assert.ok(Math.abs(state.other[0] + 12) < 1e-6)
})
