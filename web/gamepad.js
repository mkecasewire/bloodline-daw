// Reads a game controller and plays it like a MIDI keyboard. See "Game controllers" in docs/architecture.md.
// What a button plays is decided in app/gamepad.blood. No project state lives here.
import { unpackChord } from './chord-sound.js'

/** The name under which notes, learned buttons and sticks of a game controller arrive. */
export const GAMEPAD = 'gamepad'
/** What it is called in a file of settings, like the name of a MIDI port. */
export const GAMEPAD_NAME = 'Game controller'
/** Sticks never rest exactly in the middle, so this much of their way counts as the middle. */
export const QUIET = 0.15
const BUTTONS = 17
const LEFT_TRIGGER = 6
const RIGHT_TRIGGER = 7
// How hard a note starts without the left trigger, of 127, and with all of it.
const SOFT = 88
// A trigger does not always go back to nothing.
const LOOSE = 0.04
// A stick at its end takes a setting through its whole range in this time.
const SWEEP_MS = 2000
// A stick that stood still for a while, or a page that was hidden, makes no jump.
const LONGEST_MS = 50
// Buttons that are learned have a MIDI channel of their own, so that they are never taken for notes.
const LEARNED = 15

const share = (value) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0)

/** Where a stick is from −1 to 1, with a quiet middle and nothing lost at the ends. */
export function stickAt(value) {
  if (!Number.isFinite(value)) return 0
  const size = Math.min(1, Math.max(0, (Math.abs(value) - QUIET) / (1 - QUIET)))
  return size && Math.sign(value) * size
}

/**
 * `hear(bytes, at)` takes a MIDI message as a keyboard sends it, with the time on the page's clock in milliseconds, and
 * `gone()` ends all of it. `button(index, down)` tells the app about a button: 1 for down, 0 for up and 2 for one that
 * `takes(bytes)` says is for a learned control. It returns the keys to play as one number, see `unpackChord`. `stick(bytes)` turns a
 * setting like an endless knob, with the controller number 0 or 1. `ready()` is called when a controller appears. If
 * it returns a promise, buttons wait until that ends, so that learned ones do not play a note before. `moved(connected, ...sticks, left, right)` is for the picture.
 */
