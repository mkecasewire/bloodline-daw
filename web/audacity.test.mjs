import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { openAudacity, openDatabase } from './audacity.js'

// Written by SQLite itself in small pages, with the blocks in another order than the song has them. The project is made up.
const packed = readFileSync(new URL('../tools/fuzz/sample.aup3', import.meta.url))
const text = readFileSync(new URL('../tools/fuzz/sample.aup', import.meta.url))
const at = (file, path) => Object.defineProperty(file, 'webkitRelativePath', { value: path })
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.0001, `${a} is not ${b}`)
const sine = (i, pitch, rate = 8000) => 0.5 * Math.sin((2 * Math.PI * pitch * i) / rate)

test('the pieces of a packed project in all their forms', async () => {
  const project = await openAudacity([new File([packed], 'My song.aup3')])
  assert.equal(project.name, 'My song')
  assert.equal(project.packed, true)
  assert.deepEqual(project.data, new Uint8Array(readFileSync(new URL('../tools/fuzz/sample.aupdoc', import.meta.url))))
  const sound = {
    rate: 8000, frames: 6500, channels: [[{ id: 1, file: '', frames: 2000 }, { id: 0, file: '', frames: 1000 }, { id: 9, file: '', frames: 1500 }, { id: 12, file: '', frames: 1500 }, { id: 77, file: '', frames: 500 }]],
  }
  const { sample, lost } = await project.read(sound)
  assert.equal(lost, 1)
  const [data] = sample.channels
  near(data[5], sine(5, 440))
  assert.equal(data[2500], 0)
  near(data[3007], sine(7, 220))
  near(data[4511], sine(11, 110))
  assert.equal(data[6100], 0)
})

test('an older project finds its pieces by folder, in both byte orders', async () => {
  const block = (little, encoding, values) => {
    const wide = { 3: 2, 4: 3, 6: 4 }[encoding]
    const view = new DataView(new ArrayBuffer(24 + 40 + values.length * wide))
    const head = [0x2e736e64, 64, 0xffffffff, encoding, 44100, 1]
    head.forEach((x, i) => view.setUint32(4 * i, x, little))
    values.forEach((x, i) => {
      const at = 64 + i * wide
      if (encoding === 6) view.setFloat32(at, x, little)
      else if (encoding === 3) view.setInt16(at, x * 32768, little)
      else for (let k = 0; k < 3; k++) view.setUint8(at + (little ? k : 2 - k), (x * 8388608) >> (8 * k))
    })
    return view
  }
  const file = (path, ...of) => at(new File([block(...of)], path.split('/').at(-1)), path)
  const project = await openAudacity([
    new File([text], 'Old.aup'), file('Songs/other_data/e00/d00/e0000001.au', true, 6, [0.9, 0.9]), file('Songs/made-up_data/e00/d00/e0000001.au', false, 4, [0.25, -0.5]),
    file('Songs/x/e0000003.au', true, 3, [0.5, -0.25]),
  ])
  const piece = (file, frames = 2) => ({ file, id: 0, frames })
  const needs = { folder: 'made-up_data', sounds: [{ rate: 8000, frames: 6, channels: [[piece('e0000001.au'), piece('E0000003.au'), piece('gone.au')]] }] }
  assert.deepEqual(project.count(needs), { pieces: 3, missing: 1 })
  assert.deepEqual([...(await project.read(needs.sounds[0])).sample.channels[0]], [0.25, -0.5, 0.5, -0.25, 0, 0])
  project.add([file('d00/gone.au', true, 6, [0.125, NaN])])
  assert.deepEqual(project.count(needs), { pieces: 3, missing: 0 })
  const { sample, lost } = await project.read(needs.sounds[0])
  assert.equal(lost, 0)
  assert.deepEqual([...sample.channels[0].slice(4)], [0.125, 0])
})

test('what cannot be opened is refused with a sentence', async () => {
  const refusal = async (...files) => openAudacity(files).then(() => assert.fail('it was opened'), (error) => error.message)
  assert.match(await refusal(new File(['abc'], 'a.aup3')), /^Cannot import a\.aup3\. .+\.$/)
  assert.match(await refusal(new File([packed.subarray(0, 700)], 'a.aup3')), /damaged/)
  assert.match(await refusal(new File([packed], 'a.aup3'), new File(['x'], 'a.aup3-wal')), /still open in Audacity/)
  assert.match(await refusal(new File([packed], 'a.aup3'), new File([packed], 'b.aup3')), /one Audacity project at a time/)
})

test('a damaged file ends in an error with a sentence or in an answer, and never goes on for ever', async () => {
  let seed = 1
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n
  for (let round = 0; round < 1500; round++) {
    const data = new Uint8Array(packed)
    for (let k = 0; k < 1 + random(8); k++) data[random(3) ? random(data.length) : 512 * random(data.length / 512) + random(16)] = random(256)
    try {
      const database = await openDatabase(new Blob([data]))
      for (const id of [1, 4, 12]) if (database.has('sampleblocks')) await database.row('sampleblocks', id)
      if (database.has('project')) await database.row('project', 1)
    } catch (error) {
      assert.match(error.message, /^(The project is damaged|It is not an)/, error.stack)
    }
  }
})

test('an hour of stereo is read in small steps', async () => {
  // The project itself is small, and its two pieces are used for the whole hour.
  let [most, sum] = [0, 0]
  const blob = new File([packed], 'long.aup3')
  const slice = blob.slice.bind(blob)
  blob.slice = (from, to) => {
    most = Math.max(most, to - from)
    sum += to - from
    return slice(from, to)
  }
  const project = await openAudacity([blob])
  const pieces = Array.from({ length: 14400 }, (_, i) => ({ id: 1 + (i % 2), file: '', frames: 2000 }))
  let steps = 0
  const { sample, lost } = await project.read({ rate: 8000, frames: 28800000, channels: [pieces, pieces] }, { progress: () => steps++ })
  assert.equal(lost, 0)
  assert.equal(steps, 28800)
  near(sample.channels[1][28799999], sine(1999, 440))
  assert.ok(most <= 2 ** 20 && sum > 100e6, `${most} bytes at once, ${sum} in all`)
})
