import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chooseReturn, recordReturn } from './hardware-record.js'
import { createFreezer } from './freeze.js'
import { createMidiOut } from './midi-out.js'
import { recordSynth } from './recorder.js'

const rate = 48000
const delayFrames = 137
const rows = [1, 2].map(hardware => ({ name: 'Synth ' + hardware, hardware, start: 0.25, end: 0.5 }))

// A MIDI lead from the output to a device that returns a single impulse after exactly 137 samples.
async function desk() {
  const context = { currentTime: 2, sampleRate: rate, state: 'running' }
  const now = () => 1000 * context.currentTime
  const notes = []
  const port = { name: 'Box', send(data, at = now()) {
    if ((data[0] & 240) === 144) notes.push({ at: Math.round(at * rate / 1000), key: data[1] })
  } }
  const tracks = rows.map(({ hardware, start, end }) => ({
    track: hardware, device: hardware + 10, name: 'Lead', port: 'Box', heard: true,
    notes: [start, end, 60 + hardware, 1], cells: [], moves: [],
    settings: [hardware, -1, -1, 0, 0, ...Array(16).fill(0)],
  }))
  const midiOut = createMidiOut({
    read: () => JSON.stringify({ tracks, loop_start: 0.25, loop_end: 0.5 }),
    context: () => context, tempo: () => ({ bpm: 120 }), now, setTimer: () => 1,
    requestMidi: () => Object.assign(new EventTarget(), { outputs: new Map([[1, port]]) }),
  })
  await midiOut.find()
  midiOut.changed()
  let zero, open = false
  const recorder = {
    recording: () => open,
    start(at, keep, use) {
      assert.deepEqual(use, [2])
      assert.equal(open, false)
      open = true
      zero = Math.round(rate * context.currentTime)
    },
    async stop(at, fit) {
      open = false
      const channels = [new Float32Array(fit(Math.round(context.currentTime * rate)) - zero)]
      for (const note of notes) channels[0][note.at + delayFrames - zero] = 1
      return { startTime: zero / rate, channels }
    },
  }
  const job = new AbortController()
  const config = {
    context, recorder, midiOut, signal: job.signal, channels: [2],
    delay: delayFrames / rate, wait: async () => { context.currentTime += 0.02 },
  }
  return { config, notes, job }
}

test('one MIDI output, no looping, exact input delay and retained leading silence', async () => {
  const { config, notes } = await desk()
  const sample = await recordSynth(rows[0], config)
  assert.deepEqual(notes.map(note => note.key), [61])
  assert.equal(sample.channels[0].indexOf(1), 12000)
  assert.equal(sample.channels[0].length, 72000)
})

test('stop halfway into a second synth cancels the first pending return too', async () => {
  const { config, job, notes } = await desk()
  const dropped = []
  const finished = []
  const freezer = createFreezer({
    app: { request: () => rows, done: ids => finished.push(ids), cancel: id => dropped.push(id) },
    audio: { provide() {}, dropSample() {} }, store: { putSample() {} }, importSample: () => 9,
    status() {}, report: assert.fail, ready() {},
    prepareHardware: () => ({
      signal: job.signal, close() {},
      record: row => recordSynth(row, { ...config, progress: left => {
        if (row.hardware === 2 && left < 1.15) job.abort()
      } }),
    }),
  })
  await freezer.run()
  assert.deepEqual(notes.map(note => note.key), [61, 62])
  assert.equal(config.recorder.recording(), false)
  assert.deepEqual(dropped, [9])
  assert.deepEqual(finished, [[]])
})

test('the return labels an estimate and can measure and remember this input', async t => {
  const [measure, cancel, record, status] = [{}, {}, {}, {}]
  const dialog = {
    style: {}, setAttribute() {}, showModal() {}, close() {}, remove() {},
    querySelector: key => key === '[role=status]' ? status : {},
    querySelectorAll: () => [measure, cancel, record],
  }
  globalThis.document = { createElement: () => dialog, body: { append() {} } }
  t.after(() => { delete globalThis.document })
  const settings = { delays: { other: 0.01 } }
  const choosing = chooseReturn(rows, {
    recorder: { opened: () => true, recording: () => false, inputChannels: () => 0, measureLatency: async () => 0.025 },
    context: { resume: async () => {} }, delay: 0.05, inputName: 'Box', settings, remember: change => Object.assign(settings, change),
  })
  assert.match(status.textContent, /Estimated.*50.0 ms/)
  assert.match(dialog.innerHTML, /Keep this page in view/)
  // Its buttons look like those of the other panels.
  assert.match(dialog.innerHTML, /#synth-return button \{ background: var\(--button\)/)
  assert.equal(dialog.id, 'synth-return')
  await measure.onclick()
  assert.match(status.textContent, /Measured.*25.0 ms/)
  assert.deepEqual(settings.delays, { other: 0.01, Box: 0.025 })
  record.onclick()
  const chosen = await choosing
  chosen.close()
})

test('leaving the page keeps complete bars and records the unfinished bar again', async () => {
  const { config } = await desk()
  const page = new EventTarget()
  const starts = []
  let takes = 0
  config.midiOut = { record(id, start) {
    starts.push(start)
    return { step() {}, stop() {} }
  } }
  const stop = config.recorder.stop
  config.recorder.stop = async (...args) => {
    const made = await stop(...args)
    made.channels[0].fill(++takes)
    return made
  }
  config.wait = async () => {
    config.context.currentTime += 0.1
    if (!takes && config.context.currentTime > 5.2) {
      page.hidden = true
      page.dispatchEvent(new Event('visibilitychange'))
      config.context.currentTime += 10
    }
  }
  const made = await recordReturn({ ...rows[0], end: 6, bars: [2, 4] }, config, async second => {
    assert.equal(second, 2)
    page.hidden = false
  }, page)
  assert.deepEqual(starts, [0.25, 2])
  const [data] = made.channels
  assert.equal(data.length, 7 * rate)
  assert.deepEqual([data[0], data[rate / 4], data[2 * rate - 1], data[2 * rate]], [0, 1, 1, 2])
})

test('the driver return uses named channels and keeps the delay saved for browser audio', async t => {
  const measure = {}, start = {}, status = {}, labels = []
  const select = { add: option => labels.push(option.text) }
  const dialog = {
    setAttribute() {}, showModal() {}, close() {}, remove() {},
    querySelector: key => key === 'select' ? select : key === '[role=status]' ? status : {},
    querySelectorAll: () => [measure, {}, start],
  }
  globalThis.document = { createElement: () => dialog, body: { append() {} } }
  globalThis.Option = class { constructor(text) { this.text = text } }
  t.after(() => { delete globalThis.document; delete globalThis.Option })
  const settings = { delays: { Desk: 0.05 } }
  const choosing = chooseReturn(rows, {
    recorder: {
      opened: () => true, recording: () => false, inputChannels: () => 2, driver: {},
      channelNames: ['Left', 'Right'], latency: () => ({ total: 0.012 }),
    },
    context: {}, delay: 0.05, settings, inputName: 'Desk', remember: change => Object.assign(settings, change),
  })
  assert.deepEqual(labels, ['Left', 'Left + Right', 'Right'])
  assert.match(status.textContent, /driver 12.0 ms/)
  assert.equal(measure.hidden, true)
  start.onclick()
  const chosen = await choosing
  chosen.close()
  assert.deepEqual(settings.delays, { Desk: 0.05 })
})
