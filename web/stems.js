// Exporting every track as its own WAV file, together in one ZIP. Holds the audio of one track at a time.
import { PACK_FOLDER, deleteOldPacks, writeArchive } from './bundle.js'
import { Engine } from './engine.js'
import { breathe, chunks, planBpm, planSamples, planSeconds, wholePlan } from './wasm.js'

const BLOCK = 4096
// Blocks between pauses, and in one piece of a file: a few milliseconds of work.
const BLOCKS_PER_SLICE = 16
const HEADER_WORDS = 20
const TRACK_WORDS = 6
const CLIP_WORDS = 9
const MAX_ZIP_BYTES = 0xfffffffe
const NOTE_NAME = 'About these stems.txt'
const TOO_LARGE = 'These stems are too large for one ZIP (over 4 GB). Choose a shorter range or fewer bits.'

const encoder = new TextEncoder()

/**
 * Renders the tracks of a whole plan, before the main track's volume, into a ZIP of stereo WAV files of equal length.
 *
 * - `module` is the compiled engine.wasm and `rate` the sample rate of the files.
 * - `saved` is the parsed JSON of `app_save`, for the names.
 * - `sample(id, rate)` resolves to `{ channels }` at that rate, or to nothing if the sample is missing.
 * - `bits` is 16 (with dither), 24 or 32 (float). `range` is 'song', 'loop' or `[from, to]` in seconds.
 * - `tracks` is 'heard', which leaves out what mute and solo silence, or 'all'.
 *
 * Resolves to the ZIP, its name, the gain applied to every stem and the number of missing samples.
 */
export async function exportStems(
  { module, rate, plan, saved, sample, bits = 24, range = 'song', tracks = 'heard' },
  onProgress = () => {},
  signal,
) {
  signal?.throwIfAborted()
  if (![16, 24, 32].includes(bits)) throw Error('Choose 16, 24 or 32 bits')
  if (tracks !== 'heard' && tracks !== 'all') throw Error('Choose the tracks that are heard, or all of them')
  checkPlan(plan)
  const [from, to] = span(plan, range)
  const frames = Math.round(to * rate) - Math.round(from * rate)
  if (!(frames > 0)) throw Error('There is nothing to export yet')
  const stems = listStems(plan, saved.project.tracks, tracks)
  if (!stems.length) throw Error('No track can be heard, so there are no stems to export')

  const size = wavHeader(frames, rate, bits).length + frames * 2 * (bits / 8)
  // Refused before any work. The names and the note, which hardly weigh anything, are counted below.
  if (stems.length * size > MAX_ZIP_BYTES) throw Error(TOO_LARGE)

  const engine = new Engine(module, rate)
  const missing = new Set()
  const total = frames * stems.length * (bits === 32 ? 1 : 2)
  let rendered = 0

  async function pause() {
    await breathe()
    signal?.throwIfAborted()
  }

  /** Leaves the engine playing one stem from the start of the range, holding only that stem's samples. */
  async function prepare(stem) {
    // A new handle forgets the samples and the position of the stem before.
    engine.x.bl_close(engine.handle)
    engine.handle = engine.x.bl_open(rate)
    for (const id of planSamples(stem.plan)) {
      const found = await sample(id, rate)
      signal?.throwIfAborted()
      if (!found) {
        missing.add(id)
        continue
      }
      if (!engine.begin(id, found.channels.length, found.channels[0].length)) {
        throw Error(`"${stem.track}" holds too much audio to export`)
      }
      for (const { at, parts } of chunks(found.channels)) {
        engine.write(id, at, parts)
        await pause()
      }
    }
    const code = engine.plan(stem.plan)
    if (code) throw Error(`The engine refused "${stem.track}" (code ${code})`)
    if (!engine.x.bl_play(engine.handle, from)) throw Error('The engine refused the range')
  }

  /** Renders the next piece and calls `use(left, right)` for each block. Returns the frames rendered. */
  function renderSlice(at, use) {
    const end = Math.min(frames, at + BLOCK * BLOCKS_PER_SLICE)
    for (let i = at; i < end; i += BLOCK) {
      engine.render(Math.min(BLOCK, end - i))
      use(engine.left, engine.right)
    }
    rendered += end - at
    onProgress(rendered / total)
    return end - at
  }

  async function findPeak() {
    let peak = 0
    for (const stem of stems) {
      await prepare(stem)
      for (let at = 0; at < frames;) {
        at += renderSlice(at, (...channels) => {
          for (const data of channels) for (const value of data) peak = Math.max(peak, Math.abs(value))
        })
        await pause()
      }
    }
    return peak
  }

  // Integers cannot go past full scale. One gain for all keeps the balance between the stems.
  const gain = bits === 32 ? 1 : 1 / Math.max(1, await findPeak())

  let upcoming = null
  function* wavPieces(stem) {
    upcoming = stem // prepared by `put` while it handles the header, because a generator cannot wait
    yield wavHeader(frames, rate, bits)
    const bytes = new Uint8Array(BLOCK * BLOCKS_PER_SLICE * 2 * (bits / 8))
    const view = new DataView(bytes.buffer)
    for (let at = 0; at < frames;) {
      let used = 0
      at += renderSlice(at, (left, right) => (used = encodeBlock(view, used, left, right, bits, gain)))
      yield bytes.subarray(0, used)
    }
  }

  const note = encoder.encode(describe({ plan, saved, rate, bits, range, from, to, tracks, stems, gain }))
  // The ZIP writer takes one character for each byte of a name.
  const entries = [
    { name: NOTE_NAME, size: note.length, chunks: () => [note] },
    ...stems.map((stem) => ({
      name: String.fromCharCode(...encoder.encode(stem.file)), size, chunks: () => wavPieces(stem),
    })),
  ]
  const headers = new Set()
  let offset = 0
  for (const entry of entries) {
    headers.add(offset)
    offset += 30 + entry.name.length + entry.size
  }
  const totalSize = entries.reduce((sum, { name }) => sum + 46 + name.length, offset + 22)
  if (totalSize > MAX_ZIP_BYTES) throw Error(TOO_LARGE)

  const output = await openOutput()
  try {
    await writeArchive(entries, totalSize, async (data, position) => {
      // Flag bit 11 of a local header: the name is UTF-8. The writer copies the flags to its directory afterwards.
      if (headers.has(position)) data[7] |= 0x08
      await output.write(data, position)
      if (upcoming) {
        const stem = upcoming
        upcoming = null
        await prepare(stem)
      }
      await pause()
    })
    const file = await output.finish()
    signal?.throwIfAborted()
    return { file, name: `${fileName(saved.project.name)} stems.zip`, gain, missing: missing.size }
  } catch (error) {
    await output.discard()
    if (error?.name === 'QuotaExceededError') {
      throw Error('There is not enough storage space for these stems. Free some disk space and try again.')
    }
    throw error
  }
}

