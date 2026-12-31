import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createControls } from './controls.js'
import { modeOf, parseKnobs } from './follow-knobs.js'

// A made-up box, an app with sixteen settings on each of two tracks, and a clock.
function fixture({ kept = {} } = {}) {
  let time = 0
  const timers = new Map()
  const clock = {
    now: () => (time += 0.01),
    setTimeout(fn, ms) {
      timers.set(fn, time + ms)
      return fn
    },
    clearTimeout: (fn) => timers.delete(fn),
  }
  function wait(ms) {
    time += ms
    for (const [fn, at] of [...timers]) {
      if (at > time) continue
      timers.delete(fn)
      fn()
    }
  }
  const input = { id: 'box', name: 'Knobs', state: 'connected', close: async () => {} }
  const access = { inputs: new Map([['box', input]]), outputs: new Map(), onstatechange: null }
  let asked = 0
  const navigator = { requestMIDIAccess: async () => (asked++, access) }
  const app = { track: 1, page: 0, values: new Map(), steps: [], open: null, notices: [], gain: 0.5, round: (x) => x, choices: new Map() }
  const id = (place) => `${app.track}.5.${app.page * 8 + place}`
  const value = (key) => app.values.get(key) ?? 0.5
  const readSnapshot = () => [`M\t0.75\t0\t0\t0\t0\t120\t0`, `T\t1\t${app.gain}\t0.5\t0\t0\t0\t1\t0\tDrums`,
    ...Array.from({ length: 8 }, (_, place) => `F\t${id(place)}\t${value(id(place))}\t${app.choices.get(place) ?? 0}`)].join('\n')
  function gesture(op, kind, track, to) {
    if (op === 0 || op === 5) app.open ??= []
    if (op === 1) app.gain = to
    if (op === 1) app.open.push('gain')
    if (op === 5) {
      app.values.set(id(kind), app.round(to))
      app.open.push(id(kind))
    }
    if (op === 2 || op === 6) {
      if (app.open?.length) app.steps.push([...new Set(app.open)])
      app.open = null
    }
    if (op === 7) app.notices.push([kind, to])
    if (op === 8) app.page = Math.max(0, Math.min(1, app.page + (kind ? 1 : -1)))
    return true
  }
  const stored = { controllers: kept }
  const settings = { get: (key) => stored[key], set: (key, x) => { stored[key] = JSON.parse(JSON.stringify(x)) } }
  const reports = []
  const controls = createControls({ settings, readSnapshot, gesture, navigator, clock, report: (state, text) => reports.push({ state, text }) })
  const send = (...bytes) => input.onmidimessage?.({ data: Uint8Array.from(bytes) })
  function plug(state) {
    input.state = state
    access.onstatechange?.({ port: input })
  }
  return { controls, app, send, wait, reports, stored, plug, id, value, asked: () => asked }
}

const cc = (number, mode = 'absolute') => ({ input: 'box', channel: 0, number, mode })
const box = (mode, extra) => ({ kept: { knobs: { list: Array.from({ length: 8 }, (_, i) => cc(i, mode)), ...extra } } })

async function ready(options) {
  const f = fixture(options)
  await f.controls.connect()
  return f
}

