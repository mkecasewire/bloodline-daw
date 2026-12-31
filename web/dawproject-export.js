// Streaming DAWproject (.dawproject) exporter with instrument, frozen, and stretched/pitched audio.
// Uses web/stems.js for rendering so there is only one audio renderer in the app.
import { crcUpdate } from './bundle.js'
import {
  isSafeArchivePath,
  serializeDawprojectXml,
  serializeMetadataXml,
  wavHeader,
} from './dawproject.js'
import { createRenderer, openOutput } from './stems.js'
import { breathe, changesAt, mixPlan, planLanesEnd, planSeconds, wholePlan } from './wasm.js'

const LFH_SIG = 0x04034b50
const CD_SIG = 0x02014b50
const EOCD_SIG = 0x06054b50
const UTF8_FLAG = 0x0800
const DOS_DATE = 0x0021
const ZIP_VERSION = 20
const HEADER_WORDS = 20
const CHUNK_FRAMES = 65536
const MAX_ZIP_BYTES = 0xfffffffe
const WAV_HEADER_BYTES = 58
const LANES_TAIL_SECONDS = 30
const SILENCE = 1e-5
const MAX_TAIL_SECONDS = 300

const encoder = new TextEncoder()

/**
 * Unpacks a whole plan (version 2 or 3) into track/device/send/clip/note/lane arrays.
 * Used to slice out one track or one clip for `createRenderer` in `web/stems.js`.
 */
function readPlan(plan) {
  const words = mixPlan(plan)
  let at = HEADER_WORDS
  const take = (count) => words.slice(at, (at += count))
  const rows = (count, size) => Array.from({ length: count }, () => take(size))

  const tracks = rows(words[8], 6).map((row) => ({
    row,
    devices: [],
    sends: [],
    clips: [],
    notes: [],
  }))
  const devices = rows(words[9], 6).map((row) => ({ row, params: [], samples: [] }))
  for (const d of devices) d.params = take(d.row[4])
  for (const d of devices) d.samples = take(d.row[5])
  for (const d of devices) tracks[d.row[1]]?.devices.push(d)

  const sends = rows(words[12], 4).map((row) => ({ row }))
  for (const s of sends) tracks[s.row[1]]?.sends.push(s)

  const clips = rows(words[15], 9)
  for (const c of clips) tracks[c[0]]?.clips.push(c)

  const noteCounts = take(tracks.length)
  for (const [i, t] of tracks.entries()) t.notes = rows(noteCounts[i], 4)

  const lanes = rows(words[17], 4).map((row) => ({ row }))
  for (const l of lanes) l.points = take(2 * l.row[3])

  const changes = changesAt(words)
  return {
    head: words.slice(0, HEADER_WORDS),
    tracks,
    devices,
    sends,
    clips,
    lanes,
    changes: words.slice(changes),
  }
}

/**
 * Builds a minimal whole plan containing a single ordinary track, its devices, clips, notes,
 * and compatible automation lanes. When `unity` is true, track gain/pan are set to 1/0 so
 * callers that control channel gain/pan externally do not double-apply them.
 */
