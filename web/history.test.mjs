import assert from 'node:assert/strict'
import { test } from 'node:test'
import { expiredVersions, summary } from './history.js'

const save = (project) => new TextEncoder().encode(JSON.stringify({ version: 1, project, samples: [] }))

test('length includes leading silence and ends at the last clip end, regardless of clip order', () => {
  const tracks = [{ id: 1 }, { id: 2, mute: true }]
  const clips = [
    { track: 2, start: 9, offset: 7, dur: 3.25 },
    { track: 1, start: 10, offset: 0, dur: 1 },
    { track: 1, start: 0, offset: 5, dur: 4 },
  ]
  assert.deepEqual(summary(save({ tracks, clips, bpm: 120 })), { tracks: 2, clips: 3, seconds: 7.75 })
  assert.deepEqual(summary(save({ tracks, clips: [], bpm: 120 })), { tracks: 2, clips: 0, seconds: 0 })
})

test('notes keep their length in beats', () => {
  const clips = [{ track: 1, start: 80, dur: 16, tempo: 60 }]
  assert.equal(summary(save({ tracks: [{ id: 1 }], clips, bpm: 120 })).seconds, 48)
})

const minute = 60_000
const hour = 60 * minute
const day = 24 * hour
const now = Date.UTC(2026, 0, 1, 12, 30)
const version = (id, age, name = '') => ({ id, time: now - age, name })

test('keep the last hour, then the newest each hour for a day and each day for 30 days', () => {
  const versions = [
    version(1, 30 * day),
    version(2, 30 * day - 1),
    version(3, day + 2 * hour),
    version(4, day),
    version(5, day - 1),
    version(6, 2 * hour),
    version(7, hour + minute),
    version(8, hour),
    version(9, hour - 1),
    version(10, hour - 2),
  ]
  assert.deepEqual(expiredVersions(versions, now), [7, 3, 1])
  assert.deepEqual(expiredVersions([...versions].reverse(), now), [7, 3, 1])
})

test('named versions survive independently and the higher id wins ties', () => {
  const versions = [
    version(1, 60 * day, 'First take'),
    version(2, 2 * hour, 'Rough mix'),
    version(3, 2 * hour + minute),
    version(4, 2 * hour + minute),
    version(5, -minute),
  ]
  assert.deepEqual(expiredVersions(versions, now), [3])
  assert.deepEqual(expiredVersions(versions, now + 31 * day), [5, 4, 3])
})

test('frequent pruning preserves the same hourly and daily versions as a single pass', () => {
  const versions = Array.from({ length: 36 * 6 }, (_, i) => version(i, i * 10 * minute))
  let kept = versions
  for (let delta = 0; delta <= 2 * day; delta += 10 * minute) {
    const expired = new Set(expiredVersions(kept, now + delta))
    kept = kept.filter((v) => !expired.has(v.id))
  }
  const expired = new Set(expiredVersions(versions, now + 2 * day))
  assert.deepEqual(kept, versions.filter((v) => !expired.has(v.id)))
  // The newest save is at 12:30 UTC. The previous day ends with the one at 23:50.
  assert.deepEqual(kept.map((v) => v.id), [0, 76])
})
