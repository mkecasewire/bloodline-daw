// Knobs of a MIDI controller that follow what is open in the app: which knobs, how each of them counts, and taking over
// the present value. The app says what a knob moves now. No project state lives here.
import { relativeStep } from './controllers.js'

/** How many knobs can follow. */
export const KNOBS = 8
export const MODES = ['absolute', 'absolute14', 'twos-complement', 'binary-offset', 'signed-bit', 'signed-bit-inverted']
// Messages that are kept to see how a knob counts, and that settle it at the latest.
const ENOUGH = 12
// A knob with ends sends only what is new. This many times the same small number is a knob without.
const SAME = 5

const clamp = (value) => Math.max(0, Math.min(1, value))
const isEndless = (mode) => !mode.startsWith('absolute')

/** The knobs that were kept, without what cannot be one. */
export function parseKnobs(raw) {
  const list = Array.isArray(raw?.list) ? raw.list : []
  return {
    list: list.filter((k) => k && typeof k.input === 'string' && MODES.includes(k.mode) && Number.isInteger(k.channel) && k.channel >= 0 && k.channel < 16
      && Number.isInteger(k.number) && k.number >= 0 && k.number < (k.mode === 'absolute14' ? 32 : 120)).slice(0, KNOBS),
    here: raw?.here === true,
    macros: raw?.macros === true,
  }
}

// Endless knobs send steps, around 0 or around 64, and there are two ways to write a step back in each. The same number to the
// right is the same in both, so the first step back tells them apart.
function refined(mode, value) {
  if (mode === 'twos-complement' && value > 64 && value < 97) return 'signed-bit'
  if (mode === 'signed-bit' && value >= 97) return 'twos-complement'
  if (mode === 'binary-offset' && value > 0 && value <= 32) return 'signed-bit-inverted'
  if (mode === 'signed-bit-inverted' && value > 32 && value < 64) return 'binary-offset'
  return mode
}

function endlessMode(values) {
  const middle = values.filter((value) => Math.abs(value - 64) < 32).length * 2 > values.length
  return values.reduce(refined, middle ? 'binary-offset' : 'twos-complement')
}

/** How a knob counts, from what it sent while it was turned one way; null while that is not sure. */
export function modeOf(values) {
  // A button or a pedal.
  if (values.includes(0) && values.every((value) => value === 0 || value === 127)) return null
  const steps = values.slice(1).map((value, i) => value - values[i])
  const still = steps.filter((step) => !step).length
  const sure = values.length >= ENOUGH
  if ((steps.length >= 3 && still >= 2) || (sure && Math.abs(values.at(-1) - values[0]) < 6)) return endlessMode(values)
  if (sure || (steps.length >= 4 && steps.every((step) => step * steps[0] > 0))) return 'absolute'
  return null
}

const owns = (knob, input, channel, number) =>
  knob.input === input && knob.channel === channel && (knob.number === number || (knob.mode === 'absolute14' && knob.number + 32 === number))

/**
 * `read(place)` gives what a knob moves now as `{ id, value, choices }`, with the value from 0 to 1 and the number of steps
 * between the choices of a switch, or nothing. `turn(place, value)` moves it, and `waits(place, value)` says that the knob,
 * which stands at `value`, has not reached it yet. `here()` is whether a knob moves the value from where it is instead of
 * waiting. `changed()` is called when a knob was found or counts otherwise.
 */
export function createFollowKnobs({ list = [], read, turn, waits, here, changed }) {
  let knobs = list.map((knob) => ({ ...knob }))
  let states = new Map()
  // While knobs are being turned for the first time: those found, and what others have sent.
  let search = null

  function found(knob) {
    search.found.push(knob)
    search.seen.clear()
    if (search.found.length === KNOBS) finish()
    changed()
  }

  function finish() {
    if (search?.found.length) {
      knobs = search.found
      states = new Map()
    }
    search = null
  }

  function look(input, channel, number, value) {
    if (number >= 120 || search.found.some((knob) => owns(knob, input, channel, number))) return
    const key = (n) => `${input} ${channel} ${n}`
    const last = search.last
    search.last = key(number)
    // The fine half of a knob with 14 bits comes right after the other half, or alone while that stays the same.
    const coarse = number >= 32 && number < 64 && search.seen.get(key(number - 32))
    if (coarse && (last === key(number - 32) || last === key(number))) {
      coarse.pairs++
      if (coarse.pairs >= 2) found({ input, channel, number: number - 32, mode: 'absolute14' })
      return
    }
    const seen = search.seen.get(key(number)) ?? { values: [], pairs: 0 }
    search.seen.set(key(number), seen)
    seen.values = [...seen.values, value].slice(-ENOUGH)
    const mode = seen.pairs ? null : modeOf(seen.values)
    if (mode) found({ input, channel, number, mode })
  }

  function receive(input, [status, number, value]) {
    if (status >> 4 !== 11) return
    const channel = status & 15
    if (search) return look(input, channel, number, value)
    const place = knobs.findIndex((knob) => owns(knob, input, channel, number))
    if (place < 0) return
    const knob = knobs[place]
    const state = states.get(place) ?? {}
    states.set(place, state)
    let max = 127
    if (knob.mode === 'absolute14') {
      if (number < 32) {
        state.coarse = value
        return
      }
      if (state.coarse === undefined) return
      value += state.coarse * 128
      max = 16383
    } else {
      state.same = value === state.last ? (state.same ?? 0) + 1 : 0
      const small = Math.min(value, 128 - value, Math.abs(value - 64)) <= 8
      const mode = isEndless(knob.mode) ? refined(knob.mode, value) : state.same >= SAME && small ? endlessMode([value]) : knob.mode
      if (mode !== knob.mode) {
        knobs[place] = { ...knob, mode }
        changed()
      }
    }

    const last = state.last
    state.last = value
    const now = read(place)
    if (!now) {
      state.id = undefined
      return
    }
    // While nobody else has moved it, a value counts on from where the knob put it: the app may have rounded that.
    const mine = state.id === now.id && state.got === now.value
    const from = mine ? state.put : now.value
    let to
    if (isEndless(knobs[place].mode)) {
      // Four steps for each choice of a switch, which would take half a turn otherwise.
      to = from + relativeStep(knobs[place].mode, value) * Math.max(1 / 127, now.choices ? 1 / (4 * now.choices) : 0)
    } else if (here()) {
      if (last === undefined) return
      to = from + (value - last) / max
    } else {
      const target = Math.round(now.value * max)
      if (!mine && (value - target) * ((last ?? value) - target) > 0) {
        state.id = undefined
        waits(place, value / max)
        return
      }
      to = value / max
    }
    to = clamp(to)
    if (to !== from) turn(place, to)
    Object.assign(state, { id: now.id, put: to, got: read(place)?.value })
  }

  return {
    receive,
    /** Waits for the knobs to be turned one after the other. */
    learn() {
      search = { found: [], seen: new Map(), last: null }
    },
    /** Ends that: with the knobs found so far, or as it was before. */
    finish,
    cancel() {
      search = null
    },
    /** How many were found so far, or null when none is waited for. */
    learning: () => (search ? search.found.length : null),
    forget() {
      search = null
      knobs = []
      states = new Map()
    },
    /** A knob that comes back may stand elsewhere. */
    disconnect(input) {
      knobs.forEach((knob, place) => {
        if (knob.input === input) states.delete(place)
      })
    },
    /** Follows with other knobs. */
    use(others) {
      search = null
      knobs = others.map((knob) => ({ ...knob }))
      states = new Map()
    },
    list: () => knobs.map((knob) => ({ ...knob })),
  }
}
