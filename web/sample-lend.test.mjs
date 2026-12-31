import assert from 'node:assert/strict'
import test from 'node:test'
import { createSampleLend } from './sample-lend.js'

function fixture(channels) {
  const memory = { buffer: new ArrayBuffer(65536) }
  let next = 16
  const wish = { sample: 3, from: 100, frames: 50 }
  const answers = []
  const reads = []
  const timers = []
  const song = { open: 1 }
  const exports = {
    memory,
    blood_alloc: (bytes) => ((next += bytes + 16), next - bytes - 16 - (next % 16)),
    blood_free() {},
    app_sample_wanted(_, p, n) {
      if (n >= 3) new Float64Array(memory.buffer, p, 3).set([wish.sample, wish.from, wish.frames])
      return 3
    },
    app_sample_lent(_, sample, from, l, ln, r, rn) {
      answers.push({ sample, from, left: [...new Float32Array(memory.buffer, l, ln)], right: rn ? [...new Float32Array(memory.buffer, r, rn)] : [] })
      return 1
    },
  }
  const wanted = createSampleLend({
    ui: () => ({ exports, handle: 1, wake() {} }),
    store: { song: () => song.open, sample: async (id) => (reads.push(id), channels && { rate: 8000, channels }) },
    wait: (run) => timers.push(run),
    stop() {},
  })
  return { wanted, wish, answers, reads, timers, song }
}

const ramp = Float32Array.from({ length: 1000 }, (_, i) => i / 1024)

test('a piece is cut out of the recording, which is read once and let go after a while', async () => {
  const { wanted, wish, answers, reads, timers, song } = fixture([ramp, ramp.map((x) => -x)])
  await wanted(3)
  assert.equal(answers[0].left.length, 50)
  assert.equal(answers[0].left[0], 100 / 1024)
  assert.equal(answers[0].right[49], -149 / 1024)
  wish.from = 900
  // At once, so that the next move of a drag has it.
  wanted(3)
  assert.equal(answers[1].from, 900)
  assert.deepEqual(reads, [3])
  timers.at(-1)()
  await wanted(3)
  assert.deepEqual(reads, [3, 3])
  song.open = 2
  await wanted(3)
  assert.deepEqual(reads, [3, 3, 3])
})

test('a mono recording lends one side, and one that is missing nothing', async () => {
  const mono = fixture([ramp])
  await mono.wanted(3)
  assert.deepEqual(mono.answers[0].right, [])
  const missing = fixture()
  await missing.wanted(3)
  assert.deepEqual(missing.answers, [])
})