/** Refuses what would be missing from the stems, rather than leaving it out in silence. */
function checkPlan(plan) {
  if (plan[0] !== 2 || !wholePlan(plan)) throw Error('Stems need a whole plan, version 2')
  const count = plan[8]
  let routed = plan[12] > 0
  for (let i = 0; i < count; i++) {
    const at = HEADER_WORDS + i * TRACK_WORDS
    if (plan[at + 4] !== 0 || plan[at + 5] !== count) routed = true
  }
  if (routed) throw Error('Stems of a project with groups or returns cannot be exported yet')
  if (plan[9] || plan[10] || plan[11] || plan[16] || plan[17] || plan[18]) {
    throw Error('Stems of a project with effects, instruments or automation cannot be exported yet')
  }
}

function span(plan, range) {
  if (range === 'song') return [0, planSeconds(plan)]
  const [from, to] = range === 'loop' ? [plan[5], plan[6]] : range
  if (!(from >= 0 && to > from && to < Infinity)) {
    throw Error(range === 'loop' ? 'Set a loop first' : 'Select some time first')
  }
  return [from, to]
}

/** The tracks to export, each with its file name and a plan in which it is the only track. */
function listStems(plan, named, choice) {
  const count = plan[8]
  const names = new Map(named.map(({ id, name }) => [id, name]))
  const digits = Math.max(2, String(count).length)
  const clipsAt = HEADER_WORDS + count * TRACK_WORDS
  const stems = []
  for (let i = 0; i < count; i++) {
    const row = plan.slice(HEADER_WORDS + i * TRACK_WORDS, HEADER_WORDS + (i + 1) * TRACK_WORDS)
    if (choice === 'heard' && !row[3]) continue
    row[3] = 1
    row[5] = 1
    const clips = []
    for (let k = 0; k < plan[15]; k++) {
      const clip = plan.slice(clipsAt + k * CLIP_WORDS, clipsAt + (k + 1) * CLIP_WORDS)
      if (clip[0] === i) clips.push(0, ...clip.subarray(1))
    }
    const header = plan.slice(0, HEADER_WORDS)
    header[3] = header[4] = 0 // no metronome, no loop
    header[7] = 1
    header[8] = 1
    header[15] = clips.length / CLIP_WORDS
    const number = String(i + 1).padStart(digits, '0')
    const track = names.get(row[0]) ?? 'Track'
    // The number keeps equal names apart.
    stems.push({ track, file: `${number} ${fileName(track)}.wav`, plan: Float64Array.of(...header, ...row, ...clips, 0) })
  }
  return stems
}

