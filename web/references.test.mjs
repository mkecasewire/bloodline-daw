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
