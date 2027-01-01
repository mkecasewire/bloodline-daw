import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPreview } from './preview.js'

const sample = { rate: 8000, channels: [new Float32Array(8000)] }

function setup(read = async () => sample, more = {}) {
  const sources = []
  const levels = []
  const problems = []
  const states = []
  const reads = []
  const node = () => ({ connect(to) { this.to = to }, disconnect() { this.to = null } })
  const ctx = {
    destination: {},
    currentTime: 0,
    createBuffer: (channels, length, rate) => ({ duration: length / rate, copyToChannel() {} }),
    createBufferSource() {
      const source = { ...node(), start(at) { this.startAt = at }, stop(at) { this.stopAt = at } }
      sources.push(source)
      return source
    },
    createGain() {
      const events = []
      levels.push(events)
      const gain = {}
      for (const fn of ['setValueAtTime', 'linearRampToValueAtTime', 'cancelScheduledValues', 'setTargetAtTime']) {
        gain[fn] = (...args) => events.push([fn, ...args])
      }
      return { ...node(), gain }
    },
  }
  const player = createPreview({
    context: () => ctx,
    store: { sample(id) { reads.push(id); return read(id) }, ...more },
    report: (problem) => problems.push(problem),
    onState: (...args) => states.push(args),
  })
  return { player, ctx, sources, levels, problems, states, reads }
}

test('one source at a time, with fades at start, natural end and interruption', async (t) => {
  const { player, ctx, sources, levels, states, reads } = setup()
  t.after(() => player.stop())
  await player.select(7)
  assert.deepEqual(reads, [7])
  assert.equal(sources.length, 0)
  player.play()
  assert.equal(sources[0].to.to.to, ctx.destination)
  assert.deepEqual(levels[0], [
    ['setValueAtTime', 0, 0], ['linearRampToValueAtTime', 1, 0.005],
    ['setValueAtTime', 1, 0.995], ['linearRampToValueAtTime', 0, 1],
  ])
  ctx.currentTime = 0.002
  player.volume(0.4)
  assert.deepEqual(levels[1], [['setTargetAtTime', 0.4, 0.002, 0.005]])
  player.play()
  assert.deepEqual(levels[0].slice(-2), [['setValueAtTime', 0.4, 0.002], ['linearRampToValueAtTime', 0, 0.007]])
  assert.equal(sources[0].stopAt, sources[1].startAt)
  sources[0].onended()
  assert.deepEqual(states.at(-1), [7, 0, true])
  sources[1].onended()
  assert.deepEqual(states.at(-1), [7, 0, false])
  assert.deepEqual(reads, [7])
})

test('selection changes skip stale reads and a stop while loading prevents playback', async (t) => {
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const { player, sources, reads } = setup((id) => id === 1 ? gate : sample)
  t.after(() => player.stop())
  const loading = player.select(1)
  player.play()
  player.select(2)
  player.select(3)
  player.play()
  player.stop()
  release(sample)
  await loading
  assert.deepEqual(reads, [1, 3])
  assert.equal(sources.length, 0)
  player.play()
  assert.equal(sources.length, 1)
  player.select(0)
  assert.equal(sources[0].stopAt, 0.005)
})

test('missing audio reports a problem and clears the playing state', async () => {
  const { player, states, problems, sources } = setup(async () => undefined)
  const loading = player.select(9)
  player.play()
  await loading
  assert.deepEqual(states, [[9, 0, false]])
  assert.match(problems[0], /missing from storage/)
  assert.equal(sources.length, 0)
})

test('a sample that asks for it repeats without a fade at its end, until it is stopped', async () => {
  const { player, ctx, sources, levels } = setup(async () => ({ ...sample, loop: true }))
  await player.select(-3)
  player.play()
  assert.equal(sources[0].loop, true)
  assert.deepEqual(levels[0], [['setValueAtTime', 0, 0], ['linearRampToValueAtTime', 1, 0.005]])
  ctx.currentTime = 7.5
  player.stop()
  assert.deepEqual(levels[0].slice(-2), [['setValueAtTime', 1, 7.5], ['linearRampToValueAtTime', 0, 7.505]])
  assert.equal(sources[0].stopAt, 7.505)
})

test('a long recording is read only once it is played', async (t) => {
  const info = { 1: { rate: 8000, frames: 8000 * 3600 }, 2: { rate: 8000, frames: 8000 } }
  const { player, sources, reads } = setup(undefined, { sampleInfo: async (id) => info[id] })
  t.after(() => player.stop())
  await player.select(1)
  assert.deepEqual(reads, [])
  await player.play()
  assert.deepEqual(reads, [1])
  assert.equal(sources.length, 1)
  await player.select(2)
  assert.deepEqual(reads, [1, 2])
})