export function createGamepad({ hear, gone, button, takes, stick, ready = () => null, moved, navigator = globalThis.navigator, window = globalThis.window, frame = (run) => requestAnimationFrame(run), cancel = (id) => cancelAnimationFrame(id), now = () => performance.now() }) {
  let wanted = false
  let timer = null
  // The place of the controller that is read, or null.
  let place = null
  let last = 0
  let shown = ''
  let bend = 0
  let pressure = 0
  // A part of a step of each setting that is not sent yet.
  let rest = [0, 0]
  // Each button that is down, to the notes it began.
  const held = new Map()
  // The buttons that went down while `ready` was not done, each to how hard, or null.
  let early = null
  // What has asked for MIDI devices with `midi` below.
  let access = null
  // Whether the browser gave real MIDI devices already.
  let given = false
  // Takes learned buttons, like a MIDI input.
  const port = { id: GAMEPAD, name: GAMEPAD_NAME, type: 'input', state: 'connected', onmidimessage: null }

  const pads = () => [...(navigator?.getGamepads?.() ?? [])].filter((pad) => pad?.connected)

  function send(data) {
    port.onmidimessage?.({ data })
  }

  function press(index, velocity, at) {
    const bytes = [0x90 | LEARNED, index, 127]
    const learned = takes(bytes)
    const notes = unpackChord(button(index, learned ? 2 : 1))
    held.set(index, notes)
    send(bytes)
    for (const pitch of notes) hear([0x90, pitch, velocity], at)
  }

  function release(index, at) {
    const notes = held.get(index)
    held.delete(index)
    button(index, 0)
    send([0x80 | LEARNED, index, 0])
    // Another button may hold the same note.
    for (const pitch of notes) if (![...held.values()].some((others) => others.includes(pitch))) hear([0x80, pitch, 0], at)
  }

  function show(connected, values) {
    // Coarse, so that a finger that trembles does not draw the page anew all the time.
    const coarse = values.map((value) => Math.round(value * 20) / 20)
    const text = `${connected} ${coarse}`
    if (text === shown) return
    shown = text
    moved(connected, ...coarse)
  }

  function letGo() {
    const at = now()
    for (const index of [...held.keys()]) release(index, at)
    gone()
    early = null
    bend = 0
    pressure = 0
    rest = [0, 0]
  }

  function unplug() {
    if (place === null) return
    letGo()
    place = null
    access?.onstatechange?.()
    show(0, [0, 0, 0, 0, 0, 0])
  }

  function read(pad) {
    const time = now()
    const passed = Math.min(LONGEST_MS, Math.max(0, time - last))
    // The browser may know when the state came. That is nearer to the press than this picture.
    const at = pad.timestamp > last && pad.timestamp <= time ? pad.timestamp : time
    last = time
    const [x, y, across, along] = [0, 1, 2, 3].map((i) => stickAt(pad.axes[i]))
    const [left, right] = [LEFT_TRIGGER, RIGHT_TRIGGER].map((i) => {
      const value = share(pad.buttons[i]?.value)
      return value > LOOSE ? value : 0
    })
    const wheel = Math.min(16383, Math.round(8192 + x * 8192))
    if (wheel - 8192 !== bend) {
      bend = wheel - 8192
      hear([0xe0, wheel & 127, wheel >> 7], at)
    }
    const force = takes([0x90 | LEARNED, RIGHT_TRIGGER, 127]) ? 0 : Math.round(right * 127)
    if (force !== pressure) {
      pressure = force
      hear([0xd0, force], at)
    }
    const pull = takes([0x90 | LEARNED, LEFT_TRIGGER, 127]) ? 0 : left
    const velocity = Math.round(SOFT + pull * (127 - SOFT))
    // Those that go up first, so that a note that goes from one button to another starts anew. The shoulders are before the
    // notes, so that a chord is one from its start.
    const order = [4, 5, ...Array(BUTTONS).keys()]
    const down = (index) => !!pad.buttons[index]?.pressed
    if (early) for (const index of order) if (down(index) && !early.has(index)) early.set(index, velocity)
    for (const index of [...held.keys()]) if (!down(index)) release(index, at)
    if (!early) for (const index of order) if (down(index) && !held.has(index)) press(index, velocity, at)
    // Up is more.
    ;[across, -along].forEach((value, i) => {
      rest[i] = value ? rest[i] + (value * 127 * passed) / SWEEP_MS : 0
      const steps = Math.trunc(rest[i])
      if (!steps) return
      rest[i] -= steps
      stick([0xb0, i, (steps + 128) % 128])
    })
    show(pad.mapping === 'standard' ? 1 : 2, [x, y, across, along, left, right])
  }

  async function getReady() {
    const work = ready()
    if (!work) return
    const waiting = (early = new Map())
    await work
    // Another controller, or none, by now.
    if (early !== waiting) return
    early = null
    for (const [index, velocity] of waiting) press(index, velocity, now())
  }

  function look() {
    timer = null
    const all = pads()
    const pad = all.find(({ index }) => index === place)
    if (!pad) unplug()
    if (pad) read(pad)
    else if (all.length) {
      place = all[0].index
      last = now()
      access?.onstatechange?.()
      getReady()
      read(all[0])
    }
    // Without one, `gamepadconnected` begins again.
    if (wanted && place !== null) timer = frame(look)
  }

  function begin() {
    if (wanted && timer === null) look()
  }

  async function askAccess(options) {
    let raw = null
    const allowed = given || place === null || (await navigator.permissions?.query({ name: 'midi', sysex: !!options?.sysex }).catch(() => null))?.state === 'granted'
    if (allowed) {
      try {
        if (!navigator.requestMIDIAccess) throw Error('Web MIDI is unavailable in this browser or context')
        raw = await navigator.requestMIDIAccess(options)
        given = true
      } catch (error) {
        if (place === null) throw error
      }
    }
    let changed = null
    access = {
      get inputs() { return new Map([...(raw?.inputs ?? []), ...(place !== null ? [[GAMEPAD, port]] : [])]) },
      get outputs() { return raw?.outputs ?? new Map() },
      get sysexEnabled() { return !!raw?.sysexEnabled },
      get onstatechange() { return changed },
      set onstatechange(run) {
        changed = run
        if (raw) raw.onstatechange = run
      },
    }
    return access
  }

  return {
    /** Reads the controller from now on, or lets go of everything and stops. */
    want(on) {
      if (on === wanted) return
      wanted = on
      if (on) {
        // Only now, as browsers begin to look for controllers once a page listens.
        window?.addEventListener('gamepadconnected', begin)
        window?.addEventListener('gamepaddisconnected', begin)
        begin()
        return
      }
      window?.removeEventListener('gamepadconnected', begin)
      window?.removeEventListener('gamepaddisconnected', begin)
      if (timer !== null) cancel(timer)
      timer = null
      unplug()
    },

    /**
     * What `connectControllers` asks for MIDI devices, with the controller as one more input, so that its buttons can be learned
     * without any MIDI device. While one is read, the browser asks the person about MIDI only after `askMidi`.
     */
    midi: navigator && {
      permissions: navigator.permissions,
      get requestMIDIAccess() { return navigator.requestMIDIAccess || place !== null ? askAccess : undefined },
    },

    /** From now on the browser may ask about MIDI devices, because the person has chosen to connect them. */
    askMidi() {
      given = true
    },
  }
}
