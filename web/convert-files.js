// "Convert files…": sound files of the computer, each written again in another form, one after the other. app/convert_files.blood has
// the list and the choices. The song is not touched, and the files are only read. As a worker, this file reads and writes one of them.
import { blocksOf, measure } from './album.js'
import { decodeWaveBlob, sniffFormat } from './decode.js'
import { encode } from './encode.js'
import { Engine } from './engine.js'
import { zipFiles } from './export-zip.js'
import { aiffTags, flacTags, join, wavTags } from './file-tags.js'
import { gather } from './gather.js'
import { readTags } from './tags.js'
import { alloc, instantiate, lend, pull } from './wasm.js'
import { aiffPlace, broadcast, toAiff, wavPlace } from './wav-place.js'
import { bringDown, encodeFlac, encodeWav, exportFilename, measureAudio, rateOf, resampleMix, scaleMix } from './wav.js'
import { fetchPart, workerFault } from './late.js'

// Below this the meter has heard nothing: silence, or less than the 400 ms that it needs.
const UNHEARD = -70
// What stays before the first sound and after the last one, so that no beginning is cut off.
const MARGIN_S = 0.005
const SLOWEST = 8000
const FASTEST = 192000
// For a file that does not say its rate.
const USUAL_RATE = 48000
const MOST_FILES = 2000
// An AIFF file counts its markers in 16 bits.
const MOST_MARKERS = 60000
// A file that misses its goal by more than this is said to miss it, though its peaks were held.
const NEAR = 0.5
const ACID_HEAD = Uint8Array.of(0x61, 0x63, 0x69, 0x64, 24, 0, 0, 0)
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const ZIP_NAME = 'Converted files.zip'

/** How loud a mix is in LUFS, and its true peak in dB. One channel counts as heard from both speakers. */
async function levels(module, mix, rate) {
  const engine = new Engine(module, rate)
  try {
    const { loudness, peak } = await measure(engine, mix.blocks, new AbortController().signal)
    return { loudness: loudness > UNHEARD ? loudness : measureAudio(mix, rate).lufs, peak }
  } finally {
    engine.x.bl_close(engine.handle)
  }
}

/**
 * Brings a mix to its goal with the limiter of "Finish for release" (`master.wasm`) and writes over its blocks. Returns by how many dB
 * the highest peak was held.
 */
async function holdPeaks(master, { blocks, frames }, rate, goal, ceiling) {
  const x = instantiate(await WebAssembly.compile(master))
  const handle = x.master_open(rate, frames)
  if (!handle) throw Error('it is too long to hold its peaks')
  for (const block of blocks) {
    if (!lend(x, block, (...slices) => x.master_feed(handle, ...slices))) throw Error('it has numbers in it that are not sound')
  }
  const held = x.master_hold(handle, goal, ceiling)
  if (held < 0) throw Error('its peaks could not be held')
  // No block is longer than the first.
  const most = blocks[0][0].length
  const ptrs = [alloc(x, most * 4), alloc(x, most * 4)]
  let at = 0
  for (const block of blocks) {
    const { length } = block[0]
    if (x.master_read(handle, at, ptrs[0], length, ptrs[1], length) !== length) throw Error('its peaks could not be held')
    block.forEach((side, i) => side.set(new Float32Array(x.memory.buffer, ptrs[i], length)))
    at += length
  }
  return held
}

/** The part without the silence at both ends, as [from, to]. A loop stays whole, and so does a file of nothing but silence. */
function soundingPart(channels, rate, cut, loop) {
  const length = channels[0].length
  const least = 10 ** (cut / 20)
  const loud = (i) => channels.some((side) => Math.abs(side[i]) > least)
  let from = 0
  while (from < length && !loud(from)) from++
  if (from === length) return [0, length]
  let to = length
  while (!loud(to - 1)) to--
  const margin = Math.round(MARGIN_S * rate)
  return [Math.min(Math.max(0, from - margin), loop?.start ?? length), Math.max(Math.min(length, to + margin), loop?.end ?? 0)]
}

/** A sound as the blocks of a mix. Both sides of a mono sound are the same array, so that `fade` sees that they are one. */
const twoSides = (channels) => blocksOf(channels).map(([left, right = left]) => [left, right])

