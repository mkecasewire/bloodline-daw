import assert from 'node:assert/strict'
import test from 'node:test'
import { openSettings } from './settings.js'
import { openTrackViews } from './track-views.js'

test('views stay with their song, go with a copy and end with the song', () => {
  const kept = new Map()
  const storage = () => ({ getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) })
  const drums = [{ name: 'Drums', tracks: [1, 4] }]
  openTrackViews(openSettings(storage)).keep(3, drums)
  const views = openTrackViews(openSettings(storage))
  assert.deepEqual(views.of(3), drums)
  assert.deepEqual(views.of(4), [])
  views.copy(3, 5)
  views.keep(3, [])
  assert.deepEqual([views.of(3), views.of(5)], [[], drums])
  // Without stored songs nothing is kept for no song.
  views.keep(undefined, drums)
  assert.deepEqual(views.of(undefined), [])
})

test('damaged settings give no views', () => {
  const settings = { get: () => 'broken', set() {} }
  assert.deepEqual(openTrackViews(settings).of(1), [])
})

test('the folded tracks of a song are kept beside its views', () => {
  const values = {}
  const settings = { get: (key) => values[key], set: (key, value) => (values[key] = value) }
  openTrackViews(settings, 'foldedTracks').keep(3, [2, 5])
  assert.deepEqual([openTrackViews(settings, 'foldedTracks').of(3), openTrackViews(settings).of(3)], [[2, 5], []])
})
