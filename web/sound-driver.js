// The choice of an ASIO driver: a setting of this browser, `soundDriver`, with { id, name, rate, buffer, pair }. `web/audio.js` plays through it.
// Another pair can be the second output, which `web/second-output.js` keeps in the setting `second` as { kind: 'driver', id, at, name }.
// See docs/design/sound-driver.md and app/sound_driver.blood.
import { driverMargin } from './driver-worker.js'
import { COMPANION, SYSTEM } from './plugins.js'

// As many as `app_drivers` and `app_driver_runs` take.
const MOST_DRIVERS = 16
const MOST_CHOICES = 9
const MOST_PAIRS = 16
// As many as the engine's node has.
const MOST_INPUTS = 32

/** What is missing for a driver, in one sentence, or '' if one can be chosen. An installed program has the companion inside and says something else here. */
export function driverNeeds({ system, companion, drivers }) {
  if (companion?.drivers) return drivers.length ? '' : 'The companion found no ASIO driver on this computer.'
  if (system !== SYSTEM.windows) return 'An ASIO driver, for less delay, needs Windows.'
  return companion ? 'For an ASIO driver, get the newest companion on the page Plugins.' : 'For an ASIO driver, connect the companion on the page Plugins.'
}

/** At most nine buffers that the page can answer in time at this rate. Of a long list, `keep` stays, then the usual sizes, then the smallest others. */
export function usableBuffers(buffers, rate, ...keep) {
  const fit = buffers.filter((size) => {
    try { return !!driverMargin(rate, size) } catch { return false }
  })
  if (fit.length <= MOST_CHOICES) return fit
  const usual = fit.filter((size) => Number.isInteger(Math.log2(size))).reverse()
  const first = [...keep.filter((size) => fit.includes(size)), ...usual, ...fit]
  return [...new Set(first)].slice(0, MOST_CHOICES).sort((a, b) => a - b)
}

const line = (text) => text.replaceAll('\n', ' ')

/**
 * `onChange` gets what the page Audio shows: `{ names, chosen, words, runs }`, with `runs` null or `{ numbers, pairs }`, as `app_drivers` and
 * `app_driver_runs` take them. `trouble(text)` shows one line at the top until it gets an empty text. `busy()` says whether the song plays or records:
 * a driver that comes back does not stop it.
 */