/** Lets the first and the last frames of a mix come and go. */
function fade({ blocks, frames }, first, last) {
  let at = 0
  for (const block of blocks) {
    const length = block[0].length
    if (at < first || at + length > frames - last) {
      // The two sides of a mono sound are the same.
      for (const side of new Set(block)) {
        for (let i = 0; i < length; i++) side[i] *= Math.min(1, first ? (at + i) / first : 1, last ? (frames - 1 - at - i) / last : 1)
      }
    }
    at += length
  }
}

function toMono([left, right]) {
  if (right) for (let i = 0; i < left.length; i++) left[i] = (left[i] + right[i]) / 2
  return [left]
}

/** The details of a file as the writers take them. */
function detailsOf({ title, artist, album, year, track, tracks, bpm, key, picture }) {
  return {
    title, artist, album, year, bpm, picture, key: key && `${NAMES[key.tonic]}${key.minor ? 'm' : ''}`,
    ...(track && (tracks ? { track, tracks } : { episode: track })),
  }
}

/**
 * Reads a sound and, with `settings` from `app_convert_files_plan`, writes it again. `file` is a WAV or AIFF file; of any other the browser
 * has made the `sound` { rate, channels }. `tags` are those of `readTags` with `all`. Resolves to what the sound is like,
 * { seconds, rate, sides, bits, loudness }, with the new file as `blob`. `held` says that its peaks kept it from its goal. With
 * `settings.hold` a limiter in the bytes `master` holds them, by `peaks` dB. `lost` names what the new file has no place for. A file that
 * cannot be read here gives { unread }. If only the page can write the format, the `mix` and its `tags` come instead of the `blob`.
 */
