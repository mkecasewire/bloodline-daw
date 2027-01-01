// Exporting every track as its own file, together in one ZIP. Holds the audio of a few files at a time.
import { PACK_FOLDER, crcUpdate, deleteOldPacks, writeArchive } from './bundle.js'
import { Engine } from './engine.js'
import { createPool } from './stem-pool.js'
import { alloc, breathe, changesAt, chunks, followedRow, followsChords, isPlayed, mixPlan, planBpm, planLanesEnd, planSamples, planSeconds, roleFor, wholePlan } from './wasm.js'
import { broadcast, toFrame, wavHead, wavPlace } from './wav-place.js'
import { MAX_EXPORT_FRAMES, convertChannels, encodeFile, exportFilename, holdsFloats, partsAtRate } from './wav.js'

const BLOCK = 4096
// Blocks between pauses, and in one piece of a file: a few milliseconds of work.
const BLOCKS_PER_SLICE = 16
const HEADER_WORDS = 20
const MAX_TRACKS = 256
const GROUP = 1
const RETURN = 2
/** Which lane of a track holds its delay. */
const DELAY = 2
// The lane with the chords of the song, on the main track.
const HARMONY = 4
/** The shape of a motion that follows the sound of a track. */
const FOLLOW = 7
// -100 dB. What rings on below this is cut from the end of a whole song, as in the mix.
const SILENCE = 1e-5
// The switch of a compressor to hear what it follows.
const KEY_LISTEN = 9
// Sample ids from here on are the sounds of plugins.
const FIRST_RENDER = 2 ** 30
const MAX_TAIL_SECONDS = 300
// How long automation goes on after the last clip, as in the mix.
const LANES_TAIL_SECONDS = 30
// The effects of `catalog/` that treat a sum like its parts: equaliser, delay, reverb and stereo tool.
const ADDITIVE = new Set([1, 3, 4, 13])
const MAX_ZIP_BYTES = 0xfffffffe
const NOTE_NAME = 'About these stems.txt'
const TOO_LARGE = 'These stems are too large for one ZIP (over 4 GB). Choose MP3, FLAC, a shorter range or fewer bits.'
export const SCRATCH_FOLDER = 'bloodline-stems-tmp'
const SCRATCH_KEEP_MS = 60 * 60 * 1000
const WORKER_TIMEOUT_MS = 60_000

// A worker does not keep an engine that grew larger than this.
const LEAN_BYTES = 128 << 20

const encoder = new TextEncoder()

/**
 * Renders the tracks of a whole plan, before the volume and effects of the main track, into a ZIP of stereo files
 * of equal length.
 *
 * - `module` is the compiled engine.wasm and `rate` the sample rate of the files.
 * - `projectRate` is the rate at which the song plays. Like the mix, the stems are calculated at it and then converted, so that they add up.
 * - `saved` is the parsed JSON of `app_save`, for the names.
 * - `sample(id)` resolves to `{ rate, channels }`, or to nothing if the sample is missing. Workers keep the channels.
 * - `format` is that of `encodeFile`, and `rate` one that it can have. `bitrate` is for MP3, Opus and AAC. Files that are not WAV are
 *   encoded whole, a few at a time, because their size is only known afterwards.
 * - `bits` is 16 (with dither), 24 or 32 (float, only in WAV and AIFF). `range` is 'song', 'loop' or `[from, to]` in seconds.
 * - `clipsEnd` is the second where the last clip ends, which a plan does not say of frozen tracks.
 * - `tracks` is 'heard', which leaves out what mute and solo silence, or 'all'.
 * - `effects` false leaves out all effects, and the returns with them. Instruments, levels and automation stay.
 * - `groups` true adds a file for each group, in a folder of its own.
 * - `place` makes the files say where they belong: `{ markers, bpm, key, loop }`, as in `wavPlace`.
 * - `room`, `budget` and `start` are for making several files at once, see `createPool`. The files do not depend on them.
 * - `scratch` is an optional temporary store for the first pass so stems are rendered only once; defaults to OPFS.
 * - `workerTimeoutMs` is how long a silent worker may wait before it is stopped and named.
 *
 * Tracks are heard through their groups and through the returns that take their whole sound, such as the chains of a
 * rack. Every other return in use has a file too, so tracks and returns add up to the mix. `uneven` names the groups whose effects prevent that, and `bare` those whose plugins are heard only in the
 * group's own file. `plugins` says that tracks hold plugins although effects were to stay out, and
 * `frozen` that some are frozen with their effects.
 *
 * Resolves to the ZIP, its name, the gain applied to every file, the number of files and of missing samples.
 */
