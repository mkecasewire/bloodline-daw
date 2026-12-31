// A game controller with invented states, through `createLivePlay` and `createControls` as the page uses them.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { createControls } from './controls.js'
import { createGamepad, createGamepadChoices, GAMEPAD, QUIET, stickAt } from './gamepad.js'
import { createLivePlay } from './live-play.js'

globalThis.window ??= new EventTarget()
globalThis.document ??= Object.assign(new EventTarget(), { hidden: false, activeElement: null })

const KEYS = { 0: [67], 2: [69], 12: [64, 67], 13: [60] }

function rig(t, { navigator: more = {}, saved } = {}) {
  let time = 1000
  const window = new EventTarget()
  const pads = []
  const navigator = { getGamepads: () => pads, ...more }
  const frames = []
  const played = []
  const sounding = new Set()
  const notes = []
  const wheels = []
  const seen = []
  const app = []
  const gestures = []
  const settings = new Map(saved ? [['controllers', saved]] : [])
  const live = createLivePlay({
    context: { state: 'running', currentTime: 1, getOutputTimestamp: () => ({ contextTime: 1, performanceTime: 1000 }) },
    play(track, pitch, velocity, on) {
      played.push(on ? `+${pitch} ${Math.round(velocity * 127)}` : `-${pitch}`)
      if (on) sounding.add(pitch)
      else sounding.delete(pitch)
    },
    wheels: (track, bend, modulation, pressure) => wheels.push([bend, pressure]),
    onNote: (note) => notes.push(note), onWheels() {}, onKeys() {}, onDevices() {}, report: assert.fail,
    taken: (device, data) => controls.takes(device, data),
  })
  const gamepad = createGamepad({
    hear: (bytes, at) => live.hear(GAMEPAD, bytes, at),
    gone: () => live.unplug(GAMEPAD),
    button(index, down) {
      app.push(`${index}:${down}`)
      return down === 1 ? (KEYS[index] ?? []).reduceRight((sum, key) => sum * 128 + key, 0) : 0
    },
    takes: (bytes) => controls.takes(GAMEPAD, bytes),
    stick: (bytes) => controls.stick(bytes),
    ready: () => controls.useGamepad(),
    moved: (...state) => seen.push(state),
    navigator, window, now: () => time,
    frame: (run) => frames.push(run),
    cancel: () => frames.splice(0),
  })
  let cutoff = 0.5
  const controls = createControls({
    navigator: gamepad.midi, settings,
    readSnapshot: () => `M\t0.5\t0\t0\t0\t0\t120\t0\nF\t1.2.3\t${cutoff}\t0\nF\t1.2.4\t0.5\t0`,
    gesture(op, kind, track, value) {
      gestures.push([op, kind, value])
      if (op === 5 && kind === 0) cutoff = value
      return true
    },
    clock: { now: () => time, setTimeout: () => 1, clearTimeout() {} },
  })
  t.after(() => live.close())
  live.setTrack(3)
  const pad = { index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }
  return {
    live, gamepad, controls, pad, pads, app, window, frames, sounding, notes, wheels, seen, gestures, settings,
    plug() {
      pads[0] = pad
      window.dispatchEvent(new Event('gamepadconnected'))
    },
    run(ms = 16) {
      time += ms
      for (const run of frames.splice(0)) run()
    },
    take: () => played.splice(0),
  }
}

/** One picture later, with these buttons down. */
const down = (r, ...buttons) => {
  r.pad.buttons = r.pad.buttons.map((_, i) => ({ pressed: buttons.includes(i), value: buttons.includes(i) ? 1 : 0 }))
  r.run()
}

test('pressing, holding and letting go give one note each, as from a MIDI keyboard', (t) => {
  const r = rig(t)
  r.gamepad.want(true)
  r.plug()
  down(r, 13)
  assert.deepEqual(r.take(), ['+60 88'])
  down(r, 13)
  down(r, 13)
  assert.deepEqual(r.take(), [])
  down(r, 13, 0)
  assert.deepEqual(r.take(), ['+67 88'])
  down(r, 0)
  assert.deepEqual(r.take(), ['-60'])
  down(r)
  assert.deepEqual(r.take(), ['-67'])
  // The recorder and what keeps the last notes hear them as those of a MIDI keyboard.
  assert.deepEqual(r.notes.map(({ type, pitch, source }) => `${type} ${pitch} ${source}`), ['on 60 midi', 'on 67 midi', 'off 60 midi', 'off 67 midi'])
})