export async function convertFile({ wasm, master, file, sound, tags = {}, settings }) {
  const module = await WebAssembly.compile(wasm)
  sound ??= await decodeWaveBlob(instantiate(module), file, 0)
  if (!sound?.channels[0]?.length) return { unread: true }
  const { rate } = sound
  let { channels } = sound
  const sides = sound.sides ?? tags.sides ?? channels.length
  if (!settings) {
    const [left] = channels
    const heard = rate >= SLOWEST && rate <= FASTEST ? await levels(module, { blocks: twoSides(channels), frames: left.length }, rate) : {}
    return { seconds: left.length / rate, rate, sides, bits: sound.bits ?? tags.bits, ...heard }
  }

  const { format, bits, bitrate, goal, ceiling, cut } = settings
  if (settings.sides === 'mono') channels = toMono(channels)
  const mono = settings.sides !== 'stereo' && channels.length === 1
  const whole = channels[0].length
  const known = tags.loop?.end <= whole ? tags.loop : undefined
  // Only a WAV file has a place for more than one, and for one that does not simply go round.
  const further = (format === 'wav' && tags.loops?.filter(({ end }) => end <= whole)) || []
  const looped = [...(known ? [known] : []), ...further]
  const span = looped.length ? { start: Math.min(...looped.map(({ start }) => start)), end: Math.max(...looped.map(({ end }) => end)) } : undefined
  const [from, to] = cut ? soundingPart(channels, rate, cut, span) : [0, whole]
  if (to - from < whole) channels = channels.map((side) => side.subarray(from, to))
  const newRate = rateOf(format, Math.min(FASTEST, Math.max(SLOWEST, settings.rate || rate)))
  const cutOut = { blocks: twoSides(channels), frames: to - from }
  const better = rate !== newRate && await bringDown(instantiate(module), cutOut, rate, newRate, Math.max(1, Math.round((cutOut.frames * newRate) / rate)))
  let mix = better || await resampleMix(cutOut, rate, newRate)
  sound.channels = channels = null
  const { frames } = mix
  const moved = (frame) => Math.min(frames, Math.round(((frame - from) * newRate) / rate))
  const movedLoop = (one) => (moved(one.start) < moved(one.end) ? [{ ...one, start: moved(one.start), end: moved(one.end) }] : [])
  const [loop] = known ? movedLoop(known) : []
  const loops = further.flatMap(movedLoop)
  const inLoops = span && { start: moved(span.start), end: moved(span.end) }
  const length = Math.min(Math.round((settings.fade / 1000) * newRate), frames >> 1)
  // Whoever repeats the loop must not hear the fades.
  if (length) fade(mix, Math.min(length, inLoops?.start ?? length), Math.min(length, inLoops ? frames - inLoops.end : length))

  let { loudness, peak } = await levels(module, mix, newRate)
  let held = false
  let peaks = 0
  if (goal && loudness > UNHEARD) {
    const wanted = goal - loudness
    const change = Math.min(wanted, ceiling - peak)
    held = wanted - change > 0.05
    if (held && settings.hold) {
      // A sound that is too short for the meter of `master.wasm` keeps the level that it gets here.
      mix = { ...scaleMix(mix, 10 ** (wanted / 20)), peak: 1 }
      peaks = await holdPeaks(master, mix, newRate, goal, ceiling)
      ;({ loudness } = await levels(module, mix, newRate))
      held = Math.abs(goal - loudness) > NEAR
    } else {
      mix = { ...scaleMix(mix, 10 ** (change / 20)), peak: 1 }
      loudness += change
    }
  } else {
    // The writers turn down what is over full scale, unless the file can hold it.
    mix.peak = measureAudio(mix, newRate).peak
    if (!((format === 'wav' || format === 'aiff') && bits === 32)) loudness -= 20 * Math.log10(Math.max(1, mix.peak))
  }
  mix.mono = mono
  const details = detailsOf(tags)
  const placed = format === 'wav' || format === 'aiff'
  const { markers = [] } = tags
  const kept = placed ? markers.filter(({ frame }) => frame >= from && frame <= to).slice(0, MOST_MARKERS) : []
  const made = { seconds: frames / newRate, rate: newRate, sides: mono ? 1 : 2, loudness, held, peaks }
  made.lost = [
    some(markers.length - kept.length, 'marker'), kept.length && tags.regions && `the ends of ${some(tags.regions, 'region')}`,
    some((tags.loop ? 1 : 0) + (tags.loops?.length ?? 0) - (placed && loop ? 1 : 0) - loops.length, 'loop'),
    tags.chapters && 'the chapters', tags.cueSheet && 'the cue sheet', some((tags.pictures ?? 0) - (details.picture ? 1 : 0), 'picture'),
    sides > 2 && `${sides - made.sides} of ${sides} channels`,
  ].filter(Boolean)

  const { x } = new Engine(module, newRate)
  let parts
  if (placed) {
    const place = {
      rate: newRate, start: 0, frames, loop, loops, note: tags.note,
      markers: kept.map(({ name, frame }) => ({ name, s: Math.min(frames - 1, moved(frame)) / newRate })),
    }
    if (format === 'aiff') {
      parts = toAiff(await encodeWav(mix, newRate, { bits, wasm: x }), { rate: newRate, bits, channels: made.sides, frames, extra: join(aiffPlace(place), aiffTags(details)) })
    } else {
      // The beats of a loop from a library still fit only if nothing was cut off.
      const { acid } = tags
      const beats = acid && to - from === whole
      if (acid && !beats) place.bpm = new DataView(acid.buffer, acid.byteOffset).getFloat32(20, true)
      const before = sound.recorded >= 0 ? broadcast(details.title ?? '', Math.round((sound.recorded + from / rate) * newRate)) : undefined
      const after = join(...(beats ? [ACID_HEAD, acid] : []), wavPlace(place), wavTags(details))
      parts = await encodeWav(mix, newRate, { bits, wasm: x, before, after })
    }
    return { ...made, bits, blob: new Blob(parts, { type: `audio/${format}` }) }
  }
  if (format === 'flac') {
    parts = await encodeFlac(x, mix, newRate, { bits })
    parts[0][4] &= 0x7f // no longer the last block of metadata
    parts.splice(1, 0, flacTags(details))
    return { ...made, bits, blob: new Blob(parts, { type: 'audio/flac' }) }
  }
  if ((format === 'opus' || format === 'aac') && typeof AudioEncoder === 'undefined') return { ...made, mix, tags: details }
  return { ...made, blob: await encode(mix, newRate, { format, bitrate, tags: details }) }
}

