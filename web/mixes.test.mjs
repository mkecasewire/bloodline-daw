// Run with: node --test web/mixes.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runMixJob } from './mixes.js'

/** A page whose song is its place, and what was asked of it. */
function page(job, more = {}) {
  const did = { shown: [], spans: [], done: [], files: null, notes: [] }
  let place = 0
  const host = {
    text: JSON.stringify(job),
    job: () => host.text,
    show: (to) => (did.shown.push((place = to)), true),
    done: (loud) => did.done.push(loud),
    plan: async () => place,
    span: () => ({ leastSec: 4 + place }),
    bounce: async (plan, span) => (did.spans.push(span), { wav: `sound ${plan}`, peak: plan ? 2 : 0.5 }),
    loudness: async (wav) => (wav === 'sound 0' ? -12 : -20),
    zip: async (files) => files,
    download: (files, name) => { did.files = { name, files } },
    status() {},
    note: (text) => did.notes.push(text),
    ...more,
  }
  return { host, did }
}
const job = (more) => ({ turn: 1, export: false, song: 'Rain', places: [0, 2], names: ['Loud', 'A/B'], start_s: 3, end_s: 9, ...more })

test('both mixes are measured in the same seconds, and one that would clip counts as loud as it plays', async () => {
  const { host, did } = page(job())
  await runMixJob(host)
  assert.deepEqual(did.shown, [0, 2])
  assert.deepEqual(did.spans, [{ startSec: 3, endSec: 9 }, { startSec: 3, endSec: 9 }])
  assert.equal(did.done.length, 1)
  assert.equal(did.done[0][0], -12)
  assert.ok(Math.abs(did.done[0][1] - (-20 + 6.02)) < 0.01)
})

test('every mix becomes a file with its name, of the whole song with the end of an export', async () => {
  const { host, did } = page(job({ export: true, places: [1, 2] }))
  await runMixJob(host)
  assert.deepEqual(did.spans, [{ leastSec: 5 }, { leastSec: 6 }])
  assert.equal(did.files.name, 'Rain mixes.zip')
  assert.deepEqual(did.files.files.map((file) => file.blob), ['sound 1', 'sound 2'])
  assert.match(did.files.files[0].name, /^01 Loud\.wav$/)
  assert.doesNotMatch(did.files.files[1].name, /\//)
  assert.deepEqual(did.done, [[]])
})

test('a job that was stopped writes nothing, also when another has begun', async () => {
  for (const next of ['', JSON.stringify(job({ turn: 2 }))]) {
    const { host, did } = page(job({ export: true, places: [1, 2] }))
    host.plan = async () => ((host.text = next), 1)
    await runMixJob(host)
    assert.equal(did.files, null)
    assert.deepEqual([did.done, did.spans], [[], []])
  }
})

test('a failure ends the job and is passed on', async () => {
  const { host, did } = page(job(), { bounce: async () => { throw Error('No room') } })
  await assert.rejects(runMixJob(host), /No room/)
  assert.deepEqual(did.done, [[]])
})