test('a note has the time that the browser gives, if it is new', (t) => {
  const r = rig(t)
  r.gamepad.want(true)
  r.plug()
  r.pad.timestamp = 1010
  down(r, 13)
  assert.ok(Math.abs(r.notes[0].time - 1.01) < 1e-9)
  down(r)
  assert.ok(Math.abs(r.notes[1].time - 1.032) < 1e-9)
})

test('a note that two buttons hold ends with the last of them', (t) => {
  const r = rig(t)
  r.gamepad.want(true)
  r.plug()
  down(r, 12)
  down(r, 12, 0)
  r.take()
  down(r, 0)
  assert.deepEqual(r.take(), ['-64'])
  assert.deepEqual([...r.sounding], [67])
  down(r)
  assert.equal(r.sounding.size, 0)
})

test('unplugging lets go of all notes and of the sticks', (t) => {
  const r = rig(t)
  r.gamepad.want(true)
  r.plug()
  r.pad.axes = [1, 0, 0, 0]
  down(r, 13, 12, 7)
  assert.equal(r.sounding.size, 3)
  assert.deepEqual(r.wheels.at(-1), [1, 1])
  r.pads.length = 0
  r.run()
  assert.equal(r.sounding.size, 0)
  assert.deepEqual(r.wheels.at(-1), [0, 0])
  assert.deepEqual(r.seen.at(-1), [0, 0, 0, 0, 0, 0, 0])
  assert.deepEqual(r.app.slice(-3).sort(), ['12:0', '13:0', '7:0'])
  // Nothing is read until it comes back.
  assert.equal(r.frames.length, 0)
  r.pad.axes = [0, 0, 0, 0]
  r.plug()
  down(r, 13)
  assert.deepEqual([...r.sounding], [60])
})

test('it is read only while it is wanted and one is there', (t) => {
  const r = rig(t)
  r.plug()
  assert.equal(r.frames.length, 0)
  r.gamepad.want(true)
  assert.equal(r.frames.length, 1)
  down(r, 13)
  r.gamepad.want(false)
  assert.equal(r.frames.length, 0)
  assert.equal(r.sounding.size, 0)
  r.pads.length = 0
  r.gamepad.want(true)
  assert.equal(r.frames.length, 0)
})

test('the stick has a quiet middle and still reaches both ends', (t) => {
  assert.equal(stickAt(QUIET), 0)
  assert.equal(stickAt(-QUIET), 0)
  assert.equal(stickAt(1), 1)
  assert.equal(stickAt(-1), -1)
  assert.equal(stickAt(NaN), 0)
  assert.ok(stickAt(QUIET + 0.01) > 0 && stickAt(QUIET + 0.01) < 0.02)
  const r = rig(t)
  r.gamepad.want(true)
  r.plug()
  r.pad.axes = [0.1, -0.12, 0.14, -0.14]
  for (let i = 0; i < 50; i++) down(r)
  assert.deepEqual(r.wheels, [])
  assert.deepEqual(r.gestures, [])
  r.pad.axes = [-1, 0, 0, 0]
  down(r)
  assert.deepEqual(r.wheels.at(-1), [-1, 0])
  r.pad.axes = [0.05, 0, 0, 0]
  down(r)
  assert.deepEqual(r.wheels.at(-1), [0, 0])
})

test('the left trigger gives strength and the right one pressure', (t) => {
  const r = rig(t)
  r.gamepad.want(true)
  r.plug()
  r.pad.buttons[6] = { pressed: true, value: 1 }
  r.pad.buttons[7] = { pressed: true, value: 0.5 }
  r.pad.buttons[13] = { pressed: true, value: 1 }
  r.run()
  assert.deepEqual(r.take(), ['+60 127'])
  assert.ok(Math.abs(r.wheels.at(-1)[1] - 0.5) < 0.01)
})

