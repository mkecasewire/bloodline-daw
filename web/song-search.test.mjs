import assert from 'node:assert/strict'
import { test } from 'node:test'
import { indexSong, indexRows, keepIndex, forgetIndex } from './song-search.js'

const saved = {
  project: {
    bpm: [{ beat: 0, bpm: 120 }, { beat: 4, bpm: 60 }],
    key: { tonic: 9, scale: 1 },
    tracks: [
      { id: 1, name: 'Keys', instrument: { kind: 107 }, effects: [{ plugin: { name: 'Chime' } }] },
      { id: 2, name: 'Bass' },
    ],
    clips: [
      { track: 1, name: 'Intro', start: 0, dur: 4, tempo: 60 },
      { track: 2, name: 'Riff', start: 4, dur: 2 },
    ],
    markers: [{ name: 'Chorus' }],
    cells: [{ clip: { name: 'Break' } }],
  },
  notepad: 'Lyrics\nCome home',
  samples: [{ name: 'Knock.wav', get peaks() { throw Error('Search read the peaks') } }],
}

test('a saved index describes the arrangement and the sounds without their data', () => {
  const row = indexSong(saved)
  for (const word of ['keys', 'bass', 'intro', 'riff', 'chorus', 'break', 'come home', 'knock.wav']) {
    assert.ok(row.text.includes(word), word)
  }
  assert.equal(row.plugins, 'chime')
  assert.deepEqual(row.kinds, [107])
  assert.equal(row.bpm, 120)
  assert.deepEqual(row.key, { tonic: 9, scale: 1 })
  assert.equal(row.tracks, 2)
  assert.equal(row.seconds, 4)
  assert.deepEqual(row.picture, [...Array(16).fill(1), ...Array(16).fill(2)])
  assert.deepEqual(row.colours, [0, 1, 0, 0, 0, 0])
  const packed = JSON.stringify({ picture: row.picture, colours: row.colours })
  assert.ok(packed.length <= 2048)
})

test('only missing entries read project JSON and an unreadable song keeps its name', async () => {
  const map = new Map([
    ['project2', new TextEncoder().encode(JSON.stringify({ ...saved, samples: [] }))],
    ['project3', Uint8Array.of(255)],
  ])
  const reads = []
  const projects = {
    get(key) {
      const request = { result: map.get(key) }
      if (key.startsWith('project')) reads.push(key)
      queueMicrotask(() => request.onsuccess({ target: request }))
      return request
    },
    put: (item, key) => map.set(key, item),
    delete: (key) => map.delete(key),
  }
  keepIndex(projects, 1, saved)
  keepIndex(projects, 2, saved)
  forgetIndex(projects, 2)
  const rows = [{ id: 1 }, { id: 2 }, { id: 3, name: 'Old idea' }]
  indexRows(projects, rows, (id) => 'project' + id)
  await new Promise(setImmediate)
  assert.deepEqual(reads, ['project2', 'project3'])
  assert.equal(rows[0].search.tracks, 2)
  assert.equal(rows[1].search.tracks, 2)
  assert.deepEqual(rows[2], { id: 3, name: 'Old idea', search: { unreadable: true } })
})

test('a song that could not be read is tried once by each build of the app, and its save is left alone', async () => {
  const json = new TextEncoder().encode(JSON.stringify({ ...saved, samples: [] }))
  const map = new Map([['song-search:1', { unreadable: true }], ['project1', json], ['song-search:2', { unreadable: true }], ['project2', Uint8Array.of(255)]])
  let reads = 0
  const projects = {
    get(key) {
      const request = { result: map.get(key) }
      if (key.startsWith('project')) reads++
      queueMicrotask(() => request.onsuccess({ target: request }))
      return request
    },
    put(item, key) {
      assert.match(key, /^song-search:/)
      map.set(key, item)
    },
  }
  async function search(build) {
    const rows = [{ id: 1 }, { id: 2 }]
    indexRows(projects, rows, (id) => 'project' + id, build)
    await new Promise(setImmediate)
    assert.equal(rows[0].search.tracks, 2)
    assert.deepEqual(rows[1].search, { unreadable: true })
    return reads
  }
  assert.deepEqual([await search('a'), await search('a'), await search('b'), await search('b')], [2, 2, 3, 3])
})
