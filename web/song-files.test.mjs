import assert from 'node:assert/strict'
import { test } from 'node:test'
import { joinSides, runSongFilesJob, together, withBarsOf } from './song-files.js'

const mono = (values, rate = 4) => ({ rate, channels: [Float32Array.from(values)] })
const audio = new Map([[1, mono([0.5, 0.5])], [2, mono([0.25, 0.25, 0.25, 0.25], 8)], [3, { rate: 4, channels: [Float32Array.of(1, 1), Float32Array.of(0, 0)] }]])
const read = async (id) => audio.get(id)

test('recordings are heard together, each from its own time and at its own rate', async () => {
  const mix = await together([{ id: 1, at: 0 }, { id: 2, at: 0.25 }, { id: 9, at: 0 }, { id: 3, at: 1 }], read)
  assert.deepEqual([mix.rate, [...mix.channels[0]]], [4, [0.5, 0.75, 0.25, 0, 0.5, 0.5]])
  assert.equal(await together([{ id: 9, at: 0 }], read), null)
  const loud = await together([{ id: 1, at: 0 }, { id: 1, at: 0 }, { id: 1, at: 0 }, { id: 1, at: 0 }], read)
  assert.equal(Math.max(...loud.channels[0]), 1)
})

test('two sides become one recording as long as the longer one', () => {
  const { rate, channels } = joinSides(mono([1, 2, 3]), mono([4]))
  assert.deepEqual([rate, channels.map((c) => [...c])], [4, [[1, 2, 3], [4, 0, 0]]])
})

/** A host with this job, and what happened. */
function hostOf(job, more = {}) {
  const did = []
  const text = JSON.stringify({ turn: 1, make: false, drums: [], all: [], tones: [], pairs: [], ...job })
  let open = true
  return { did, close: () => { open = false }, job: () => (open ? text : ''), read,
    key: async () => ({ key: [9, 1, 0.9], runnerUp: [0, 0, 0.5] }),
    add: async (name) => (did.push(`add ${name}`), 50),
    keep: async (id) => did.push(`keep ${id}`), drop: (id) => did.push(`drop ${id}`),
    done(ids, words = []) { did.push(['done', [...ids], [...words]]); open = false; return true }, ...more }
}

test('the beats come from the drums, or from everything if those have none, and a failure leaves them out', async () => {
  const heard = []
  const beats = async ({ channels: [data] }) => (heard.push(data.length), heard.length === 1 ? [4, 0] : [4, 1, 0.5, 0, 1, 1])
  const host = hostOf({ drums: [{ id: 1, at: 0 }], all: [{ id: 1, at: 0 }, { id: 3, at: 1 }], tones: [{ id: 3, at: 1 }] })
  await runSongFilesJob(host, beats)
  assert.deepEqual([heard, host.did], [[2, 6], [['done', [], [9, 1, 0.9, 0.5, 4, 1, 0.5, 0, 1, 1]]]])
  const lost = hostOf({ all: [{ id: 1, at: 0 }], tones: [{ id: 1, at: 0 }] }, { key: async () => { throw Error('busy') } })
  await runSongFilesJob(lost, async () => { throw Error('no beats') })
  assert.deepEqual(lost.did, [['done', [], [-1, 0, 0, 0]]])
})

test('joined files are kept once the song has them, and dropped if the window was closed or one is missing', async () => {
  const pairs = [{ left: 1, right: 2, name: 'Gtr' }]
  const good = hostOf({ make: true, pairs })
  await runSongFilesJob(good)
  assert.deepEqual(good.did, ['add Gtr', ['done', [50], []], 'keep 50'])
  const closed = hostOf({ make: true, pairs }, { add: async () => (closed.close(), 50) })
  await runSongFilesJob(closed)
  assert.deepEqual(closed.did, ['drop 50'])
  const missing = hostOf({ make: true, pairs: [...pairs, { left: 1, right: 9, name: 'Vox' }] })
  await assert.rejects(runSongFilesJob(missing), /Vox is missing/)
  assert.deepEqual(missing.did, ['add Gtr', 'drop 50', ['done', [], []]])
})

test('the bars of all tracks go to the beats of the drums only where most beats agree', () => {
  const words = (bar, times, places) => [bar, times.length, ...times, ...places, times.length, 0.9]
  const drums = words(4, [0.5, 1, 1.5, 2, 2.5], [0, 1, 2, 3, 0])
  assert.deepEqual(withBarsOf(drums, words(4, [1.02, 1.48, 2, 2.5], [3, 0, 1, 2])), words(4, [0.5, 1, 1.5, 2, 2.5], [2, 3, 0, 1, 2]))
  for (const others of [[], words(3, [0.5, 1, 1.5], [1, 2, 0]), words(4, [], []), words(4, [0.75, 1.25, 1.75, 2.25], [2, 3, 0, 1])]) assert.equal(withBarsOf(drums, others), drums)
})