test('eight knobs are found one after the other, each by how it counts', async () => {
  const f = fixture()
  await f.controls.learnKnobs()
  assert.match(f.reports.at(-1).text, /Lknob 1 of 8/)
  const absolute = (n) => { for (let v = 60; v < 70; v++) f.send(0xb0, n, v) }
  absolute(20)
  assert.match(f.reports.at(-1).text, /Lknob 2 of 8/)
  // Its last messages do not count for the next one.
  absolute(20)
  // 14 bits: the coarse half stays the same while the fine one moves, and may even be left out.
  for (const fine of [0, 9, 30, 61]) { f.send(0xb0, 3, 64); f.send(0xb0, 35, fine) }
  f.send(0xb0, 4, 64)
  for (const fine of [2, 5, 8]) f.send(0xb0, 36, fine)
  // Endless, around 0 and around 64, one of them fast.
  for (let i = 0; i < 6; i++) f.send(0xb0, 50, 1)
  for (const v of [65, 66, 66, 67, 66, 65, 65]) f.send(0xb1, 50, v)
  // A button that is pressed on the way is none, and neither is a note.
  for (let i = 0; i < 20; i++) f.send(0xb0, 64, i % 2 ? 0 : 127)
  f.send(0x90, 60, 100)
  for (const n of [70, 71]) absolute(n)
  assert.equal(f.controls.assignments().length, 0)
  assert.equal(f.stored.controllers.knobs, undefined)
  absolute(72)
  assert.deepEqual(f.stored.controllers.knobs.list, [cc(20), cc(3, 'absolute14'), cc(4, 'absolute14'), cc(50, 'twos-complement'),
    { ...cc(50, 'binary-offset'), channel: 1 }, cc(70), cc(71), cc(72)])
  assert.equal(f.reports.at(-1).state, 1)
  assert.match(f.reports.at(-1).text, /F8 0 0/)
  // Nothing was moved by that.
  assert.deepEqual([f.app.steps, f.app.open], [[], null])
})

test('how a knob counts stays open until it is sure', () => {
  assert.equal(modeOf([64, 65, 66]), null)
  assert.equal(modeOf([64, 65, 64, 65, 66]), null)
  assert.equal(modeOf([127, 127, 127, 127]), 'twos-complement')
  assert.equal(modeOf([1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2]), 'twos-complement')
  assert.equal(modeOf([65, 65, 65, 1, 1]), 'signed-bit-inverted')
  assert.equal(modeOf([30, 40, 50, 61, 75]), 'absolute')
  assert.equal(modeOf([127, 0, 127, 0, 127, 0, 127, 0, 127, 0, 127, 0]), null)
})

test('fewer than eight are enough, and giving up keeps the knobs from before', async () => {
  const f = await ready(box('absolute'))
  await f.controls.learnKnobs()
  for (let v = 0; v < 9; v++) f.send(0xb0, 90, v)
  f.controls.cancelLearn()
  assert.equal(f.stored.controllers.knobs.list.length, 8)
  await f.controls.learnKnobs()
  for (let v = 0; v < 9; v++) f.send(0xb0, 90, v)
  f.controls.endKnobs()
  assert.deepEqual(f.stored.controllers.knobs.list, [cc(90)])
  await f.controls.learnKnobs()
  f.controls.endKnobs()
  assert.deepEqual(f.stored.controllers.knobs.list, [cc(90)])
  f.controls.forgetKnobs()
  assert.deepEqual(f.stored.controllers.knobs.list, [])
  f.send(0xb0, 90, 64)
  assert.equal(f.app.values.size, 0)
})

test('a knob takes over at the present value, and one movement is one step', async () => {
  const f = await ready(box('absolute'))
  f.send(0xb0, 2, 10)
  f.send(0xb0, 2, 40)
  assert.equal(f.app.values.size, 0)
  assert.deepEqual(f.app.notices.at(-1), [2, 40 / 127])
  for (const v of [70, 90, 100]) {
    f.send(0xb0, 2, v)
    f.wait(100)
  }
  assert.equal(f.value('1.5.2'), 100 / 127)
  assert.deepEqual(f.app.steps, [])
  f.wait(500)
  assert.deepEqual(f.app.steps, [['1.5.2']])
  // Moved on the screen, it has to be reached again.
  f.app.values.set('1.5.2', 0.2)
  f.send(0xb0, 2, 90)
  assert.equal(f.value('1.5.2'), 0.2)
  f.send(0xb0, 2, 20)
  assert.equal(f.value('1.5.2'), 20 / 127)
})

test('a value that the app rounds stays with its knob, up and down', async () => {
  const f = await ready(box('absolute14'))
  f.app.round = (x) => Math.round(x * 3) / 3
  f.app.values.set('1.5.0', 0)
  const at = (x) => { const v = Math.round(x * 16383); f.send(0xb0, 0, v >> 7); f.send(0xb0, 32, v & 127) }
  at(0)
  const seen = []
  for (const x of [0.05, 0.1, 0.2, 0.4, 0.55, 0.7, 0.9, 0.7, 0.4, 0.3, 0.1]) { at(x); seen.push(Math.round(f.value('1.5.0') * 3)) }
  assert.deepEqual(seen, [0, 0, 1, 1, 2, 2, 3, 2, 1, 1, 0])
})

