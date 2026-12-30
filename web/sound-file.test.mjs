import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pack, packProject } from './bundle.js'
import { packSounds, readSounds, SOUNDS_FILE } from './sound-file.js'

const bytes = (value) => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value))
const audio = (...values) => ({ rate: 44100, channels: [Float32Array.from(values)] })
const item = (id, frames) => ({ id, name: `R${id}`, rate: 44100, channels: 1, frames, bpm: 0 })
const sound = (id, ...samples) => ({ id, name: `S${id}`, chain: false, devices: [{ kind: 101, params: [0.1, 1e-7, 1 / 3], samples }] })

test('every sound comes back by itself, equal in every value, with only the recordings it uses', async () => {
  const list = { version: 1, sounds: [sound(1, 7, 0), sound(2), sound(3, 8, 7)], samples: [item(7, 3), item(8, 2)] }
  const recordings = new Map([[7, audio(0.1, -0, NaN)], [8, audio(1, 2)]])
  const { sounds, samples } = await readSounds(await packSounds(bytes(list), recordings))
  assert.deepEqual(sounds.map((text) => JSON.parse(text)), [
    { version: 1, sounds: [list.sounds[0]], samples: [item(7, 3)] },
    { version: 1, sounds: [list.sounds[1]], samples: [] },
    { version: 1, sounds: [list.sounds[2]], samples: [item(8, 2), item(7, 3)] },
  ])
  assert.deepEqual(samples, recordings)
  assert.ok(SOUNDS_FILE.test('Mine.BLOODSOUNDS') && !SOUNDS_FILE.test('bloodsounds.zip'))
})

test('a file that ends early or has a wrong byte is refused', async () => {
  const file = await packSounds(bytes({ version: 1, sounds: [sound(1, 7)], samples: [item(7, 3)] }), new Map([[7, audio(1, 2, 3)]]))
  for (let size = 0; size < file.size; size += 7) await assert.rejects(readSounds(file.slice(0, size)), Error)
  const data = new Uint8Array(await file.arrayBuffer())
  for (let at = 40; at < data.length; at += 13) {
    const bad = data.slice()
    bad[at] ^= 0x10
    // The format does not cover some fields, such as dates. What is read then is still right.
    const read = await readSounds(new Blob([bad])).catch((error) => error)
    assert.ok(read instanceof Error || read.samples.get(7).channels[0][2] === 3, `byte ${at}`)
  }
})

test('hostile lists throw a plain error or leave out only what is wrong', async () => {
  const read = async (value, recordings = new Map()) => readSounds(await pack('sounds.json', bytes(value), recordings))
  for (const bad of ['', 'null', '[]', '{"sounds":', { version: 1 }, { version: 1, sounds: {} }]) await assert.rejects(read(bad), /^Error: It is damaged/)
  await assert.rejects(read({ version: 2, sounds: [] }), /different version/)
  await assert.rejects(readSounds(await packProject(bytes({}), new Map())), /whole song/)
  const odd = [null, 7, 'x', [], {}, { devices: 5 }, { devices: [null, 3, { samples: 'abc' }, { samples: [null, {}, [7], -1, 1e300] }] }]
  const { sounds } = await read({ version: 1, sounds: [...odd, sound(1, 7)], samples: [null, 5, { id: 'x' }, item(7, 3)] })
  assert.equal(sounds.length, 8)
  assert.deepEqual(JSON.parse(sounds[7]).samples, [item(7, 3)])
  assert.deepEqual(JSON.parse(sounds[6]).samples, [])
  // Audio that is longer than listed, and audio that is not listed.
  const { samples } = await read({ version: 1, sounds: [sound(1, 7)], samples: [item(7, 3), item(8, 1)] }, new Map([[7, audio(1, 2, 3, 4)], [8, audio(1)], [9, audio(1)]]))
  assert.deepEqual([...samples.keys()], [8])
})
