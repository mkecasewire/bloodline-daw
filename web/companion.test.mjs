import assert from 'node:assert/strict'
import { test } from 'node:test'
import { connectCompanion } from './companion.js'

/** A socket whose other side is `answer(message, reply)`. */
function fake(answer) {
  return class {
    static last
    constructor() {
      this.constructor.last = this
      queueMicrotask(() => (answer ? this.onopen() : this.onerror()))
    }
    send(message) {
      answer(message, (data) => queueMicrotask(() => this.onmessage({ data })))
    }
    close() {
      this.onclose()
    }
  }
}
const hello = (message, reply, paired = true) => {
  const [re, word] = message.split(' ')
  if (word === 'hello') reply(JSON.stringify({ re: Number(re), version: 1, paired }))
  return word === 'hello'
}

test('no companion gives null', async () => {
  assert.equal(await connectCompanion({ Socket: fake(null) }), null)
})

test('answers reach the request with their number, in any order', async () => {
  const held = []
  const companion = await connectCompanion({
    Socket: fake((message, reply) => {
      if (hello(message, reply)) return
      held.push([Number(message.split(' ')[0]), reply])
      if (held.length < 2) return
      for (const [re, answer] of held.reverse()) answer(JSON.stringify({ re, plugin: re * 10 }))
    }),
  })
  const [first, second] = await Promise.all([companion.open('A', 48000), companion.open('B', 48000)])
  assert.deepEqual([first.plugin, second.plugin], [first.re * 10, second.re * 10])
  assert.notEqual(first.re, second.re)
})

test('an error in an answer rejects with its words', async () => {
  const companion = await connectCompanion({
    Socket: fake((message, reply) => hello(message, reply) || reply(JSON.stringify({ re: Number(message.split(' ')[0]), error: 'Not here' }))),
  })
  await assert.rejects(companion.open('A', 48000), /Not here/)
})

test('audio crosses with its place in the song', async () => {
  let sent
  const companion = await connectCompanion({
    Socket: fake((message, reply) => {
      if (typeof message === 'string') return hello(message, reply)
      sent = new DataView(message.slice(0))
      const answer = message.slice(0)
      new DataView(answer).setUint32(40, 7, true)
      new Float32Array(answer, 48)[3] = 0.5
      reply(answer)
    }),
  })
  const out = await companion.process(3, { left: new Float32Array([1, 2]), right: new Float32Array([3, 4]), at: 96000, bpm: 128, beatsPerBar: 4 })
  assert.deepEqual([sent.getUint32(0, true), sent.getUint32(8, true), sent.getUint32(12, true)], [1, 3, 2])
  assert.deepEqual([sent.getFloat64(16, true), sent.getFloat64(24, true), sent.getFloat64(32, true)], [96000, 128, 4])
  assert.deepEqual([[...out.left], [...out.right], out.count], [[1, 2], [3, 0.5], 7])
})

test('settings from a VST2 plugin carry its id', async () => {
  const sent = []
  const companion = await connectCompanion({
    Socket: fake((message, reply) => {
      if (typeof message === 'string') return hello(message, reply)
      const view = new DataView(message)
      sent.push([view.getUint32(0, true), view.getUint32(44, true), message.byteLength])
      reply(JSON.stringify({ re: view.getUint32(4, true) }))
    }),
  })
  await companion.setState(1, new Uint8Array(5), 1179726704)
  await companion.setState(1, new Uint8Array(5))
  assert.deepEqual(sent, [[3, 1179726704, 53], [2, 0, 53]])
})

test('when the companion stops, everything still waiting is rejected', async () => {
  let closes = 0
  const Socket = fake((message, reply) => hello(message, reply))
  const companion = await connectCompanion({ Socket, onClose: () => closes++ })
  const waiting = companion.list()
  Socket.last.onclose()
  await assert.rejects(waiting, /stopped/)
  await assert.rejects(companion.list(), /stopped/)
  assert.equal(closes, 1)
})

test('only something that looks like a key is sent', async () => {
  const words = []
  const Socket = fake((message, reply) => (words.push(message), hello(message, reply, false)))
  const companion = await connectCompanion({ Socket, key: 'x y\n1 list' })
  await connectCompanion({ Socket, key: 'ab'.repeat(32) })
  assert.equal(companion.paired, false)
  assert.deepEqual(words, ['1 hello -', `1 hello ${'ab'.repeat(32)}`])
})

test('when one plugin crashes, only its own requests are rejected', async () => {
  const events = []
  const Socket = fake((message, reply) => typeof message === 'string' && hello(message, reply))
  const companion = await connectCompanion({ Socket, onEvent: (event) => events.push(event) })
  const audio = { left: new Float32Array(1), right: new Float32Array(1), at: 0, bpm: 120, beatsPerBar: 4 }
  const [crashed, other] = [companion.process(1, audio), companion.process(2, audio)]
  Socket.last.onmessage({ data: '{"event":"gone","plugin":1}' })
  await assert.rejects(crashed, /crashed/)
  assert.deepEqual(events, [{ event: 'gone', plugin: 1 }])
  assert.equal(await Promise.race([other, Promise.resolve('waiting')]), 'waiting')
})