test('a 14-bit knob waits for its fine half', async () => {
  const f = await ready(box('absolute14'))
  f.send(0xb0, 1, 64)
  assert.equal(f.app.values.size, 0)
  f.send(0xb0, 33, 0)
  f.send(0xb0, 33, 5)
  assert.equal(f.value('1.5.1'), (64 * 128 + 5) / 16383)
  f.send(0xb0, 33, 6)
  assert.equal(f.value('1.5.1'), (64 * 128 + 6) / 16383)
})

test('from where it is: the value moves as far as the knob, and stops at the ends', async () => {
  const f = await ready(box('absolute', { here: true }))
  f.send(0xb0, 0, 10)
  assert.equal(f.app.values.size, 0)
  f.send(0xb0, 0, 20)
  assert.ok(Math.abs(f.value('1.5.0') - (0.5 + 10 / 127)) < 1e-9)
  f.send(0xb0, 0, 100)
  assert.equal(f.value('1.5.0'), 1)
  f.send(0xb0, 0, 90)
  assert.ok(Math.abs(f.value('1.5.0') - (1 - 10 / 127)) < 1e-9)
})

test('endless knobs step from anywhere, tell the way back by themselves and reach every choice', async () => {
  const f = await ready(box('twos-complement'))
  f.send(0xb0, 0, 1)
  f.send(0xb0, 0, 1)
  assert.ok(Math.abs(f.value('1.5.0') - (0.5 + 2 / 127)) < 1e-9)
  f.send(0xb0, 0, 127)
  assert.ok(Math.abs(f.value('1.5.0') - (0.5 + 1 / 127)) < 1e-9)
  // This one writes a step back as 65.
  f.send(0xb0, 1, 1)
  f.send(0xb0, 1, 65)
  f.send(0xb0, 1, 65)
  assert.ok(Math.abs(f.value('1.5.1') - (0.5 - 1 / 127)) < 1e-9)
  assert.equal(f.stored.controllers.knobs.list[1].mode, 'signed-bit')
  // Three choices more after the first, which the app rounds to.
  f.app.round = (x) => Math.round(x * 3) / 3
  f.app.choices.set(2, 3)
  f.app.values.set('1.5.2', 0)
  const seen = new Set()
  for (let i = 0; i < 12; i++) { f.send(0xb0, 2, 1); seen.add(Math.round(f.value('1.5.2') * 3)) }
  assert.deepEqual([...seen], [0, 1, 2, 3])
})

test('a knob that was taken for one with ends turns out to be endless', async () => {
  const f = await ready(box('absolute'))
  for (let i = 0; i < 8; i++) f.send(0xb0, 0, 1)
  assert.equal(f.stored.controllers.knobs.list[0].mode, 'twos-complement')
  assert.ok(f.value('1.5.0') > 0.5)
})

test('another track while a knob is turned: a step for each, and the value there is not overrun', async () => {
  const f = await ready(box('absolute'))
  for (const v of [64, 80, 90]) f.send(0xb0, 0, v)
  f.app.track = 2
  f.app.values.set('2.5.0', 0.1)
  f.controls.sync()
  f.send(0xb0, 0, 95)
  f.send(0xb0, 0, 100)
  assert.equal(f.value('2.5.0'), 0.1)
  assert.equal(f.value('1.5.0'), 90 / 127)
  for (const v of [30, 12, 14]) f.send(0xb0, 0, v)
  assert.equal(f.value('2.5.0'), 14 / 127)
  f.wait(500)
  assert.deepEqual(f.app.steps, [['1.5.0'], ['2.5.0']])
  // Endless ones go on at once.
  const g = await ready(box('binary-offset'))
  g.send(0xb0, 0, 70)
  g.app.track = 2
  g.send(0xb0, 0, 70)
  g.wait(500)
  assert.deepEqual(g.app.steps, [['1.5.0'], ['2.5.0']])
})