test('the right stick turns the first settings like endless knobs', (t) => {
  const r = rig(t)
  r.gamepad.want(true)
  r.plug()
  r.pad.axes = [0, 0, 1, 0]
  for (let i = 0; i < 20; i++) down(r)
  const turned = r.gestures.filter(([op]) => op === 5)
  assert.ok(turned.length > 10 && turned.every(([, kind]) => kind === 0))
  // 320 of 2000 ms.
  assert.ok(Math.abs(turned.at(-1)[2] - 0.66) < 0.02, `${turned.at(-1)[2]}`)
  // Up is more.
  r.pad.axes = [0, 0, 0, -1]
  down(r)
  down(r)
  assert.deepEqual(r.gestures.at(-1).slice(0, 2), [5, 1])
  assert.ok(r.gestures.at(-1)[2] > 0.5)
})

test('a button learns something else without any MIDI device, and gives it back', async (t) => {
  const r = rig(t, { navigator: { requestMIDIAccess: () => assert.fail('asked for MIDI') } })
  r.gamepad.want(true)
  r.plug()
  await r.controls.learn('pad.play')
  down(r, 0)
  assert.deepEqual(r.take(), [])
  assert.deepEqual(r.settings.get('controllers').assignments.map(({ input, number, parameter }) => [input, number, parameter]), [[GAMEPAD, 0, 'pad.play']])
  down(r)
  down(r, 0)
  assert.deepEqual(r.take(), [])
  assert.deepEqual(r.gestures.filter(([op]) => op === 3), [[3, 4, 0]])
  assert.ok(r.app.includes('0:2'))
  // Other buttons still play.
  down(r, 13)
  assert.deepEqual(r.take(), ['+60 88'])
  down(r)
  await r.controls.remove(0)
  r.take()
  down(r, 0)
  assert.deepEqual(r.take(), ['+67 88'])
})

test('what was learned works again as soon as the controller is read', async (t) => {
  const saved = { assignments: [{ input: GAMEPAD, channel: 15, type: 'note', number: 9, parameter: 'pad.record', mode: 'button' }] }
  const r = rig(t, { saved })
  r.gamepad.want(true)
  r.plug()
  // A browser shows a controller only once a button is down, so that press comes before the assignments are ready.
  down(r, 9, 13)
  down(r)
  assert.deepEqual([r.app, r.take()], [[], []])
  await pause(1)
  assert.deepEqual(r.gestures.filter(([op]) => op === 3), [[3, 7, 0]])
  assert.deepEqual([r.app, r.take()], [['9:2', '13:1'], ['+60 88']])
  down(r)
  assert.deepEqual(r.take(), ['-60'])
})

test('MIDI devices stay as they were beside it', async (t) => {
  const box = { id: 'box', name: 'Box', state: 'connected', onmidimessage: null }
  const access = { inputs: new Map([['box', box]]), outputs: new Map(), onstatechange: null }
  let asked = 0
  const r = rig(t, { navigator: { requestMIDIAccess: async () => (asked++, access) } })
  assert.equal(await r.controls.connect(), true)
  r.gamepad.want(true)
  r.plug()
  assert.equal(asked, 1)
  await r.controls.learn('pad.play')
  box.onmidimessage({ data: [0x90, 40, 100] })
  await r.controls.learn('pad.loop')
  down(r, 8)
  assert.deepEqual(r.controls.assignments().map(({ input }) => input), ['box', GAMEPAD])
})

const learnedList = (r) => r.settings.get('controllers').assignments.map(({ type, number, parameter, mode }) => [type, number, parameter, mode])

test('pushing a stick one way learns a button, and the other ways stay as they were', async (t) => {
  const r = rig(t)
  r.gamepad.want(true)
  r.plug()
  await r.controls.learn('pad.play')
  r.pad.axes = [-1, 0, 0, 0]
  r.run()
  assert.deepEqual(learnedList(r), [['note', 17, 'pad.play', 'button']])
  r.pad.axes = [0, 0, 0, 0]
  r.run()
  r.pad.axes = [-1, 0, 0, 0]
  r.run()
  r.run()
  assert.deepEqual(r.gestures, [[3, 4, 0]])
  assert.deepEqual(r.wheels, [])
  r.pad.axes = [1, 0, 0, 0]
  r.run()
  assert.deepEqual(r.wheels.at(-1), [1, 0])
})

