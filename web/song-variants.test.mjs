import assert from 'node:assert/strict'
import test from 'node:test'
import { differences } from './song-variants.js'

test('variants compare notes under the same id and both bars of a move across a time signature change', () => {
  const saved = (pitch, start, one) => new TextEncoder().encode(JSON.stringify({
    notes: [{ id: 3, notes: [0, 1, pitch, 1, 0] }], samples: [],
    project: {
      beats_per_bar: [{ bar: 0, beats: 4, one }, { bar: 2, beats: 6, value: 8 }],
      tracks: [{ id: 1, name: 'Lead' }, { id: 2, name: 'Bass' }],
      clips: [{ id: 4, track: 1, start: 4, sample: 3 }, { id: 5, track: 1, start, sample: 3 }],
    },
  }))
  assert.deepEqual(differences(saved(60, 8), saved(60, 8)), [])
  assert.deepEqual(differences(saved(60, 8), saved(64, 11)), ['Lead — clips starting in bars 2, 3, 4'])
  assert.deepEqual(differences(saved(60, 8, 2), saved(64, 11, 2)), ['Lead — clips starting in bars 0, 1, 2'])
})