export function buildSingleTrackPlan(plan, trackId, { unity = false } = {}) {
  const parsed = readPlan(plan)
  const trackIdx = parsed.tracks.findIndex((t) => t.row[0] === trackId)
  if (trackIdx < 0) return null

  const t = parsed.tracks[trackIdx]
  const devices = t.devices
  const deviceMap = new Map(devices.map((d, i) => [parsed.devices.indexOf(d), i]))
  const clipMap = new Map(t.clips.map((c, i) => [parsed.clips.indexOf(c), i]))

  const keptLanes = []
  for (const l of parsed.lanes) {
    const [what, index, param, count] = l.row
    if (what === 0 && index === trackIdx) {
      // Keep the delay (param 2) and how far the pitch wheel bends (5); skip volume/pan if caller keeps them on the DAWproject channel.
      if (!unity || param === 2 || param === 5) keptLanes.push({ row: [0, 0, param, count], points: l.points })
    } else if (what === 1 && deviceMap.has(index)) {
      keptLanes.push({ row: [1, deviceMap.get(index), param, count], points: l.points })
    } else if (what === 3 && index === trackIdx) {
      keptLanes.push({ row: [3, 0, param, count], points: l.points })
    } else if (what === 5 && clipMap.has(index)) {
      keptLanes.push({ row: [5, clipMap.get(index), param, count], points: l.points })
    }
  }

  const body = [
    [t.row[0], unity ? 1 : t.row[1], unity ? 0 : t.row[2], 1, 0, 1],
    ...devices.map((d) => [d.row[0], 0, Math.abs(d.row[2]) % 65536 > 1 ? d.row[2] - (d.row[2] % 65536) : d.row[2], d.row[3], d.row[4], d.row[5]]),
    ...devices.map((d) => d.params),
    ...devices.map((d) => d.samples),
    ...t.clips.map((c) => [0, ...c.subarray(1)]),
    [t.notes.length],
    ...t.notes,
    ...keptLanes.map((l) => l.row),
    ...keptLanes.map((l) => l.points),
    parsed.changes,
  ]

  const header = parsed.head.slice()
  header[7] = 1 // master gain unity
  header[8] = 1 // track_count
  header[9] = devices.length
  header[10] = devices.reduce((s, d) => s + d.params.length, 0)
  header[11] = devices.reduce((s, d) => s + d.samples.length, 0)
  header[12] = 0 // send_count
  header[15] = t.clips.length
  header[16] = t.notes.length
  header[17] = keptLanes.length
  header[18] = keptLanes.reduce((s, l) => s + l.points.length / 2, 0)
  header[19] = 0 // cell_count

  const totalLen = HEADER_WORDS + body.reduce((s, row) => s + row.length, 0)
  const words = new Float64Array(totalLen)
  words.set(header, 0)
  let at = HEADER_WORDS
  for (const row of body) {
    words.set(row, at)
    at += row.length
  }
  return words
}

/**
 * Builds a minimal 1-track, 1-clip whole plan playing a single audio clip from second 0
 * at unity gain with zero fades, preserving its exact `sample_id`, `offset_s`, `dur_s`, and `speed`.
 */
export function buildSingleClipPlan(clipRow, bpm = 120) {
  const [, sampleId, , offsetS, durS, , , , speed] = clipRow
  const header = [
    2, bpm, 4, 0, 0, 0, 0, 1,
    1, 0, 0, 0, 0, 1, 1,
    1, 0, 0, 0, 0,
  ]
  const track = [1, 1, 0, 1, 0, 1]
  const clip = [0, sampleId, 0, offsetS, durS, 1, 0, 0, speed]
  const noteCount = [0]
  return Float64Array.from([...header, ...track, ...clip, ...noteCount])
}

/** The clip of the plan that plays `item`: the one on its track that starts at the same second, or earlier by its crossfade. */
function findClipRowInPlan(plan, item) {
  const parsed = readPlan(plan)
  const bpm = parsed.head[1] || 120
  const clips = parsed.tracks.find((t) => t.row[0] === item.track)?.clips ?? []
  const early = item.early ?? 0
  const away = (row) => Math.abs(row[2] - (item.start_s - early))
  const best = clips.reduce((a, b) => (a && away(a) <= away(b) ? a : b), null)
  if (best && away(best) < 0.05) return { row: best, bpm }
  // The plan leaves out a silent track, so play the clip as the project describes it.
  const durS = item.dur_s > 0 ? item.dur_s : item.dur
  const speed = item.dur / durS
  return { row: [0, item.sample, 0, Math.max(0, (item.offset ?? 0) - early * speed), early + durS + (item.late ?? 0), 1, 0, 0, speed], bpm }
}

/** The sends, volume, pan and their automation of a track for a second one. An id can stand only once in a file, so all get new ones. */
function ownMix(track) {
  const known = new Map()
  const renamed = (id) => (id ? known.set(id, `${id}_sound`).get(id) : id)
  // Its mute stays its own: the second track is silent until somebody turns it on.
  const ids = { Pan: renamed(track.ids?.Pan), Volume: renamed(track.ids?.Volume) }
  const sends = track.sends.map((send) => ({ ...send, id: renamed(send.id) }))
  const aim = (el) => ({ ...el, attrs: new Map(el.attrs).set('parameter', known.get(el.attrs.get('parameter'))) })
  const lanes = (track.lanes ?? []).flatMap(({ el, unit }) => {
    if (!known.has(el.children.find(({ tag }) => tag === 'Target')?.attrs.get('parameter'))) return []
    const attrs = new Map(el.attrs)
    attrs.delete('id')
    return [{ el: { ...el, attrs, children: el.children.map((x) => (x.tag === 'Target' ? aim(x) : x)) }, unit }]
  })
  return { ids, sends, lanes }
}

