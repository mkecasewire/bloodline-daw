// SF2, SF3, SFZ, Decent Sampler and MPC instruments: finds the parts of the chosen files that the app must read, and later only the recordings that
// the chosen sound plays. A file can be hundreds of megabytes, so nothing else is taken into memory.
import { wording } from './desktop.js'
import { sameAudio } from './exchange.js'
import { AUDIO_NAME, isProgram } from './gather.js'
import { unzip } from './reaper.js'
import { breathe } from './wasm.js'

const MB = 1024 * 1024
/** The most memory the recordings of one sound may take while they play. */
export const MAX_AUDIO = 512 * MB
const MAX_TABLES = 64 * MB
const MAX_TEXT = 16 * MB
// A pack holds many MPC programs, of up to a megabyte each.
const MAX_PROGRAMS = 64 * MB
const MAX_CHUNKS = 1000
const MIN_RATE = 8000
// The app takes no recording under a millisecond, but the loop of a synthetic sound can be shorter.
const MIN_SECONDS = 0.002
const TEXTS = /\.(dspreset|sfz|sfzi|sfzh|inc|h|txt|xpm)$/i

const EARLY = 'The file ends too early. It may not have been copied completely.'

const path = (file) => (file.webkitRelativePath || file.name).replaceAll('\\', '/')
const key = (name) => name.normalize('NFC').toLowerCase()
const isSf2 = (file) => /\.sf[23]$/i.test(file.name)
const isPreset = (file) => /\.(sfz|dspreset)$/i.test(file.name) || isProgram(file)

/** Whether these files hold an instrument. A REAPER project among them goes first. */
export const holdsInstrument = (files) =>
  files.some((file) => isSf2(file) || isPreset(file) || /\.dslibrary$/i.test(file.name)) && !files.some((file) => /\.rpp$/i.test(file.name))

/** The files, or what is in the ZIP if that is all there is. */
export async function openZip(files) {
  return files.length === 1 && /\.(zip|dslibrary)$/i.test(files[0].name) ? unzip(files[0]) : files
}

async function view(file, from, to) {
  if (to > file.size) throw Error(EARLY)
  return new DataView(await file.slice(from, to).arrayBuffer())
}

const tag = (data, at) => String.fromCharCode(...new Uint8Array(data.buffer, data.byteOffset + at, 4))

/** The chunks between two places of a RIFF file as `{ id, at, size }`. `at` is where the contents begin. */
async function riffChunks(file, from, to) {
  const found = []
  while (from + 8 <= to) {
    if (found.length === MAX_CHUNKS) throw Error('The file is damaged: it has too many parts.')
    const head = await view(file, from, from + 8)
    const chunk = { id: tag(head, 0), at: from + 8, size: head.getUint32(4, true) }
    found.push(chunk)
    from = chunk.at + chunk.size + (chunk.size % 2)
  }
  return found
}

