// The real worklet and play.wasm, with a pair of message ports and a caller-owned audio context.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { openPlayer } from './play.js'

const rate = 48000
let Processor
let node
globalThis.sampleRate = rate
globalThis.window = new EventTarget()
globalThis.document = new EventTarget()
globalThis.registerProcessor = (name, type) => {
  assert.equal(name, 'bloodline-live')
  Processor = type
}
globalThis.AudioWorkletProcessor = class {
  port = {
    postMessage(message) {
      const data = structuredClone(message)
      const port = node.port
      queueMicrotask(() => port.onmessage({ data }))
    },
  }
}
globalThis.AudioWorkletNode = class {
  constructor(context, name, options) {
    assert.equal(name, 'bloodline-live')
    assert.deepEqual(options.outputChannelCount, [2])
    node = this
    this.port = { postMessage: (data) => this.live.port.onmessage({ data }), close() {} }
    this.live = new Processor(options)
  }
  connect(destination) { this.destination = destination }
  disconnect() { this.destination = null }
}
globalThis.fetch = async (url) => {
  assert.equal(url.pathname.split('/').at(-1), 'play.wasm')
  return new Response(await readFile(new URL('../dist/play.wasm', import.meta.url)))
}
const context = Object.assign(new EventTarget(), {
  sampleRate: rate,
  state: 'running',
  destination: {},
  audioWorklet: { addModule: (url) => import(url) },
})

function render(frames) {
  const channels = [new Float32Array(frames), new Float32Array(frames)]
  assert.equal(node.live.process([], [channels]), true)
  return channels
}

test('capture copies both outputs exactly across chunks, with played keys on the render clock', async () => {
  const player = await openPlayer(context)
  assert.equal(node.destination, context.destination)
  player.note(60, 0.8)
  render(128)
  player.capture()
  const heard = [render(64)]
  player.release(60)
  player.note(64, 0.5)
  player.sustain(true)
  heard.push(render(4096))
  player.release(64)
  heard.push(render(4096))
  player.choose(104, 0)
  player.note(72, 1)
  heard.push(render(128))
  const take = await player.finish()
  assert.equal(take.rate, rate)
  assert.deepEqual(take.notes, [
    { pitch: 60, velocity: 0.8, start: 0, end: 64 / rate },
    { pitch: 64, velocity: 0.5, start: 64 / rate, end: 4160 / rate },
    { pitch: 72, velocity: 1, start: 8256 / rate, end: 8384 / rate },
  ])
  for (let i = 0; i < 2; i++) {
    assert.ok(take.channels[i].some((sample) => sample !== 0))
    assert.deepEqual(take.channels[i], Float32Array.from(heard.flatMap((block) => [...block[i]])))
  }
  player.close()
  assert.equal(node.destination, null)
  assert.equal(context.state, 'running')
})

test('losing focus or hiding the page ends keys, including with pedal and arpeggiator', async () => {
  const player = await openPlayer(context)
  for (const arp of [false, true]) {
    player.arp(arp)
    player.capture()
    player.sustain(true)
    player.note(65, 0.9)
    assert.ok(render(4096)[0].some(Boolean))
    if (arp) {
      document.hidden = true
      document.dispatchEvent(new Event('visibilitychange'))
    } else window.dispatchEvent(new Event('blur'))
    render(4096)
    for (let i = 0; i < 6; i++) assert.ok(render(4096)[0].every((v) => v === 0))
    const take = await player.finish()
    assert.equal(take.notes[0].end, 4096 / rate)
  }
  player.close()
})

test('invalid keys cannot wrap to a real note and unfinished captures settle on close', async () => {
  const player = await openPlayer(context)
  await assert.rejects(player.finish())
  player.capture()
  assert.throws(() => player.capture())
  for (const pitch of [-1, 0x10000003c, NaN, 4.5]) player.note(pitch, 1)
  player.note(60, Infinity)
  assert.ok(render(128)[0].every((v) => v === 0))
  assert.deepEqual((await player.finish()).notes, [])
  player.capture()
  const pending = player.finish()
  player.close()
  await assert.rejects(pending, /closed/)
  assert.throws(() => player.note(60, 1), /closed/)
})

test('a worklet failure rejects the pending take without closing the context', async () => {
  const player = await openPlayer(context)
  player.capture()
  const pending = player.finish()
  node.onprocessorerror()
  await assert.rejects(pending, /instrument stopped/)
  assert.equal(node.destination, null)
  assert.equal(context.state, 'running')
})