export async function exportStems(
  {
    module, rate, projectRate = rate, plan, saved, sample, format = 'wav', bits: wanted = 24, bitrate = 192000, range = 'song', clipsEnd = 0, tracks = 'heard', effects = true, groups = false, place = null,
    room = () => 1, budget = 0, start, scratch, workerTimeoutMs = WORKER_TIMEOUT_MS,
  },
  onProgress = () => {},
  signal,
) {
  signal?.throwIfAborted()
  if (![16, 24, 32].includes(wanted)) throw Error('Choose 16, 24 or 32 bits')
  const bits = wanted === 32 && !holdsFloats(format, wanted) ? 24 : wanted
  if (tracks !== 'heard' && tracks !== 'all') throw Error('Choose the tracks that are heard, or all of them')
  if (!(plan[0] === 2 || plan[0] === 3) || !wholePlan(plan)) throw Error('Stems need a whole plan, version 2 or 3')
  const [from, to] = span(plan, range)
  const base = Math.round(to * rate) - Math.round(from * rate)
  if (!(base > 0)) throw Error('There is nothing to export yet')
  // Where playback stops, and only what still rings goes on.
  const stopAt = (rate, base) => range === 'song' ? Math.max(base, Math.round(Math.min(planLanesEnd(plan), to + LANES_TAIL_SECONDS) * rate)) : base
  const stop = stopAt(rate, base)
  const ownRate = projectRate !== rate && partsAtRate(projectRate, rate) ? projectRate : rate
  const ownBase = ownRate === rate ? base : Math.round((to - from) * ownRate)
  const own = { rate: ownRate, base: ownBase, stop: stopAt(ownRate, ownBase) }
  const song = readSong(plan, saved.project.tracks)
  if (tracks === 'all') for (const track of song.tracks) track.row[3] = 1
  if (!effects) {
    for (const track of song.tracks) {
      track.devices = track.devices.filter(({ row }) => row[2] === 1)
      if (track.row[4]) track.clips = []
    }
  }
  song.routes = findRoutes(song)
  if (!effects) {
    // One way through a rack: without their effects, its chains would only be louder together.
    for (const track of song.tracks) {
      const one = track.sends.find(({ to }) => song.routes.has(to))
      track.sends = track.sends.filter((send) => send === one || !song.routes.has(send.to))
    }
  }
  const stems = listStems(song, lateTracks(song, () => new Engine(module, ownRate)), { effects, groups, extension: exportFilename('', format).split('.').pop() })
  if (!stems.length) throw Error('No track can be heard, so there are no stems to export')
  const uneven = unevenGroups(song, stems)
  const bare = song.tracks.filter((track) => track.row[4] === GROUP && track.row[3] && track.clips.length).map(({ name }) => name)
  const baked = (test) => !effects && song.tracks.some((track) => track.row[3] && track.clips.some((clip) => test(track, clip)))
  const plugins = baked((_, clip) => clip[1] >= FIRST_RENDER)
  const freezes = new Map(saved.project.tracks.map(({ id, frozen }) => [id, frozen?.sample]))
  const frozen = baked((track, clip) => clip[1] === freezes.get(track.row[0]))

  const first = toFrame(from, rate)
  /** What goes on either side of the audio of a stem. It is as large for all. */
  const chunksOf = (name) => place
    ? { before: broadcast(`${saved.project.name} - ${name}`, first), after: wavPlace({ rate, start: first, frames, signature: plan[2], ...place }) } : {}
  const fileSize = () => {
    const { before, after } = chunksOf('')
    const size = frames * 2 * (bits / 8)
    return wavHead({ rate, bits, size, frames, before }).length + size + (after?.length ?? 0)
  }
  // Effects and notes may ring on after the end of a whole song. The first pass finds out for how long.
  let frames = range === 'song' && clipsEnd > 0 ? Math.min(base, Math.max(1, Math.round(clipsEnd * rate))) : base
  // Refused before any work. The names and the note, which hardly weigh anything, are counted below.
  if ((format === 'wav' || format === 'aiff') && stems.length * fileSize() > MAX_ZIP_BYTES) throw Error(TOO_LARGE)
  if (format !== 'wav' && frames > MAX_EXPORT_FRAMES) throw Error('The arrangement is too long to export')

  const missing = new Set()
  const scans = range === 'song' || bits !== 32
  // How much of each pass over each stem is done, from 0 to 1.
  const parts = new Float64Array(stems.length * (scans ? 2 : 1))
  let reported = 0

  /** Reports a part of one pass over one stem. */
  function report(i, part) {
    // One that is made again has got further before.
    parts[i] = Math.max(parts[i], part)
    const now = Math.min(1, parts.reduce((sum, x) => sum + x, 0) / parts.length)
    // Nothing moves while the end of a song rings on.
    if (now > reported) onProgress((reported = now))
  }

  const shape = { module, rate, bits, from, base, stop, own, rings: range === 'song' }
  const pool = createPool({ song: shape, here: createRenderer({ ...shape, sample, signal }), sample, room, budget, start, timeoutMs: workerTimeoutMs })
  const weigh = weights(saved, own.rate, own.stop)

  /** One pass over a stem, for which it holds `more` bytes than its recordings. `work` gets a renderer, the stem and a function for its progress. */
  async function pass(i, first, work, getExtra, more = 0) {
    const words = stems[i].plan()
    const result = await pool.run(weigh(words) + more, (hand) => {
      const extra = typeof getExtra === 'function' ? getExtra() : (getExtra ?? {})
      return work(hand, { track: stems[i].track, words: words.slice(), ...extra }, (part) => report(first + i, part))
    })
    signal?.throwIfAborted()
    for (const id of result.missing) missing.add(id)
    report(first + i, 1)
    return result
  }

  const halt = () => pool.stop()
  signal?.addEventListener('abort', halt)
  // Stops the export at once, though workers no longer answer.
  const aborted = new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason), { once: true }))
  aborted.catch(() => {})
  let output = null
  let temp = null
  try {
    return await Promise.race([aborted, finish()])
  } catch (error) {
    pool.stop()
    await output?.discard()
    if (error?.name === 'QuotaExceededError') {
      throw Error('There is not enough storage space for these stems. Free some disk space and try again.')
    }
    throw error
  } finally {
    pool.stop()
    await temp?.discard()
  }

  async function writeFromCache(i, cachedFrames, { frames, gain, before, after }, progress, put) {
    const reader = await temp?.openRead(i)
    if (!reader) return null
    const header = wavHead({ rate, bits, size: frames * 2 * (bits / 8), frames, before, after: after?.length })
    await put(header, 0)
    let crc = crcUpdate(0xffffffff, header)
    let written = header.length
    const chunkFrames = BLOCK * BLOCKS_PER_SLICE
    const bytesPerFrame = 2 * (bits / 8)
    const outBytes = new Uint8Array(chunkFrames * bytesPerFrame)
    const outView = new DataView(outBytes.buffer)
    const zeros = new Uint8Array(chunkFrames * bytesPerFrame)
    try {
      let at = 0
      const fromCache = Math.min(frames, cachedFrames)
      while (at < fromCache) {
        signal?.throwIfAborted()
        const count = Math.min(chunkFrames, fromCache - at)
        const raw = await reader.read(at * 8, count * 8)
        let piece
        if (bits === 32) {
          piece = raw
        } else {
          const samples = new Float32Array(raw.buffer, raw.byteOffset, count * 2)
          const used = encodeInterleavedBlock(outView, samples, bits, gain)
          piece = outBytes.subarray(0, used)
        }
        crc = crcUpdate(crc, piece)
        await put(piece, written)
        written += piece.length
        at += count
        progress(at / frames)
        await breathe()
        signal?.throwIfAborted()
      }
      while (at < frames) {
        signal?.throwIfAborted()
        const count = Math.min(chunkFrames, frames - at)
        const piece = zeros.subarray(0, count * bytesPerFrame)
        crc = crcUpdate(crc, piece)
        await put(piece, written)
        written += piece.length
        at += count
        progress(at / frames)
        await breathe()
        signal?.throwIfAborted()
      }
      if (after?.length) {
        crc = crcUpdate(crc, after)
        await put(after, written)
      }
      return crc
    } finally {
      await reader.close?.().catch(() => {})
      await temp?.remove(i).catch(() => {})
    }
  }

  async function hasRoomForScratch() {
    if (!globalThis.navigator?.storage?.estimate) return true
    try {
      const { quota = 0, usage = 0 } = await navigator.storage.estimate()
      if (!(quota > 0)) return true
      const estScratch = stems.length * stop * 8
      const estZip = stems.length * wavHead({ rate, bits, size: stop * 2 * (bits / 8), frames: stop }).length + stems.length * stop * 2 * (bits / 8)
      return quota - usage > (estScratch + estZip) * 1.25 + 16 * 1024 * 1024
    } catch {
      return true
    }
  }

  async function finish() {
    // The highest peak, and the end of the last sound of a whole song.
    let peak = 0
    const cached = new Map()
    let scratchFull = false
    if (scans) {
      if (scratch === null) {
        temp = null
      } else if (scratch) {
        temp = scratch
      } else if (await hasRoomForScratch()) {
        temp = await openScratch()
      }
      const found = await Promise.all(stems.map((_, i) => {
        const getExtra = () => (temp && !scratchFull ? { cache: temp.spec(i) } : {})
        return pass(i, 0, (hand, stem, progress) => hand.scan(stem, progress), getExtra).then(async (one) => {
          if (one.quota && !scratchFull) {
            scratchFull = true
            cached.clear()
            await temp?.discard()
          } else if (one.cached && !scratchFull) {
            cached.set(i, one.cachedFrames)
          }
          return one
        })
      }))
      for (const one of found) {
        peak = Math.max(peak, one.peak)
        frames = Math.max(frames, one.frames)
      }
    }
    // Integers cannot go past full scale. One gain for all keeps the balance between the stems.
    const gain = bits === 32 ? 1 : 1 / Math.max(1, peak)
    const writes = scans ? stems.length : 0
    const encoded = format === 'wav' ? null : await Promise.all(stems.map(async (_, i) => {
      const extra = { frames, gain, format, bits, bitrate, place: place && { rate, start: first, frames, signature: plan[2], ...place } }
      const as = () => (!scratchFull && cached.has(i) ? { ...extra, cache: temp.spec(i) } : extra)
      // Twice its sound: the audio, and what the encoder makes of it.
      const { blob } = await pass(i, writes, (hand, stem, progress) => hand.encode(stem, as(), progress), null, frames * 16)
      await temp?.remove(i)
      return blob
    }))
    const size = fileSize()
    const note = encoder.encode(describe({ plan, saved, song, rate, bits, range, from, to, tracks, effects, stems, gain, uneven, bare, plugins, frozen, format, bitrate }))
    // The ZIP writer takes one character for each byte of a name.
    const entries = [
      { name: NOTE_NAME, size: note.length, chunks: () => [note] },
      ...stems.map((stem, i) => (encoded ? { name: String.fromCharCode(...encoder.encode(stem.file)), size: encoded[i].size, chunks: () => read(encoded[i]) } : {
        name: String.fromCharCode(...encoder.encode(stem.file)),
        size,
        async write(put) {
          const extra = chunksOf(stem.track)
          if (!scratchFull && cached.has(i)) {
            const crc = await writeFromCache(i, cached.get(i), { frames, gain, ...extra }, (part) => report(writes + i, part), put)
            if (crc !== null) {
              report(writes + i, 1)
              return crc
            }
          }
          return (await pass(i, writes, (hand, one, progress) => hand.write(one, { frames, gain, ...extra }, progress, put))).crc
        },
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

    const buildZip = async () => {
      output = await openOutput()
      if (signal?.aborted) await output.discard()
      signal?.throwIfAborted()
      await writeArchive(entries, totalSize, async (data, position) => {
        signal?.throwIfAborted()
        // Flag bit 11 of a local header: the name is UTF-8. The writer copies the flags to its directory afterwards.
        if (headers.has(position)) data[7] |= 0x08
        await output.write(data, position)
      })
      return output.finish()
    }

    let file
    try {
      file = await buildZip()
    } catch (error) {
      if (error?.name !== 'QuotaExceededError' || scratchFull || !cached.size) throw error
      scratchFull = true
      cached.clear()
      await output?.discard()
      await temp?.discard()
      file = await buildZip()
    }
    signal?.throwIfAborted()
    pool.stop()
    await temp?.discard()
    return { file, name: `${fileName(saved.project.name)} stems.zip`, gain, count: stems.length, missing: missing.size, uneven, bare, plugins, frozen }
  }
}
/** Make individual 32-bit WAVs for the muted copies beside MIDI tracks in a Live set. */
export function liveStems({ module, rate, plan, saved, sample, signal }) {
  const base = Math.round(planSeconds(plan) * rate)
  if (!wholePlan(plan) || !(base > 0)) throw Error('The recording needs the whole song.')
  const song = readSong(plan, saved.project.tracks)
  for (const track of song.tracks) track.row[3] = 1
  song.routes = findRoutes(song)
  const stems = listStems(song, lateTracks(song, () => new Engine(module, rate)), { effects: true, groups: false })
  const renderer = createRenderer({ module, rate, bits: 32, from: 0, base, stop: base, rings: true, sample, signal, lean: true })
  return async (id) => {
    const stem = stems.find((s) => s.id === id)
    if (!stem) throw Error('Could not find a track for the Live set.')
    const one = { track: stem.track, words: stem.plan() }
    const { frames: end, missing } = await renderer.scan(one, () => {})
    const frames = Math.max(base, end)
    if (missing.length) throw Error(`Recording missing on “${stem.track}”`)
    if (frames * 8 + 44 >= MAX_ZIP_BYTES) throw Error(TOO_LARGE)
    const parts = []
    await renderer.write(one, { frames, gain: 1 }, () => {}, (part) => parts.push(new Blob([part])))
    return { blob: new Blob(parts, { type: 'audio/wav' }), frames, rate }
  }
}

/** How many bytes of recordings a plan makes the engine hold, from the frames that the project knows. */
function weights(saved, rate, frames) {
  const known = new Map([...(saved.samples ?? []), ...(saved.renders ?? [])].map(({ id, frames, rate: own = rate, channels = 2 }) => [id, (frames * rate / own) * 4 * channels]))
  // The sound of a plugin or a frozen track is about as long as the song.
  return (words) => planSamples(words).reduce((sum, id) => sum + (known.get(id) || frames * 8), 0)
}

/**
 * Renders stems from second `from` for `base` frames, one at a time. If the song `rings` it is stopped after `stop` frames and may
 * go on for a while. `own` has the same three numbers at the rate at which the engine plays, if that is another. `sample(id)` resolves to `{ rate, channels }`, or to nothing if the sample is missing. With `lean`, memory
 * that a large stem needed is let go afterwards.
 *
 * A stem is `{ track, words }`, its name and its plan. Both ways resolve to an object with the ids of `missing` samples.
 */
export function createRenderer({ module, rate, bits, from, base, stop, own = { rate, base, stop }, rings, sample, signal, lean = false }) {
  const longest = rings ? base + MAX_TAIL_SECONDS * rate : base
  let engine = new Engine(module, own.rate)
  // Brings what the engine plays to the rate of the file.
  let down = null
  let missing = []

  async function pause() {
    await breathe()
    signal?.throwIfAborted()
  }

  /** Leaves the engine playing one stem from the start of the range, holding only that stem's samples. */
  async function prepare({ track, words }) {
    missing = []
    down?.close()
    down = null
    // A new handle forgets the samples and the position of the stem before.
    engine.x.bl_close(engine.handle)
    if (lean && engine.x.memory.buffer.byteLength > LEAN_BYTES) engine = new Engine(module, own.rate)
    else engine.handle = engine.x.bl_open(own.rate)
    for (const id of planSamples(words)) {
      const found = await sample(id)
      signal?.throwIfAborted()
      if (!found) {
        missing.push(id)
        continue
      }
      const channels = await convertChannels(engine.x, found.channels, found.rate, own.rate, signal)
      if (!engine.begin(id, channels.length, channels[0].length)) throw Error(`"${track}" holds too much audio to export`)
      for (const { at, parts } of chunks(channels)) {
        engine.write(id, at, parts)
        await pause()
      }
    }
    const code = engine.plan(words)
    if (code) throw Error(`The engine refused "${track}" (code ${code})`)
    if (!engine.x.bl_play(engine.handle, from)) throw Error('The engine refused the range')
    // Effects may work a little behind the timeline. Leaving that out keeps the files together.
    for (let early = engine.x.bl_latency(engine.handle); early > 0; early -= BLOCK) engine.render(Math.min(BLOCK, early))
    if (own.rate !== rate) down = openDown(engine, { rate, longest, own, rings })
  }

  /** Renders up to `limit` and calls `use(left, right, at)` for each block. Returns the frames rendered. */
  function renderSlice(at, limit, use) {
    const end = Math.min(limit, at + BLOCK * BLOCKS_PER_SLICE)
    for (let i = at; down && i < end; i += BLOCK) {
      const size = Math.min(BLOCK, end - i)
      down.read(size)
      use(down.left, down.right, i)
    }
    for (let i = at; !down && i < end;) {
      const size = Math.min(BLOCK, (i < stop ? Math.min(end, stop) : end) - i)
      engine.render(size)
      use(engine.left, engine.right, i)
      i += size
      // A whole song stops where the mix does, and rings on.
      if (rings && i === stop) engine.x.bl_stop(engine.handle)
    }
    return end - at
  }

  return {
    /** Finds the highest `peak`, and how many `frames` it takes to the last sound. */
    async scan(stem, report) {
      let peak = 0
      let frames = 0
      let cachedFrames = 0
      let quota = false
      let writer = stem.cache ? await openScratchWriter(stem.cache).catch((error) => {
        if (error?.name === 'QuotaExceededError') quota = true
        return null
      }) : null
      const inter = writer ? new Float32Array(BLOCK * BLOCKS_PER_SLICE * 2) : null
      await prepare(stem)
      try {
        for (let at = 0; at < stop || (at < longest && (down ? down.rings(at) : engine.x.bl_ringing(engine.handle)));) {
          let packed = 0
          at += renderSlice(at, at < stop ? stop : longest, (left, right, start) => {
            for (let i = 0; i < left.length; i++) {
              const l = left[i]
              const r = right[i]
              const level = Math.max(Math.abs(l), Math.abs(r))
              peak = Math.max(peak, level)
              if (level > SILENCE && start + i >= frames) frames = start + i + 1
              if (writer) {
                inter[packed++] = l
                inter[packed++] = r
              }
            }
          })
          if (writer && packed > 0) {
            try {
              const bytes = new Uint8Array(inter.buffer, 0, packed * 4)
              await writer.write(bytes)
              cachedFrames += packed / 2
            } catch (error) {
              if (error?.name === 'QuotaExceededError') quota = true
              await writer.discard?.().catch(() => {})
              writer = null
              cachedFrames = 0
            }
          }
          report(Math.min(at, base) / base)
          await pause()
        }
        if (writer) {
          try {
            await writer.finish()
          } catch (error) {
            if (error?.name === 'QuotaExceededError') quota = true
            await writer.discard?.().catch(() => {})
            writer = null
            cachedFrames = 0
          }
        }
      } catch (error) {
        if (writer) await writer.discard?.().catch(() => {})
        throw error
      }
      return { peak, frames, missing, cached: Boolean(writer), cachedFrames, quota }
    },

    /** Makes a WAV file of so many `frames`, turned down by `gain` and with chunks `before` and `after` its audio, with `put(bytes, at)`. `crc` is its checksum. */
    async write(stem, { frames, gain, before, after }, report, put) {
      const header = wavHead({ rate, bits, size: frames * 2 * (bits / 8), frames, before, after: after?.length })
      await put(header, 0)
      let crc = crcUpdate(0xffffffff, header)
      let written = header.length
      await prepare(stem)
      const bytes = new Uint8Array(BLOCK * BLOCKS_PER_SLICE * 2 * (bits / 8))
      const view = new DataView(bytes.buffer)
      for (let at = 0; at < frames;) {
        let used = 0
        at += renderSlice(at, frames, (left, right) => (used = encodeBlock(view, used, left, right, bits, gain)))
        const piece = bytes.subarray(0, used)
        crc = crcUpdate(crc, piece)
        await put(piece, written)
        written += used
        report(at / frames)
        await pause()
      }
      if (after?.length) {
        crc = crcUpdate(crc, after)
        await put(after, written)
      }
      return { crc, missing }
    },

    /** Makes a file in another format, with what `encodeFile` takes. `cache` is where `scan` kept the sound. Resolves to a `blob`. */
    async encode(stem, { frames, gain, cache, ...as }, report) {
      const blocks = []
      let kept = 0
      const keep = (left, right) => {
        blocks.push([left, right])
        kept += left.length
      }
      missing = []
      const file = await readScratch(cache)
      if (file) {
        while (kept < Math.min(frames, file.size / 8)) {
          const sound = new Float32Array(await file.slice(kept * 8, (kept + Math.min(BLOCK * BLOCKS_PER_SLICE, frames - kept)) * 8).arrayBuffer())
          for (let at = 0; at < sound.length; at += 2 * BLOCK) {
            const sides = [0, 1].map(() => new Float32Array(Math.min(BLOCK, sound.length / 2 - at / 2)))
            for (let i = 0; i < sides[0].length; i++) {
              sides[0][i] = sound[at + 2 * i]
              sides[1][i] = sound[at + 2 * i + 1]
            }
            keep(...sides)
          }
          report(kept / frames / 2)
          await pause()
        }
      } else {
        await prepare(stem)
        while (kept < frames) {
          renderSlice(kept, frames, (left, right) => keep(left.slice(), right.slice()))
          report(kept / frames / 2)
          await pause()
        }
      }
      // What is shorter than the others is silent from there on.
      while (kept < frames) keep(...[0, 1].map(() => new Float32Array(Math.min(BLOCK, frames - kept))))
      const { parts, mime } = await encodeFile(engine.x, { blocks, frames, peak: 1 / gain }, rate, { ...as, bits }, (part) => report(0.5 + part / 2), signal)
      return { blob: new Blob(parts, { type: mime }), missing }
    },
  }
}

/**
 * Converts what an engine plays from `own.rate` to `rate` while it plays, with the filter that the mix goes through. Like the mix, a
 * range is silent outside. `left` and `right` hold what `read` made.
 */
function openDown(engine, { rate, longest, own, rings }) {
  const { x } = engine
  const total = rings ? Math.ceil((longest * own.rate) / rate) + 1 : own.base
  const handle = x.bl_resample_open(own.rate, rate, BigInt(total), 2, 0)
  if (!handle) throw Error(`Sound cannot go from ${own.rate} to ${rate} Hz`)
  const out = [alloc(x, BLOCK * 4), alloc(x, BLOCK * 4)]
  // The frames that the engine has played, how many of its last block are still to convert, and where the last sound ended.
  let played = 0
  let left = 0
  let sounded = 0

  /** Hands over the next frames. False at the end. */
  function feed() {
    if (!left) {
      left = Math.min(BLOCK, (played < own.stop ? own.stop : total) - played)
      if (!left) return false
      if (rings && x.bl_ringing(engine.handle)) sounded = played + left
      engine.render(left)
      played += left
      // A whole song stops where the mix does, and rings on.
      if (rings && played === own.stop) x.bl_stop(engine.handle)
    }
    const at = 4 * (engine.left.length - left)
    const fed = Number(x.bl_resample_feed(handle, engine.leftPtr + at, left, engine.rightPtr + at, left))
    left -= fed
    return fed > 0
  }

  return {
    left: null,
    right: null,
    read(count) {
      let done = 0
      for (let got = 1; done < count && (got || feed()); done += got) {
        got = Number(x.bl_resample_read(handle, out[0] + 4 * done, count - done, out[1] + 4 * done, count - done))
      }
      ;[this.left, this.right] = out.map((ptr) => new Float32Array(x.memory.buffer, ptr, count))
      // Rounding can leave the last frame silent.
      this.left.fill(0, done)
      this.right.fill(0, done)
    },
    /** Whether there is sound from frame `at` of the file on. The engine is a little ahead. */
    rings: (at) => !!x.bl_ringing(engine.handle) || (at * own.rate) / rate < sounded,
    close() {
      for (const ptr of out) x.blood_free(ptr, BLOCK * 4)
      x.bl_resample_close(handle)
    },
  }
}

/** The sound of a stem that `openScratchWriter` kept, or null. */
async function readScratch(spec) {
  if (!spec?.name) return null
  try {
    const base = await (await navigator.storage.getDirectory()).getDirectoryHandle(spec.folder)
    return await (await (await base.getDirectoryHandle(spec.run)).getFileHandle(spec.name)).getFile()
  } catch {
    return null
  }
}

async function* read(blob) {
  const size = 1 << 20
  for (let at = 0; at < blob.size; at += size) yield new Uint8Array(await blob.slice(at, at + size).arrayBuffer())
}

function span(plan, range) {
  if (range === 'song') return [0, planSeconds(plan)]
  const [from, to] = range === 'loop' ? [plan[5], plan[6]] : range
  if (!(from >= 0 && to > from && to < Infinity)) {
    throw Error(range === 'loop' ? 'Set a loop first' : 'Select some time first')
  }
  return [from, to]
}

// What the lanes of a plan move, by their first number: 3 is the wheels of a track, 5 the level of a clip and
// 6 what a note does on its own. Those of the launcher's cells, 4 and 7, are not in a mix.
const laneLists = (tracks, devices, sends, clips, notes) => [tracks, devices, sends, tracks, [], clips, notes]

/** Takes a plan apart, so that parts can be left out. Every track holds what belongs to it; the main track is dropped. */
function readSong(plan, named) {
  const words = mixPlan(plan)
  let at = HEADER_WORDS
  const take = (count) => words.slice(at, (at += count))
  const rows = (count, size) => Array.from({ length: count }, () => take(size))
  const names = new Map(named.map(({ id, name }) => [id, name]))

  const tracks = rows(words[8], 6).map((row) => (
    { row, name: names.get(row[0]) ?? 'Track', group: null, devices: [], follows: [], sends: [], clips: [], notes: [] }))
  for (const track of tracks) track.group = tracks[track.row[5]] ?? null
  const devices = rows(words[9], 6).map((row) => ({ row }))
  for (const device of devices) device.params = take(device.row[4])
  for (const device of devices) device.samples = take(device.row[5])
  for (const device of devices) {
    // The track whose sound controls the effect, or whose notes play it.
    device.key = tracks[followedRow(device.row)] ?? null
    tracks[device.row[1]]?.devices.push(device)
  }
  // Those before the fader count from the number of tracks.
  const sends = rows(words[12], 4).map((row) => ({ row, to: tracks[row[2] % tracks.length], before: row[2] >= tracks.length }))
  for (const send of sends) tracks[send.row[1]].sends.push(send)
  // On a group or return, a clip stands in for what reaches it, with a plugin applied.
  const clips = rows(words[15], 9)
  for (const clip of clips) tracks[clip[0]]?.clips.push(clip)
  const counts = take(tracks.length)
  for (const [i, track] of tracks.entries()) track.notes = rows(counts[i], 4)
  const listed = laneLists(tracks, devices, sends, clips, tracks.flatMap((track) => track.notes))
  const lanes = rows(words[17], 4).map((row) => (
    { row, target: row[0] === 0 && row[2] === HARMONY ? HARMONY : listed[row[0]][row[1]] }))
  for (const lane of lanes) lane.points = take(2 * lane.row[3])
  const motions = []
  // The changes of the tempo and signature come last, with the tuning.
  const changes = changesAt(words)
  while (at < changes) {
    const row = take(8)
    // With 3 a device moves from the start of each note.
    const target = [tracks, devices, sends, devices][row[0]][row[1]]
    const steps = take(row[7])
    // The track whose sound moves it.
    const key = row[3] === FOLLOW ? tracks[Math.floor(row[6] / 2)] : null
    motions.push({ row, target, steps, key })
    const strip = row[0] ? tracks[target.row[1]] : target
    if (key && strip) strip.follows.push(key)
  }
  return { head: words.slice(0, HEADER_WORDS), tracks, lanes, motions, changes: words.slice(changes) }
}

/**
 * The plan of a song in which only the tracks in `playing` have their clips, notes and recordings. All returns outside
 * `through` are silent. With `open`, a return, only what goes through that one reaches the main track. Those in `away`
 * play for the effects that follow them, without being heard.
 */
function writeSong({ head, tracks: listed, lanes, motions, changes }, playing, through, open = null, away = new Set()) {
  // A silent group takes what would go straight to the main track, but not what goes to a return.
  const hush = { row: [0, 1, 0, 0, 1], group: null, devices: [], sends: [], clips: [], notes: [] }
  const tracks = open || away.size ? [hush, ...listed] : listed
  // Other returns on the way to that one, or to what is followed. They are heard only there.
  const relays = new Set(listed.filter((track) => track.row[4] === RETURN && track !== open && (away.has(track) || (open && pathTo(track, open).length))))
  // Everything else stays in place without a sound, so that delays and automation are the same in every stem.
  const devices = tracks.flatMap((track) => track.devices)
  const sends = tracks.flatMap((track) => track.sends)
  // What else plays may not come along on the way of this file to the main track.
  const cut = new Set(tracks.filter((track) => !through.has(track)).flatMap((track) => track.sends).filter(({ to }) => to !== open && to.row[4] === RETURN && through.has(to)))
  const places = [tracks, devices, sends, devices].map((list) => new Map(list.map((x, i) => [x, i])))
  const [place] = places
  const outOf = (track) => {
    const { row, group } = track
    if (relays.has(track) || away.has(track) || (open && !group && track !== hush && row[4] !== RETURN)) return 0
    return group ? place.get(group) : tracks.length
  }
  // Below 0 for a track that may not be heard through the effect.
  const roleOf = ({ row, key }) => (key ? roleFor(row, place.get(key)) : row[2])
  const sounds = (track) => (track.row[4] === RETURN && !through.has(track) && !relays.has(track) ? 0 : track.row[3])
  const having = tracks.map((track) => (playing.includes(track) ? track : hush))
  const known = ({ row, target }) => places[row[0]].has(target) && !cut.has(target)
  const heard = having.flatMap((track) => track.clips)
  const clips = having.flatMap((track, i) => track.clips.map((clip) => [i, ...clip.subarray(1)]))
  const rowsOf = laneLists(tracks, devices, sends, heard, having.flatMap((track) => track.notes)).map((list) => new Map(list.map((x, i) => [x, i])))
  // A clip that is left out takes its line along.
  if (devices.some(({ row }) => followsChords(row))) rowsOf[0].set(HARMONY, tracks.length)
  const kept = lanes.filter(({ row, target }) => rowsOf[row[0]].has(target) && !cut.has(target))
  const notes = having.map((track) => track.notes)
  const body = [
    ...tracks.map((track) => [...track.row.slice(0, 3), sounds(track), track.row[4], outOf(track)]),
    ...tracks.flatMap((track, i) => track.devices.map((device) => [device.row[0], i, roleOf(device), ...device.row.subarray(3)])),
    ...devices.map(({ params }) => params),
    ...tracks.flatMap((track, i) => track.devices.map(({ samples }) => (having[i] === track ? samples : samples.map(() => 0)))),
    ...tracks.flatMap((track, i) => track.sends.map((send) => [send.row[0], i, place.get(send.to) + (send.before ? tracks.length : 0), cut.has(send) ? 0 : send.row[3]])),
    ...clips,
    notes.map((list) => list.length),
    ...notes.flat(),
    ...kept.map(({ row, target }) => [row[0], rowsOf[row[0]].get(target), row[2], row[3]]),
    ...kept.map(({ points }) => points),
    ...motions.filter(known).flatMap(({ row, target, steps, key }) => [
      [row[0], places[row[0]].get(target), ...row.subarray(2, 6), key ? 2 * place.get(key) + (row[6] % 2) : row[6], row[7]], steps,
    ]),
    changes,
  ]
  const sum = (list, count) => list.reduce((total, x) => total + count(x), 0)
  const header = head.slice()
  header[7] = 1 // the volume of the main track
  header[8] = tracks.length
  header[9] = devices.length
  header[10] = sum(devices, ({ params }) => params.length)
  header[11] = sum(devices, ({ samples }) => samples.length)
  header[12] = sends.length
  header[15] = clips.length
  header[16] = sum(notes, (list) => list.length)
  header[17] = kept.length
  header[18] = sum(kept, ({ points }) => points.length / 2)
  const words = new Float64Array(HEADER_WORDS + sum(body, (row) => row.length))
  words.set(header)
  let at = HEADER_WORDS
  for (const row of body) {
    words.set(row, at)
    at += row.length
  }
  return words
}

/**
 * All that the sound of a track goes through on its way to a group around it or to a return, by whatever sends. The group
 * is part of it, the return is not. Empty if it does not get there. `blocked` tells where a sound that is made ahead of
 * playback takes the place of all that comes in.
 */
function pathTo(track, bus, blocked = () => false) {
  const leads = new Map()
  const walk = (step) => {
    if (step === bus) return true
    if (!leads.has(step)) {
      leads.set(step, false)
      if (step === track || !blocked(step)) {
        const next = [...(step.group ? [step.group] : []), ...step.sends.map(({ to }) => to)]
        leads.set(step, next.map(walk).includes(true))
      }
    }
    return leads.get(step)
  }
  if (!walk(track)) return []
  const steps = [...leads.keys()].filter((step) => leads.get(step))
  return bus.row[4] === RETURN ? steps : [...steps, bus]
}

const hasSound = ({ clips, notes }) => clips.length > 0 || notes.length > 0

/** Tells whether a fader or a send, turned to `gain`, stays closed for the whole song. */
function shutIn({ lanes, motions }) {
  const moved = new Set([...lanes, ...motions].filter(({ row }) => (row[0] === 0 || row[0] === 2) && row[2] === 0).map(({ target }) => target))
  return (x, gain) => gain === 0 && !moved.has(x)
}

/**
 * The returns that only take on what others send before a closed fader, as the chains of a rack on a group do. What is sent
 * there is heard nowhere else, so it belongs in the files of its tracks. A sound made ahead of playback cannot be told
 * apart like that and keeps the return a file of its own.
 */
function findRoutes(song) {
  const { tracks } = song
  const shut = shutIn(song)
  return new Set(tracks.filter((track) => {
    if (track.row[4] !== RETURN || hasSound(track)) return false
    const from = tracks.filter(({ row }) => row[3]).flatMap((x) => x.sends.filter((send) => send.to === track && !shut(send, send.row[3])).map(({ before }) => before && shut(x, x.row[1])))
    return from.length > 0 && !from.includes(false)
  }))
}

/** The returns whose plugins were rendered ahead, each with the names of the tracks that are heard only there: `[return, names]`. */
function takenOver(song) {
  const { tracks, routes } = song
  const shut = shutIn(song)
  // Whether what comes into a strip gets out without a return that has a file of its own.
  const gets = (x, seen = new Set()) => {
    if (seen.has(x)) return false
    seen.add(x)
    const open = !shut(x, x.row[1])
    return (open && (!x.group || gets(x.group, seen)))
      || x.sends.some((send) => routes.has(send.to) && !shut(send, send.row[3]) && (send.before || open) && gets(send.to, seen))
  }
  const silent = tracks.filter((track) => track.row[4] === 0 && track.row[3] && hasSound(track) && !gets(track))
  return tracks.filter((bus) => bus.row[4] === RETURN && bus.row[3] && hasSound(bus))
    .map((bus) => [bus.name, silent.filter((track) => pathTo(track, bus).length).map(({ name }) => name)])
    .filter(([, names]) => names.length)
}

/** All that sound goes through from `strips` on, without the returns that have files of their own. */
function carriedBy({ routes }, strips) {
  const through = new Set(strips)
  for (const strip of through) {
    if (strip.group) through.add(strip.group)
    for (const { to } of strip.sends) if (routes.has(to)) through.add(to)
  }
  return through
}

/** What has to play for a track, group or return to sound as in the mix. */
function sources({ tracks }, bus) {
  // Its own clips, or those that stand in for all that reaches it.
  if (hasSound(bus)) return [bus]
  return tracks.filter((track) => {
    if (!track.row[3] || !hasSound(track)) return false
    return pathTo(track, bus, hasSound).length > 0
  })
}

/**
 * Finds what the effects and motions follow that `playing` is heard through. `extra` has to play too, and `away` are those of them
 * to keep from being heard. `uneven` names the tracks and groups that follow something this file cannot hold whole.
 */
function followed(song, playing, bus, through) {
  const active = new Set([...(bus ? playing.flatMap((track) => pathTo(track, bus)) : []), ...through])
  const extra = new Set()
  const plays = new Set()
  const uneven = new Set()
  // Grows on the way: what is followed may follow something itself.
  const queue = [...active]
  for (const strip of queue) {
    for (const key of [...strip.devices.map((device) => device.key), ...strip.follows]) {
      if (!key || extra.has(key)) continue
      for (const track of sources(song, key)) {
        if (playing.includes(track)) continue
        const path = pathTo(track, key)
        if (path.some((step) => active.has(step))) {
          uneven.add(strip.name)
          continue
        }
        plays.add(track)
        for (const step of path) {
          if (!extra.has(step)) queue.push(step)
          extra.add(step)
        }
      }
      if (!active.has(key) && !extra.has(key)) {
        extra.add(key)
        queue.push(key)
      }
    }
  }
  const away = new Set([...extra].filter(({ row, group, sends }) => (row[4] === RETURN ? sends.length > 0 : !extra.has(group))))
  return { plays: [...plays], away, uneven }
}

/**
 * The tracks that others may wait for, silent or not: those whose effects are late, such as a limiter, and those that are
 * themselves heard earlier or later.
 */
function lateTracks({ tracks, lanes }, open) {
  let engine
  const known = new Map()
  const isLate = ({ row, params, samples }) => {
    const key = [row[3], ...params].join()
    if (!known.has(key)) {
      engine ??= open()
      // A song of one track with this effect.
      const plan = Float64Array.from([
        2, 120, 4, 0, 0, 0, 0, 1, 1, 1, params.length, samples.length, 0, 1, 1, 0, 0, 0, 0, 0,
        1, 1, 0, 1, 0, 1, 2, 0, 0, row[3], params.length, samples.length, ...params, ...samples.map(() => 0), 0,
      ])
      // An effect that is refused on its own is kept too.
      known.set(key, engine.plan(plan) !== 0 || engine.x.bl_latency(engine.handle) > 0)
    }
    return known.get(key)
  }
  const moved = new Set(lanes.filter(({ row }) => row[0] === 0 && row[2] === DELAY).map(({ target }) => target))
  return tracks.filter((track) => moved.has(track) || track.devices.some((device) => device.row[2] !== 1 && isLate(device)))
}

/**
 * The song with `needed` and all that their sound reaches or their effects follow. The engine works on every strip of a
 * plan, silent or not, which takes most of the time in a song of many tracks.
 */
function only(song, needed) {
  const kept = new Set(needed)
  for (const track of kept) {
    if (track.group) kept.add(track.group)
    for (const { to } of track.sends) kept.add(to)
    for (const key of [...track.devices.map((device) => device.key), ...track.follows]) if (key) kept.add(key)
  }
  return { ...song, tracks: song.tracks.filter((track) => kept.has(track)) }
}

/** The files to write, each with its name and its plan. */
function listStems(song, late, { effects, groups, extension = 'wav' }) {
  const digits = Math.max(2, String(song.tracks.length).length)
  const stems = []
  for (const [i, track] of song.tracks.entries()) {
    const kind = track.row[4]
    if (!track.row[3] || (kind === GROUP && !groups) || (kind === RETURN && (!effects || song.routes.has(track)))) continue
    const playing = kind ? sources(song, track) : [track]
    if (!playing.length) continue
    const through = carriedBy(song, kind === RETURN ? [track] : [...playing, track])
    const { plays, away, uneven } = followed(song, playing, kind ? track : null, through)
    if ((kind === RETURN || away.size) && song.tracks.length === MAX_TRACKS) {
      throw Error(`A song with ${MAX_TRACKS} tracks leaves no room to export returns and sidechains. Delete a track, or export without effects.`)
    }
    // The number keeps equal names apart.
    const file = `${String(i + 1).padStart(digits, '0')} ${fileName(track.name)}.${extension}`
    stems.push({
      id: track.row[0], track: track.name,
      kind,
      uneven,
      through,
      file: kind === GROUP ? `Groups/${file}` : file,
      // Made when needed: together they could weigh more than the audio.
      plan: () => writeSong(only(song, [track, ...playing, ...plays, ...late]), [...playing, ...plays], through, kind === RETURN ? track : null, away),
    })
  }
  return stems
}

/** The names of those that sound different with one track at a time than with all, such as a group with a compressor. */
function unevenGroups(song, stems) {
  // An effect that follows another track does the same to every track, unless it plays that track instead.
  const reacts = ({ row, key, params }) => (key && !isPlayed(row) ? params[KEY_LISTEN] === 1 : !ADDITIVE.has(row[3]))
  const inside = (group) => song.tracks.filter((track) => track.row[4] === 0 && track.row[3] && hasSound(track) && pathTo(track, group).length)
  const groups = song.tracks.filter((track) => track.row[4] === GROUP && track.row[3] && track.devices.some(reacts) && inside(track).length > 1)
  for (const route of song.routes) {
    if (route.devices.some(reacts) && stems.filter(({ kind, through }) => kind !== GROUP && through.has(route)).length > 1) groups.push(route)
  }
  return [...new Set([...groups.map(({ name }) => name), ...stems.flatMap(({ uneven }) => [...uneven])])]
}

/** The name without what Windows, macOS or Linux refuse in one. */
export function fileName(name) {
  return name.toWellFormed().replace(/[\p{Cc}<>:"/\\|?*]/gu, '_').replace(/^[. ]+|[. ]+$/g, '') || 'Untitled'
}

function describe({ plan, saved, song, rate, bits, range, from, to, tracks, effects, stems, gain, uneven, bare, plugins, frozen, format, bitrate }) {
  const decibels = (value) => (value ? `${(20 * Math.log10(value)).toFixed(2)} dB` : 'silent')
  const main = plan[7]
  const changes = [saved.project.bpm, saved.project.beats_per_bar].some((list) => list?.length > 1)
  const count = (kind) => stems.filter((stem) => stem.kind === kind).length
  const quality = ['mp3', 'opus', 'aac'].includes(format) ? `${bitrate / 1000} kbit/s` : bits === 32 ? '32-bit float' : bits === 16 ? '16-bit with dither' : '24-bit'
  const [ordinary, returns] = [count(0), count(RETURN)]
  const lines = [
    `Stems of "${saved.project.name}", exported from Bloodline`,
    '',
    `${ordinary} of ${song.tracks.filter(({ row }) => row[4] === 0).length} tracks. ${tracks === 'heard' ? 'Tracks silenced by mute or solo are left out.' : 'Muted tracks are included.'}`,
    `Stereo ${format === 'opus' ? 'Opus' : format.toUpperCase()}, ${rate} Hz, ${quality}, ${Number(planBpm(plan).toFixed(2))} bpm${changes ? ' at the beginning' : ''}.`,
    ...(changes ? ['The tempo or the time signature changes in the song. Export its MIDI file too: it says where, so that the bars fit in another program.'] : []),
    range === 'song'
      ? 'Every file covers the whole song, until the last sound has died away.'
      : `Every file covers the song from ${from.toFixed(3)} s to ${to.toFixed(3)} s.`,
    'All files start together and are equally long, so place them all at the same position.',
    '',
  ]
  if (effects) {
    lines.push('Each track is heard with its effects, level, pan and automation, and through the groups it is in.')
    if (returns) lines.push(`${returns === 1 ? 'One file is a return' : `${returns} files are returns`}: what the sends of all tracks add, such as a shared reverb.`)
    if (song.routes.size) lines.push(`Returns that take the whole sound of a track or group, such as the chains of a rack, are in its files: ${[...song.routes].map(({ name }) => `"${name}"`).join(', ')}.`)
    if (uneven.length) {
      lines.push(`The files do not add up to the mix exactly. The effects on ${uneven.map((name) => `"${name}"`).join(', ')} sound different with one track at a time than with the whole group.`)
    }
    if (bare.length) lines.push(`Track files leave out the plugins on ${bare.map((name) => `"${name}"`).join(', ')} and the effects before them, which work on the whole group. Export with "Groups too" for a file with them.`)
    for (const [bus, names] of takenOver(song)) {
      lines.push(`${names.map((name) => `"${name}"`).join(', ')}: silent in ${names.length === 1 ? 'its own file' : 'their own files'}. The sound is in the file of the return "${bus}", whose plugins work on all of it together.`)
    }
    if (!uneven.length && !bare.length) lines.push('Played together, the files are the mix before the volume and effects of the main track.')
  } else {
    if (plugins) lines.push('Tracks with plugins keep them, because only their finished sound is known.')
    if (frozen) lines.push('Frozen tracks keep their effects. Unfreeze them first to leave the effects out.')
    lines.push('Effects and returns are left out, so the files do not add up to the mix. Instruments, levels, pan and automation of both are in.')
  }
  if (count(GROUP)) lines.push('The files in the folder Groups repeat what is in the track files. Use either the group or its tracks.')
  if (main !== 1) lines.push(`The main track's volume in the project is ${decibels(main)}.`)
  if (gain !== 1) {
    lines.push(`Every file was turned down by the same amount, ${decibels(1 / gain)}, because one of them would have clipped.`)
  }
  return lines.join('\r\n') + '\r\n'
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
export async function openOutput() {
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
      console.warn('The ZIP could not be built on disk', error) // private windows may refuse this storage
    }
  }
  const parts = new Map()
  return {
    async write(data, position) {
      parts.set(position, new Blob([data])) // a copy: the buffer is used again
    },
    async finish() {
      const file = new Blob([...parts].sort(([a], [b]) => a - b).map(([, data]) => data), { type: 'application/zip' })
      // Chrome reports that it had no room for a Blob only when the Blob is read.
      await file.slice(-22).arrayBuffer().catch(() => {
        throw Error('These files are too large for Bloodline to put in one file.')
      })
      return file
    },
    async discard() {},
  }
}

/** Encodes interleaved float32 samples into 16-bit (with dither) or 24-bit PCM bytes in `view`. */
function encodeInterleavedBlock(view, samples, bits, gain) {
  let to = 0
  if (bits === 24) {
    for (let i = 0; i < samples.length; i++) {
      const word = Math.round(samples[i] * gain * 0x7fffff)
      view.setInt16(to, word, true)
      view.setInt8(to + 2, word >> 16)
      to += 3
    }
  } else {
    for (let i = 0; i < samples.length; i++) {
      const word = Math.round(samples[i] * gain * 0x7fff + Math.random() - Math.random())
      view.setInt16(to, Math.max(-0x8000, Math.min(0x7fff, word)), true)
      to += 2
    }
  }
  return to
}

/** Opens a scratch file writer from either an injected `{ open }` object or an OPFS `{ folder, run, name }` descriptor. */
async function openScratchWriter(spec) {
  if (typeof spec?.open === 'function') return spec.open()
  if (!spec?.folder || !spec?.run || !spec?.name) return null
  if (!globalThis.navigator?.storage?.getDirectory) return null
  const root = await navigator.storage.getDirectory()
  // Never recreate the folder after discard() removed it.
  const base = await root.getDirectoryHandle(spec.folder)
  const dir = await base.getDirectoryHandle(spec.run)
  const handle = await dir.getFileHandle(spec.name, { create: true })
  if (typeof handle.createSyncAccessHandle === 'function') {
    const access = await handle.createSyncAccessHandle()
    let offset = 0
    return {
      async write(bytes) {
        access.truncate(offset)
        const wrote = access.write(bytes, { at: offset })
        if (wrote !== bytes.byteLength) {
          const error = new Error('Quota exceeded')
          error.name = 'QuotaExceededError'
          throw error
        }
        offset += bytes.byteLength
      },
      async finish() {
        access.flush()
        access.close()
      },
      async discard() {
        try { access.close() } catch {}
        await dir.removeEntry(spec.name).catch(() => {})
      },
    }
  }
  const writable = await handle.createWritable()
  return {
    write: (bytes) => writable.write(bytes),
    finish: () => writable.close(),
    async discard() {
      await writable.abort().catch(() => {})
      await dir.removeEntry(spec.name).catch(() => {})
    },
  }
}

export async function cleanOldScratch(base) {
  if (typeof base.entries !== 'function') return
  const now = Date.now()
  const locks = globalThis.navigator?.locks
  for await (const [name, entry] of base.entries()) {
    if (entry.kind !== 'directory') continue
    if (locks?.request) {
      let busy = false
      await locks.request(`${SCRATCH_FOLDER}-${name}`, { mode: 'exclusive', ifAvailable: true }, async (lock) => {
        if (!lock) {
          busy = true
          return
        }
        await base.removeEntry(name, { recursive: true }).catch(() => {})
      }).catch(() => {})
      if (!busy) continue
    } else {
      const stamp = Number(name.split('-')[0])
      if (Number.isFinite(stamp) && now - stamp > SCRATCH_KEEP_MS) {
        await base.removeEntry(name, { recursive: true }).catch(() => {})
      }
    }
  }
}

/** Opens a per-export OPFS scratch folder for one-pass stem rendering, or returns null when OPFS is unavailable. */
export async function openScratch() {
  if (!globalThis.navigator?.storage?.getDirectory) return null
  try {
    const root = await navigator.storage.getDirectory()
    const base = await root.getDirectoryHandle(SCRATCH_FOLDER, { create: true })
    if (typeof base.getDirectoryHandle !== 'function') return null
    await cleanOldScratch(base)
    const run = `${Date.now()}-${crypto.randomUUID()}`
    const dir = await base.getDirectoryHandle(run, { create: true })
    let releaseLock = () => {}
    if (globalThis.navigator?.locks?.request) {
      const ready = new Promise((resolve) => {
        navigator.locks.request(`${SCRATCH_FOLDER}-${run}`, { mode: 'exclusive' }, () => new Promise((done) => {
          releaseLock = done
          resolve()
        })).catch(resolve)
      })
      await ready
    }
    let closing = false
    let discarded = false
    let discarding = null
    const fileNameFor = (i) => `${i}.f32`
    const retryDelays = [0, 50, 100, 150, 250, 400, 500, 500, 500, 500, 500]
    return {
      spec: (i) => (closing ? null : { folder: SCRATCH_FOLDER, run, name: fileNameFor(i) }),
      async openRead(i) {
        if (closing) return null
        try {
          const handle = await dir.getFileHandle(fileNameFor(i))
          const file = await handle.getFile()
          return {
            size: file.size,
            async read(offset, length) {
              return new Uint8Array(await file.slice(offset, offset + length).arrayBuffer())
            },
            async close() {},
          }
        } catch {
          return null
        }
      },
      async remove(i) {
        if (closing) return
        await dir.removeEntry(fileNameFor(i)).catch(() => {})
      },
      async discard() {
        if (discarded) return
        if (discarding) return discarding
        closing = true
        discarding = (async () => {
          try {
            for (const wait of retryDelays) {
              if (wait) await new Promise((resolve) => setTimeout(resolve, wait))
              try {
                await base.removeEntry(run, { recursive: true })
                discarded = true
                return
              } catch (error) {
                if (error?.name === 'NotFoundError') {
                  discarded = true
                  return
                }
              }
            }
          } finally {
            discarding = null
            if (discarded) releaseLock()
          }
        })()
        return discarding
      },
    }
  } catch (error) {
    console.warn('Temporary stem storage could not be opened', error)
    return null
  }
}