/** Reads all of an SF2 file but its recordings: `tables` is the file without them, for `app_sampled_open`. */
export async function readSf2(file) {
  const head = await view(file, 0, 12)
  if (tag(head, 0) !== 'RIFF' || tag(head, 8) !== 'sfbk') throw Error('This is not an SF2 file or an SF3 file.')
  const parts = {}
  let lists
  for (const list of await riffChunks(file, 12, file.size)) {
    if (list.at + list.size > file.size) throw Error(EARLY)
    if (list.id !== 'LIST' || list.size < 4) continue
    const kind = tag(await view(file, list.at, list.at + 4), 0)
    if (kind === 'pdta') lists ??= { at: list.at - 8, size: list.size + 8 }
    else for (const chunk of await riffChunks(file, list.at + 4, list.at + list.size)) parts[chunk.id] ??= chunk
  }
  const { ifil, smpl, sm24 } = parts
  if (!lists || !ifil || !smpl) throw Error(EARLY)
  if (lists.size > MAX_TABLES) throw Error('The tables of this file are too large to read.')
  const version = await view(file, ifil.at, ifil.at + 4)
  const start = new DataView(new ArrayBuffer(36))
  const text = (at, name) => [...name].forEach((c, i) => start.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  start.setUint32(4, 28 + lists.size, true)
  text(8, 'sfbkLIST')
  start.setUint32(16, 16, true)
  text(20, 'INFOifil')
  start.setUint32(28, 4, true)
  start.setUint32(32, version.getUint32(0, true), true)
  const tables = new Uint8Array(await new Blob([start, file.slice(lists.at, lists.at + lists.size)]).arrayBuffer())
  const frames = Math.floor(smpl.size / 2)
  const major = version.getUint16(0, true)
  const fine = (major === 3 || version.getUint16(2, true) >= 4) && sm24?.size >= frames ? sm24.at : 0
  return { tables, frames, at: smpl.at, end: smpl.at + smpl.size, fine }
}

/** One recording of an SF2 file, in the rate it was made at. */
async function sf2Audio(file, { at, fine }, { at: first, frames, rate }) {
  const coarse = await view(file, at + 2 * first, at + 2 * (first + frames))
  const low = fine ? await view(file, fine + first, fine + first + frames) : null
  const data = new Float32Array(frames)
  for (let i = 0; i < frames; i++) data[i] = (coarse.getInt16(2 * i, true) * 256 + (low ? low.getUint8(i) : 0)) / 8388608
  return { rate, channels: [data] }
}

/**
 * A compressed recording of an SF3 file, which is an Ogg Vorbis file of its own, as `{ file, rate, frames }`. What comes after its last whole
 * page is cut off, because the tables of some files end a byte late. Undefined if it is something else.
 *
 * The mark for the end of the stream goes too: Chrome drops up to 512 frames too many at the mark if the recording is under a second,
 * and a loop often ends there. Without it all browsers decode to the end of the last block, and `decodePacked` cuts at `frames`.
 */
async function packedAudio(file, { at, end }, { at: first, bytes }) {
  const data = await view(file, at + first, Math.min(end, at + first + bytes))
  if (data.byteLength < 58 || tag(data, 29) !== 'vorb' || data.getUint8(39) !== 1) return undefined
  let to = 0
  let last = 0
  let frames = 0
  while (to + 27 <= data.byteLength && tag(data, to) === 'OggS') {
    const parts = data.getUint8(to + 26)
    if (to + 27 + parts > data.byteLength) break
    let next = to + 27 + parts
    for (let i = 0; i < parts; i++) next += data.getUint8(to + 27 + i)
    if (next > data.byteLength) break
    // How many frames there are up to here; -1 where none ends.
    if (data.getInt32(to + 10, true) >= 0) frames = Math.max(frames, data.getUint32(to + 6, true) + data.getInt32(to + 10, true) * 2 ** 32)
    last = to
    to = next
  }
  const rate = data.getUint32(40, true)
  if (!frames || !rate) return undefined
  data.setUint8(last + 5, data.getUint8(last + 5) & ~4)
  data.setUint32(last + 22, 0, true)
  data.setUint32(last + 22, pageSum(new Uint8Array(data.buffer, last, to - last)), true)
  return { file: new File([data.buffer.slice(0, to)], 'recording.ogg', { type: 'audio/ogg' }), rate, frames }
}

/** The checksum of an Ogg page, with 0 in the place where it goes (RFC 3533: CRC-32 with the polynomial 04c11db7). */
function pageSum(page) {
  let sum = 0
  for (const byte of page) {
    sum ^= byte << 24
    for (let bit = 0; bit < 8; bit++) sum = sum < 0 ? (sum << 1) ^ 0x04c11db7 : sum << 1
  }
  return sum >>> 0
}

/** Decodes one. The rate in the tables counts, also where the Ogg file has another. */
async function decodePacked({ file, rate: own, frames }, rate, decode) {
  const sample = await decode(file)
  return { rate: Math.round((sample.rate * rate) / own), channels: [sample.channels[0].subarray(0, Math.round((frames * sample.rate) / own))] }
}

/**
 * What the header of an audio file says: `{ rate, frames, channels, loop }`, with 0 where it is unknown and `loop` as
 * `[first, end]`, and in a WAV file that names it, `root`, the key of its pitch. The browser decodes to its own rate, but an SFZ file counts in frames of the recording.
 */
export async function readHeader(file) {
  const unknown = { rate: 0, frames: 0, channels: 0, loop: null }
  const head = await view(file, 0, Math.min(file.size, 64))
  if (head.byteLength < 44) return unknown
  if (tag(head, 0) === 'fLaC') {
    const rate = (head.getUint32(18) >>> 12)
    return { rate, channels: ((head.getUint8(20) >> 1) & 7) + 1, frames: (head.getUint8(21) & 15) * 2 ** 32 + head.getUint32(22), loop: null }
  }
  if (tag(head, 0) === 'OggS' && tag(head, 29) === 'vorb') return { ...unknown, rate: head.getUint32(40, true), channels: head.getUint8(39) }
  if (tag(head, 0) === 'OggS' && tag(head, 28) === 'Opus') return { ...unknown, rate: 48000, channels: head.getUint8(37) }
  if (tag(head, 0) !== 'RIFF' || tag(head, 8) !== 'WAVE') return unknown
  const about = { ...unknown }
  let bytes = 0
  for (const { id, at, size } of await riffChunks(file, 12, file.size)) {
    if (id === 'fmt ' && size >= 16) {
      const format = await view(file, at, at + 16)
      about.channels = format.getUint16(2, true)
      about.rate = format.getUint32(4, true)
      bytes = format.getUint16(12, true)
    } else if (id === 'data' && bytes) about.frames = Math.floor(Math.min(size, file.size - at) / bytes)
    else if (id === 'smpl' && size >= 36 && at + 36 <= file.size) {
      // The 36-byte sampler header carries the key even when there are no loop records.
      const smpl = await view(file, at, Math.min(at + size, at + 60, file.size))
      const root = smpl.getUint32(12, true)
      // 0 is what programs write that do not know it.
      if (root > 0 && root < 128) about.root = root
      // The last frame of the loop is played.
      if (smpl.byteLength >= 60 && smpl.getUint32(28, true)) about.loop = [smpl.getUint32(44, true), smpl.getUint32(48, true) + 1]
    }
  }
  return about
}

/** The memory a decoded file takes at `rate`. Compressed audio without a length in its header is guessed. */
function decodedBytes(file, { frames, channels, rate: own }, rate) {
  if (!frames || !own) return file.size * 22
  return ((frames * rate) / own) * Math.min(channels, 2) * 4
}

/**
 * Finds the instrument in the chosen files. Returns `{ name, kind, data, frames, source }`: `kind`, `data` and `frames`
 * are for `app_sampled_open`, and `source` for `loadSampled`. Throws an Error for the user.
 */
export async function readInstrument(files) {
  if (files.length === 1 && /\.dslibrary$/i.test(files[0].name)) files = await openZip(files)
  const banks = files.filter(isSf2)
  if (files.some(isPreset)) {
    const texts = []
    let total = 0
    const programs = files.some(isProgram)
    const most = programs ? MAX_PROGRAMS : MAX_TEXT
    for (const file of files.filter((x) => TEXTS.test(x.name))) {
      total += file.size
      if (total > most) throw Error(programs ? 'These MPC programs are larger than 64 MB together. Choose a folder with fewer of them.' : 'The text files of this instrument are larger than 16 MB.')
      const bytes = await file.arrayBuffer()
      let text
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      } catch {
        text = new TextDecoder('windows-1252').decode(bytes)
      }
      texts.push({ path: path(file).normalize('NFC'), text: isProgram(file) ? text.normalize('NFC') : text })
    }
    // A program names its recordings without their folder, so the app looks for them in the selection.
    if (programs) for (const file of files) if (AUDIO_NAME.test(file.name)) texts.push({ path: path(file).normalize('NFC'), text: '' })
    const name = files.find(isPreset)
    const folder = path(name).split('/').at(-2)
    const data = new TextEncoder().encode(JSON.stringify(texts))
    return { name: folder ?? name.name, kind: 1, data, frames: 0, source: { files: new Map(files.map((x) => [key(path(x)), x])) } }
  }
  if (!banks.length) throw Error('There is no SF2, SF3, SFZ, Decent Sampler or MPC instrument in this selection.')
  if (banks.length > 1) throw Error('Choose one SF2 file or SF3 file at a time.')
  const [file] = banks
  const { tables, frames, at, end, fine } = await readSf2(file)
  return { name: file.name, kind: 0, data: tables, frames, source: { file, at, end, fine } }
}

