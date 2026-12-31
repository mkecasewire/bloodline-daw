// Instruments from loose recordings: listens to those whose names have no key, does the work on recordings that the zone
// panel asks for, and saves an instrument as SFZ.
import { AUDIO_NAME } from './gather.js'
import { lend, pull } from './wasm.js'
import { encodeFlac } from './wav.js'

// How much of a recording to listen to for its pitch.
const PITCH_SECONDS = 6
const FLAC_FRAMES = 1 << 16

const path = (file) => (file.webkitRelativePath || file.name).replaceAll('\\', '/').normalize('NFC')

/** A WAV file of one or two channels: 24 bits, or floating point if the sound is louder than that can hold. */
export function wavFile({ rate, channels }) {
  const frames = channels[0].length
  const float = channels.some((data) => data.some((v) => v > 1 || v < -1))
  const width = float ? 4 : 3
  const size = frames * channels.length * width
  const view = new DataView(new ArrayBuffer(44 + size + (size % 2)))
  const text = (at, name) => [...name].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, view.byteLength - 8, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, float ? 3 : 1, true)
  view.setUint16(22, channels.length, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * channels.length * width, true)
  view.setUint16(32, channels.length * width, true)
  view.setUint16(34, 8 * width, true)
  text(36, 'data')
  view.setUint32(40, size, true)
  let at = 44
  for (let i = 0; i < frames; i++) {
    for (const data of channels) {
      if (float) view.setFloat32(at, data[i], true)
      else {
        const v = Math.min(8388607, Math.round(data[i] * 8388608))
        view.setUint16(at, v & 0xffff, true)
        view.setInt8(at + 2, v >> 16)
      }
      at += width
    }
  }
  return new Blob([view], { type: 'audio/wav' })
}

function startWorker() {
  const worker = new Worker(new URL('./zones-worker.js', import.meta.url), { type: 'module' })
  return {
    run: (job, transfers) => new Promise((resolve, reject) => {
      worker.onerror = (event) => reject(Error(event.message || 'Could not start the work on the recordings'))
      worker.onmessage = ({ data }) => (data.error ? reject(Error(data.error)) : resolve(data))
      worker.postMessage(job, transfers)
    }),
    stop: () => worker.terminate(),
  }
}

/**
 * Connects the zone panel to the page. `ui()` is the app, `read(id)` resolves to the audio of a sample, `add`, `cancel`
 * and `keep` handle new ones as in `loadSampled`, `decode(file)` and `melody(audio)` read a file and its notes, `zip` and
 * `download` save files, `engine()` resolves to the exports of engine.wasm, and `status` shows how far the work is.
 */
