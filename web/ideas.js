// Generated parts for the Ideas panel: makes them, loops them and puts them into the song. See "Ideas" in docs/architecture.md.
import { makePart } from './lab.js'
import { lend, pull } from './wasm.js'

/** Adds up recordings of the same length, each at the level `gain`. */
export function mix(parts, gain) {
  return [0, 1].map((side) => {
    const sum = new Float32Array(parts[0].channels[side].length)
    for (const { channels } of parts) {
      const data = channels[side]
      for (let i = 0; i < sum.length; i++) sum[i] += gain * data[i]
    }
    return sum
  })
}

/**
 * `importSample(name, sample)` gives the app audio and resolves to its id, `cancel(id)` takes it back and `keep(id, sample)`
 * stores it. `select()` lets the preview player go back to the chosen file.
 */
export function createIdeas({ ui, rate, preview, select, importSample, cancel, keep, report, make = makePart, now = () => performance.now() / 1000 }) {
  // The loop's id for the preview player. Below those of the clip tools, and never in the project.
  let lastId = -2
  let loop = null
  // When the loop began, and how long one of its bars is, both on the audio clock.
  let startedAt = 0
  let playingBar = 0
  // Ends the work under way.
  let work = null
  // The parts made last, by their settings, so that a change makes only what is new.
  let made = new Map()

  function read() {
    const { exports: x, handle } = ui()
    return new TextDecoder().decode(pull(x, Uint8Array, (ptr, n) => x.app_idea_request(handle, ptr, n)))
  }

  function progress(value) {
    const { exports: x, handle, wake } = ui()
    x.app_idea(handle, value)
    wake()
  }

  function begin() {
    work?.abort()
    work = new AbortController()
    return work
  }

  /** Makes the parts of a request at the same time. */
  async function render(request, signal, most) {
    const { parts, gain: _, atBar: __, ...shared } = JSON.parse(request)
    const fresh = new Map()
    const done = parts.map(() => 0)
    const result = await Promise.all(parts.map(async (part, i) => {
      const settings = { ...shared, ...part, rate: rate() }
      const key = JSON.stringify(settings)
      const audio = made.get(key) ?? await make(settings, {
        signal,
        onProgress(value) {
          if (signal.aborted) return
          done[i] = value
          progress(most * done.reduce((a, b) => a + b, 0) / parts.length)
        },
      })
      done[i] = 1
      fresh.set(key, audio)
      return audio
    }))
    signal.throwIfAborted()
    made = fresh
    return result
  }

  /** Runs `job` until it ends or another one takes its place. */
  async function run(controller, job) {
    try {
      await job(controller.signal)
    } catch (error) {
      if (controller.signal.aborted) return
      // Ends the other parts too.
      controller.abort()
      silence()
      progress(-1)
      report(`The idea could not be made: ${error.message}.`)
    }
  }

  function silence() {
    if (!loop) return
    loop = null
    playingBar = 0
    preview().stop()
    select()
  }

  function barOf(request) {
    const { beats, bars, bpm } = JSON.parse(request)
    if (!(bars > 0) || !(bpm > 0) || !(beats > 0)) return 0
    return beats / bars * 60 / bpm
  }

  /** Seconds until the next bar of the loop that plays, counted from the audio clock. */
  function untilBar() {
    if (!loop || !(playingBar > 0)) return 0
    const elapsed = Math.max(0, now() - startedAt)
    const into = elapsed % playingBar
    if (into < 0.002 || playingBar - into < 0.002) return 0
    return playingBar - into
  }

  function wait(seconds, signal) {
    if (!(seconds > 0)) return Promise.resolve()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, seconds * 1000)
      signal.addEventListener('abort', () => {
        clearTimeout(timer)
        reject(signal.reason)
      }, { once: true })
    })
  }

  function hear() {
    const request = read()
    if (!request) return
    return run(begin(), async (signal) => {
      const parts = await render(request, signal, 0.99)
      const asked = JSON.parse(request)
      // The next card is ready; the one that plays goes on until its next bar.
      if (asked.atBar && loop) await wait(untilBar(), signal)
      signal.throwIfAborted()
      loop = { id: --lastId, channels: mix(parts, asked.gain), rate: parts[0].rate, loop: true }
      startedAt = now()
      playingBar = barOf(request)
      preview().select(loop.id)
      preview().play()
      progress(1)
    })
  }

  async function add(signal) {
    const ids = []
    try {
      for (;;) {
        const request = read()
        const parts = await render(request, signal, 0.8)
        for (const [i, part] of parts.entries()) {
          progress(0.8 + 0.2 * i / parts.length)
          ids.push(await importSample(part.name, part))
          signal.throwIfAborted()
        }
        // The tempo of the song may have changed meanwhile.
        if (read() !== request) {
          for (const id of ids.splice(0)) cancel(id)
          continue
        }
        const { exports: x, handle, wake } = ui()
        if (!lend(x, [Uint32Array.from(ids)], (ptr, n) => x.app_idea_place(handle, ptr, n))) {
          throw Error('there is no room for it in the project')
        }
        for (const [i, id] of ids.entries()) keep(id, { rate: parts[i].rate, channels: parts[i].channels })
        wake()
        return
      }
    } catch (error) {
      for (const id of ids) cancel(id)
      throw error
    }
  }

  return {
    /** The id of the loop for the preview player, or 0. */
    playing: () => loop?.id ?? 0,
    sample: (id) => (loop?.id === id ? loop : undefined),
    hear,
    stop() {
      work?.abort()
      silence()
    },
    /** `enqueue` runs it after other imports. */
    add(enqueue) {
      silence()
      const controller = begin()
      enqueue(() => controller.signal.aborted || run(controller, add))
    },
    /** The player stopped by itself, for example because the song started. */
    ended(id) {
      if (loop?.id !== id) return
      loop = null
      work?.abort()
      progress(-1)
    },
  }
}
