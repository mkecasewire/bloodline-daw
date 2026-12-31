// "Add backing voices…": `createHarmonies` on the page, and its worker, which finds the notes of a clip once and then sings
// each voice with tune.wasm. For "Follow the chords" it also renders the song around the clip and finds its chords.
import { Engine } from './engine.js'
import { alloc, breathe, chunks, instantiate, lend, planSamples, pull } from './wasm.js'
import { renderMix } from './wav.js'
import { fetchPart, workerFault } from './late.js'

const NONE = new Float32Array(0)

/** Listens to one voice. Returns the job, 0 if there is no single voice. */
export function hearVoice(x, rate, channels, progress = () => {}) {
  const job = x.tune_open(rate)
  if (!job) throw Error('The pitch of this recording cannot be read.')
  let found = 0
  try {
    for (const { at, parts: [left, right = NONE] } of chunks(channels)) {
      if (!lend(x, [left, right], (...args) => x.tune_feed(job, ...args))) {
        throw Error('This clip is too long for backing voices. Split it first.')
      }
      progress(at / channels[0].length)
    }
    found = x.tune_find(job, 0, 4095, 0, 0, 0, 0)
  } finally {
    if (!found) x.tune_close(job)
  }
  return found ? job : 0
}

/** Voice `index` of a request as mono audio. `chords` has rows of start, end, root and kind, in seconds of the clip. */
export function singVoice(x, job, channels, { root, scale, higher, steps }, chords, index) {
  const [left, right = NONE] = channels
  const out = alloc(x, left.byteLength)
  try {
    const done = lend(x, [Float64Array.from(chords.flat()), Float64Array.from(steps), left, right], (...args) =>
      x.tune_voice(job, index, root, scale, higher, ...args, out, left.length))
    if (!done) throw Error('A backing voice could not be made.')
    return new Float32Array(x.memory.buffer, out, left.length).slice()
  } finally {
    x.blood_free(out, left.byteLength)
  }
}

/** Seconds of the song as seconds of the clip. `times` holds pairs of both, in order. */
export function clipTime(times, second) {
  let i = 2
  while (i < times.length - 2 && times[i] < second) i += 2
  const [a, inA, b, inB] = times.slice(i - 2, i + 2)
  return inA + (second - a) * (inB - inA) / (b - a)
}

/** The chords of the song between two seconds, as `[start, end, root, kind]` in seconds of the song. */
export async function songChords(listen, wasm, { plan, rate, from, to }, sample, progress = () => {}) {
  const engine = new Engine(new WebAssembly.Module(wasm), rate)
  for (const id of planSamples(plan)) {
    const data = await sample(id)
    if (!data) continue
    if (!engine.begin(id, data.channels.length, data.channels[0].length)) throw Error('The song holds too much audio to find its chords.')
    for (const { at, parts } of chunks(data.channels)) engine.write(id, at, parts)
  }
  const mix = await renderMix(engine, plan, rate, { startSec: from, endSec: to, ringOut: false, onProgress: progress })
  const job = listen.listen_open(0, rate, 2, mix.frames)
  if (!job) throw Error('The chords of this part cannot be found.')
  try {
    for (const block of mix.blocks) {
      if (!lend(listen, block, (...args) => listen.listen_feed(job, ...args))) throw Error('The chords of this part cannot be found.')
    }
    const words = pull(listen, Float64Array, (ptr, n) => listen.listen_finish(job, ptr, n))
    const rows = []
    // The key comes first.
    for (let i = 7; i < words.length; i += 4) {
      if (words[i + 2] >= 0) rows.push([from + words[i], from + words[i + 1], words[i + 2], words[i + 3]])
    }
    return rows
  } finally {
    listen.listen_close(job)
  }
}