/** Writes a single sample `{ rate, channels }` to the ZIP output in bounded chunks. */
async function streamSampleEntry(output, dataPos, found, signal) {
  const channels = found.channels
  const numCh = channels.length
  const frames = channels[0].length
  const rate = Math.max(8000, Math.min(192000, Math.round(found.rate || 48000)))
  const header = wavHeader(frames, numCh, rate)
  await output.write(header, dataPos)
  let crc = crcUpdate(0xffffffff, header)
  let written = header.length
  const chunkBuf = new Uint8Array(Math.min(frames, CHUNK_FRAMES) * numCh * 4)
  const chunkU32 = new Uint32Array(chunkBuf.buffer)

  for (let start = 0; start < frames; start += CHUNK_FRAMES) {
    signal?.throwIfAborted()
    const count = Math.min(CHUNK_FRAMES, frames - start)
    const sliceU32 = chunkU32.subarray(0, count * numCh)
    if (numCh === 1) {
      const ch0 = new Uint32Array(channels[0].buffer, channels[0].byteOffset + start * 4, count)
      sliceU32.set(ch0)
    } else {
      const left = new Uint32Array(channels[0].buffer, channels[0].byteOffset + start * 4, count)
      const right = new Uint32Array(channels[1].buffer, channels[1].byteOffset + start * 4, count)
      for (let i = 0; i < count; i++) {
        sliceU32[i * 2] = left[i]
        sliceU32[i * 2 + 1] = right[i]
      }
    }
    const piece = chunkBuf.subarray(0, count * numCh * 4)
    crc = crcUpdate(crc, piece)
    await output.write(piece, dataPos + written)
    written += piece.byteLength
    await breathe()
  }
  return { size: written, crc: (crc ^ 0xffffffff) >>> 0, frames, rate, channels: numCh }
}

function makeLocalHeader(nameBytes, crc = 0, size = 0) {
  const lfh = new Uint8Array(30 + nameBytes.length)
  const lv = new DataView(lfh.buffer)
  lv.setUint32(0, LFH_SIG, true)
  lv.setUint16(4, ZIP_VERSION, true)
  lv.setUint16(6, UTF8_FLAG, true)
  lv.setUint16(12, DOS_DATE, true)
  lv.setUint32(14, crc, true)
  lv.setUint32(18, size, true)
  lv.setUint32(22, size, true)
  lv.setUint16(26, nameBytes.length, true)
  lfh.set(nameBytes, 30)
  return lfh
}

function makeCentralHeader(nameBytes, crc, size, localOffset) {
  const cd = new Uint8Array(46 + nameBytes.length)
  const cv = new DataView(cd.buffer)
  cv.setUint32(0, CD_SIG, true)
  cv.setUint16(4, ZIP_VERSION, true)
  cv.setUint16(6, ZIP_VERSION, true)
  cv.setUint16(8, UTF8_FLAG, true)
  cv.setUint16(14, DOS_DATE, true)
  cv.setUint32(16, crc, true)
  cv.setUint32(20, size, true)
  cv.setUint32(24, size, true)
  cv.setUint16(28, nameBytes.length, true)
  cv.setUint32(42, localOffset, true)
  cd.set(nameBytes, 46)
  return cd
}

function makeEocd(entryCount, cdSize, cdOffset) {
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, EOCD_SIG, true)
  ev.setUint16(8, entryCount, true)
  ev.setUint16(10, entryCount, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, cdOffset, true)
  return eocd
}

/**
 * Exports a song as a streaming `.dawproject` archive, keeping memory bounded to one track at a time.
 *
 * - `mode`: `'none'` (notes only for instruments), `'beside'` (muted audio track beside notes),
 *   or `'replace'` (replace notes with rendered audio).
 * - A track in `renders` with `split` has effects side by side, which the format cannot hold: its sound is written in every
 *   mode, and unless it replaces the track, it is what is heard and the track itself is muted.
 * - `sample(id)`: resolves to `{ rate, channels: Float32Array[] }` or null if missing.
 * - Uses `createRenderer` and `openOutput` from `web/stems.js` for all rendering and streaming writes.
 */
