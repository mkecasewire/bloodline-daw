// "Swell before…": `createSwells` on the page, and its worker, which sends the beginning of a clip backwards through a room and
// turns what rings on around, so that it grows into the clip.
import { processClip } from './process-worker.js'
import { instantiate, lend, pull } from './wasm.js'
import { fetchPart, workerFault } from './late.js'

const ROOM = 19
// No room rings longer, so what lies further into the clip cannot be heard in the swell.
const LONGEST = 5
const SILENT = 1e-5

const peak = (channels) => channels.reduce((high, data) => data.reduce((most, v) => Math.max(most, Math.abs(v)), high), 0)

/**
 * The swell of up to `seconds` before audio that begins with `channels`, as loud as its loudest place. It is shorter if the room
 * is silent before. `room` is a place in `catalog.ROOM_NAMES`, `high` its high cut in Hz or 0.
 */
export function makeSwell(x, { rate, channels, seconds, room, high }, progress) {
  const loudest = peak(channels)
  if (loudest < SILENT) throw Error('The beginning of this clip is silent. Choose a longer part of it.')
  const frames = channels[0].length
  const { channels: rung } = processClip(x, {
    // Without pre-delay, whole, without fade-out, from 120 Hz, matched and wet only.
    settings: { kind: ROOM, values: [0, 100, 0, 120, high, 1, 0, 100, room], bpm: 120, beat: 0, room: seconds, fade: 0 },
    rate, channels: channels.map((data) => data.slice().reverse()), offset: 0, dur: frames / rate,
  }, progress)
  const swell = rung.map((data) => data.slice(frames).reverse())
  const most = swell[0].length ? peak(swell) : 0
  if (most < SILENT) throw Error('This part of the clip is too quiet for a swell. Choose a longer part or a larger room.')
  for (const data of swell) for (let i = 0; i < data.length; i++) data[i] *= loudest / most
  return swell
}

/**
 * Makes the swells that the panel asks for. A new request or `stop` drops the one before. Until then its recordings are `strays`,
 * so that no saved song has them unless it uses them.
 */
export function createSwells({ ui, store, strays, report }) {
  let current

  function end() {
    const job = current
    current = undefined
    job?.worker?.terminate()
    if (job) strays.drop(job.samples)
  }

  function stop() {
    end()
    // Not taken if the panel is closed or has its swells.
    tell(-1)
  }

  function tell(progress, ids = []) {
    const { exports: x, handle, wake } = ui()
    const taken = lend(x, [Uint32Array.from(ids)], (ptr, n) => x.app_swell(handle, progress, ptr, n))
    wake()
    return !!taken
  }

  function fail(job, error) {
    if (job !== current) return
    stop()
    report(error.message)
  }

  async function place(job, made) {
    const ids = []
    for (const [i, sample] of made.entries()) {
      ids.push(await strays.add(job.samples, job.names[i], sample))
      // What came in after the end was not there to be dropped.
      if (job !== current) return strays.drop(job.samples)
    }
    if (!tell(1, ids)) end()
  }

  async function start() {
    end()
    const { exports: x, handle } = ui()
    const bytes = pull(x, Uint8Array, (ptr, n) => x.app_swell_request(handle, ptr, n))
    if (!bytes.length) return
    const { room, high, clips } = JSON.parse(new TextDecoder().decode(bytes))
    const job = current = { names: clips.map((c) => c.name), samples: new Map() }
    try {
      const parts = []
      for (const { id, take, seconds } of clips) {
        const [sample, offset] = pull(x, Float64Array, (ptr, n) => x.app_clip_source(handle, id, ptr, n))
        const audio = sample && await store.sample(sample)
        if (job !== current) return
        if (!audio) throw Error('The recording of this clip is missing.')
        const from = Math.round(offset * audio.rate)
        const long = Math.max(1, Math.round(Math.min(take, LONGEST) * audio.rate))
        parts.push({ rate: audio.rate, channels: audio.channels.map((data) => data.slice(from, from + long)), seconds, room, high })
      }
      const worker = job.worker = new Worker(new URL(import.meta.url), { type: 'module' })
      worker.onerror = (event) => fail(job, Error(workerFault(event)))
      worker.onmessage = ({ data }) => {
        if (job !== current) return
        if (data.error) fail(job, Error(data.error))
        else if (data.made) place(job, data.made).catch((error) => fail(job, error))
        else tell(0.95 * data.progress)
      }
      worker.postMessage(parts, parts.flatMap((part) => part.channels.map((data) => data.buffer)))
    } catch (error) {
      fail(job, error)
    }
  }

  return { start, stop }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  onmessage = async ({ data: parts }) => {
    try {
      const response = await fetchPart(new URL('./process.wasm', import.meta.url))
      if (!response.ok) throw Error(`process.wasm could not be loaded (${response.status}).`)
      const x = instantiate(new WebAssembly.Module(await response.arrayBuffer()))
      const made = parts.map((part, i) => ({
        rate: part.rate, channels: makeSwell(x, part, (p) => postMessage({ progress: (i + p) / parts.length })),
      }))
      postMessage({ made }, made.flatMap((sample) => sample.channels.map((data) => data.buffer)))
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
}