test('two knobs at once are one step', async () => {
  const f = await ready(box('binary-offset'))
  for (let i = 0; i < 10; i++) { f.send(0xb0, 0, 65); f.send(0xb0, 1, 63) }
  f.wait(500)
  assert.deepEqual(f.app.steps, [['1.5.0', '1.5.1']])
})

test('a device that goes away ends the step, and comes back without a jump', async () => {
  const f = await ready(box('absolute', { here: true }))
  f.send(0xb0, 0, 10)
  f.send(0xb0, 0, 20)
  f.plug('disconnected')
  f.wait(500)
  assert.deepEqual(f.app.steps, [['1.5.0']])
  const before = f.value('1.5.0')
  f.plug('connected')
  f.send(0xb0, 0, 120)
  assert.equal(f.value('1.5.0'), before)
  f.send(0xb0, 0, 121)
  assert.ok(Math.abs(f.value('1.5.0') - before - 1 / 127) < 1e-9)
})

test('an assignment by hand wins, and its knob follows again once that is removed', async () => {
  const f = await ready(box('absolute'))
  await f.controls.learn('track.id.1.gain')
  f.send(0xb0, 0, 64)
  f.send(0xb0, 0, 80)
  assert.equal(f.app.gain, 80 / 127)
  assert.equal(f.app.values.size, 0)
  f.wait(500)
  assert.deepEqual(f.app.steps, [['gain']])
  // From one kind of knob to the other, each has its own step.
  f.send(0xb0, 1, 64)
  f.send(0xb0, 1, 70)
  f.send(0xb0, 0, 90)
  f.wait(500)
  assert.deepEqual(f.app.steps, [['gain'], ['1.5.1'], ['gain']])
  await f.controls.remove(0)
  f.send(0xb0, 0, 64)
  f.send(0xb0, 0, 70)
  assert.equal(f.value('1.5.0'), 70 / 127)
  assert.equal(f.app.gain, 90 / 127)
})

test('two buttons go to the next settings and back', async () => {
  const f = await ready(box('binary-offset'))
  await f.controls.learn('pad.knobsOn')
  f.send(0x90, 40, 100)
  f.send(0x80, 40, 0)
  await f.controls.learn('pad.knobsBack')
  f.send(0xb0, 100, 127)
  f.send(0xb0, 100, 0)
  assert.equal(f.app.page, 0)
  assert.ok(f.controls.takes('box', [0x90, 40, 100]))
  f.send(0x90, 40, 100)
  f.send(0xb0, 0, 65)
  assert.ok(f.app.values.has('1.5.8'))
  f.send(0xb0, 100, 127)
  assert.equal(f.app.page, 0)
  assert.match(f.reports.at(-1).text, /AKnobs: next settings/)
})

test('after a reload the knobs go on by themselves where that needs no question', async () => {
  const answer = (state) => ({ query: async () => ({ state }) })
  for (const state of ['prompt', 'denied']) {
    const f = fixture(box('absolute'))
    await f.controls.resume(answer(state))
    assert.equal(f.asked(), 0)
  }
  const none = fixture()
  await none.controls.resume(answer('granted'))
  assert.equal(none.asked(), 0)
  const f = fixture(box('binary-offset'))
  await f.controls.resume(answer('granted'))
  f.send(0xb0, 0, 65)
  assert.ok(f.value('1.5.0') > 0.5)
})

test('settings that make no sense are left out', () => {
  assert.deepEqual(parseKnobs(null), { list: [], here: false, macros: false })
  const bad = [null, 3, {}, { ...cc(1), input: 4 }, { ...cc(1), mode: 'x' }, { ...cc(1), number: 120 }, { ...cc(40), mode: 'absolute14' }, { ...cc(1), channel: 16 }]
  assert.deepEqual(parseKnobs({ list: [...bad, cc(1)], here: 'yes', macros: true }), { list: [cc(1)], here: false, macros: true })
  assert.equal(parseKnobs({ list: Array.from({ length: 20 }, (_, i) => cc(i)) }).list.length, 8)
})
