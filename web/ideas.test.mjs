import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createIdeas, mix } from './ideas.js'

const wait = () => new Promise((resolve) => setImmediate(resolve))

// Stands in for the app: `request` is what the panel asks for, `room` whether an idea fits.
function setup() {
  const memory = new WebAssembly.Memory({ initial: 1 })
  const app = { request: { style: 0, seed: 1, bpm: 120, gain: 0.5, parts: [{ part: 'drums', variation: 1 }, { part: 'bass', variation: 1 }] }, room: true }
  const log = { progress: [], placed: [], cancelled: [], kept: [], reports: [], preview: [], jobs: [] }
  const x = {
    memory,
    blood_alloc: () => 1024,
    blood_free() {},
    app_idea_request(handle, ptr, length) {
      const bytes = new TextEncoder().encode(JSON.stringify(app.request))
      if (length >= bytes.length) new Uint8Array(memory.buffer).set(bytes, ptr)
      return bytes.length
    },
    app_idea: (handle, value) => log.progress.push(value),
    app_idea_place(handle, ptr, count) {
      if (!app.room) return 0
      log.placed.push([...new Uint32Array(memory.buffer, ptr, count)])
      return 1
    },
  }
  let ids = 0
  const ideas = createIdeas({
    ui: () => ({ exports: x, handle: 1n, wake() {} }),
    rate: () => 48000,
    preview: () => ({ select: (id) => log.preview.push(id), play: () => log.preview.push('play'), stop: () => log.preview.push('stop') }),
    select() {},
    importSample: async () => ++ids,
    cancel: (id) => log.cancelled.push(id),
    keep: (id) => log.kept.push(id),
    report: (text) => log.reports.push(text),
    make: (settings, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason))
      const audio = { channels: [new Float32Array([0.25]), new Float32Array([0.5])], rate: 48000, name: settings.part }
      log.jobs.push({ settings, signal, done: () => resolve(audio), fail: () => reject(Error('out of memory')) })
    }),
  })
  return { ideas, app, log }
}

test('listening loops the sum of the parts, and a change makes only what is new', async () => {
  const { ideas, app, log } = setup()
  ideas.hear()
  assert.equal(log.jobs.length, 2)
  for (const job of log.jobs) job.done()
  await wait()
  const first = ideas.playing()
  assert.ok(first < -2)
  assert.deepEqual(ideas.sample(first).channels.map((data) => data[0]), [0.25, 0.5])
  assert.equal(ideas.sample(first).loop, true)
  assert.equal(log.progress.at(-1), 1)

  app.request.parts[1].variation = 2
  ideas.hear()
  assert.deepEqual(log.jobs.slice(2).map((job) => job.settings.part), ['bass'])
  // The old loop goes on until the new one is ready.
  assert.equal(ideas.playing(), first)
  log.jobs[2].done()
  await wait()
  assert.notEqual(ideas.playing(), first)
  ideas.ended(first)
  assert.notEqual(ideas.playing(), 0)
  ideas.ended(ideas.playing())
  assert.equal(ideas.playing(), 0)
  assert.equal(log.progress.at(-1), -1)
})

test('stopping ends the work without a message, and a failure ends every part with one', async () => {
  const { ideas, log } = setup()
  ideas.hear()
  ideas.stop()
  await wait()
  assert.ok(log.jobs.every((job) => job.signal.aborted))
  assert.deepEqual(log.reports, [])
  ideas.hear()
  log.jobs[2].fail()
  await wait()
  assert.ok(log.jobs[3].signal.aborted)
  assert.deepEqual(log.reports, ['The idea could not be made: out of memory.'])
  assert.equal(ideas.playing(), 0)
})

test('adding makes the parts again when the tempo changed meanwhile', async () => {
  const { ideas, app, log } = setup()
  ideas.add((job) => job())
  app.request.bpm = 90
  for (const job of log.jobs) job.done()
  await wait()
  assert.deepEqual(log.placed, [])
  assert.deepEqual(log.cancelled, [1, 2])
  assert.deepEqual(log.jobs.slice(2).map((job) => job.settings.bpm), [90, 90])
  for (const job of log.jobs) job.done()
  await wait()
  assert.deepEqual(log.placed, [[3, 4]])
  assert.deepEqual(log.kept, [3, 4])
})

test('an idea that does not fit, or is stopped, leaves no audio behind', async () => {
  const { ideas, app, log } = setup()
  app.room = false
  ideas.add((job) => job())
  for (const job of log.jobs) job.done()
  await wait()
  assert.deepEqual(log.cancelled, [1, 2])
  assert.equal(log.reports.length, 1)
  assert.deepEqual(log.kept, [])
  let queued
  ideas.add((job) => { queued = job })
  ideas.stop()
  await queued()
  assert.equal(log.jobs.length, 2)
})

test('another idea starts at the next bar of the loop that plays', async () => {
  let t = 0
  const memory = new WebAssembly.Memory({ initial: 1 })
  const app = { request: { style: 0, seed: 1, bpm: 240, bars: 1, beats: 4, gain: 0.5, parts: [{ part: 'drums', variation: 1 }] } }
  const log = { progress: [], preview: [], jobs: [] }
  const x = {
    memory,
    blood_alloc: () => 1024,
    blood_free() {},
    app_idea_request(handle, ptr, length) {
      const bytes = new TextEncoder().encode(JSON.stringify(app.request))
      if (length >= bytes.length) new Uint8Array(memory.buffer).set(bytes, ptr)
      return bytes.length
    },
    app_idea: (handle, value) => log.progress.push(value),
  }
  const ideas = createIdeas({
    ui: () => ({ exports: x, handle: 1n, wake() {} }),
    rate: () => 48000,
    now: () => t,
    preview: () => ({ select: (id) => log.preview.push(id), play: () => log.preview.push('play'), stop: () => log.preview.push('stop') }),
    select() {},
    importSample: async () => 1,
    cancel() {},
    keep() {},
    report() {},
    make: (settings, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason))
      const audio = { channels: [new Float32Array([0.25]), new Float32Array([0.5])], rate: 48000, name: settings.part }
      log.jobs.push({ settings, signal, done: () => resolve(audio) })
    }),
  })
  ideas.hear()
  log.jobs[0].done()
  await wait()
  const first = ideas.playing()
  t = 0.25
  app.request = { ...app.request, seed: 2, atBar: true }
  ideas.hear()
  log.jobs[1].done()
  await wait()
  // A quarter of a second into a one-second bar: the first loop is still the one that plays.
  assert.equal(ideas.playing(), first)
  t = 1
  await new Promise((resolve) => setTimeout(resolve, 850))
  assert.notEqual(ideas.playing(), first)
  assert.equal(log.progress.at(-1), 1)
  // Waiting for the bar is no setting: the same idea without it uses the parts that are made already.
  app.request = { ...app.request, atBar: false }
  ideas.hear()
  await wait()
  assert.equal(log.jobs.length, 2)
  ideas.stop()
})

test('mixing leaves the parts as they are', () => {
  const part = { channels: [new Float32Array([1, 2]), new Float32Array([3, 4])] }
  assert.deepEqual(mix([part, part], 0.5), [new Float32Array([1, 2]), new Float32Array([3, 4])])
  assert.equal(part.channels[0][0], 1)
})
