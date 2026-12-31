import assert from 'node:assert/strict'
import { test } from 'node:test'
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