/** One file in a worker, which is ended at once when `signal` says so. */
function inWorker(job, transfer, signal) {
  signal.throwIfAborted()
  const worker = new Worker(new URL('./convert-files.js', import.meta.url), { type: 'module' })
  let stop
  return new Promise((resolve, reject) => {
    stop = () => reject(signal.reason)
    signal.addEventListener('abort', stop)
    worker.onmessage = ({ data }) => data.error ? reject(Error(data.error)) : resolve(data)
    worker.onerror = (event) => reject(Error(workerFault(event)))
    worker.onmessageerror = () => reject(Error('a background task failed'))
    worker.postMessage(job, transfer)
  }).finally(() => {
    signal.removeEventListener('abort', stop)
    worker.terminate()
  })
}

/** The sound of a file that only the browser can read, at the rate of the file and with at most two channels. */
async function browserSound(file, rate = USUAL_RATE) {
  let context
  try {
    context = new OfflineAudioContext(2, 1, rate)
  } catch {
    context = new OfflineAudioContext(2, 1, USUAL_RATE)
  }
  const bytes = await file.arrayBuffer()
  let buffer
  try {
    buffer = await context.decodeAudioData(bytes)
  } catch {
    throw Error('damaged, or of an unknown kind')
  }
  const sound = { rate: buffer.sampleRate, channels: Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i).slice()) }
  return sound.channels.length > 2 ? { ...(await (await import('./audio.js')).convert(sound, sound.rate)), sides: sound.channels.length } : sound
}

const notEnough = (error) => error instanceof RangeError || error instanceof WebAssembly.RuntimeError

function why(error) {
  if (notEnough(error)) return 'there is not enough memory for it'
  if (['NotReadableError', 'NotFoundError'].includes(error?.name)) return 'it can no longer be opened'
  if (error?.name === 'QuotaExceededError') return 'the disk is full'
  if (error?.name === 'NotAllowedError') return 'Bloodline may not write into this folder'
  return error?.message || 'it could not be converted'
}

const some = (count, thing) => (count > 0 ? `${count} ${thing}${count === 1 ? '' : 's'}` : '')

const number = (value, digits) => value.toFixed(digits).replace('-', '−')

