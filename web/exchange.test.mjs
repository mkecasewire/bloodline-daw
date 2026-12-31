// Run with: node --test web/exchange.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pack, packProject, TRACKS_ENTRY, unpackProject } from './bundle.js'
import { addTracks, packTracks, uncovered, unpackTracks } from './exchange.js'

const tone = (frames, value, channels = 1, rate = 48000) => ({
  rate,
  channels: Array.from({ length: channels }, (_, i) => new Float32Array(frames).fill(value + i)),
})

const describe = (id, { rate, channels }) => ({ id, name: `r${id}`, bpm: 0, rate, channels: channels.length, frames: channels[0].length })

const tracksJson = (samples) =>
  new TextEncoder().encode(JSON.stringify({ version: 4, project: {}, samples: [...samples].map(([id, s]) => describe(id, s)) }))

/** A song that behaves like the app: a recording counts once all its frames have arrived. */
function fakeSong(audio, { room = 99, refuse = false } = {}) {
  const items = new Map([...audio].map(([id, sample]) => [id, { ...describe(id, sample), fed: sample.channels[0].length }]))
  const stored = new Map(audio)
  const added = []
  const complete = () => [...items.values()].filter((x) => x.fed === x.frames)
  let next = 100
  return {
    items, stored, added, complete,
    samples: complete,
    read: async (id) => stored.get(id),
    begin(info) {
      if (items.size >= room) return 0
      items.set(++next, { id: next, ...info, fed: 0 })
      return next
    },
    feed(id, left, right) {
      assert.equal(left.length, right.length)
      items.get(id).fed += left.length
      return items.get(id).fed <= items.get(id).frames
    },
    drop: (id) => items.delete(id),
    add(json, pairs) {
      for (const [, id] of pairs) assert.ok(complete().some((x) => x.id === id))
      if (!refuse) added.push(pairs)
      return !refuse
    },
    store: (id, sample) => stored.set(id, sample),
  }
}

const theirs = new Map([[1, tone(40000, 0.5, 2)], [2, tone(10, 0.1)], [3, tone(10, 0.2)]])

test('tracks travel with the audio they list and are never opened as a song', async () => {
  const asked = []
  const json = tracksJson(theirs)
  const { file, missing } = await packTracks(json, async (id) => {
    asked.push(id)
    return id === 3 ? undefined : theirs.get(id)
  })
  assert.deepEqual(asked, [1, 2, 3])
  assert.deepEqual(missing, ['r3'])
  const back = await unpackTracks(file)
  assert.deepEqual(back.json, json)
  assert.deepEqual([...back.samples], [...theirs].slice(0, 2))
  await assert.rejects(unpackProject(file), /holds tracks, not a whole song/)
  await assert.rejects(unpackTracks(await packProject(json, theirs)), /holds a whole song/)
})

test('an original that goes out beside its covered copy is named', () => {
  const list = (samples) => new TextEncoder().encode(JSON.stringify({ samples }))
  const [original, covered] = [{ id: 1, name: 'Voice' }, { id: 2, name: 'Words covered', covers: { sample: 1 } }]
  assert.deepEqual(uncovered(list([original, covered]), list([original, covered])), ['Voice'])
  assert.deepEqual(uncovered(list([original]), list([original, covered])), ['Voice'])
  assert.deepEqual(uncovered(list([covered]), list([original, covered])), [])
})

test('damaged files are refused', async () => {
  const { file } = await packTracks(tracksJson(theirs), async (id) => theirs.get(id))
  const bytes = new Uint8Array(await file.arrayBuffer())
  await assert.rejects(unpackTracks(file.slice(0, bytes.length - 40)))
  const bent = bytes.slice()
  bent[bytes.length >> 1] ^= 1
  await assert.rejects(unpackTracks(new Blob([bent])), /damaged/)
  for (const text of ['{', 'null', '{"samples":3}', '{"samples":[null]}']) {
    await assert.rejects(unpackTracks(await pack(TRACKS_ENTRY, new TextEncoder().encode(text), new Map())), /damaged/)
  }
  // The audio is not what the tracks say.
  const swapped = await pack(TRACKS_ENTRY, tracksJson(theirs), new Map([[1, theirs.get(2)]]))
  await assert.rejects(unpackTracks(swapped), /does not match/)
})

test('recordings the song has are not stored twice, and equal ids do not mix', async () => {
  // Id 1 is something else here. Id 7 looks like the file's 2, and 8 is the same recording.
  const nan = tone(10, NaN)
  const file = new Map([[1, theirs.get(1)], [2, nan], [3, theirs.get(3)]])
  const song = fakeSong(new Map([[1, tone(10, 0.9)], [7, tone(10, 0.3)], [8, tone(10, NaN)]]))
  const json = tracksJson(theirs)
  file.delete(3) // Missing audio: no pair for it.
  await addTracks({ json, samples: file }, song)
  assert.deepEqual(song.added, [[[1, 101], [2, 8]]])
  assert.deepEqual([...song.stored.keys()], [1, 7, 8, 101])
  assert.equal(song.stored.get(101), theirs.get(1))
  // The same file again finds everything.
  await addTracks({ json, samples: file }, song)
  assert.deepEqual(song.added[1], [[1, 101], [2, 8]])
  assert.equal(song.stored.size, 4)
})

test('stopping or failing leaves nothing behind', async () => {
  const json = tracksJson(theirs)
  const clean = (song) => {
    assert.deepEqual([song.items.size, song.stored.size, song.added.length], [1, 1, 0])
  }
  const mine = new Map([[1, tone(10, 0.9)]])

  const stop = new AbortController()
  const stopped = fakeSong(mine)
  const { feed } = stopped
  stopped.feed = (...args) => {
    stop.abort()
    // What an automatic save would keep at this moment.
    assert.equal(stopped.complete().length, 1)
    return feed(...args)
  }
  await assert.rejects(addTracks({ json, samples: theirs }, stopped, stop.signal), { name: 'AbortError' })
  clean(stopped)

  const full = fakeSong(mine, { room: 3 })
  await assert.rejects(addTracks({ json, samples: theirs }, full), /no room/)
  clean(full)

  const refused = fakeSong(mine, { refuse: true })
  await assert.rejects(addTracks({ json, samples: theirs }, refused), /could not be added/)
  clean(refused)
})