test('a stick learns a volume and moves it for as long as it is pushed', async (t) => {
  const r = rig(t)
  r.gamepad.want(true)
  r.plug()
  await r.controls.learn('master.gain')
  r.pad.axes = [0, 0, 0, -1]
  r.run()
  assert.deepEqual(learnedList(r), [['cc', 3, 'master.gain', 'twos-complement']])
  r.gestures.length = 0
  r.run()
  // 16 of 2000 ms, from the middle.
  const [, , value] = r.gestures.find(([op]) => op === 1)
  assert.ok(Math.abs(value - 0.508) < 1e-9, `${value}`)
  assert.ok(r.gestures.every(([op]) => op !== 5), 'it no longer moves the open instrument')
  // Down again takes away parts of a step, too.
  r.pad.axes = [0, 0, 0, 0.3]
  r.gestures.length = 0
  r.run()
  assert.ok(r.gestures.find(([op]) => op === 1)[2] < 0.5)
})

test('a learned way of a stick works from the first push and bends nothing', async (t) => {
  const saved = { assignments: [{ input: GAMEPAD, channel: 15, type: 'note', number: 18, parameter: 'pad.record', mode: 'button' }] }
  const r = rig(t, { saved })
  r.pad.axes = [1, 0, 0, 0]
  r.gamepad.want(true)
  r.plug()
  r.run()
  await pause(1)
  assert.deepEqual(r.gestures, [[3, 7, 0]])
  assert.deepEqual(r.wheels, [])
})

test('the right stick moves a setting by less than one step of 127', (t) => {
  const r = rig(t)
  r.gamepad.want(true)
  r.plug()
  r.pad.axes = [0, 0, QUIET + 0.05, 0]
  r.run()
  const [, , value] = r.gestures.find(([op]) => op === 5)
  assert.ok(value > 0.5 && value < 0.501, `${value}`)
})

test('a second controller plays notes of its own and shares what was learned', async (t) => {
  const r = rig(t)
  const heard = []
  const second = createGamepad({
    hear: ([status, pitch]) => heard.push([status, pitch]), gone() {}, button: () => 40, stick: assert.fail, moved() {}, first: r.gamepad,
    takes: (bytes) => r.controls.takes(GAMEPAD, bytes), navigator: { getGamepads: () => r.pads }, window: r.window, frame: (run) => r.frames.push(run), cancel() {}, now: () => 1000,
  })
  r.gamepad.want(true)
  second.want(true)
  r.plug()
  r.pads[1] = { ...r.pad, index: 1, buttons: r.pad.buttons.map((_, i) => ({ pressed: i === 13, value: 0 })) }
  r.window.dispatchEvent(new Event('gamepadconnected'))
  down(r, 0)
  assert.deepEqual(heard, [[0x90, 40]])
  assert.deepEqual(r.take(), ['+67 88'])
  down(r)
  await r.controls.learn('pad.play')
  down(r, 9)
  r.gestures.length = 0
  down(r)
  r.pads[1].buttons[9] = { pressed: true, value: 1 }
  r.run()
  assert.deepEqual(r.gestures, [[3, 4, 0]])
  // The one that stays becomes the first.
  r.pads[0] = null
  r.run()
  r.run()
  assert.deepEqual([r.gamepad.place(), second.place()], [1, null])
})

test('the switches are kept for each kind of controller', () => {
  const settings = new Map()
  const page = () => {
    const app = [2, 2]
    return { app, choices: createGamepadChoices({ settings, read: () => app[0], use: (player, choices) => (app[player] = choices) }) }
  }
  const first = page()
  first.choices.found(0, 'Box')
  first.app[0] = 13
  first.choices.keep()
  first.choices.found(0, 'Pad')
  assert.equal(first.app[0], 13)
  first.app[0] = 0
  first.choices.keep()
  // After a reload, before any controller is there.
  const again = page()
  again.choices.keep()
  assert.equal(again.app[0], 0)
  again.choices.found(0, 'Box')
  again.choices.found(1, 'Pad')
  assert.deepEqual(again.app, [13, 0])
  // A switch that is changed for the second counts for its kind.
  const two = [0, 0]
  const both = createGamepadChoices({ settings, read: (player) => two[player], use: (player, choices) => (two[player] = choices) })
  both.found(0, 'Box')
  both.found(1, 'Pad')
  two[1] = 5
  both.keep()
  assert.deepEqual([two, settings.get('gamepad').kinds], [[13, 5], { Box: 13, Pad: 5 }])
})
