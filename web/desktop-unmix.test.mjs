import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as turn } from 'node:timers/promises'
import { createUnmix } from './desktop-unmix.js'

const none = { state: 'none', bytes: 100, have: 0, room: 500 }
const partial = { ...none, state: 'partial', have: 25 }
const ready = { ...none, state: 'ready', have: 100 }
const sample = { rate: 48000, channels: [Float32Array.of(0.2, 0.5)] }

function installed(initial, run) {
  const requests = []
  let event
  const desktop = {
    on(name, handler) {
      assert.equal(name, 'unmix')
      assert.equal(event, undefined)
      event = handler
    },
    async ask(name, ...args) {
      requests.push(name)
      await turn()
      if (name === 'unmixState') return initial
      if (name === 'unmixRemove') return event(none)
      if (name === 'unmixRun') return run(...args)
      assert.ok(['unmixFetch', 'unmixStop'].includes(name))
    },
  }
  return { desktop, requests, send: state => event(state) }
}

test('browser, older host and incomplete model information leave AI hidden', async () => {
  for (const desktop of [null, { ask: async () => { throw Error('Unknown') } }, { ask: async () => ({ state: 'ready' }), on: assert.fail }]) {
    const bridge = createUnmix({ desktop, onState: assert.fail })
    assert.equal(await bridge.start(), null)
  }
})

test('consent starts the download, stop cancels it and a resumed download waits for the ready event', async () => {
  const { desktop, requests, send } = installed(none)
  const states = []
  const bridge = createUnmix({ desktop, onState: state => states.push(state) })
  await Promise.all([bridge.start(), bridge.start()])
  await assert.rejects(bridge.run(sample), /Download/)
  assert.deepEqual(requests, ['unmixState'])
  const canceled = assert.rejects(bridge.fetch(), { name: 'AbortError' })
  await turn()
  send(partial)
  await bridge.stop()
  await canceled
  let done = false
  const download = bridge.fetch().then(() => { done = true })
  await turn()
  send({ ...partial, state: 'ready' })
  await turn()
  assert.equal(done, false)
  send(ready)
  await download
  await bridge.remove()
  assert.deepEqual(states, [none, partial, ready, none])
  assert.deepEqual(requests, ['unmixState', 'unmixFetch', 'unmixStop', 'unmixFetch', 'unmixRemove'])
})

test('a download that fails says why and can be started again', async () => {
  const { desktop } = installed(none)
  const { ask } = desktop
  let answer = { error: 'The disk is full.' }
  desktop.ask = (name) => (name === 'unmixFetch' ? Promise.resolve(answer) : ask(name))
  const bridge = createUnmix({ desktop })
  await bridge.start()
  await assert.rejects(bridge.fetch(), { message: 'The disk is full.' })
  answer = ready
  assert.deepEqual(await bridge.fetch(), ready)
})

test('only spectral data goes to the installed program and the worker returns drums, bass, voice and rest', async () => {
  const mel = Float32Array.of(1)
  const spectrum = Float32Array.of(2)
  const { desktop, requests } = installed(ready, (...args) => {
    assert.deepEqual(args, [mel, spectrum])
    return Float32Array.of(3)
  })
  const parts = [1, 2, 3, 4].map(value => ({ rate: sample.rate, channels: [Float32Array.of(value, value)] }))
  const progress = []
  const bridge = createUnmix({ desktop, async separate(audio, run, progress, signal) {
    assert.equal(audio, sample)
    signal.throwIfAborted()
    progress(0)
    assert.deepEqual(await run(mel, spectrum), Float32Array.of(3))
    progress(1)
    return parts
  } })
  await bridge.start()
  assert.deepEqual(await bridge.run(sample, { progress: p => progress.push(p) }), parts)
  assert.deepEqual(progress, [0, 1])
  assert.deepEqual(requests, ['unmixState', 'unmixRun'])
})

test('aborting an in-flight piece stops the host and ignores late progress or audio', async () => {
  let finish
  const masks = new Promise(resolve => { finish = resolve })
  const { desktop, requests } = installed(ready, () => masks)
  const progress = []
  const controller = new AbortController()
  const bridge = createUnmix({ desktop, async separate(audio, run, progress, signal) {
    try { await run(Float32Array.of(1), Float32Array.of(2)) } finally { progress(1) }
    signal.throwIfAborted()
    return [audio, audio, audio, audio]
  } })
  await bridge.start()
  const canceled = assert.rejects(bridge.run(sample, { signal: controller.signal, progress: p => progress.push(p) }), { name: 'AbortError' })
  await turn()
  controller.abort()
  await canceled
  finish(Float32Array.of(1))
  await turn()
  assert.deepEqual(requests, ['unmixState', 'unmixRun', 'unmixStop'])
  assert.deepEqual(progress, [])
})
