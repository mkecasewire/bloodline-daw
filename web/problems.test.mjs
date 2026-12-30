import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as settle } from 'node:timers/promises'
import { createProblems, createSession } from './problems.js'

const bytes = Uint8Array.of(0, 1, 128, 255)
const emit = (target, type, fields) => target.dispatchEvent(Object.assign(new Event(type), fields))

function setup(t, options = {}) {
  const target = new EventTarget()
  target.navigator = { userAgent: 'Mozilla/5.0 (PrivateMachine) Chrome/132.0.7401.2 Safari/537.36' }
  const shown = []
  const problems = createProblems({
    target, build: 'c88120c', rate: () => 48000,
    project: () => bytes, save: async () => true,
    present(problem, dismiss) {
      shown.push({ ...problem, dismiss })
      return () => {}
    },
    ...options,
  })
  t.after(() => problems.close())
  return { problems, target, shown }
}

test('page errors, promise rejections, traps and storage failures get distinct explanations', async (t) => {
  const { target, shown, problems } = setup(t)
  const engine = new WebAssembly.RuntimeError('unreachable')
  engine.stack = 'RuntimeError: unreachable\n    at https://example.org/Sasha/engine.wasm:wasm-function[17]:0x12'
  for (const [kind, reason] of [
    ['page', new TypeError('broken')], ['promise', 'rejected'],
    ['app', new WebAssembly.RuntimeError('unreachable')], ['engine', engine],
    ['full', new DOMException('full', 'QuotaExceededError')],
    ['denied', new DOMException('blocked', 'SecurityError')],
    ['denied', new DOMException('refused', 'NotAllowedError')],
  ]) {
    if (kind === 'page' || kind === 'app') emit(target, 'error', { error: reason })
    else emit(target, 'unhandledrejection', { reason })
    await settle()
    assert.equal(shown.length, 1)
    const panel = shown.pop()
    assert.equal(panel.kind, kind)
    assert.ok(panel.title && panel.advice)
    assert.ok(panel.report.includes(panel.title))
    if (reason.name) assert.ok(panel.report.includes(reason.name))
    assert.doesNotMatch(panel.report, /example\.org|Sasha/)
    assert.equal(panel.status, 'saved')
    assert.equal(panel.bytes, undefined)
    panel.dismiss()
  }
})

test('rejection values with broken getters still lead to rescue', async (t) => {
  const { target, shown } = setup(t)
  const reason = {
    get name() { throw new Error('private name') },
    get stack() { throw new Error('private stack') },
    toString() { throw new Error('private details') },
  }
  emit(target, 'unhandledrejection', { reason })
  await settle()
  assert.equal(shown[0].kind, 'promise')
  assert.equal(shown[0].status, 'saved')
  assert.doesNotMatch(shown[0].report, /private/)
})

test('a worker or graphics device can stop being watched before it fails', async (t) => {
  const { problems, shown } = setup(t)
  const worker = new EventTarget()
  const unwatch = problems.worker(worker)
  for (const type of ['error', 'messageerror']) {
    emit(worker, type, { error: new Error('worker failed') })
    await settle()
    assert.equal(shown[0].kind, 'worker')
    shown.pop().dismiss()
  }
  unwatch()
  emit(worker, 'error')
  problems.graphics({ lost: Promise.resolve({ reason: 'destroyed' }) })
  const device = { lost: Promise.resolve({ reason: 'unknown', message: 'lost' }) }
  problems.graphics(device)()
  await settle()
  assert.deepEqual(shown, [])
  problems.graphics(device)
  await settle()
  assert.equal(shown[0].kind, 'graphics')
})

test('a worker error is handled before the browser reports it again on the page', async (t) => {
  const { problems, shown, target } = setup(t)
  const worker = new EventTarget()
  problems.worker(worker)
  if (worker.dispatchEvent(new Event('error', { cancelable: true }))) emit(target, 'error')
  await settle()
  shown[0].dismiss()
  assert.deepEqual(shown.map((p) => p.kind), ['worker'])
})

test('sound must go missing for two seconds while playing, and a pulse resets the deadline', async (t) => {
  let now = 0
  const timers = new Map()
  const clock = {
    setTimeout(fn, ms) { timers.set(fn, now + ms); return fn },
    clearTimeout(fn) { timers.delete(fn) },
  }
  async function advance(ms) {
    now += ms
    for (const [fn, due] of [...timers]) {
      if (due > now) continue
      timers.delete(fn)
      fn()
    }
    await settle()
  }
  const { problems, shown } = setup(t, { clock })
  problems.playing(true)
  await advance(1999)
  problems.pulse()
  await advance(1999)
  assert.deepEqual(shown, [])
  await advance(1)
  assert.equal(shown[0].kind, 'sound')
  shown.pop().dismiss()
  problems.playing(true)
  problems.playing(false)
  problems.pulse()
  await advance(3000)
  assert.deepEqual(shown, [])
})

