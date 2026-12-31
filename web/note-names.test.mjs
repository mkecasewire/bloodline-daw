import assert from 'node:assert/strict'
import test from 'node:test'
import { readNoteNames, setNoteNames, shownNote } from './note-names.js'
import { nearestString } from './tuner.js'

test('the tuner and the chords of a sheet have the names that were chosen, and a damaged choice is the usual one', () => {
  const kept = new Map([['notes', 12]])
  const settings = { get: (name) => kept.get(name), set: (name, value) => kept.set(name, value) }
  const row = () => [493.88, 466.16, 261.63].map((hz) => nearestString(null, hz).note).concat(shownNote('B♭') + 'm7').join(' ')
  assert.equal(readNoteNames(settings), 1)
  assert.equal(row(), 'B4 A♯4 C4 B♭m7')
  assert.ok(setNoteNames(settings, 3))
  assert.equal(row(), 'H3 B3 C3 Bm7')
  assert.ok(setNoteNames(settings, 8))
  assert.equal(row(), 'si5 la♯5 do5 si♭m7')
  assert.ok(!setNoteNames(settings, 9))
  assert.equal(readNoteNames(settings), 8)
  assert.ok(setNoteNames(settings, 1))
})
