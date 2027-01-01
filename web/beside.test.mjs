import assert from 'node:assert/strict'
import test from 'node:test'
import { openBeside, BesideMixer } from './beside.js'
import { play } from './album.js'
import { createChordSound } from './chord-sound.js'
import { createGripSound } from './grip-sound.js'
import { playHats } from './grooves.js'
import { createPreview } from './preview.js'
import { playTone } from './room-check.js'
import { stagePlayer } from './setlist.js'
import { createTemplateSound } from './template-sound.js'

const rate = 44100
const driver = 48000
let Processor
globalThis.sampleRate = rate
globalThis.AudioWorkletProcessor = class { port = {} }
globalThis.registerProcessor = (name, make) => { if (name === 'bloodline-beside') Processor = make }
await import('./beside-worklet.js')

test('a minute across clocks 0.1% apart, then the preview device disappears', () => {
  const input = new Processor()
  const port = { close() {} }
  const mixer = new BesideMixer(port, driver)
  input.port.onmessage({ data: { postMessage: data => port.onmessage({ data }), close() {} } })
  const a = new Float32Array(128), b = new Float32Array(128), silent = new Float32Array(128)
  const left = new Float32Array(128), right = new Float32Array(128)
  let sent = 0, last = 0, steepest = 0, largest = 0, quietest = 1
  for (let at = 0; at < 61 * driver; at += 128) {
    while (at < driver * 60 && sent + 128 <= at * rate / driver * 1.001) {
      for (let i = 0; i < 128; i++) {
        a[i] = 0.25 * Math.sin(2 * Math.PI * 440 * (sent + i) / rate)
        b[i] = -a[i]
      }
      input.process([[a, b]], [[silent]])
      sent += 128
    }
    // The driver still plays the song when the context stops sending.
    mixer.mix(left.fill(0.375), right.fill(-0.125))
    let peak = 0
    for (let i = 0; i < 128; i++) {
      const x = left[i] - 0.375
      if (Math.abs(x + right[i] + 0.125) > 1e-6) assert.fail('stereo or song level changed')
      steepest = Math.max(steepest, Math.abs(last - x))
      peak = Math.max(peak, Math.abs(x))
      last = x
    }
    largest = Math.max(largest, peak)
    if (at > driver / 10 && at < driver * 60) quietest = Math.min(quietest, peak)
    if (at > 60.5 * driver) assert.equal(peak, 0)
  }
  assert.ok(silent.every(x => !x), 'no second copy through the browser')
  assert.ok(quietest > 0.249 && largest < 0.251, `peaks ${quietest} to ${largest}`)
  assert.ok(steepest < 0.017, `largest step ${steepest}`)
  mixer.close()
})

class Node {
  gain = { setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} }
  frequency = {}
  connect(node) { return (this.to = node) }
  disconnect() { this.to = null }
  start() {}
  stop() {}
}

class Context extends EventTarget {
  sampleRate = rate
  currentTime = 0
  state = 'running'
  destination = new Node()
  sources = []
  audioWorklet = { addModule: async () => {} }
  createGain() { return new Node() }
  createBuffer(_, n) { return { duration: n / rate, copyToChannel() {}, getChannelData: () => new Float32Array(n) } }
  createBufferSource() { const node = new Node(); this.sources.push(node); return node }
  createOscillator() { return this.createBufferSource() }
}

test('preview and direct routes reach only the sender, with or without a silent sink', async () => {
  globalThis.AudioContext = Context
  globalThis.AudioWorkletNode = class extends Node {
    port = { postMessage: data => { this.worker = data } }
  }
  for (const supportsSink of [true, false]) {
    const ctx = new Context()
    const context = () => ctx
    const speakers = ctx.destination
    if (supportsSink) ctx.setSinkId = async sink => { ctx.sink = sink }
    const output = { beside: {} }
    const opening = openBeside(ctx, output)
    assert.notEqual(ctx.destination, speakers)
    await opening
    const sender = ctx.destination.to
    assert.equal(sender.worker, output.beside)
    assert.equal(sender.to, speakers)
    assert.deepEqual(ctx.sink, supportsSink ? { type: 'none' } : undefined)
    if (!supportsSink) {
      const pair = [new Float32Array(128), new Float32Array(128)]
      const signal = new AbortController().signal
      const preview = createPreview({ context, store: { sample: () => ({ channels: pair, rate }) }, report: assert.fail, onState() {} })
      await preview.select(1)
      preview.play()
      // It begins once its guard is there.
      await new Promise(resolve => setTimeout(resolve))
      preview.stop()
      createChordSound(context)(69)
      playHats(ctx, [{ beat: 0, strength: 1 }])
      await createGripSound({ context, plan: () => new Float64Array(40), make: () => ({ channels: pair }), report: assert.fail })()
      play(ctx, [pair], signal)
      const stage = stagePlayer(ctx, [{ id: 1 }], () => ({ buffer: { duration: 4 } }), () => {})
      await stage.preload()
      await stage.advance()
      await createTemplateSound({ context, ui: () => ({}), hidden: () => ({ plan: [] }), loadEngine() {}, ended() {}, report: assert.fail,
        start: () => ({ postMessage({ turn }) { this.onmessage({ data: { turn, piece: pair, rate } }) } }),
      }).hear(1)
      const room = playTone(ctx, { start() {}, stop: () => ({ channels: [new Float32Array(6 * rate)] }) }, 0, 0.01, signal)
      assert.equal(ctx.sources.length, 8)
      for (let node of ctx.sources) {
        while (node && node !== ctx.destination) node = node.to
        assert.equal(node, ctx.destination)
      }
      await room
      stage.stop()
    }
    ctx.state = 'closed'
    ctx.dispatchEvent(new Event('statechange'))
    assert.equal(sender.worker, null)
    assert.equal(sender.to, null)
    assert.equal(ctx.destination.to, null)
  }
})

test('previews still reach the driver if the browser loses its own device just before', async () => {
  const ctx = new Context()
  globalThis.AudioWorkletNode = class extends Node {
    port = { postMessage: data => { this.worker = data } }
  }
  ctx.setSinkId = async () => { ctx.dispatchEvent(new Event('error')) }
  const output = { beside: {} }
  await openBeside(ctx, output)
  assert.equal(ctx.destination.to?.worker, output.beside)
})
