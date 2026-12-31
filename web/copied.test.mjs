import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCopied } from './copied.js'

const tone = (value) => ({ rate: 48000, channels: [new Float32Array(400).fill(value)] })
const listed = (id) => ({ id, name: `tone ${id}`, channels: 1, frames: 400, rate: 48000, bpm: 0 })

function page(audio, place = () => true) {
  const at = { messages: [], placed: [], stored: new Map(), dropped: [], state: { abroad: false, samples: [listed(1), listed(2)] } }
  at.copied = createCopied({
    app: { json: () => new TextEncoder().encode(JSON.stringify(at.state)), place: (pairs) => place(pairs) && !!at.placed.push(pairs) },
    later: (ids) => new Map(ids.filter((id) => audio.has(id)).map((id) => [id, async () => audio.get(id)])),
    // The song has recording 7, which sounds like the first one, and hands out ids from 50.
    song: (add) => ({
      samples: () => [{ id: 7, rate: 48000, channels: 1, frames: 400 }],
      read: async () => tone(0.5),
      begin: () => 50 + at.stored.size,
      feed: () => true,
      drop: (id) => at.dropped.push(id),
      add,
      store: (id, sample) => at.stored.set(id, sample),
    }),
    enqueue: (job) => job().catch((error) => at.messages.push(error.message)),
    status() {},
  })
  return at
}

test('recordings come into another song, and one that is there already is used', async () => {
  const at = page(new Map([[1, tone(0.5)], [2, tone(0.25)]]))
  at.copied.leave()
  at.state.abroad = true
  // A third song in between changes nothing.
  at.copied.leave()
  await at.copied.paste()
  assert.deepEqual(at.placed, [[[1, 7], [2, 50]]])
  assert.deepEqual([...at.stored.values()], [tone(0.25)])
  assert.deepEqual(at.messages, [])
})

test('a recording that is gone does not stop the others, and a refusal leaves nothing', async () => {
  const some = page(new Map([[2, tone(0.25)]]))
  some.copied.leave()
  await some.copied.paste()
  assert.deepEqual(some.placed, [[[2, 50]]])
  const none = page(new Map([[2, tone(0.25)]]), () => false)
  none.copied.leave()
  await none.copied.paste()
  assert.deepEqual([none.dropped, none.stored.size, none.messages.length], [[50], 0, 0])
})