/** Makes the voices that the panel asks for. A new request or `stop` drops the one before. */
export function createHarmonies({ ui, store, importSample, engine, readPlan, load, rate, report }) {
  let current
  // The worker with the clip it has heard, kept while the panel is open.
  let open

  function stop() {
    current = undefined
    open?.worker.terminate()
    open = undefined
  }

  function tell(clip, progress, ids = []) {
    const { exports: x, handle, wake } = ui()
    const taken = lend(x, [Uint32Array.from(ids)], (ptr, n) => x.app_harmony(handle, clip, progress, ptr, n))
    wake()
    return !!taken
  }

  function fail(job, error) {
    if (job !== current) return
    stop()
    tell(job.clip, error.none ? -2 : -1)
    if (!error.none) report(error.message)
  }

  async function openClip(job) {
    const { exports: x, handle } = ui()
    const [sample, offset, dur] = pull(x, Float64Array, (ptr, n) => x.app_clip_source(handle, job.clip, ptr, n))
    const key = [job.clip, sample, offset, dur].join()
    if (open?.key === key) return
    open?.worker.terminate()
    open = undefined
    const audio = sample && await store.sample(sample)
    if (job !== current) return
    if (!audio) throw Error('The recording of this clip is missing.')
    const from = Math.round(offset * audio.rate)
    // A frame more rather than less, without one for a rounding error.
    const channels = audio.channels.map((data) => data.slice(from, from + Math.ceil(dur * audio.rate - 1e-6)))
    const worker = new Worker(new URL(import.meta.url), { type: 'module' })
    open = { key, worker, rate: audio.rate }
    worker.onerror = (event) => current && fail(current, Error(workerFault(event)))
    worker.onmessage = async ({ data }) => {
      if (data.need) {
        const found = await load(data.need).catch(() => undefined)
        return worker.postMessage({ sample: found })
      }
      const now = current
      if (now?.id !== data.id) return
      if (data.error) fail(now, Object.assign(Error(data.error), { none: data.none }))
      else if (data.voices) place(now, data.voices).catch((error) => fail(now, error))
      else tell(now.clip, 0.95 * data.progress)
    }
    worker.postMessage({ rate: audio.rate, channels }, channels.map((data) => data.buffer))
  }

  async function place(job, voices) {
    const { exports: x, handle } = ui()
    const ids = []
    let taken = false
    try {
      for (const [i, data] of voices.entries()) {
        ids.push(await importSample(job.request.names[i], { rate: open.rate, channels: [data] }))
        if (job !== current) return
      }
      taken = tell(job.clip, 1, ids)
      if (taken) ids.forEach((id, i) => store.putSample(id, { rate: open.rate, channels: [voices[i]] }))
    } finally {
      if (!taken) for (const id of ids) x.app_import_cancel(handle, id)
    }
  }

  async function start() {
    const { exports: x, handle } = ui()
    const bytes = pull(x, Uint8Array, (ptr, n) => x.app_harmony_request(handle, ptr, n))
    if (!bytes.length) return stop()
    const request = JSON.parse(new TextDecoder().decode(bytes))
    const job = current = { id: (current?.id ?? 0) + 1, clip: request.clip, request }
    try {
      await openClip(job)
      if (job !== current) return
      const { times } = request
      let mix
      // The song does not change while the panel is open, so its chords are found once.
      if (request.chords && !open.chords) {
        const [plan, wasm] = await Promise.all([readPlan(), engine()])
        if (job !== current) return
        mix = { plan, wasm, rate: rate(), from: times[0], to: times.at(-2) }
      }
      if (mix) open.chords = true
      open.worker.postMessage({ id: job.id, request, mix })
    } catch (error) {
      fail(job, error)
    }
  }

  return { start, stop }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  const module = async (name) => {
    const response = await fetchPart(new URL(`./${name}.wasm`, import.meta.url))
    if (!response.ok) throw Error(`${name}.wasm could not be loaded (${response.status}).`)
    return instantiate(new WebAssembly.Module(await response.arrayBuffer()))
  }
  let clip
  let chords
  let heard
  let latest
  let deliver
  let before

  async function make({ id, request, mix }) {
    const say = (progress) => postMessage({ id, progress })
    heard ??= module('tune').then((x) => ({ x, job: hearVoice(x, clip.rate, clip.channels, (p) => say(0.3 * p)) }))
    const { x, job } = await heard
    if (!job) return postMessage({ id, error: 'No clear single voice was found.', none: true })
    if (mix) {
      chords = await songChords(await module('listen'), mix.wasm, mix, (need) => new Promise((resolve) => {
        deliver = resolve
        postMessage({ need })
      }), (p) => say(0.3 + 0.3 * p))
    }
    const under = request.chords
      ? chords.map(([from, to, ...kind]) => [clipTime(request.times, from), clipTime(request.times, to), ...kind]) : []
    const voices = []
    for (const i of request.steps.keys()) {
      // Lets a newer request in.
      await breathe()
      if (id !== latest) return
      voices.push(singVoice(x, job, clip.channels, request, under, i))
      say(0.6 + 0.4 * (i + 1) / request.steps.length)
    }
    postMessage({ id, voices }, voices.map((data) => data.buffer))
  }

  onmessage = ({ data }) => {
    if ('sample' in data) return deliver(data.sample)
    if (data.channels) {
      clip = data
      return
    }
    latest = data.id
    // One after another, because a later one uses what an earlier one has heard.
    before = Promise.resolve(before).then(() => make(data)).catch((error) => postMessage({ id: data.id, error: error.message }))
  }
}
