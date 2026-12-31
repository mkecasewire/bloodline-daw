import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

test('a range skips profiling setup and keeps the earlier row when a later step fails', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'slow-song-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  process.env.BLOODLINE_SLOW = folder
  process.env.BLOODLINE_SLOW_STEP = 'edit..record'
  const { prepare, measure } = await import('./slow_computer.mjs')
  const steps = [function setup() {}, function edit() {}, function record() { throw Error('No input') }, function save() {}]
  let starts = 0
  const page = {
    async send(method) {
      if (method === 'Profiler.start') starts++
      if (method === 'Profiler.stop') return { profile: { nodes: [], samples: [], timeDeltas: [], startTime: 0 } }
      if (method === 'Performance.getMetrics') return { metrics: [{ name: 'NavigationStart', value: 0 }] }
      return {}
    },
    async run() { return { pauses: [], gaps: 0, origin: 0 } },
  }
  const route = await prepare(page, 'about:blank', () => {}, steps)
  assert.deepEqual(route, steps.slice(0, 3))
  const results = async () => JSON.parse(await readFile(join(folder, 'steps.json'), 'utf8')).map(r => [r.step, r.complete])
  await measure(page, route[0])
  assert.equal(starts, 0)
  await measure(page, route[1])
  assert.deepEqual(await results(), [['edit', true]])
  await assert.rejects(measure(page, route[2]), /No input/)
  assert.deepEqual(await results(), [['edit', true], ['record', false]])
})
