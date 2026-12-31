import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { openAaf } from './aaf.js'

const session = new File([readFileSync(new URL('../tools/fuzz/sample.aaf', import.meta.url))], 'Reel.AAF')

// Reads the head that is put in front, as a decoder does.
async function decode(blob) {
  const view = new DataView(await blob.arrayBuffer())
  if (view.getUint32(0) !== 0x52494646) throw Error('unknown')
  const [count, rate, bits] = [view.getUint16(22, true), view.getUint32(24, true), view.getUint16(34, true)]
  assert.equal(bits, 24)
  assert(count < 3)
  const frames = view.getUint32(40, true) / 3 / count
  const at = (i, c) => ((view.getInt8(44 + 3 * (i * count + c) + 2) * 65536) + view.getUint16(44 + 3 * (i * count + c), true)) / 8388608
  return { rate, channels: Array.from({ length: count }, (_, c) => Float32Array.from({ length: frames }, (_, i) => at(i, c))) }
}
const inside = (more) => ({ file: '', spans: [{ at: 512, len: 9600 }], rate: 48000, channels: 1, bits: 24, pick: -1, ...more })
const beside = { file: 'The Band.wav', spans: [], rate: 48000, channels: 2, bits: 24, pick: 1 }

test('the parts that the app names come in a row', async () => {
  const { name, size, parts } = openAaf([session])
  assert.deepEqual([name, size], ['Reel', session.size])
  const all = new Uint8Array(await session.arrayBuffer())
  const data = await parts([5000, 3, 0, 8, 5003, 2, 7, 0])
  assert.deepEqual([...data], [...all.subarray(5000, 5003), ...all.subarray(0, 8), ...all.subarray(5003, 5005)])
  await assert.rejects(parts([size - 4, 8]), /can no longer be opened/)
})

test('plain samples in the session get a head, and channels can be picked', async () => {
  const { read } = openAaf([session])
  const { sample, lost } = await read({ name: 'Voice', parts: [inside()] }, decode)
  assert.deepEqual([sample.rate, sample.channels.length, sample.channels[0].length, lost], [48000, 1, 3200, 0])
  assert.equal(sample.channels[0][50], (50 * 40000) / 8388608)
  const second = await read({ name: 'Voice', parts: [inside({ channels: 2, pick: 1 })] }, decode)
  assert.equal(second.sample.channels.length, 1)
  assert.equal(second.sample.channels[0][10], (21 * 40000) / 8388608)
  // The decoder mixes three channels, so the third comes to it alone.
  const third = await read({ name: 'Voice', parts: [inside({ channels: 3, pick: 2 })] }, decode)
  assert.equal(third.sample.channels[0][10], (32 * 40000) / 8388608)
  assert.equal(await read({ name: 'Voice', parts: [inside({ channels: 3, pick: 3 })] }, decode), undefined)
  assert.equal(await read({ name: 'Packed', parts: [inside({ bits: 0 })] }, decode), undefined)
})

test('a recording beside the session is found by name, and a missing side stays silent', async () => {
  const project = openAaf([session])
  const sound = { name: 'Both', parts: [inside(), beside] }
  assert.deepEqual(project.count([sound]), { count: 1, missing: 1 })
  const alone = await project.read(sound, decode)
  assert.deepEqual([alone.lost, alone.sample.channels.length, alone.sample.channels[1][50]], [1, 2, 0])
  project.add([new File(['x'], 'the band.WAV')])
  assert.deepEqual(project.count([sound]), { count: 1, missing: 0 })
  const both = await project.read(sound, async (blob) => blob.size === 1 ? { rate: 48000, channels: [new Float32Array([1]), new Float32Array([0.5])] } : decode(blob))
  assert.deepEqual([both.lost, both.sample.channels[1][0], both.sample.channels[1].length], [0, 0.5, 3200])
  // A file of that name with one channel does not have the second, which must not become the first.
  const mono = await project.read(sound, async (blob) => blob.size === 1 ? { rate: 48000, channels: [new Float32Array([1])] } : decode(blob))
  assert.deepEqual([mono.lost, mono.sample.channels[1][0]], [1, 0])
  assert.equal(await project.read({ name: 'Band', parts: [beside] }, async () => ({ rate: 48000, channels: [new Float32Array([1])] })), undefined)
  assert.throws(() => openAaf([]), /Choose an AAF session/)
})