/** Makes a very short recording long enough for the app, with silence. */
function padded({ rate, channels }) {
  const frames = Math.ceil(rate * MIN_SECONDS)
  if (channels[0].length >= frames) return { rate, channels }
  return {
    rate,
    channels: channels.map((data) => {
      const longer = new Float32Array(frames)
      longer.set(data)
      return longer
    }),
  }
}

/** The recording of the song with the same audio, or 0. */
async function findTwin(id, sample, song) {
  for (let other = 0; (other = song.twin(id, other)); ) {
    const known = await song.read(other)
    if (known && (await sameAudio(sample, known))) return other
  }
  return 0
}

const megabytes = (bytes) => Math.round(bytes / MB)

/**
 * Adds the recordings of the sound that the app asks for. `source` is that of `readInstrument`, and `song` connects this
 * to the app and to storage:
 *
 * - `needs()` is what `app_sampled_needs` says, or null once the user cancelled
 * - `rate` is that of the output; `decode(file)` resolves to `{ rate, channels }`
 * - `add(name, sample)` resolves to the id of a new recording; `cancel(id)` takes it out again; `store(id, sample)` keeps its audio
 * - `twin(id, after)` is the next recording, with an id above `after`, that looks the same, or 0; `read(id)` resolves to one's audio
 * - `finish(ids, about)` is `app_sampled_add`; false if it refuses
 * - `progress(done, total)` is told how far it is
 *
 * If the user cancels, or anything fails, the song stays as it was.
 */