/** The name without what Windows, macOS or Linux refuse in one. */
function fileName(name) {
  return name.toWellFormed().replace(/[\p{Cc}<>:"/\\|?*]/gu, '_').replace(/^[. ]+|[. ]+$/g, '') || 'Untitled'
}

function describe({ plan, saved, rate, bits, range, from, to, tracks, stems, gain }) {
  const decibels = (value) => (value ? `${(20 * Math.log10(value)).toFixed(2)} dB` : 'silent')
  const main = plan[7]
  const lines = [
    `Stems of "${saved.project.name}", exported from Bloodline`,
    '',
    `${stems.length} of ${plan[8]} tracks. ${tracks === 'heard' ? 'Tracks silenced by mute or solo are left out.' : 'Muted tracks are included.'}`,
    `Stereo WAV, ${rate} Hz, ${bits === 32 ? '32-bit float' : bits === 16 ? '16-bit with dither' : '24-bit'}, ${planBpm(plan)} bpm.`,
    range === 'song'
      ? 'Every file covers the whole song.'
      : `Every file covers the song from ${from.toFixed(3)} s to ${to.toFixed(3)} s.`,
    'All files start together and are equally long, so place them all at the same position.',
    '',
    "The stems are taken before the main track's volume and effects.",
  ]
  if (main !== 1) lines.push(`The main track's volume in the project is ${decibels(main)}.`)
  if (gain !== 1) {
    lines.push(`Every stem was turned down by the same amount, ${decibels(1 / gain)}, because one of them would have clipped.`)
  }
  return lines.join('\r\n') + '\r\n'
}

function wavHeader(frames, rate, bits) {
  const float = bits === 32
  const frameBytes = 2 * (bits / 8)
  const size = frames * frameBytes
  const view = new DataView(new ArrayBuffer(float ? 58 : 44))
  const text = (at, word) => [...word].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, view.byteLength - 8 + size, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, float ? 18 : 16, true)
  view.setUint16(20, float ? 3 : 1, true)
  view.setUint16(22, 2, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * frameBytes, true)
  view.setUint16(32, frameBytes, true)
  view.setUint16(34, bits, true)
  if (float) {
    text(38, 'fact')
    view.setUint32(42, 4, true)
    view.setUint32(46, frames, true)
  }
  text(view.byteLength - 8, 'data')
  view.setUint32(view.byteLength - 4, size, true)
  return new Uint8Array(view.buffer)
}

/** Writes interleaved samples at `to` and returns where they end. */
function encodeBlock(view, to, left, right, bits, gain) {
  for (let i = 0; i < left.length; i++) {
    for (const value of [left[i], right[i]]) {
      if (bits === 32) {
        view.setFloat32(to, value, true)
        to += 4
      } else if (bits === 24) {
        const word = Math.round(value * gain * 0x7fffff)
        view.setInt16(to, word, true)
        view.setInt8(to + 2, word >> 16)
        to += 3
      } else {
        // Triangular dither of one step either way. At full scale it may not go past the largest value.
        const word = Math.round(value * gain * 0x7fff + Math.random() - Math.random())
        view.setInt16(to, Math.max(-0x8000, Math.min(0x7fff, word)), true)
        to += 2
      }
    }
  }
  return to
}

/** Somewhere to build the ZIP: a file in private storage, which can pass 500 MB in Chrome, or else a Blob. */
async function openOutput() {
  if (globalThis.navigator?.storage?.getDirectory && globalThis.FileSystemFileHandle?.prototype.createWritable) {
    try {
      const root = await navigator.storage.getDirectory()
      const folder = await root.getDirectoryHandle(PACK_FOLDER, { create: true })
      await deleteOldPacks(folder)
      const name = `${crypto.randomUUID()}.zip`
      const handle = await folder.getFileHandle(name, { create: true })
      const writable = await handle.createWritable()
      return {
        write: (data, position) => writable.write({ type: 'write', position, data }),
        async finish() {
          await writable.close()
          return handle.getFile()
        },
        async discard() {
          // Best effort: what cannot be deleted now is deleted by a later export.
          await writable.abort().catch(() => {})
          await folder.removeEntry(name).catch(() => {})
        },
      }
    } catch (error) {
      console.warn('The stems could not be built on disk', error) // private windows may refuse this storage
    }
  }
  const parts = []
  return {
    async write(data, position) {
      parts.push({ position, data: new Blob([data]) }) // a copy: the buffer is used again
    },
    async finish() {
      parts.sort((a, b) => a.position - b.position)
      const file = new Blob(parts.map(({ data }) => data), { type: 'application/zip' })
      // Chrome reports that it had no room for a Blob only when the Blob is read.
      await file.slice(-22).arrayBuffer().catch(() => {
        throw Error('These stems are too large for this browser to put in one file.')
      })
      return file
    },
    async discard() {},
  }
}
