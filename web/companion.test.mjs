import assert from 'node:assert/strict'
import { test } from 'node:test'
import { connectCompanion } from './companion.js'
import { findOnComputer } from './live-set.js'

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

test('a plugin that is given up while it opens is cancelled, or closed if it opens after all', async () => {
  const sent = []
  let late
  const companion = await connectCompanion({
    Socket: fake((message, reply) => hello(message, reply) || (sent.push(message.split(' ').slice(1).join(' ')), (late ??= [Number(message.split(' ')[0]), reply]))),
  })
  const stop = new AbortController()
  const opening = companion.open('A', 48000, stop.signal)
  stop.abort()
  await assert.rejects(opening, /closed/)
  const [re, reply] = late
  assert.deepEqual(sent, ['open A 48000', `cancel ${re}`])
  reply(JSON.stringify({ re, plugin: 7 }))
  await new Promise((resolve) => setTimeout(resolve))
  assert.equal(sent.at(-1), 'close 7')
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

test('a second input crosses behind the first, and only stereo comes back', async () => {
  const sent = []
  const companion = await connectCompanion({
    Socket: fake((message, reply) => {
      const [re, word] = typeof message === 'string' ? message.split(' ') : []
      if (word === 'hello') return reply(JSON.stringify({ re: Number(re), version: 1, paired: true, sides: true, shortBars: true }))
      if (word) return sent.push(message.slice(re.length + 1)), reply(JSON.stringify({ re: Number(re), side: true }))
      sent.push(new DataView(message.slice(0)))
      reply(message.slice(0, 48 + 16))
    }),
  })
  assert.deepEqual([companion.sides, companion.shortBars, companion.hands], [true, true, false])
  await companion.listen(3, true)
  const side = [new Float32Array([5, 6]), new Float32Array([7, 8])]
  const out = await companion.process(3, { left: new Float32Array([1, 2]), right: new Float32Array([3, 4]), side, at: 0, bpm: 120, beatsPerBar: 4, moves: [{ at: 1, setting: 9, value: 0.5 }] })
  assert.equal(sent[0], 'listen 3 1')
  assert.equal(sent[1].getUint32(0, true), 5)
  assert.deepEqual([...new Float32Array(sent[1].buffer, 48, 8)], [1, 2, 3, 4, 5, 6, 7, 8])
  assert.deepEqual([sent[1].getUint32(80, true), sent[1].getUint32(84, true), sent[1].getFloat64(88, true)], [1, 9, 0.5])
  assert.deepEqual([[...out.left], [...out.right]], [[1, 2], [3, 4]])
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

test('an audio file comes in parts, and one that is not there is refused', async () => {
  const bytes = Uint8Array.from({ length: 600_000 }, (_, i) => i * 7)
  const asked = []
  const companion = await connectCompanion({
    Socket: fake((message, reply) => {
      const [, re, word, rest] = /^(\d+) (\w+) ?(.*)$/.exec(message)
      if (word === 'hello') return reply(JSON.stringify({ re: Number(re), version: 1, paired: true, files: true }))
      asked.push(`${word} ${rest}`)
      if (rest.endsWith('gone.wav')) return reply(JSON.stringify({ re: Number(re), error: 'There is no such audio file on this computer' }))
      if (word === 'look') return reply(JSON.stringify({ re: Number(re), size: bytes.length }))
      const at = Number(rest.split(' ')[0])
      const part = bytes.slice(at, at + 262_144)
      const answer = new Uint8Array(48 + part.length)
      new DataView(answer.buffer).setUint32(4, Number(re), true)
      answer.set(part, 48)
      reply(answer.buffer)
    }),
  })
  const [found, gone] = await findOnComputer(companion, [{ path: 'D:/My  Drums/kick 1.wav' }, { path: 'D:/gone.wav' }])
  assert.deepEqual([companion.files, found.name, found.size, gone, asked.length], [true, 'kick 1.wav', 600_000, undefined, 2])
  assert.deepEqual(new Uint8Array(await found.arrayBuffer()), bytes)
  assert.equal(asked.at(-1), 'read 524288 D:/My  Drums/kick 1.wav')
})

test('Live sets come while the companion looks, and a stopped search does not end the next', async () => {
  let say
  const companion = await connectCompanion({
    Socket: fake((message, reply) => {
      if (hello(message, reply)) return
      say = reply
      reply(JSON.stringify({ re: Number(message.split(' ')[0]) }))
    }),
  })
  const event = (search, files, done) => say(JSON.stringify({ event: 'sets', search, files, done }))
  const found = []
  let ended = false
  const first = companion.findSets(() => assert.fail('nothing was found'))
  await new Promise(setImmediate)
  const second = companion.findSets((files) => found.push(...files)).then(() => (ended = true))
  await new Promise(setImmediate)
  event(2, [], true)
  event(3, [{ path: 'D:/A.als', size: 1, time: 2 }], false)
  await new Promise(setImmediate)
  assert.equal(ended, false)
  assert.equal(found[0].path, 'D:/A.als')
  event(3, [], true)
  await second
  assert.ok(first)
  let asked = 0
  const third = companion.findSets(() => {}, () => asked++)
  await new Promise(setImmediate)
  say(JSON.stringify({ event: 'sets', search: 4, files: [], asks: true, done: false }))
  say(JSON.stringify({ event: 'sets', search: 4, files: [], refused: true, done: true }))
  await assert.rejects(third, /may not look for sets/)
  assert.equal(asked, 1)
})

test('a chosen folder is listed one after the other, and its files are read by number and path', async () => {
  const asked = []
  let say
  const companion = await connectCompanion({
    Socket: fake((message, reply) => {
      const [re, word, ...rest] = message.split(' ')
      if (word === 'hello') return reply(JSON.stringify({ re: Number(re), version: 1, paired: true, folders: true }))
      asked.push([word, ...rest].join(' '))
      say = reply
      reply(JSON.stringify({ re: Number(re), size: 0, ...(asked.length === 1 ? { folder: { id: 'ab', name: 'Packs' } } : {}) }))
    }),
  })
  assert.deepEqual([companion.folders, await companion.chooseFolder(), await companion.chooseFolder()], [true, { id: 'ab', name: 'Packs' }, undefined])
  const paths = []
  const first = companion.samples('ab', (some) => paths.push(...some))
  const second = companion.samples('cd', () => {})
  await new Promise(setImmediate)
  assert.equal(asked.at(-1), 'samples ab')
  say(JSON.stringify({ event: 'samples', list: 4, paths: ['a  b.wav'], done: false }))
  say(JSON.stringify({ event: 'samples', list: 4, paths: [], done: true }))
  await first
  await new Promise(setImmediate)
  assert.deepEqual([paths, asked.at(-1)], [['a  b.wav'], 'samples cd'])
  say(JSON.stringify({ event: 'samples', list: 5, paths: [], gone: true, done: true }))
  await assert.rejects(second, /not there/)
  assert.equal((await companion.sample('ab', 'Deep/a  b.wav')).name, 'a  b.wav')
  assert.equal(asked.at(-1), 'sample ab Deep/a  b.wav')
})

test('plugin output pairs use one message with bounded planar audio', async () => {
  let truncate = false
  const companion = await connectCompanion({
    Socket: fake((message, reply) => {
      if (typeof message === 'string') return hello(message, reply)
      assert.equal(message.byteLength, 48 + 128 * 8)
      assert.equal(new DataView(message).getUint32(0, true), 6)
      const data = new ArrayBuffer(8240)
      new Uint8Array(data).set(new Uint8Array(message, 0, 48))
      new DataView(data).setUint32(44, 8, true)
      for (let c = 0; c < 16; c++) new Float32Array(data, 48 + c * 512, 128).fill(c)
      reply(truncate ? data.slice(0, -4) : data)
    }),
  })
  const request = { left: new Float32Array(128), right: new Float32Array(128), pairs: 8, at: 0, bpm: 120, beatsPerBar: 4 }
  const result = await companion.process(1, request)
  assert.deepEqual(result.outputs.flat().map((side) => side[127]), Array.from({ length: 16 }, (_, i) => i))
  truncate = true
  await assert.rejects(companion.process(1, request), /layout/)
})
