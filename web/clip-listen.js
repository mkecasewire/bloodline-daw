import { partsPreview } from './parts-preview.js'
import { harmony, separate } from './listen.js'
import { breathe, chunks, lend, pull } from './wasm.js'

const methods = {
  64: ['four', ['Drums', 'Bass', 'Voice', 'Rest']],
  61: ['hits', ['Hits', 'Tones', 'Remainder']],
  62: ['centre', ['Centre', 'Sides']],
  63: ['repeat', ['Repeating', 'Changing']],
}

function analysisWords({ key, runnerUp, chords }) {
  const none = [-1, 0, 0]
  return [...(key ?? none), ...(runnerUp ?? none), ...chords.flat()]
}

// Incomplete imports are invisible to autosave. Hold back each final chunk until
// every part can be completed and placed together, without yielding to the page.
async function place(x, handle, parts, names, reply, store, signal) {
  const ids = []
  const last = []
  function feed(id, [left, right = left]) {
    if (!lend(x, [left, right], (...args) => x.app_import_feed(handle, id, ...args))) {
      throw Error('Could not import the separated audio.')
    }
  }
  let placed = false
  try {
    for (const [i, { channels, rate }] of parts.entries()) {
      const length = channels[0].length
      const id = lend(x, [new TextEncoder().encode(names[i])], (ptr, n) =>
        x.app_import_begin(handle, ptr, n, rate, channels.length, length))
      if (!id) throw Error('There is no room for the separated recordings.')
      ids.push(id)
      for (const { at, parts: block } of chunks(channels)) {
        if (at + block[0].length === length) {
          last.push(block)
          break
        }
        feed(id, block)
        await breathe()
        signal.throwIfAborted()
        reply(0.9 + 0.09 * (i + at / length) / parts.length)
      }
    }
    last.forEach((block, i) => feed(ids[i], block))
    reply(1, ids)
    placed = true
    parts.forEach((part, i) => store.putSample(ids[i], part))
  } finally {
    if (!placed) for (const id of ids) x.app_import_cancel(handle, id)
  }
}

/** Dispatch clip requests 60–64 and desktop splits 471–472. A stopped or superseded job cannot deliver a result. */
export function connectListening({ ui, store, enqueue, report, preview, unmix }) {
  let current
  const audition = partsPreview(preview)
  function dispatch(effect, clip) {
    // Effect 64 with a clip starts Four, zero cancels, negative values control the preview.
    if (effect === 64 && clip < 0) return audition.control(-clip)
    audition.clear()
    current?.abort()
    if (effect === 64 && !clip) return
    const job = current = new AbortController()
    const { signal } = job
    // The installed program may need minutes. Only the final import belongs on the song queue.
    const ai = effect === 471 || effect === 472
    const schedule = ai ? (task) => task() : enqueue
    return schedule(async () => {
      if (signal.aborted) return
      const { exports: x, handle, wake } = ui()
      let staged = false
      function reply(progress, words = []) {
        signal.throwIfAborted()
        const accepted = lend(x, [Float64Array.from(words)], (ptr, n) => x.app_listen(handle, clip, progress, ptr, n))
        if (!accepted) throw Error(ai ? 'Cannot apply the split. Check for a changed or deleted clip, a recording in progress or a full project.' : 'Cannot apply the result. Check the clip and project limits.')
        wake()
      }
      try {
        const [id, offset, duration] = pull(x, Float64Array, (ptr, n) => x.app_clip_source(handle, clip, ptr, n))
        const source = id && await store.sample(id)
        signal.throwIfAborted()
        if (!source) throw Error('The recording for this clip is missing.')
        if (effect === 60) {
          const { channels, rate } = source
          const start = Math.round(offset * rate)
          const end = start + Math.round(duration * rate)
          const audio = { rate, channels: channels.map((c) => c.subarray(start, end)) }
          const result = await harmony(audio, (p) => reply(p * 0.99), signal)
          reply(1, analysisWords(result))
        } else {
          // Separate the whole recording so the clip can keep its original offset and trim handles.
          const [method, names] = methods[ai ? 64 : effect]
          // Only 472 carries consent to fetch the model. Later clips use 471.
          if (effect === 472) {
            signal.addEventListener('abort', unmix.stop, { once: true })
            try { await unmix.fetch() } finally { signal.removeEventListener('abort', unmix.stop) }
            signal.throwIfAborted()
          }
          const started = performance.now()
          function progress(p) {
            const elapsed = (performance.now() - started) / 1000
            const left = p > 0 && p < 1 ? elapsed * (1 - p) / p : 0
            reply(p * 0.9, ai && left > 0 ? [Math.ceil(left), 0] : [])
          }
          const parts = ai ? await unmix.run(source, { progress, signal }) : await separate(source, method, progress, signal)
          signal.throwIfAborted()
          if (method === 'four') {
            reply(0.9, [4])
            staged = true
            audition.stage(parts, offset, duration, () => enqueue(async () => {
              if (signal.aborted) return
              try {
                await place(x, handle, parts, names, reply, store, signal)
              } catch (error) {
                if (!signal.aborted && x.app_listen(handle, clip, -1, 0, 0)) report(error.message)
              } finally {
                if (job === current) current = null
                wake()
              }
            }))
          } else await place(x, handle, parts, names, reply, store, signal)
        }
      } catch (error) {
        if (!signal.aborted && x.app_listen(handle, clip, -1, 0, 0)) report(error.message)
      } finally {
        if (!staged && job === current) current = null
        wake()
      }
    })
  }
  return Object.assign(dispatch, { sample: audition.sample, playing: audition.playing })
}
