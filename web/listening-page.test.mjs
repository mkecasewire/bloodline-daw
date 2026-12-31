import assert from 'node:assert/strict'
import { test } from 'node:test'
import { groupPlan, listeningFile, pageBytes, readNotes } from './listening-page.js'

test('a title or part stays text even when it looks like an end tag', async () => {
  const name = '</script><img src=x onerror="alert(1)"> & 💬'
  const html = await listeningFile({ name, parts: [{ name, at: 2.5 }] }).text()
  assert.ok(!html.includes('<img'))
  const data = JSON.parse(html.split('id="song">')[1].split('</script>')[0])
  assert.equal(data.name, name)
  assert.equal(data.parts[0].name, name)
})

test('five minutes at 128 kbps fits in about 6.4 MB as text per mix', () => {
  assert.ok(pageBytes(300, 1) > 6400000 && pageBytes(300, 1) < 6500000)
  assert.ok(pageBytes(300, 2) > 12800000 && pageBytes(300, 2) < 12900000)
})

test('a reply preserves names and milliseconds, or fails as a whole', () => {
  const valid = [12346, 'Jo <&>', '"Less" here']
  const reply = rows => 'Bloodline 1 ' + JSON.stringify(rows)
  assert.deepEqual(readNotes(reply([valid]), 13), [{ ms: 12346, name: 'Jo <&>', note: '"Less" here', done: false }])
  for (const bad of [null, [], [-1, 'a', 'b'], [1e12, 'a', 'b'], [12, [], 'b'], [5, 'a', ''], [0, 'x', 'a'.repeat(501)]]) {
    assert.throws(() => readNotes(reply([valid, bad]), 13))
  }
  assert.throws(() => readNotes(reply([valid]).slice(0, -1), 13))
})

test('each group includes its nested tracks once, keeps mutes and shares returns', () => {
  const plan = Float64Array.from([
    ...new Array(20).fill(0),
    10, 1, 0, 1, 1, 6,
    11, 1, 0, 1, 1, 0,
    12, 1, 0, 1, 0, 1,
    13, 1, 0, 0, 0, 1,
    14, 1, 0, 1, 0, 6,
    15, 1, 0, 1, 2, 6,
  ])
  plan[8] = 6
  const audible = words => Array.from({ length: 6 }, (_, i) => words[23 + i * 6])
  assert.deepEqual(audible(groupPlan(plan, 10)), [1, 1, 1, 0, 0, 1])
  assert.deepEqual(audible(groupPlan(plan, 0)), [0, 0, 0, 0, 1, 1])
  assert.deepEqual(audible(plan), [1, 1, 1, 0, 1, 1])
})