test('a hundred errors during rescue and while visible get one save and one panel', async (t) => {
  let finish
  const saved = []
  const { problems, shown } = setup(t, {
    save(value) {
      saved.push(value)
      return new Promise((resolve) => { finish = resolve })
    },
  })
  const repeat = () => problems.notice('page', new Error('again'))
  const attempts = Array.from({ length: 100 }, repeat)
  await settle()
  assert.deepEqual(saved, [bytes])
  assert.deepEqual(shown, [])
  finish(false)
  await Promise.all(attempts)
  await repeat()
  assert.equal(saved.length, 1)
  assert.equal(shown.length, 1)
  assert.equal(shown[0].status, 'copy')
  assert.deepEqual(shown[0].bytes, bytes)
})

test('a thrown save offers the original bytes, and a broken snapshot never claims success', async (t) => {
  const { problems, shown } = setup(t, {
    save: async () => { throw new DOMException('no space', 'QuotaExceededError') },
  })
  await problems.notice('engine', new WebAssembly.RuntimeError('unreachable'))
  assert.equal(shown[0].kind, 'engine')
  assert.equal(shown[0].status, 'copy')
  assert.deepEqual(shown[0].bytes, bytes)

  const broken = setup(t, { project() { throw new Error('second error') } })
  await broken.problems.notice('graphics', new Error('first error'))
  assert.equal(broken.shown[0].kind, 'graphics')
  assert.equal(broken.shown[0].status, 'failed')
  assert.equal(broken.shown[0].bytes, undefined)
})

test('another error during the rescue waits its turn, then closing removes the listeners', async (t) => {
  let calls = 0
  const { problems, target, shown } = setup(t, {
    project() {
      if (++calls === 1) emit(target, 'error', { error: new Error('during rescue') })
      return bytes
    },
  })
  await problems.notice('worker', new Error('first'))
  await settle()
  assert.deepEqual(shown.map((p) => p.kind), ['worker'])
  shown.pop().dismiss()
  await settle()
  assert.deepEqual(shown.map((p) => p.kind), ['page'])
  problems.close()
  emit(target, 'unhandledrejection', { reason: new Error('after close') })
  await settle()
  assert.equal(calls, 2)
})

test('reports contain only safe context and the last twenty recognised steps', async (t) => {
  const project = {
    project: { name: 'Night Sketch', tracks: [{ name: 'Whisper' }] },
    samples: [{ name: 'Sasha.wav', peaks: 'VEVTVEFVRElP' }],
  }
  const { problems, shown, target } = setup(t, {
    project: () => new TextEncoder().encode(JSON.stringify(project)),
  })
  const send = t.mock.fn()
  target.navigator.sendBeacon = send
  t.mock.method(globalThis, 'fetch', send)
  const steps = ['open', 'import', 'play', 'stop', 'edit', 'save', 'export', 'record', 'restore', 'undo', 'redo', 'worker']
  for (const step of [...steps, ...steps]) problems.step(step)
  problems.step('import /home/Sasha/Whisper.wav')
  const error = new TypeError('Sasha.wav in Night Sketch by Jordan')
  error.name = 'Sasha'
  error.stack = 'at file:///home/Jordan/Whisper.wav'
  await problems.notice('page', error)
  const { report } = shown[0]
  assert.match(report, /c88120c/)
  assert.match(report, /Chrome[ /]132\b/)
  assert.match(report, /48000/)
  assert.deepEqual(report.split('\n').filter((s) => steps.includes(s)), [...steps, ...steps].slice(-20))
  assert.doesNotMatch(report, /Sasha|Whisper|Night Sketch|Jordan|PrivateMachine|7401|VEVTVEFVRElP/)
  assert.equal(send.mock.callCount(), 0)
})

test('a page that ended without a word is noticed by the next one, with the time of its last save', () => {
  const values = new Map()
  const storage = () => ({
    getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: (key) => values.delete(key),
  })
  let time = 1000
  const page = () => createSession({ storage, now: () => time })
  const first = page()
  assert.equal(first.lost, undefined)
  first.open()
  time = 5000
  first.open()
  const second = page()
  assert.equal(second.lost, 5000)
  second.close()
  assert.equal(page().lost, undefined)
  const other = createSession({ storage, now: () => time, song: () => 2 })
  other.open()
  assert.equal(page().lost, undefined)
  const refused = createSession({ storage: () => { throw Error('denied') } })
  refused.open()
  assert.equal(refused.lost, undefined)
})