export async function exportDawprojectArchive(
  {
    module,
    rate,
    plan,
    exportPlan,
    project,
    mode = 'none',
    sample,
    onProgress = () => {},
    signal,
  },
) {
  signal?.throwIfAborted()
  if (!project || typeof project !== 'object') throw Error('A project object is required.')
  if (mode !== 'none' && mode !== 'beside' && mode !== 'replace') {
    throw Error('Choose none, beside, or replace for instrument audio.')
  }
  const canRender = Boolean(module && plan && (plan[0] === 2 || plan[0] === 3) && wholePlan(plan))
  const audioItems = exportPlan?.audio ?? []
  const renderItems = exportPlan?.renders ?? []

  // Deep-enough clone of tracks so callers' objects are never mutated.
  const tracks = (project.tracks ?? []).map((t) => ({
    ...t,
    sends: [...(t.sends ?? [])],
    audioClips: (t.audioClips ?? []).map((c) => ({ ...c })),
    noteClips: (t.noteClips ?? []).map((c) => ({ ...c })),
  }))
  const outProject = { ...project, tracks }

  const frozenWork = renderItems.filter((r) => r.plays_frozen && r.frozen_sample)
  const outdatedFrozen = renderItems.filter((r) => r.frozen && !r.plays_frozen)
  const instrumentWork = renderItems.filter((r) => !r.plays_frozen && (r.split || (r.instrument && mode !== 'none')))

  const totalWork = audioItems.length + frozenWork.length + instrumentWork.length
  let doneWork = 0
  const report = (stage, frac = 0, track = '') => {
    const p = totalWork > 0 ? Math.min(1, (doneWork + frac) / totalWork) : 1
    onProgress({ progress: p, stage, track, index: doneWork, total: totalWork })
  }

  const missingIds = new Set()
  const leftOut = [...(exportPlan?.left_out ?? [])]
  const renderedTracks = [] // { item, path, durS, frames }
  const writtenPaths = new Set()

  const output = await openOutput()
  let cursor = 0
  const cdParts = []

  async function writeBufferEntry(path, bytes) {
    if (!isSafeArchivePath(path)) throw Error(`Unsafe archive path: ${path}`)
    const nameBytes = encoder.encode(path)
    const crc = (crcUpdate(0xffffffff, bytes) ^ 0xffffffff) >>> 0
    const lfh = makeLocalHeader(nameBytes, crc, bytes.byteLength)
    const headerPos = cursor
    await output.write(lfh, headerPos)
    await output.write(bytes, headerPos + lfh.byteLength)
    cdParts.push(makeCentralHeader(nameBytes, crc, bytes.byteLength, headerPos))
    cursor = headerPos + lfh.byteLength + bytes.byteLength
    if (cursor > MAX_ZIP_BYTES) throw Error('This DAWproject is too large for one ZIP (over 4 GB).')
    writtenPaths.add(path)
  }

  async function beginStreamEntry(path) {
    if (!isSafeArchivePath(path)) throw Error(`Unsafe archive path: ${path}`)
    const nameBytes = encoder.encode(path)
    const lfh = makeLocalHeader(nameBytes, 0, 0)
    const headerPos = cursor
    await output.write(lfh, headerPos)
    return { path, nameBytes, headerPos, dataPos: headerPos + lfh.byteLength }
  }

  async function finishStreamEntry(entry, size, crc) {
    const lfh = makeLocalHeader(entry.nameBytes, crc, size)
    await output.write(lfh, entry.headerPos)
    cdParts.push(makeCentralHeader(entry.nameBytes, crc, size, entry.headerPos))
    cursor = entry.dataPos + size
    if (cursor > MAX_ZIP_BYTES) throw Error('This DAWproject is too large for one ZIP (over 4 GB).')
    writtenPaths.add(entry.path)
  }

  try {
    // 1. Direct recordings and stretched/pitched clips.
    for (const item of audioItems) {
      signal?.throwIfAborted()
      const label = item.stretched ? `Rendering stretched clip…` : 'Packing recordings…'
      report(label, 0, item.path)

      if (item.stretched && canRender) {
        const { row, bpm } = findClipRowInPlan(plan, item)
        const durS = Math.max(0.001, row[4])
        const frames = Math.max(1, Math.round(durS * rate))
        const clipPlan = buildSingleClipPlan(row, bpm)
        const renderer = createRenderer({
          module,
          rate,
          bits: 32,
          from: 0,
          base: frames,
          stop: frames,
          rings: false,
          sample,
          signal,
          lean: true,
        })
        const entry = await beginStreamEntry(item.path)
        const result = await renderer.write(
          { track: item.path, words: clipPlan },
          { frames, gain: 1 },
          (p) => report(label, p, item.path),
          (bytes, at) => output.write(bytes, entry.dataPos + at),
        )
        const crc = (result.crc ^ 0xffffffff) >>> 0
        for (const id of result.missing) missingIds.add(id)
        const size = WAV_HEADER_BYTES + frames * 2 * 4
        await finishStreamEntry(entry, size, crc)
        // Update matching audio clip duration/channels to exact rendered output.
        for (const t of tracks) {
          for (const c of t.audioClips) {
            if (c.file === item.path) {
              // A crossfade is in the sound, before the clip and after it.
              c.offset = item.early ?? 0
              c.dur = frames / rate - c.offset - (item.late ?? 0)
              c.fileDur = frames / rate
              c.sampleRate = rate
              c.channels = 2
            }
          }
        }
      } else {
        const found = await sample(item.sample)
        signal?.throwIfAborted()
        if (!found) {
          missingIds.add(item.sample)
          leftOut.push(`Missing recording (${item.path}) skipped.`)
        } else {
          const entry = await beginStreamEntry(item.path)
          const res = await streamSampleEntry(output, entry.dataPos, found, signal)
          await finishStreamEntry(entry, res.size, res.crc)
          if (item.stretched) {
            leftOut.push(`Stretched clip (${item.path}) exported without stretching because no render plan was available.`)
          }
        }
      }
      doneWork++
      report(label, 0, item.path)
    }

    // 2. Frozen tracks (use their frozen recording directly, no re-rendering).
    for (const item of frozenWork) {
      signal?.throwIfAborted()
      report(`Packing frozen track “${item.name}”…`, 0, item.name)
      const found = await sample(item.frozen_sample)
      signal?.throwIfAborted()
      if (!found) {
        missingIds.add(item.frozen_sample)
        leftOut.push(`Frozen sound for “${item.name}” is missing and was skipped.`)
      } else {
        const entry = await beginStreamEntry(item.path)
        const res = await streamSampleEntry(output, entry.dataPos, found, signal)
        await finishStreamEntry(entry, res.size, res.crc)
        const durS = res.frames / res.rate
        for (const t of tracks) {
          if (t.id === item.id) {
            for (const c of t.audioClips) {
              if (c.file === item.path) {
                c.offset = 0
                c.dur = durS
                c.fileDur = durS
                c.sampleRate = res.rate
                c.channels = res.channels
              }
            }
          }
        }
      }
      doneWork++
      report(`Packed frozen track “${item.name}”.`, 0, item.name)
    }

    // 3. Instrument tracks and those with a Split, rendered one at a time via web/stems.js.
    if (instrumentWork.length > 0 && !canRender) {
      leftOut.push(`${instrumentWork.length} track(s) could not be rendered because the engine or plan was unavailable.`)
      doneWork += instrumentWork.length
    } else if (instrumentWork.length > 0) {
      const songSeconds = Math.max(
        exportPlan?.duration_s ?? 0,
        planSeconds(plan),
      )
      const base = Math.max(1, Math.round(songSeconds * rate))
      // Automation goes on after the last clip, as in the mix.
      const stop = Math.max(base, Math.round(Math.min(planLanesEnd(plan), songSeconds + LANES_TAIL_SECONDS) * rate))
      for (const item of instrumentWork) {
        signal?.throwIfAborted()
        report(`Rendering “${item.name}”…`, 0, item.name)
        const singlePlan = buildSingleTrackPlan(plan, item.track, { unity: true })
        if (!singlePlan) {
          leftOut.push(`Track “${item.name}” was not in the plan and was skipped.`)
          doneWork++
          continue
        }
        const renderer = createRenderer({
          module,
          rate,
          bits: 32,
          from: 0,
          base,
          stop,
          rings: true,
          sample,
          signal,
          lean: true,
        })
        // The first pass finds out how long the effects ring on.
        const stem = { track: item.name, words: singlePlan }
        const { frames: end } = await renderer.scan(stem, (p) => report(`Rendering “${item.name}”…`, p / 2, item.name))
        const frames = Math.max(base, end)
        const entry = await beginStreamEntry(item.path)
        const result = await renderer.write(
          stem,
          { frames, gain: 1 },
          (p) => report(`Rendering “${item.name}”…`, 0.5 + p / 2, item.name),
          (bytes, at) => output.write(bytes, entry.dataPos + at),
        )
        const crc = (result.crc ^ 0xffffffff) >>> 0
        for (const id of result.missing) missingIds.add(id)
        const size = WAV_HEADER_BYTES + frames * 2 * 4
        await finishStreamEntry(entry, size, crc)
        renderedTracks.push({ item, path: item.path, durS: frames / rate, frames })
        doneWork++
        report(`Rendered “${item.name}”.`, 0, item.name)
      }
    }

    // Update DAWproject track list with rendered instrument tracks.
    for (const r of renderedTracks) {
      const idx = tracks.findIndex((t) => t.id === r.item.id)
      if (idx < 0) continue
      const orig = tracks[idx]
      const clip = {
        name: `${orig.name} (sound)`,
        file: r.path,
        start: 0,
        offset: 0,
        dur: r.durS,
        gain: 1,
        fadeIn: 0,
        fadeOut: 0,
        sampleRate: rate,
        channels: 2,
        fileDur: r.durS,
      }
      if (mode === 'replace') {
        tracks[idx] = {
          ...orig,
          // They are in the sound.
          devices: [],
          audioClips: [clip],
          noteClips: [],
        }
      } else {
        // Beside mode: insert a second, muted audio track right after the note track. With a Split only the second one sounds right.
        const heard = Boolean(r.item.split)
        const audioTrack = {
          id: `${orig.id}_sound`,
          name: `${orig.name} (sound)`,
          colour: orig.colour,
          kind: 'track',
          parent: orig.parent,
          gain: orig.gain,
          pan: orig.pan,
          mute: heard ? orig.mute : true,
          solo: heard ? orig.solo : false,
          ...ownMix(orig),
          audioClips: [clip],
          noteClips: [],
        }
        if (heard) tracks[idx] = { ...orig, mute: true, solo: false }
        tracks.splice(idx + 1, 0, audioTrack)
        // Groups and sends name tracks by their place in the list.
        const moved = (place) => (place > idx ? place + 1 : place)
        for (const t of tracks) {
          if (t.parent !== null && t.parent !== undefined) t.parent = moved(t.parent)
          for (const send of t.sends) send.to = moved(send.to)
        }
      }
    }

    const split = renderedTracks.filter((r) => r.item.split).length
    if (split) leftOut.push(`${split} track(s) with a Split written as sound${mode === 'replace' ? '' : ', each beside its muted track'}.`)

    // Report what still cannot be carried along in DAWproject.
    if (mode === 'none') {
      const unrendered = renderItems.filter((r) => r.instrument && !r.plays_frozen && !r.split)
      if (unrendered.length) {
        leftOut.push(`${unrendered.length} instrument track(s) exported as notes only.`)
      }
    }
    if (outdatedFrozen.length) {
      leftOut.push(`${outdatedFrozen.length} outdated frozen track(s) exported as live clips.`)
    }
    if (missingIds.size) {
      leftOut.push(`${missingIds.size} missing recording(s) skipped.`)
    }

    // 4. Write metadata.xml and project.xml after all entries so durations and tracks match.
    report('Writing project…', 0, '')
    await writeBufferEntry(
      'metadata.xml',
      encoder.encode(serializeMetadataXml(outProject.title ?? exportPlan?.name ?? 'Untitled', '')),
    )
    await writeBufferEntry(
      'project.xml',
      encoder.encode(serializeDawprojectXml(outProject)),
    )

    // 5. Write ZIP central directory and end record.
    const cdStart = cursor
    let cdSize = 0
    for (const cd of cdParts) {
      await output.write(cd, cursor)
      cursor += cd.byteLength
      cdSize += cd.byteLength
    }
    const eocd = makeEocd(cdParts.length, cdSize, cdStart)
    await output.write(eocd, cursor)

    const file = await output.finish()
    signal?.throwIfAborted()
    report('Done.', 0, '')
    return {
      file,
      project: outProject,
      missing: missingIds.size,
      rendered: renderedTracks.length,
      frozen: frozenWork.length,
      leftOut,
    }
  } catch (error) {
    await output.discard()
    throw error
  }
}

export { SILENCE, MAX_TAIL_SECONDS, LANES_TAIL_SECONDS }
