import assert from 'node:assert/strict'
import test from 'node:test'
import { createSongLoading } from './song-loading.js'

function rig() {
  const it = { list: [], told: [], reports: [], time: 0, asked: [] }
  let next
  it.loading = createSongLoading({
    parts: (from) => (it.asked.push(from), it.list),
    tell: (...news) => (it.told.push(news), 5),
    report: (text) => it.reports.push(text),
    later: (run) => (next = run),
    now: () => it.time,
  })
  /** Lets it look as often as it wants for so long. */
  it.wait = (ms) => {
    for (const end = it.time + ms; it.time < end; ) {
      it.time += 100
      const run = next
      next = undefined
      run?.()
    }
  }
  it.looks = () => !!next
  return it
}

test('it counts what is ready until nothing is left, and then rests', () => {
  const it = rig()
  it.loading.check()
  assert.deepEqual([it.told, it.looks()], [[[0, 0, false, '']], false])
  it.list = [{ key: 's' }, { key: 'a', name: 'Serum' }]
  it.loading.check()
  assert.deepEqual(it.told.at(-1), [2, 2, false, 'Serum'])
  it.wait(500)
  assert.deepEqual(it.told.at(-1), [2, 2, true, 'Serum'])
  // One is ready and another begins.
  it.list = [{ key: 'a', name: 'Serum' }, { key: 'b', name: 'Diva' }]
  it.wait(100)
  assert.deepEqual(it.told.at(-1), [2, 3, true, 'Serum'])
  assert.equal(it.asked.at(-1), 5)
  it.list = []
  it.wait(100)
  assert.deepEqual(it.told.at(-1), [0, 0, false, ''])
  assert.equal(it.looks(), false)
})

test('what gets on is waited for, and what does not is given up by name', () => {
  const it = rig()
  for (let steps = 0; steps < 10; steps++) {
    it.list = [{ key: 'a', name: 'Serum', steps }]
    it.loading.check()
    it.wait(30000)
  }
  assert.deepEqual(it.reports, [])
  it.wait(20000)
  assert.deepEqual(it.told.at(-1), [0, 0, false, ''])
  assert.equal(it.reports.length, 1)
  assert.match(it.reports[0], /^Serum takes too long/)
  // It stays given up, but not another one.
  it.list = [...it.list, { key: 'b', name: 'Diva' }]
  it.wait(100)
  assert.deepEqual(it.told.at(-1).slice(0, 2), [1, 1])
})

test('clips hear of their recordings after half a second, and a missing one ends the waiting', () => {
  let next, time = 0, list = { coming: [1, 2], gone: [] }
  const marks = [], told = []
  const loading = createSongLoading({
    parts: () => list.coming.map((id) => ({ key: `sample ${id}` })), tell: (...news) => (told.push(news), 0), report() {},
    recordings: () => list, mark: (...news) => marks.push(news), later: (run) => (next = run), now: () => time,
  })
  const wait = (ms) => { for (const end = time + ms; time < end;) { time += 100; const run = next; next = undefined; run?.() } }
  loading.check()
  wait(400)
  assert.deepEqual([marks, told.at(-1)], [[], [2, 2, false, '']])
  wait(100)
  assert.deepEqual([marks.at(-1), told.at(-1)], [[[1, 2], []], [2, 2, true, '']])
  // The first is not in storage.
  list = { coming: [2], gone: [1] }
  wait(100)
  assert.deepEqual([marks.at(-1), told.at(-1)], [[[2], [1]], [1, 2, true, '']])
  list = { coming: [], gone: [1] }
  wait(100)
  assert.deepEqual([marks.at(-1), told.at(-1)], [[[], [1]], [0, 0, false, '']])
  assert.equal(next, undefined)
})