function lasting(seconds) {
  if (seconds < 10) return `${number(seconds, 2)} s`
  const whole = Math.round(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/** What a file is like, in words for the list. */
export function describe({ seconds, rate, sides, bits, loudness, held, peaks }) {
  return [
    lasting(seconds), `${Number((rate / 1000).toFixed(3))} kHz`, bits && `${bits}-bit`,
    sides === 1 ? 'Mono' : sides === 2 ? 'Stereo' : sides && `${sides} channels`,
    loudness > UNHEARD ? `${number(loudness, 1)} LUFS${held ? (peaks ? ', not at its goal' : ', held by its peaks') : ''}` : loudness !== undefined && 'Silent',
  ].filter(Boolean).join(' · ')
}

/** What was done to the peaks of a file and what it lost, in words for the line under it. */
export function describeChanges({ peaks, lost = [] }) {
  return [peaks > 0.05 && `Peaks held by ${number(peaks, 1)} dB.`, lost.length && `Lost: ${lost.join(', ')}.`].filter(Boolean).join(' ')
}

/**
 * A new file in a folder. What is there already is never replaced: the new one gets a number behind its name. If `signal` stops it
 * before the file is complete, nothing of it stays.
 */
async function writeInto(folder, stem, ending, blob, signal) {
  let name = stem + ending
  for (let n = 2; ; n++) {
    try {
      await folder.getFileHandle(name)
    } catch (error) {
      if (error.name === 'NotFoundError') break
      if (error.name !== 'TypeMismatchError') throw error
    }
    name = `${stem} ${n}${ending}`
  }
  signal.throwIfAborted()
  const handle = await folder.getFileHandle(name, { create: true })
  let writable
  try {
    writable = await handle.createWritable()
    await writable.write(blob)
    // Closing is what puts the file into the folder.
    signal.throwIfAborted()
    await writable.close()
  } catch (error) {
    await writable?.abort().catch(() => {})
    await folder.removeEntry(name).catch(() => {})
    throw error
  }
}

/** The three calls of the app. `ui()` gives { exports, handle, wake }, or nothing after the app has failed. */
export const convertApp = (ui) => ({
  tell(news) {
    const app = ui()
    if (!app) return
    lend(app.exports, [new TextEncoder().encode(JSON.stringify(news))], (ptr, length) => app.exports.app_convert_files_news(app.handle, ptr, length))
    app.wake()
  },
  plan() {
    const app = ui()
    const bytes = app && pull(app.exports, Uint8Array, (ptr, length) => app.exports.app_convert_files_plan(app.handle, ptr, length))
    return bytes?.length ? JSON.parse(new TextDecoder().decode(bytes)) : null
  },
  takes() {
    const app = ui()
    return !!app?.exports.app_convert_files_takes(app.handle)
  },
})

async function fetchMaster() {
  const response = await fetchPart(new URL('./master.wasm', import.meta.url))
  if (!response.ok) throw Error(`master.wasm could not be loaded (${response.status})`)
  return response.arrayBuffer()
}

/**
 * Connects the panel. `app` is a `convertApp`. The last four are for tests: `make(job, transfer, signal)` runs `convertFile`, and
 * `decode(file, rate)` reads what is neither WAV nor AIFF.
 */
export function createConvertFiles({ app, loadEngine, download, loadMaster = fetchMaster, make = inWorker, decode = browserSound, pickFolder = globalThis.showDirectoryPicker && (() => showDirectoryPicker({ id: 'converted', mode: 'readwrite' })) }) {
  // The files of the list by their ids, each { file, about }, without `about` as long as nobody has read it.
  const list = new Map()
  let last = 0
  let reading = null
  let working = null

  const tell = (state, news) => app.tell({ folders: !!pickFolder, state, ...news })

  async function one(file, settings, signal, master) {
    if (!file.size) throw Error('it is empty')
    // Without its name, from which `readTags` would guess.
    const { picture, ...tags } = await readTags(file.slice(), { all: true })
    if (settings && picture) {
      // A picture that cannot be read is no reason to refuse the sound.
      try { tags.picture = await (await import('./cover.js')).readCover(picture) } catch {}
    }
    const wasm = await loadEngine()
    let made = (await sniffFormat(file)) ? await make({ wasm, master, file, tags, settings }, [], signal) : { unread: true }
    if (made.unread) {
      const sound = await decode(file, tags.rate)
      signal.throwIfAborted()
      made = await make({ wasm, master, sound, tags, settings }, sound.channels.map((side) => side.buffer), signal)
      if (made.unread) throw Error('there is no sound in it')
    }
    if (made.mix) made.blob = await encode(made.mix, made.rate, { format: settings.format, bitrate: settings.bitrate, tags: made.tags }, undefined, signal)
    return made
  }

  /** Reads the files that nobody has read yet, one after the other. */
  async function readRest() {
    if (reading || working) return
    const { signal } = (reading = new AbortController())
    try {
      for (let next; (next = [...list].find(([, entry]) => entry.about === undefined)); ) {
        const [id, entry] = next
        try {
          const heard = await one(entry.file, null, signal)
          signal.throwIfAborted()
          entry.about = describe(heard)
          const { seconds, rate, sides } = heard
          tell(4, { files: [{ id, stage: 'read', about: entry.about, seconds, rate, sides }] })
        } catch (error) {
          if (signal.aborted) return
          entry.about = ''
          tell(4, { files: [{ id, stage: 'failed', about: `Not read: ${why(error)}` }] })
        }
      }
    } finally {
      reading = null
      if (signal.aborted && !working) readRest()
    }
  }

  function target(to, signal) {
    if (to === 'folder' && pickFolder) {
      let folder
      return {
        open: async () => { folder = await pickFolder() },
        add: (stem, ending, blob) => writeInto(folder, stem, ending, blob, signal),
        finish: async () => `in “${folder.name}”`,
      }
    }
    if (to === 'files') return { open() {}, add: async (stem, ending, blob) => download(blob, stem + ending), finish: () => 'in your downloads' }
    const files = []
    return {
      open() {},
      add: async (stem, ending, blob) => { files.push({ name: stem + ending, blob }) },
      async finish(stopped = false) {
        tell(1, { progress: 1, note: 'Putting the files into a ZIP…' })
        download(await zipFiles(files, undefined, stopped ? undefined : signal), ZIP_NAME)
        return `in ${ZIP_NAME}`
      },
    }
  }

  async function start() {
    const plan = app.plan()
    if (!plan || working) return
    reading?.abort()
    const { signal } = (working = new AbortController())
    const { files, to, ...settings } = plan
    // Everything but the name.
    const ending = exportFilename('x', settings.format).slice(1)
    const counted = (n) => (n === 1 ? '1 file' : `${n} files`)
    const place = target(to, signal)
    const completed = []
    let opened = false
    let packing = false
    let current
    try {
      await place.open()
      opened = true
      const master = settings.hold ? await loadMaster() : undefined
      for (const [i, { id, path }] of files.entries()) {
        // Stop may have come while the last file was put into its place. That one is saved.
        signal.throwIfAborted()
        const entry = list.get(id)
        current = id
        tell(1, { progress: i / files.length, note: `File ${i + 1} of ${files.length}…`, files: [{ id, stage: 'working' }] })
        try {
          if (!entry) throw Error('it can no longer be opened')
          const made = await one(entry.file, settings, signal, master)
          signal.throwIfAborted()
          await place.add(path, ending, made.blob)
          completed.push(id)
          tell(1, { progress: (i + 1) / files.length, note: `File ${i + 1} of ${files.length}…`, files: [{ id, stage: 'done', about: describe(made), more: describeChanges(made), bytes: made.blob.size }] })
        } catch (error) {
          signal.throwIfAborted()
          tell(1, { progress: (i + 1) / files.length, note: `File ${i + 1} of ${files.length}…`, files: [{ id, stage: 'failed', about: `Not converted: ${why(error)}` }] })
        }
        if (entry) entry.about ??= '' // read already
        current = null
      }
      signal.throwIfAborted()
      const saved = completed.length
      const missing = files.length - saved
      if (!saved) return tell(3, { note: 'None of the files could be converted. The list says why.' })
      packing = true
      const where = await place.finish()
      tell(2, { progress: 1, note: `${counted(saved)} saved ${where}.${missing ? ` ${counted(missing)} could not be converted: the list says why.` : ''}` })
    } catch (error) {
      const saved = completed.length
      // A ZIP that is stopped halfway is still made of the files that are finished. Only stopping the packing itself leaves nothing.
      let where
      if (signal.aborted && saved && !packing && to === 'zip') where = await place.finish(true).catch(() => undefined)
      // Only reset rows that lost their output. An interrupted first read needs to run again.
      const reset = current ? [current] : []
      if (to === 'zip' && !where) reset.push(...completed)
      const now = reset.map((id) => {
        const entry = list.get(id)
        if (entry?.about === '') delete entry.about
        return { id, stage: entry?.about ? 'read' : 'waiting', about: entry?.about ?? '' }
      })
      // Closing the browser's dialog for the folder is no fault.
      if (!opened && error?.name === 'AbortError') tell(0)
      else if (!signal.aborted) tell(3, { note: `The files could not be saved: ${why(error)}`, files: now })
      else if (where) tell(0, { note: `Stopped. ${counted(saved)} saved ${where}.`, files: now })
      else if (saved && to !== 'zip') tell(0, { note: `Stopped. ${counted(saved)} had been saved.`, files: now })
      else tell(0, { note: 'Stopped. Nothing was saved.', files: now })
    } finally {
      working = null
      readRest()
    }
  }

  /** Puts files into the list: the `files` of an input, or what was dropped. Call it inside the event. */
  async function add(source) {
    const { files } = await gather(source)
    const sounds = files.filter(({ kind }) => kind === 'audio' || kind === 'video').slice(0, MOST_FILES - list.size)
    const news = sounds.map(({ file }) => {
      list.set(++last, { file })
      return { id: last, name: file.name, add: true }
    })
    const others = files.length - sounds.length
    tell(4, { files: news })
    if (others && !working) tell(0, { note: `${others === 1 ? '1 file was' : `${others} files were`} left out: no sound in it, or the list is full.` })
    await readRest()
  }

  function choose() {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: 'audio/*,video/*' })
    input.onchange = () => add([...input.files])
    input.click()
  }

  return {
    add,
    /** Whether dropped files belong to the list. */
    takes: app.takes,
    /** Request 310 of the app. */
    async perform(argument) {
      if (argument === 0) return choose()
      if (argument === 1) return start()
      if (argument === -1) return working?.abort()
      if (argument === -2) return list.clear()
      list.delete(argument - 1)
    },
  }
}

if (typeof WorkerGlobalScope !== 'undefined') {
  onmessage = async ({ data }) => {
    try {
      postMessage(await convertFile(data))
    } catch (error) {
      postMessage({ error: why(error) })
    }
  }
}