export async function loadSampled(source, song) {
  const needs = song.needs()
  if (!needs) return
  const { name, recordings } = needs
  const found = source.files
    ? recordings.map((x) => source.files.get(key(x.path)))
    : recordings.map((x) => (x.rate >= MIN_RATE ? source.file : undefined))
  // An instrument in a sample folder has handles. Open only the recordings of the chosen preset.
  for (const [i, file] of found.entries()) {
    if (file?.getFile) found[i] = await file.getFile().catch(() => undefined)
  }
  if (!found.some(Boolean)) {
    throw Error(`The recordings of ${name} are not in the selection. Choose the folder that holds the instrument and its recordings, including ${recordings[0]?.path || name}.`)
  }
  const headers = []
  let bytes = 0
  let packed = 0
  for (const [i, file] of found.entries()) {
    const x = recordings[i]
    if (file && x.bytes) {
      packed++
      const about = await packedAudio(file, source, x)
      if (about) bytes += ((about.frames * song.rate) / about.rate) * 4
      else found[i] = undefined
      headers[i] = { rate: x.rate, loop: null }
      if (i % 100 === 99 && !song.needs()) return
      continue
    }
    headers[i] = !file || !source.files ? { rate: x.rate, frames: x.frames, channels: 1, loop: null } : await readHeader(file)
    if (file) bytes += decodedBytes(file, headers[i], song.rate)
  }
  if (bytes > MAX_AUDIO) {
    throw Error(`${name} was not loaded: its recordings need about ${megabytes(bytes)} MB of memory, and at most ${megabytes(MAX_AUDIO)} MB can be used.`)
  }
  const made = []
  let opened = 0
  const ids = new Uint32Array(recordings.length)
  try {
    for (const [i, file] of found.entries()) {
      if (!song.needs()) throw null
      song.progress(i, recordings.length)
      if (!file) continue
      let sample
      try {
        const x = recordings[i]
        if (x.bytes) sample = padded(await decodePacked(await packedAudio(file, source, x), x.rate, song.decode))
        else sample = padded(source.files ? await song.decode(file) : await sf2Audio(file, source, x))
        if (x.bytes) opened++
      } catch {
        // One unreadable recording leaves out its zones, and the app says how many are missing.
        continue
      }
      if (recordings[i].blend) sample = blended(sample, headers[i].rate, recordings[i].blend)
      const id = await song.add(recordings[i].name, sample)
      made.push(id)
      const known = await findTwin(id, sample, song)
      if (known) song.cancel(made.pop())
      else song.store(id, sample)
      ids[i] = known || id
      await breathe()
    }
    if (!song.needs()) throw null
    if (packed && !opened && packed === recordings.length) {
      throw Error(`${name} was not loaded. Its recordings are compressed (Ogg Vorbis), and ${wording('this browser', 'Bloodline')} cannot read them, or they are damaged. Try the SF2 file of the same instrument.`)
    }
    const about = [...headers.flatMap(({ rate, loop }) => [rate, ...(loop ?? [-1, -1])]), ...headers.map(({ root }) => root ?? -1)]
    if (!song.finish(ids, Float64Array.from(about))) throw null
  } catch (error) {
    for (const id of made) song.cancel(id)
    // The app has already said why, or the user cancelled.
    if (error) throw error
  }
}

// Blend into a copy so two zones can use different loops of the same file.
function blended(sample, rate, blend) {
  const [start, end, requested] = blend.map((n) => Math.round(n * sample.rate / (rate || sample.rate)))
  const length = Math.min(start, end - start, requested)
  if (!(length > 0 && end <= sample.channels[0].length)) return sample
  const channels = sample.channels.map((channel) => {
    const out = channel.slice()
    for (let i = 0; i < length; i++) {
      const to = end - length + i
      out[to] += (channel[start - length + i] - out[to]) * (i + 1) / length
    }
    return out
  })
  return { ...sample, channels }
}
