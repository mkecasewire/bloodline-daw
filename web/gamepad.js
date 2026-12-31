// Reads a game controller and plays it like a MIDI keyboard. See "Game controllers" in docs/architecture.md.
// What a button plays is decided in app/gamepad.blood. No project state lives here.
import { unpackChord } from './chord-sound.js'

/** The name under which notes, learned buttons and sticks of a game controller arrive. */
export const GAMEPAD = 'gamepad'
/** What it is called in a file of settings, like the name of a MIDI port. */
export const GAMEPAD_NAME = 'Game controller'
/** Sticks never rest exactly in the middle, so this much of their way counts as the middle. */
export const QUIET = 0.15
/** How many buttons there are. */
export const GAMEPAD_BUTTONS = 17
// What a stick has learned to do when it is pushed one way counts as a button after those: left, right, up and down of the left
// stick, then of the right one. It goes down past the first share of the way and up again before the second.
const WAYS = 8
const PUSHED = 0.5
const BACK = 0.35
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
// Buttons and sticks that are learned have a MIDI channel of their own, so that they are never taken for notes.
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
 * setting like an endless knob, with the controller number 0 or 1, in steps that can be parts of one. `ready()` is called when a controller appears. If
 * it returns a promise, buttons wait until that ends, so that learned ones do not play a note before. `moved(connected, ...sticks, left, right)` is for the picture.
 * `found(id)` hears the browser's name for the kind of a controller before anything is read from it.
 * With `first`, another of these, it reads a controller that `first` does not read, and shares what buttons and sticks have learned.
 */
export function createGamepad({ hear, gone, button, takes, stick, ready = () => null, moved, found = () => {}, first = null, navigator = globalThis.navigator, window = globalThis.window, frame = (run) => requestAnimationFrame(run), cancel = (id) => cancelAnimationFrame(id), now = () => performance.now() }) {
  let wanted = false
  let timer = null
  // The place of the controller that is read, or null.
  let place = null
  let last = 0
  let shown = ''
  let bend = 0
  let pressure = 0
  // Each button that is down, to the notes it began.
  const held = new Map()
  // The buttons that went down while `ready` was not done, each to how hard, or null.
  let early = null
  // What `ready` is doing.
  let settling = null
  // What has asked for MIDI devices with `midi` below.
  let access = null
  // Whether the browser gave real MIDI devices already.
  let given = false
  // Takes learned buttons, like a MIDI input.
  const port = first ? first.port : { id: GAMEPAD, name: GAMEPAD_NAME, type: 'input', state: 'connected', onmidimessage: null }

  const pads = () => [...(navigator?.getGamepads?.() ?? [])].filter((pad) => pad?.connected && (!first || (first.place() !== null && pad.index !== first.place())))

  // Which of the ways of the sticks an axis goes with this value, and whether that is learned.
  const learnedWay = (axis, value) => !!value && takes([0x90 | LEARNED, GAMEPAD_BUTTONS + 2 * axis + (value > 0 ? 1 : 0), 127])
  const learnedAxis = (axis) => takes([0xb0 | LEARNED, axis, 1])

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
    const sticks = [x, y, across, along]
    // Until the learned ones are known, a stick does nothing.
    const free = sticks.map((value, axis) => (early || learnedWay(axis, value) || learnedAxis(axis) ? 0 : value))
    const wheel = Math.min(16383, Math.round(8192 + free[0] * 8192))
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
    const order = [4, 5, ...Array(GAMEPAD_BUTTONS + WAYS).keys()]
    const down = (index) => {
      if (index < GAMEPAD_BUTTONS) return !!pad.buttons[index]?.pressed
      const way = index - GAMEPAD_BUTTONS
      const value = sticks[way >> 1] * (way & 1 ? 1 : -1)
      return held.has(index) ? value > BACK : value > PUSHED && (!!early || learnedWay(way >> 1, sticks[way >> 1]))
    }
    if (early) for (const index of order) if (down(index) && !early.has(index)) early.set(index, velocity)
    for (const index of [...held.keys()]) if (!down(index)) release(index, at)
    if (!early) for (const index of order) if (down(index) && !held.has(index)) press(index, velocity, at)
    if (!early) sticks.forEach((value, axis) => {
      if (!value) return
      // Up is more. A step can be a part of one, which no MIDI knob sends.
      const step = ((axis & 1 ? -value : value) * 127 * passed) / SWEEP_MS
      const data = (step + 128) % 128
      if (learnedAxis(axis)) send([0xb0 | LEARNED, axis, data])
      else if (axis > 1 && free[axis]) stick([0xb0, axis - 2, data])
    })
    show(pad.mapping === 'standard' ? 1 : 2, [x, y, across, along, left, right])
  }

  async function getReady() {
    const work = first ? first.settled() : ready()
    if (!work) return
    settling = work
    const waiting = (early = new Map())
    await work
    settling = null
    // Another controller, or none, by now.
    if (early !== waiting) return
    early = null
    for (const [index, velocity] of waiting) if (index < GAMEPAD_BUTTONS || takes([0x90 | LEARNED, index, 127])) press(index, velocity, now())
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
      found(all[0].id ?? '')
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
    // For the one that reads a second controller.
    port,
    place: () => place,
    settled: () => settling,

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

/**
 * Keeps the switches of the panel in this browser, for each kind of controller. `read(player)` gives them as the app's number and
 * `use(player, choices)` sets them, for the first (0) or second (1) controller.
 */
export function createGamepadChoices({ settings, read, use }) {
  const saved = settings.get(GAMEPAD)
  const kinds = new Map(Object.entries(saved?.kinds ?? {}).filter(([, choices]) => Number.isInteger(choices) && choices >= 0 && choices < 16))
  // The kinds of the two controllers. Without the first, it is the one that was there last.
  const here = [typeof saved?.last === 'string' ? saved.last : '', null]
  let seen = null

  function begin() {
    if (seen !== null) return
    if (kinds.has(here[0])) use(0, kinds.get(here[0]))
    seen = [read(0), read(1)]
  }

  const save = () => settings.set(GAMEPAD, { last: here[0], kinds: Object.fromEntries(kinds) })

  return {
    /** A controller of this kind is there. One that was never seen begins with the switches as they are. */
    found(player, kind) {
      begin()
      here[player] = kind
      use(player, kinds.get(kind) ?? seen[0])
      seen = [read(0), read(1)]
      if (player === 0) save()
    },
    /** Looks whether the person has changed a switch. */
    keep() {
      begin()
      for (const player of [0, 1]) {
        const now = read(player)
        if (here[player] === null || now === seen[player]) continue
        seen[player] = now
        kinds.set(here[player], now)
        if (here[1 - player] === here[player]) {
          use(1 - player, now)
          seen[1 - player] = read(1 - player)
        }
        save()
      }
    },
  }
}
