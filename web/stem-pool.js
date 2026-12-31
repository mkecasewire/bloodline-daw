// Does the stems of an export side by side, each worker with one stem at a time.
import { workerFault } from './late.js'

/** A worker with the `scan`, `write` and `encode` of `createRenderer`. Both fail if it dies or stops answering. `sample` as in `exportStems`. */
function openHand(song, sample, start, timeoutMs = 60_000) {
  const worker = start()
  let job = null
  let timer = null
  let waiting = 0
  const clear = () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }
  const arm = () => {
    clear()
    if (!job || waiting > 0 || !(timeoutMs > 0)) return
    const name = job.name
    timer = setTimeout(() => {
      fail(Error(`The stem worker for "${name}" stopped responding`))
    }, timeoutMs)
  }
  const settle = (how, value) => {
    clear()
    const { [how]: settled } = job ?? {}
    job = null
    settled?.(value)
  }
  const fail = (error) => settle('reject', error)

  worker.onmessage = ({ data }) => {
    if (!job) return
    if (data.type === 'part') {
      arm()
      job.report(data.part)
    } else if (data.type === 'done') settle('resolve', data.value)
    else if (data.type === 'failed') fail(Error(data.message))
    else if (data.type === 'piece') {
      waiting++
      clear()
      job.put(data.data, data.at).then(() => {
        waiting--
        worker.postMessage({ type: 'written' })
        arm()
      }, fail)
    } else if (data.type === 'need') {
      waiting++
      clear()
      sample(data.id).then((found) => {
        waiting--
        const channels = found?.channels.slice(0, 2)
        // The page made these copies for this export, so they can move on.
        worker.postMessage({ type: 'sample', id: data.id, sample: found && { rate: found.rate, channels } }, channels?.map(({ buffer }) => buffer) ?? [])
        arm()
      }).catch(fail)
    }
  }
  worker.onerror = (event) => {
    event.preventDefault?.()
    fail(Error(workerFault(event)))
  }
  worker.onmessageerror = () => fail(Error('A background task could not be read'))

  const ask = (message, report, put) => new Promise((resolve, reject) => {
    waiting = 0
    job = { resolve, reject, report, put, name: message.stem?.track || 'a track' }
    arm()
    worker.postMessage({ ...message, song }, [message.stem.words.buffer])
  })
  return {
    scan: (stem, report) => ask({ type: 'scan', stem }, report),
    encode: (stem, as, report) => ask({ type: 'encode', stem, as }, report),
    write: (stem, as, report, put) => ask({ type: 'write', stem, as }, report, put),
    stop() {
      clear()
      worker.terminate()
    },
  }
}

/**
 * Does jobs side by side, in the order in which they are asked for.
 *
 * - `song` is what a worker needs to know about all stems and `here` a renderer on this thread. With one job at a time
 *   it does all of them. It also does again what a worker could not.
 * - `room()` is how many jobs to do at once and may change on the way. `budget` is how many bytes of audio all of them may
 *   hold together. A job that is larger is done when no other runs.
 */
export function createPool({ song, here, sample, room, budget, timeoutMs = 60_000, start = () => new Worker(new URL('./stem-worker.js', import.meta.url), { type: 'module' }) }) {
  const waiting = []
  const idle = []
  const hands = new Set()
  let busy = 0
  let held = 0
  let stopped = false
  let mine = Promise.resolve()

  function open() {
    try {
      const hand = openHand(song, sample, start, timeoutMs)
      hands.add(hand)
      return hand
    } catch (error) {
      console.warn('The stems are made one after another.', error)
      return null
    }
  }

  function doHere(work) {
    const result = mine.then(() => work(here))
    mine = result.catch(() => {})
    return result
  }

  async function run({ work, weight, resolve, reject }) {
    const hand = idle.pop() ?? (room() > 1 ? open() : null)
    try {
      if (!hand) return resolve(await doHere(work))
      let value
      try {
        value = await work(hand)
      } catch (error) {
        hand.stop()
        hands.delete(hand)
        if (stopped) throw error
        // Whatever it was, memory perhaps, it may go well alone. If not, this gives the reason.
        console.warn('A stem is made again.', error)
        return resolve(await doHere(work))
      }
      idle.push(hand)
      resolve(value)
    } catch (error) {
      reject(error)
    } finally {
      busy--
      held -= weight
      next()
    }
  }

  function next() {
    while (!stopped && waiting.length && busy < Math.max(1, room()) && (!busy || held + waiting[0].weight <= budget)) {
      const job = waiting.shift()
      busy++
      held += job.weight
      run(job)
    }
  }

  return {
    /** Resolves to what `work(renderer)` gives. It may be called twice. `weight` is how many bytes of audio it needs. */
    run: (weight, work) => new Promise((resolve, reject) => {
      waiting.push({ work, weight, resolve, reject })
      next()
    }),
    stop() {
      stopped = true
      for (const hand of hands) hand.stop()
    },
  }
}
