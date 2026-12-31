import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createOutput } from './output.js'

const device = (deviceId, label, kind = 'audiooutput') => ({ deviceId, label, kind })
const ALL = [device('default', 'Default - Speakers'), device('s', 'Speakers'), device('h', 'Headphones'), device('m', 'Mic', 'audioinput')]

function rig({ saved, devices = ALL, allowed = true, sinks = true } = {}) {
  const r = { seen: [], reports: [], saved, devices, allowed, listeners: [], stopped: 0 }
  r.context = { sinkId: '' }
  if (sinks) r.context.setSinkId = async (id) => {
    if (id && !r.devices.some((d) => d.deviceId === id)) throw Error('no such device')
    r.context.sinkId = id
  }
  const media = {
    enumerateDevices: async () => (r.allowed ? r.devices : [device('', '')]),
    getUserMedia: async () => {
      if (r.refuse) throw Object.assign(Error('no'), { name: 'NotAllowedError' })
      r.allowed = true
      return { getTracks: () => [{ stop: () => r.stopped++ }] }
    },
    addEventListener: (_, listener) => r.listeners.push(listener),
  }
  const settings = { get: () => r.saved, set: (_, value) => (r.saved = value) }
  r.output = createOutput({
    media, context: () => r.context, settings, onChange: (state) => r.seen.push(state), report: (text) => r.reports.push(text),
  })
  r.last = () => r.seen.at(-1)
  return r
}

test('it says where the sound goes, also behind the choice of the computer', async () => {
  const heard = async (devices, chosen, sinks) => {
    const list = []
    const context = { sinkId: '', ...(sinks === false ? {} : { async setSinkId(id) { this.sinkId = id } }) }
    await createOutput({
      media: { enumerateDevices: async () => devices, addEventListener() {} }, context: () => context,
      settings: { get: () => chosen }, onChange() {}, report() {}, onOutput: (output) => list.push(output),
    }).refresh()
    assert.equal(list.length, 1)
    return list[0]
  }
  assert.deepEqual(await heard(ALL), { id: 's', name: 'Speakers', twins: false })
  assert.deepEqual(await heard(ALL, { id: 'h', name: 'Headphones' }), { id: 'h', name: 'Headphones', twins: false })
  // The longest name at the end is the one.
  const usb = [device('default', 'Default - USB Speakers'), device('s', 'Speakers'), device('u', 'USB Speakers')]
  assert.equal((await heard(usb)).id, 'u')
  const two = [device('default', 'Default - DAC'), device('a', 'DAC'), device('b', 'DAC')]
  assert.deepEqual(await heard(two), { id: '', name: 'DAC', twins: true })
  // Without that entry several could be it.
  assert.equal(await heard(ALL.slice(1)), null)
  assert.equal((await heard(ALL.slice(1, 2))).id, 's')
  assert.equal(await heard([device('', '')]), null)
  assert.equal(await heard(ALL, undefined, false), null)
  assert.equal(await heard([]), undefined)
})

test('a chosen device gets the sound and is remembered', async () => {
  const r = rig()
  await r.output.refresh()
  assert.deepEqual(r.last(), { state: 2, chosen: 0, names: ['Speakers', 'Headphones'] })
  await r.output.use(2)
  assert.equal(r.context.sinkId, 'h')
  assert.deepEqual(r.saved, { id: 'h', name: 'Headphones' })
  assert.equal(r.last().chosen, 2)
  await r.output.use(0)
  assert.equal(r.context.sinkId, '')
  assert.equal(r.saved, undefined)
})

test('names appear after permission, and the microphone is released', async () => {
  const r = rig({ allowed: false })
  await r.output.refresh()
  assert.deepEqual(r.last(), { state: 1, chosen: 0, names: [] })
  r.refuse = true
  await r.output.allow()
  assert.equal(r.last().state, 1)
  assert.match(r.reports[0], /permission was not given/)
  r.refuse = false
  await r.output.allow()
  assert.equal(r.last().state, 2)
  assert.equal(r.stopped, 1)
})

test('an unplugged device falls back once with a message, and comes back by itself', async () => {
  const r = rig({ saved: { id: 'h', name: 'Headphones' } })
  await r.output.refresh()
  assert.equal(r.context.sinkId, 'h')
  r.devices = ALL.filter((d) => d.deviceId !== 'h')
  for (let i = 0; i < 2; i++) {
    r.listeners[0]()
    await new Promise(setImmediate)
  }
  assert.equal(r.context.sinkId, '')
  assert.equal(r.reports.length, 1)
  assert.match(r.reports[0], /^Headphones is not available/)
  r.devices = ALL
  r.listeners[0]()
  await new Promise(setImmediate)
  assert.equal(r.context.sinkId, 'h')
  assert.equal(r.last().chosen, 2)
  // An empty text takes the sentence back.
  assert.deepEqual(r.reports.slice(1), [''])
})

test('a device with a new id is found by its name', async () => {
  const r = rig({ saved: { id: 'old', name: 'Headphones' } })
  await r.output.refresh()
  assert.equal(r.context.sinkId, 'h')
  assert.equal(r.reports.length, 0)
})

test('a device that refuses keeps the old choice', async () => {
  const r = rig()
  await r.output.refresh()
  r.devices = ALL.slice(0, 2)
  await r.output.use(2)
  assert.equal(r.saved, undefined)
  assert.equal(r.last().chosen, 0)
  assert.equal(r.reports.length, 1)
})

test('browsers that cannot choose say so', async () => {
  const r = rig({ sinks: false })
  await r.output.refresh()
  assert.deepEqual(r.last(), { state: 0, chosen: 0, names: [] })
  assert.equal(r.listeners.length, 0)
})

test('without any output the chosen one is not named, and the number is known where the browser lists outputs', async () => {
  const r = rig({ saved: { id: 'h', name: 'Headphones' }, devices: [device('m', 'Mic', 'audioinput')] })
  assert.equal(r.output.count(), null)
  await r.output.refresh()
  assert.equal(r.output.count(), 0)
  assert.deepEqual(r.reports, [])
  r.devices = ALL.filter((d) => d.deviceId !== 'h')
  await r.output.refresh()
  assert.equal(r.output.count(), 2)
  assert.match(r.reports[0], /^Headphones is not available/)
  const other = rig({ sinks: false })
  await other.output.refresh()
  assert.equal(other.output.count(), null)
})

test('while a driver plays, the sound is sent to no device of the browser', async () => {
  const context = { sinkId: { type: 'none' }, async setSinkId(id) { this.sinkId = id } }
  let driver = true
  const output = createOutput({
    media: { enumerateDevices: async () => ALL, addEventListener() {} }, context: () => context,
    settings: { get: () => ({ id: 'h', name: 'Headphones' }) }, onChange() {}, report() {}, elsewhere: () => driver,
  })
  await output.refresh()
  assert.deepEqual(context.sinkId, { type: 'none' })
  driver = false
  await output.refresh()
  assert.equal(context.sinkId, 'h')
})
