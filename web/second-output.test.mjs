import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { ClockFollower, createSecondOutput } from './second-output.js'

const RATE = 48000

/** Plays a tone sent by a clock that is `off` faster than the one that plays it. Gives what was heard and the frames that waited in the end. */
function follow(off, seconds, stop = () => false) {
  const follower = new ClockFollower(RATE, RATE)
  const heard = new Float32Array(seconds * RATE)
  let sent = 0
  for (let at = 0; at + 128 <= heard.length; at += 128) {
    while (sent + 512 <= at * (1 + off)) {
      if (stop(at / RATE)) {
        sent += 512
        continue
      }
      const piece = Float32Array.from({ length: 512 }, (_, i) => 0.5 * Math.sin(((sent + i) * 2 * Math.PI * 440) / RATE))
      follower.push(piece, piece)
      sent += 512
    }
    follower.pull(heard.subarray(at, at + 128), new Float32Array(128))
  }
  return { heard, waiting: follower.waiting }
}

const steepest = (data) => data.reduce((most, x, i) => (i ? Math.max(most, Math.abs(x - data[i - 1])) : 0), 0)
// How far the tone moves in one frame, and a little more for the fades.
const STEP = 0.5 * ((2 * Math.PI * 440) / RATE) + 1 / 200

test('two clocks that differ stay together without a click', () => {
  for (const off of [0.0002, -0.0002]) {
    const { heard, waiting } = follow(off, 120)
    assert.ok(steepest(heard) < STEP, `a step of ${steepest(heard)}`)
    // Without the correction 1,152 frames would have been too many or missing by now.
    assert.ok(waiting > 1000 && waiting < 2900, `${waiting} frames wait`)
    assert.ok(heard.subarray(RATE).some((x) => x > 0.49))
  }
})

test('missing sound ends and begins with a fade', () => {
  const { heard } = follow(0, 6, (at) => at > 2 && at < 3)
  assert.ok(steepest(heard) < STEP)
  assert.ok(heard.subarray(2.5 * RATE, 3 * RATE).every((x) => x === 0) && heard.subarray(4 * RATE).some((x) => x > 0.49))
})

class Node {
  constructor(context, options) {
    Object.assign(this, { context, options, to: [], port: { postMessage() {} } })
  }
  connect(node, from = 0, into = 0) {
    this.to.push([node, from, into])
    return node
  }
  disconnect() {
    this.to = []
  }
}

const NODES = ['GainNode', 'ChannelSplitterNode', 'ChannelMergerNode', 'AudioWorkletNode']
const own = Object.fromEntries(NODES.map((name) => [name, globalThis[name]]))
beforeEach(() => {
  for (const name of NODES) globalThis[name] = class extends Node {}
})
afterEach(() => Object.assign(globalThis, own))

const output = (deviceId, label, groupId = deviceId) => ({ kind: 'audiooutput', deviceId, label, groupId })
const DEVICES = [output('default', 'Default - Speakers', 's'), output('s', 'Speakers'), output('h', 'Headphones')]

function newContext(most = 2) {
  const context = Object.assign(new EventTarget(), {
    sinkId: '', state: 'running', sampleRate: RATE, audioWorklet: { addModule: async () => {} },
    createGain() { return this.music = Object.assign(new Node(this), { gain: { value: 1 } }) },
    createMediaStreamSource(stream) { return this.mic = new Node(this, { stream }) },
    async setSinkId(id) { this.sinkId = id },
    async close() { this.state = 'closed' },
  })
  // As in a browser, where the context has it from its class.
  Object.setPrototypeOf(context, Object.create(EventTarget.prototype, { destination: { value: { maxChannelCount: most, channelCount: 2, channelInterpretation: 'speakers' } } }))
  return context
}

function rig({ most = 2, saved = {} } = {}) {
  const r = { devices: DEVICES, saved, lists: [], said: [], sent: [], node: null, others: [], context: newContext(most) }
  const audio = { context: () => r.context, connectSecond: (node) => (r.node = node), second: (message) => r.sent.push(message) }
  const settings = { get: (key) => r.saved[key], set: (key, value) => (r.saved[key] = value) }
  r.second = createSecondOutput({
    audio, settings, media: { enumerateDevices: async () => r.devices }, onChange: (list) => r.lists.push(list), missing: (text) => r.said.push(text),
    newContext() {
      const other = newContext()
      r.others.push(other)
      return other
    },
  })
  return r
}