export function createZones({ ui, read, add, cancel, keep, decode, melody, zip, engine, download, status, worker = startWorker }) {
  const json = (x, name, handle, ...more) => {
    const bytes = pull(x, Uint8Array, (ptr, length) => x[name](handle, ...more, ptr, length))
    return bytes.length ? JSON.parse(new TextDecoder().decode(bytes)) : null
  }

  /** The audio files among these if the app waits for recordings now, else none. */
  function wanted(files) {
    const { exports: x, handle } = ui()
    return x.app_recordings_wanted(handle) ? files.filter((file) => AUDIO_NAME.test(file.name)) : []
  }

  /** Starts an instrument of these files. Resolves to the source for `loadSampled`, or null if the user cancelled. */
  async function open(files) {
    const { exports: x, handle, wake } = ui()
    const names = files.map(path)
    const source = { files: new Map(files.map((file, i) => [`${i}/${names[i]}`.toLowerCase(), file])) }
    // The same name can come from two folders.
    const list = new TextEncoder().encode(JSON.stringify(names.map((name, i) => `${i}/${name}`)))
    if (!lend(x, [list], (ptr, n) => x.app_recordings_open(handle, ptr, n))) {
      wake()
      return null
    }
    wake()
    const unsure = [...pull(x, Uint32Array, (ptr, n) => x.app_recordings_unsure(handle, ptr, n))]
    try {
      for (const [k, i] of unsure.entries()) {
        status(`Listening to recording ${k + 1} of ${unsure.length}…`)
        const { rows, dur } = await listen(files[i])
        if (!lend(x, [Float64Array.from(rows.flat())], (ptr, n) => x.app_recordings_heard(handle, i, dur, ptr, n))) return null
      }
    } finally {
      status('')
    }
    const placed = x.app_recordings_place(handle)
    wake()
    return placed ? source : null
  }

  // One that cannot be read or heard has no pitch. Loading it then says what is wrong.
  async function listen(file) {
    try {
      const { rate, channels } = await decode(file)
      const dur = channels[0].length / rate
      const notes = await melody({ rate, channels: channels.map((c) => c.subarray(0, Math.round(PITCH_SECONDS * rate))) })
      return { dur, rows: notes.map(([, length, pitch, , cents]) => [length, pitch, cents]) }
    } catch {
      return { dur: 1, rows: [] }
    }
  }

  /** Does the work with this number, unless the app no longer waits for it. */
  async function work(id) {
    const { exports: x, handle, wake } = ui()
    const waits = () => json(x, 'app_zones_job', handle)?.id === id
    const job = json(x, 'app_zones_job', handle)
    if (job?.id !== id) return
    const made = []
    const rows = []
    let taken = false
    const helper = worker()
    const done = (values) => lend(x, [Float64Array.from(values)], (ptr, n) => x.app_zones_done(handle, id, ptr, n))
    try {
      for (const { sample, name, from, to } of job.parts) {
        if (!waits()) return
        const audio = await read(sample)
        if (!audio) throw Error('A recording of this instrument is missing')
        const channels = audio.channels.map((c) => c.slice())
        const result = await helper.run({ kind: job.kind, rate: audio.rate, channels, from, to }, channels.map((c) => c.buffer))
        if (result.row) rows.push(...result.row)
        else {
          if (!waits()) return
          const copy = { rate: audio.rate, channels: result.channels }
          const copied = await add(name, copy)
          made.push([copied, copy])
          rows.push(copied)
        }
      }
      taken = !!done(rows)
      if (taken) for (const [sample, copy] of made) keep(sample, copy)
    } catch (error) {
      if (error instanceof WebAssembly.RuntimeError) throw error
      // Ends the waiting in the app, which says that it failed.
      done([])
      throw Error(`The recordings could not be changed: ${error.message}`)
    } finally {
      helper.stop()
      if (!taken) for (const [sample] of made) cancel(sample)
      wake()
    }
  }

  // One that is louder than FLAC can hold, or has a rate that it does not know, stays a WAV file.
  async function flacFile(x, { rate, channels }) {
    if (channels.some((data) => data.some((v) => v > 1 || v < -1)) || !Number.isInteger(rate) || rate < 8000 || rate > 192000) return null
    const [left, right = left] = channels
    const blocks = []
    for (let at = 0; at < left.length; at += FLAC_FRAMES) blocks.push([left.subarray(at, at + FLAC_FRAMES), right.subarray(at, at + FLAC_FRAMES)])
    return new Blob(await encodeFlac(x, { blocks, peak: 1, mono: channels.length === 1 }, rate), { type: 'audio/flac' })
  }

  /** Saves an instrument as a ZIP with an SFZ file and its recordings. `asked` is twice its number, and one more for FLAC. */
  async function save(asked) {
    const { exports: x, handle } = ui()
    const pack = json(x, 'app_zones_sfz', handle, Math.floor(asked / 2), asked % 2)
    if (!pack) return
    try {
      const flac = asked % 2 ? await engine() : null
      let { text } = pack
      const files = []
      for (const [i, { sample, path: name }] of pack.recordings.entries()) {
        status(`Writing recording ${i + 1} of ${pack.recordings.length}…`)
        const audio = await read(sample)
        if (!audio) throw Error('A recording of this instrument is missing')
        const small = flac && await flacFile(flac, audio)
        const own = flac && !small ? `${name}.wav` : name
        text = text.replaceAll(`sample=${name}\n`, () => `sample=${own}\n`)
        files.push({ name: own, blob: small || wavFile(audio) })
      }
      files.unshift({ name: `${pack.name}.sfz`, blob: new Blob([text]) })
      download(await zip(files), `${pack.name}.zip`)
    } finally {
      status('')
    }
  }

  return { wanted, open, work, save }
}
