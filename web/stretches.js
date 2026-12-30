// Makes the audio of clips that follow the song's tempo or have another pitch, one recording at a time. The app says what
// to make and plays the clips at another speed until it is ready.

function startWorker(question) {
  const worker = new Worker(new URL('./stretch-worker.js', import.meta.url), { type: 'module' })
  const answer = new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => resolve(data)
    worker.onerror = (event) => reject(Error(event.message?.replace(/^Uncaught Error: /, '') || 'a background task failed'))
    worker.postMessage(question)
  })
  return { answer, stop: () => worker.terminate() }
}

// How long the engine keeps audio that the project no longer uses: a cell of the launcher plays its old window to the end.
const KEEP_MS = 30000

/**
 * `app` has `ready()`, the ids of the stretched audio in the project, `next()`, what to make now as
 * `{ id, sample, speed, semitones, from, dur }` or a false value, where `dur` seconds from `from` are to repeat without
 * a seam, or the whole recording is meant if `dur` is 0, `done(id, frames)` and `drop(id)`. `wasm()` resolves to the bytes of the
 * engine. `work(question)` returns `{ answer, stop }`.
 */
export function createStretches({ app, store, audio, wasm, report, work = startWorker, later = setTimeout }) {
  // Finished audio until the store has it.
  const fresh = new Map()
  // The stretched audio that was in the project last time and is in storage.
  let known = new Set()
  let job = null

  async function make({ id, sample: source, ...change }, mine) {
    let kept = false
    try {
      const sample = await store.sample(source)
      if (mine.stopped) return
      if (!sample) throw Error('its recording is missing from storage')
      const question = { wasm: await wasm(), change, sample }
      if (mine.stopped) return
      mine.worker = work(question)
      const channels = await Promise.race([mine.worker.answer, mine.stop])
      if (mine.stopped) return
      fresh.set(id, { rate: sample.rate, channels })
      // The engine has it before a plan names it, so that the clip never falls silent.
      await audio.provide(id)
      kept = !mine.stopped && app.done(id, channels[0].length)
    } catch (error) {
      if (mine.stopped) return
      report(`A clip could not be stretched, so it plays at another pitch: ${error.message}.`)
      app.done(id, 0)
    } finally {
      mine.worker?.stop()
      if (kept) {
        known.add(id)
        // Now that the project names it: a save forgets audio that it does not.
        store.putSample(id, fresh.get(id)).finally(() => fresh.delete(id))
      } else if (fresh.delete(id)) audio.dropSample(id)
      if (job === mine) job = null
    }
  }

  function start(next) {
    const mine = { id: next.id, stopped: false }
    mine.stop = new Promise((resolve) => {
      mine.end = () => {
        mine.stopped = true
        mine.worker?.stop()
        resolve()
      }
    })
    mine.done = make(next, mine)
    return mine
  }

  function halt() {
    job?.end()
    job = null
  }

  /** Call after every change of the project, before its plan is read. */
  function sync() {
    const ready = new Set()
    for (const id of app.ready()) {
      if (known.has(id) || store.has(id)) ready.add(id)
      else app.drop(id)
    }
    // The engine may still be fading out what used them.
    for (const id of known) if (!ready.has(id)) later(() => audio.dropSample(id), KEEP_MS)
    known = ready
    const next = app.next()
    if (job && job.id === next?.id) return
    halt()
    if (next) job = start(next)
  }

  return {
    sync,
    /** Finished audio that is not in the store yet. */
    sample: (id) => fresh.get(id),
    /** Whether audio is still missing, also between one job and the next. */
    busy() {
      sync()
      return !!job
    },
    /** Resolves once nothing is missing any more. */
    async settled() {
      for (sync(); job; sync()) await job.done
    },
    /** Forgets everything, before another project takes over the ids. */
    forget() {
      halt()
      known = new Set()
    },
  }
}