export function createSoundDriver({ audio, settings, system, onChange, trouble, busy }) {
  let companion = null
  let drivers = []
  // The chosen driver as it was opened last, and the output while it plays.
  let device = null
  let output = null
  let words = ''
  let turn = 0
  let opening = false
  const wanted = () => {
    const kept = settings.get('soundDriver')
    return typeof kept?.id === 'string' && typeof kept.name === 'string' ? kept : null
  }

  function tell() {
    const needs = driverNeeds({ system, companion, drivers })
    const kept = wanted()
    if (needs) return onChange({ names: [], chosen: 0, words: needs, runs: null })
    const names = drivers.map(({ name }) => line(name))
    let chosen = kept ? drivers.findIndex(({ id }) => id === kept.id) + 1 : 0
    // One that was removed stays in the list as long as it is chosen.
    if (kept && !chosen) chosen = names.push(line(kept.name))
    onChange({ names, chosen, words, runs: output && runs() })
  }

  function runs() {
    const { rate, buffer, in: into, out, margin, late, panel, listening } = output.info
    const rates = device.rates.slice(0, MOST_CHOICES)
    const pairs = pairsOf(device)
    return {
      numbers: [rate, buffer, into, out, margin, late, output.pair, panel ? 1 : 0, listening ? 1 : 0, rates.length, ...rates, ...buffersAt(rate, buffer)],
      pairs,
    }
  }

  const pairsOf = ({ outputs }) => Array.from({ length: Math.min(MOST_PAIRS, outputs.length >> 1) }, (_, i) => `${line(outputs[2 * i])}, ${line(outputs[2 * i + 1])}`)

  const buffersAt = (rate, buffer) => usableBuffers(device.buffers, rate, buffer, device.buffer)

  /** Asks the driver what it offers. The companion lets one connection have it, so it is closed again for the worker. */
  async function look(id) {
    const from = companion
    const offer = await from.driver(`open ${id}`)
    await from.driver('close')
    return offer
  }

  /** The wanted settings, or the nearest that the driver has. Throws if none can work. */
  function fitting({ rate, buffer, pair }) {
    if (!device.rates.includes(rate)) rate = [audio.sampleRate(), device.rate].find((one) => device.rates.includes(one)) ?? device.rates[0]
    const fit = buffersAt(rate, buffer)
    if (!fit.length) throw Error('Its buffers are too large. Choose a smaller one in the driver’s own window.')
    if (!fit.includes(buffer)) buffer = fit.includes(device.buffer) ? device.buffer : fit.at(-1)
    if (!(pair < pairsOf(device).length)) pair = 0
    return { rate, buffer, pair }
  }

  /** The pair that has the second output, or null. Main keeps its own pair. */
  function secondPair(pair) {
    const kept = settings.get('second')
    const fits = kept?.kind === 'driver' && kept.id === wanted().id && Number.isInteger(kept.at) && kept.at >= 0 && kept.at < pairsOf(device).length
    return fits && kept.at !== pair ? kept.at : null
  }

  async function start(mine, asked) {
    const { rate, buffer, pair } = fitting(asked)
    const { id, name } = wanted()
    const inputs = device.listening ? device.inputs.slice(0, MOST_INPUTS).map((_, i) => i) : []
    const second = secondPair(pair)
    const two = (at) => [2 * at, 2 * at + 1]
    let why = ''
    const made = await audio.useDriver({
      key: settings.get('companionKey'), id, rate, buffer, inputs,
      outputs: device.outputs.length > 1 ? [...two(pair), ...(second === null ? [] : two(second))] : [0],
      onLate: () => { if (mine === turn && output) tell() },
      onReset: () => { if (mine === turn) take() },
      onGone(reason) {
        why = reason
        if (mine === turn && output) stopped(reason)
      },
    })
    if (mine !== turn) return true
    if (!made) return why || 'It did not open'
    output = { info: made.info, panel: made.panel, pair, second }
    settings.set('soundDriver', { id, name, rate, buffer, pair })
    words = ''
    opening = false
    trouble('')
    tell()
    return true
  }

  function stopped(why) {
    output = null
    opening = false
    words = `${line(why).replace(/[.\s]*$/, '.')}\nThe sound comes from the browser. Press the name to try again.`
    tell()
  }

  /** Takes the chosen driver, with `change` made to its settings. `known` leaves out asking what it offers. */
  async function take(change = {}, known = false) {
    const kept = wanted()
    // What cannot work is refused before the driver that plays is closed.
    if (known) {
      try { fitting({ ...kept, ...change }) } catch (error) {
        return trouble(`The driver plays on as it was. ${error.message}`)
      }
    }
    const mine = ++turn
    output = null
    opening = true
    words = 'Opening the driver. If the companion asks about inputs,\nanswer in its window.'
    tell()
    try {
      if (!known) {
        await audio.useDriver(null)
        device = await look(kept.id)
        if (mine !== turn) return
      }
      let done = await start(mine, { ...kept, ...change })
      if (done !== true && device.listening) {
        // Somebody who just said no to the inputs still plays through it.
        const now = await look(kept.id)
        if (mine !== turn) return
        if (!now.listening) {
          device = now
          done = await start(mine, { ...kept, ...change })
        }
      }
      if (done !== true) stopped(done)
    } catch (error) {
      if (mine !== turn) return
      stopped(error.message)
      missing(kept.name, error.message)
    }
  }

  function missing(name, why) {
    trouble(`The ASIO driver “${line(name)}” is not available, so the sound comes from the browser. ${why}`)
  }

  return {
    tell,

    /** The paired companion after each of its lists, or null when it is gone. */
    async use(next) {
      if (next && next === companion) return
      companion = next
      drivers = []
      if (companion?.drivers) {
        const list = await companion.listDrivers().catch(() => [])
        if (companion !== next) return
        drivers = list.slice(0, MOST_DRIVERS - 1)
      }
      const kept = wanted()
      if (companion && kept && !output) {
        if (!drivers.some(({ id }) => id === kept.id)) {
          const why = driverNeeds({ system, companion, drivers }) || 'It is not on this computer any more.'
          missing(kept.name, why)
          return stopped(why)
        }
        if (!busy()) return take()
        words = 'It is there again. Press its name to use it.'
      }
      tell()
    },

    /** The state of the connection, as `app_companion` gets it: a chosen driver needs a companion that knows this page. */
    heard(state) {
      const kept = wanted()
      if (!kept || output) return
      if (state === COMPANION.missing) missing(kept.name, 'Start the Bloodline Companion to use it again.')
      else if (state === COMPANION.unpaired) missing(kept.name, 'Connect the companion again in Preferences: Plugins.')
    },

    /** Request 460: 0 is the browser's output, and else a place in the list. */
    async choose(place) {
      if (!place) {
        turn++
        settings.set('soundDriver', undefined)
        output = device = null
        opening = false
        words = ''
        trouble('')
        await audio.useDriver(null)
        return tell()
      }
      const { id, name } = drivers[place - 1] ?? {}
      const kept = wanted()
      if (id && id !== kept?.id) settings.set('soundDriver', { id, name })
      if (wanted()) await take()
    },

    /** Request 461: the rate at a place, from 1000 on a buffer and from 2000 on a pair of outputs. */
    async change(argument) {
      if (!output) return
      const { rate, buffer } = output.info
      const place = argument % 1000
      if (argument >= 2000) return take({ pair: place }, true)
      if (argument >= 1000) return take({ buffer: buffersAt(rate, buffer)[place] }, true)
      return take({ rate: device.rates[place] }, true)
    },

    /** What the second output can have while a driver plays: `{ id, second, pairs }` with the free pairs as `{ at, name }`. Else null, or 'opening'. */
    running() {
      if (!output) return opening ? 'opening' : null
      const pairs = pairsOf(device).map((name, at) => ({ at, name: `Outputs ${2 * at + 1} and ${2 * at + 2}: ${name}` }))
      return { id: wanted().id, second: output.second, pairs: pairs.filter(({ at }) => at !== output.pair) }
    },

    /** Opens the driver again if the setting `second` asks for other outputs than it has now. */
    async second() {
      if (output && output.second !== secondPair(output.pair)) await take({}, true)
    },

    /** Request 462. */
    window: () => output?.panel(),

    /** Request 463: a second of the A above middle C, through whatever plays the page's own sounds. */
    tone() {
      const context = audio.context()
      audio.resume()
      const from = context.currentTime + 0.05
      const tone = context.createOscillator()
      const level = context.createGain()
      tone.frequency.value = 440
      level.gain.setValueAtTime(0, from)
      level.gain.linearRampToValueAtTime(0.1, from + 0.02)
      level.gain.setValueAtTime(0.1, from + 0.98)
      level.gain.linearRampToValueAtTime(0, from + 1)
      tone.connect(level).connect(context.destination)
      tone.start(from)
      tone.stop(from + 1)
    },
  }
}