test('other channels of the same device play beside the first two, and closing them leaves all as it was', async () => {
  const r = rig({ most: 6 })
  const { destination } = r.context
  await r.second.refresh()
  assert.deepEqual(r.lists.at(-1), { names: ['Channels 3 and 4 of the main device', 'Channels 5 and 6 of the main device', 'Headphones'], chosen: 0, whole: false })
  assert.deepEqual([destination.channelCount, r.node, r.context.destination], [2, null, destination])
  await r.second.use(2)
  assert.deepEqual([destination.channelCount, destination.channelInterpretation, r.lists.at(-1).chosen], [6, 'discrete', 2])
  const [[split]] = r.node.to
  const [pair] = split.to[0]
  assert.deepEqual(split.to, [[pair, 0, 4], [pair, 1, 5]])
  assert.equal(pair.to[0][0], destination)
  // What plays beside the engine goes to both speakers.
  assert.deepEqual([r.context.destination.options.channelCount, r.context.destination.to[0][0]], [2, destination])
  r.second.hold([7], true)
  assert.deepEqual(r.sent.at(-1), { what: 2, marks: [7] })
  assert.deepEqual(r.second.only(), [7])
  await r.second.use(0)
  assert.deepEqual([destination.channelCount, destination.channelInterpretation, r.node, r.context.destination], [2, 'speakers', null, destination])
  assert.deepEqual(r.sent.at(-1), { what: 0, marks: [7] })
  assert.deepEqual(r.second.only(), [])
})

test('a second device that disappears leaves the main sound alone, and comes back by itself', async () => {
  const r = rig()
  await r.second.refresh()
  // The speakers have the main sound already.
  assert.deepEqual(r.lists.at(-1).names, ['Headphones'])
  await r.second.use(1)
  assert.deepEqual([r.others.length, r.others[0].sinkId, r.context.sinkId], [1, 'h', ''])
  assert.ok(r.node)
  r.devices = DEVICES.slice(0, 2)
  await r.second.refresh()
  assert.deepEqual([r.others[0].state, r.node, r.context.state, r.context.destination.channelCount], ['closed', null, 'running', 2])
  // The engine still keeps the click out of Main.
  assert.equal(r.sent.at(-1).what, 1)
  assert.match(r.said.at(-1), /^Headphones is not available as the second output/)
  assert.deepEqual(r.lists.at(-1), { names: ['Headphones (not there now)'], chosen: 1, whole: false })
  r.devices = DEVICES
  await r.second.refresh()
  assert.deepEqual([r.others.length, r.said.at(-1), r.lists.at(-1).chosen], [2, '', 1])
  // Its sound can also end while the browser still lists it. Then it is not tried again and again.
  r.others[1].dispatchEvent(new Event('error'))
  await new Promise(setImmediate)
  await r.second.use(1)
  assert.equal(r.others[1].state, 'closed')
  assert.equal(r.others.length, 3)
})

test('for a new plan the marks come before it, and what is no longer marked goes after it', async () => {
  const r = rig({ saved: { second: { kind: 'device', id: 'h', name: 'Headphones' } } })
  r.second.hold([1, 2], false)
  r.second.holdForPlan([2, 3])
  // Nothing was awaited: the first plan finds the choice of the last visit.
  assert.deepEqual(r.sent, [{ what: 1, marks: [1, 2] }, { what: 1, marks: [1, 2, 3] }])
  await null
  assert.deepEqual(r.sent.slice(2), [{ what: 1, marks: [2, 3] }])
  r.second.holdForPlan([2, 3])
  await null
  assert.equal(r.sent.length, 3)
})

test('channels chosen on one device are not used on another', async () => {
  const r = rig({ most: 4 })
  await r.second.refresh()
  await r.second.use(1)
  assert.ok(r.node)
  r.context.sinkId = 'h'
  await r.second.refresh()
  assert.equal(r.node, null)
  assert.match(r.said.at(-1), /not available/)
})

test('Talk reaches only channels 3 and 4 or the separate headphones, and restores the music bit for bit', async () => {
  for (const most of [4, 2]) {
    const r = rig({ most })
    await r.second.refresh()
    await r.second.use(1)
    const listener = r.others[0] ?? r.context
    const { music } = listener
    const samples = Float32Array.of(0.23, -0.92, 0, -0, 1)
    const hear = () => samples.map(x => x * music.gain.value)
    const release = r.second.talk({})
    const { mic } = listener
    const [[voice]] = mic.to
    assert.deepEqual(mic.to, [[voice, 0, 0]])
    assert.equal(voice.options.channelCount, 2)
    const [[target]] = music.to
    assert.deepEqual(voice.to, [[target, 0, 0]])
    assert.equal(music.gain.value, 10 ** (-12 / 20))
    if (most === 4) {
      assert.equal(music, r.node)
      const [[pair]] = target.to
      assert.deepEqual(target.to, [[pair, 0, 2], [pair, 1, 3]])
    } else {
      assert.equal(target, listener.destination)
      assert.equal(listener.sinkId, 'h')
      assert.equal(r.context.mic, undefined)
    }
    release()
    assert.deepEqual([voice.to, mic.to], [[], []])
    assert.deepEqual(hear(), samples)
  }
})
