import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGripSound } from './grip-sound.js'

test('the last click plays, and ends the grip before it', async () => {
  const started = []
  const ctx = {
    sampleRate: 48000, currentTime: 1, destination: {},
    createBuffer: (sides, frames) => ({ sides, frames, copyToChannel() {} }),
    createBufferSource: () => ({ connect() {}, start() { started.push(this) } }),
    createGain: () => ({ gain: { setTargetAtTime(...x) { ends.push(x) } }, connect() {}, disconnect() {} }),
  }
  const ends = []
  const answers = []
  const said = []
  const plan = new Float64Array(40)
  const play = createGripSound({ context: () => ctx, plan: () => plan, make: () => new Promise((resolve) => answers.push(resolve)), report: (x) => said.push(x) })
  const [first, second] = [play(), play()]
  answers[1]({ channels: [new Float32Array(8), new Float32Array(8)] })
  answers[0]({ channels: [new Float32Array(4)] })
  await Promise.all([first, second])
  assert.deepEqual(started.map(({ buffer }) => buffer.frames), [8])
  const third = play()
  answers[2]({ channels: [new Float32Array(8)] })
  await third
  assert.equal(started.length, 2)
  assert.equal(ends[0][0], 0)
  const broken = play()
  answers[3]({ error: 'no' })
  await broken
  assert.equal(said.length, 1)
})
