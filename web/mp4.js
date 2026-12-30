// Reads which samples an MP4 or QuickTime file holds and where, and writes files from such lists. Samples stay as they are and are
// never read into memory: a written file refers to pieces of the files that it is made from. See ISO/IEC 14496-12.
import { box, full, uint, word, zeros } from './encode.js'
import { join } from './file-tags.js'

/** Ticks per second in the headers of written files. */
export const TICKS = 48000
// More than a day at 50 pictures per second. Larger tables are damage or malice.
const MOST_SAMPLES = 5_000_000
const MOST_BOXES = 500_000
const MOST_HEADER = 256 * 2 ** 20
// Seconds of picture or sound that stay together in a written file.
const CHUNK = 0.5

const damaged = () => Error('The video file is damaged or incomplete.')

function need(good) {
  if (!good) throw damaged()
}

async function bytesOf(file, from, to) {
  need(to <= file.size)
  return new DataView(await file.slice(from, to).arrayBuffer())
}

const nameAt = (view, at) => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3))
const longAt = (view, at) => view.getUint32(at) * 2 ** 32 + view.getUint32(at + 4)
const signedLongAt = (view, at) => view.getInt32(at) * 2 ** 32 + view.getUint32(at + 4)

/** Type, body and end of the box at `at`, of which `head` shows the first bytes. `end` closes what it stands in. */
function boxAt(head, from, at, end) {
  let size = head.getUint32(from)
  let start = at + 8
  if (size === 1) {
    need(head.byteLength >= from + 16)
    size = longAt(head, from + 8)
    start += 8
  } else if (size === 0) size = end - at
  need(size >= start - at && at + size <= end)
  return { type: nameAt(head, from + 4), at, start, end: at + size }
}

function children(view, { start, end }) {
  const list = []
  // QuickTime may close a list with four zero bytes.
  for (let at = start; at + 8 <= end; at = list.at(-1).end) list.push(boxAt(view, at, at, end))
  return list
}

/** The first box along a path such as `mdia/minf`. */
function find(view, parent, path) {
  let found = parent
  for (const type of path.split('/')) found = found && children(view, found).find((x) => x.type === type)
  return found
}

/** The entries of a table: their number stands at `at`, and each takes `size` bytes. */
function* rows(view, table, at, size) {
  if (!table) return
  const from = table.start + at
  need(from + 4 <= table.end)
  const count = view.getUint32(from)
  need(from + 4 + count * size <= table.end)
  for (let i = 0; i < count; i++) yield from + 4 + i * size
}

function newSamples() {
  // `offsets` in the file and `times` of decoding in ticks. A picture is shown `delays` later.
  return { offsets: [], sizes: [], times: [], delays: [], sync: [], end: 0 }
}

function readTable(view, stbl) {
  const list = Object.fromEntries(children(view, stbl).map((x) => [x.type, x]))
  const samples = newSamples()
  const { stsz } = list
  need(stsz && stsz.start + 12 <= stsz.end)
  const size = view.getUint32(stsz.start + 4)
  const count = view.getUint32(stsz.start + 8)
  need(count <= MOST_SAMPLES && (size || stsz.start + 12 + count * 4 <= stsz.end))
  if (!count) return samples
  for (let i = 0; i < count; i++) samples.sizes.push(size || view.getUint32(stsz.start + 12 + i * 4))

  let time = 0
  for (const at of rows(view, list.stts, 4, 8)) {
    const step = view.getUint32(at + 4)
    for (let n = view.getUint32(at); n > 0 && samples.times.length < count; n--, time += step) samples.times.push(time)
  }
  need(samples.times.length === count)
  samples.end = time

  for (const at of rows(view, list.ctts, 4, 8)) {
    // Files of version 0 hold negative numbers too, although the standard forbids it.
    for (let n = view.getUint32(at); n > 0 && samples.delays.length < count; n--) samples.delays.push(view.getInt32(at + 4))
  }
  while (samples.delays.length < count) samples.delays.push(0)

  samples.sync = Array(count).fill(!list.stss)
  for (const at of rows(view, list.stss, 4, 4)) {
    const index = view.getUint32(at) - 1
    if (index >= 0 && index < count) samples.sync[index] = true
  }

  const wide = !!list.co64
  const chunks = [...rows(view, list.co64 ?? list.stco, 4, wide ? 8 : 4)].map((at) => (wide ? longAt(view, at) : view.getUint32(at)))
  const runs = [...rows(view, list.stsc, 4, 12)].map((at) => ({ first: view.getUint32(at) - 1, count: view.getUint32(at + 4), entry: view.getUint32(at + 8) }))
  for (const [i, run] of runs.entries()) {
    if (run.entry !== 1) throw Error('This video changes its format on the way, so it cannot be exported with the music.')
    const last = Math.min(runs[i + 1]?.first ?? chunks.length, chunks.length)
    for (let chunk = run.first; chunk >= 0 && chunk < last && samples.offsets.length < count; chunk++) {
      let at = chunks[chunk]
      for (let n = run.count; n > 0 && samples.offsets.length < count; n--) {
        at += samples.sizes[samples.offsets.length]
        samples.offsets.push(at - samples.sizes[samples.offsets.length])
      }
    }
  }
  need(samples.offsets.length === count)
  return samples
}

function readTrack(view, trak, movieScale, kind) {
  const tkhd = find(view, trak, 'tkhd')
  const mdhd = find(view, trak, 'mdia/mdhd')
  const hdlr = find(view, trak, 'mdia/hdlr')
  const stbl = find(view, trak, 'mdia/minf/stbl')
  if (!tkhd || !mdhd || !hdlr || !stbl) return
  need(hdlr.start + 12 <= hdlr.end)
  // Only the tracks asked for are read: others may hold what we do not know.
  if (nameAt(view, hdlr.start + 8) !== kind) return { kind: nameAt(view, hdlr.start + 8) }
  const late = view.getUint8(tkhd.start) === 1
  const shape = tkhd.start + (late ? 52 : 40)
  need(shape + 44 <= tkhd.end && mdhd.start + 24 <= mdhd.end)
  const scale = view.getUint32(mdhd.start + (view.getUint8(mdhd.start) === 1 ? 20 : 12))
  need(scale > 0)
  const stsd = find(view, stbl, 'stsd')
  need(stsd && stsd.start + 16 <= stsd.end)

  const edits = []
  const elst = find(view, trak, 'edts/elst')
  const wide = elst && view.getUint8(elst.start) === 1
  for (const at of rows(view, elst, 4, wide ? 20 : 12)) {
    const length = (wide ? longAt(view, at) : view.getUint32(at)) / movieScale
    const start = wide ? signedLongAt(view, at + 8) : view.getInt32(at + 4)
    if (start >= 0 && view.getInt32(at + (wide ? 16 : 8)) !== 65536) throw Error('This video changes its speed, so it cannot be exported with the music.')
    edits.push({ start, length })
  }
  return {
    id: view.getUint32(tkhd.start + (late ? 20 : 12)),
    kind,
    codec: nameAt(view, stsd.start + 12),
    // The turn, the width and the height of the picture, and how to decode it.
    shape: new Uint8Array(view.buffer, shape, 44),
    description: new Uint8Array(view.buffer, stsd.at, stsd.end - stsd.at),
    scale, edits, samples: readTable(view, stbl),
  }
}

/** Adds the samples of one fragment. `defaults` by track comes from the header of the file. */
function readFragment(view, moof, place, tracks, defaults) {
  let next = place
  for (const traf of children(view, moof)) {
    if (traf.type !== 'traf') continue
    const inside = children(view, traf)
    const tfhd = inside.find((x) => x.type === 'tfhd')
    need(tfhd && tfhd.start + 8 <= tfhd.end)
    const flags = view.getUint32(tfhd.start)
    const id = view.getUint32(tfhd.start + 4)
    const track = tracks.find((x) => x.samples && x.id === id)
    let at = tfhd.start + 8
    const take = (bit, size) => {
      if (!(flags & bit)) return
      need(at + size <= tfhd.end)
      at += size
      return size === 8 ? longAt(view, at - 8) : view.getUint32(at - 4)
    }
    const base = take(1, 8) ?? (flags & 0x20000 ? place : next)
    take(2, 4)
    const usual = { ...defaults.get(id) }
    usual.step = take(8, 4) ?? usual.step ?? 0
    usual.size = take(16, 4) ?? usual.size ?? 0
    usual.flags = take(32, 4) ?? usual.flags ?? 0
    if (!track) continue
    const { samples } = track
    const tfdt = inside.find((x) => x.type === 'tfdt')
    if (tfdt) {
      const wide = view.getUint8(tfdt.start) === 1
      need(tfdt.start + (wide ? 12 : 8) <= tfdt.end)
      samples.end = wide ? longAt(view, tfdt.start + 4) : view.getUint32(tfdt.start + 4)
    }
    next = base
    for (const trun of inside.filter((x) => x.type === 'trun')) {
      need(trun.start + 8 <= trun.end)
      const has = view.getUint32(trun.start)
      const count = view.getUint32(trun.start + 4)
      const fields = [0x100, 0x200, 0x400, 0x800].filter((bit) => has & bit)
      let from = trun.start + 8 + (has & 1 ? 4 : 0) + (has & 4 ? 4 : 0)
      need(samples.sizes.length + count <= MOST_SAMPLES && from + count * fields.length * 4 <= trun.end)
      if (has & 1) next = base + view.getInt32(trun.start + 8)
      for (let i = 0; i < count; i++) {
        const own = {}
        for (const bit of fields) {
          own[bit] = bit === 0x800 ? view.getInt32(from) : view.getUint32(from)
          from += 4
        }
        const size = own[0x200] ?? usual.size
        const about = own[0x400] ?? (i === 0 && has & 4 ? view.getUint32(trun.start + 8 + (has & 1 ? 4 : 0)) : usual.flags)
        samples.offsets.push(next)
        samples.sizes.push(size)
        samples.times.push(samples.end)
        samples.delays.push(own[0x800] ?? 0)
        samples.sync.push(!(about & 0x10000))
        samples.end += own[0x100] ?? usual.step
        next += size
      }
    }
  }
}

/**
 * `tracks` has those of one kind ('vide', 'soun') in an MP4 or QuickTime file: `{ id, kind, codec, shape, description, scale, edits, samples }`.
 * `scale` is in ticks per second. `edits` are `{ start, length }`, the stretches of the track that play one after another:
 * the start in ticks, or -1 for a pause, and the length in seconds. `kinds` lists the kinds of all tracks. Throws a sentence for the person if the file cannot be read.
 */
export async function readMovie(file, kind, signal) {
  const head = await bytesOf(file, 0, Math.min(12, file.size))
  if (head.byteLength === 12 && head.getUint32(0) === 0x1a45dfa3) throw Error('WebM videos cannot be exported with the music yet. Convert it to MP4 first.')
  if (head.byteLength < 12 || !['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip', 'pnot'].includes(nameAt(head, 4))) {
    throw Error('Only MP4 and MOV videos can be exported with the music.')
  }
  let tracks
  const defaults = new Map()
  const fragments = []
  for (let at = 0, n = 0; at + 8 <= file.size; n++) {
    signal?.throwIfAborted()
    need(n < MOST_BOXES)
    const found = boxAt(await bytesOf(file, at, Math.min(at + 16, file.size)), 0, at, file.size)
    at = found.end
    if (found.type !== 'moov' && found.type !== 'moof') continue
    need(found.end - found.start <= MOST_HEADER)
    const view = await bytesOf(file, found.start, found.end)
    const whole = { start: 0, end: view.byteLength }
    if (found.type === 'moof') {
      if (tracks) readFragment(view, whole, found.at, tracks, defaults)
      else fragments.push([view, whole, found.at])
      continue
    }
    if (tracks) continue
    const mvhd = find(view, whole, 'mvhd')
    need(mvhd && mvhd.start + 24 <= mvhd.end)
    const scale = view.getUint32(mvhd.start + (view.getUint8(mvhd.start) === 1 ? 20 : 12))
    need(scale > 0)
    tracks = children(view, whole).filter((x) => x.type === 'trak').map((trak) => readTrack(view, trak, scale, kind)).filter(Boolean)
    const mvex = find(view, whole, 'mvex')
    for (const trex of mvex ? children(view, mvex).filter((x) => x.type === 'trex') : []) {
      need(trex.start + 24 <= trex.end)
      const [id, , step, size, flags] = [4, 8, 12, 16, 20].map((from) => view.getUint32(trex.start + from))
      defaults.set(id, { step, size, flags })
    }
  }
  need(tracks)
  for (const [view, whole, at] of fragments) readFragment(view, whole, at, tracks, defaults)
  const wanted = tracks.filter((track) => track.samples)
  for (const { samples, edits } of wanted) {
    const { times, offsets, sizes } = samples
    for (let i = 0; i < times.length; i++) need(offsets[i] >= 0 && offsets[i] + sizes[i] <= file.size && (i === 0 || times[i] >= times[i - 1]))
    // In a file made of fragments the header was written before the length was known.
    if (defaults.size && edits.at(-1)?.length === 0) edits.at(-1).length = Infinity
  }
  return { tracks: wanted, kinds: tracks.map((track) => track.kind) }
}

const long = (n) => join(uint(Math.floor(n / 2 ** 32)), uint(n % 2 ** 32))
const table = (type, entries, version = 0) => box(type, uint(version * 2 ** 24), uint(entries.length / (type === 'stss' || type === 'stco' ? 1 : 2)), numbers(entries))

function numbers(list) {
  const view = new DataView(new ArrayBuffer(list.length * 4))
  for (let i = 0; i < list.length; i++) view.setUint32(i * 4, list[i])
  return new Uint8Array(view.buffer)
}

/** Pairs of a number and how often it follows itself. */
function runsOf(values) {
  const runs = []
  for (const value of values) {
    if (runs.length && runs.at(-1) === value) runs[runs.length - 2]++
    else runs.push(1, value)
  }
  return runs
}

/** The chunks of a track, `{ time, count, bytes, parts }`, and the boxes that describe its samples, without their places. */
function layTrack({ source, scale, samples }) {
  const chunks = []
  if (samples.each) {
    // Sound without compression: every frame has the same size.
    const { each, count, start } = samples
    const most = Math.round(scale * CHUNK)
    for (let i = 0; i < count; i += most) {
      const n = Math.min(most, count - i)
      chunks.push({ time: i / scale, count: n, bytes: n * each, parts: [source.slice(start + i * each, start + (i + n) * each)] })
    }
    return { chunks, length: count, boxes: [table('stts', [count, 1]), full('stsz', uint(each), uint(count))] }
  }
  const { offsets, sizes, times, delays, sync, end } = samples
  const origin = times[0]
  let from = 0
  for (let i = 0; i < sizes.length; i++) {
    const time = (times[i] - origin) / scale
    if (!chunks.length || time - chunks.at(-1).time >= CHUNK) chunks.push({ time, count: 0, bytes: 0, parts: [] })
    const chunk = chunks.at(-1)
    if (!chunk.count) from = i
    chunk.count++
    chunk.bytes += sizes[i]
    // Neighbours in the source are copied as one piece.
    const ends = i + 1 === sizes.length || offsets[i + 1] !== offsets[i] + sizes[i] || (times[i + 1] - origin) / scale - chunk.time >= CHUNK
    if (!ends) continue
    chunk.parts.push(source.slice(offsets[from], offsets[i] + sizes[i]))
    from = i + 1
  }
  const steps = times.map((time, i) => (times[i + 1] ?? end) - time)
  const boxes = [table('stts', runsOf(steps))]
  if (delays.some((x) => x)) boxes.push(table('ctts', runsOf(delays), delays.some((x) => x < 0) ? 1 : 0))
  if (!sync.every(Boolean)) boxes.push(table('stss', sync.flatMap((x, i) => (x ? [i + 1] : []))))
  return { chunks, length: end - origin, boxes: [...boxes, full('stsz', uint(0), uint(sizes.length), numbers(sizes))] }
}

const MATRIX = join(uint(65536), zeros(12), uint(65536), zeros(12), uint(0x40000000))
const PLAIN = join(MATRIX, zeros(8))

function trackBox({ kind, scale, description, shape = PLAIN, edits }, { chunks, length, boxes }, id, wide) {
  const places = wide
    ? full('co64', uint(chunks.length), numbers(chunks.flatMap(({ at }) => [Math.floor(at / 2 ** 32), at % 2 ** 32])))
    : table('stco', chunks.map(({ at }) => at))
  const runs = []
  for (const [i, { count }] of chunks.entries()) if (runs.at(-2) !== count) runs.push(i + 1, count, 1)
  const stbl = box('stbl', description, ...boxes, full('stsc', uint(runs.length / 3), numbers(runs)), places)
  const picture = kind === 'vide'
  const about = picture ? box('vmhd', uint(1), zeros(8)) : full('smhd', zeros(4))
  const dinf = box('dinf', full('dref', uint(1), box('url ', uint(1))))
  const mdhd = box('mdhd', uint(2 ** 24), zeros(16), uint(scale), long(length), word(0x55c4), word(0))
  const hdlr = full('hdlr', uint(0), Uint8Array.from(kind, (c) => c.charCodeAt(0)), zeros(13))
  const ticks = edits.map((edit) => Math.round(edit.length * TICKS))
  const tkhd = box('tkhd', uint(3), zeros(8), uint(id), uint(0), uint(ticks.reduce((a, b) => a + b, 0)), zeros(12), word(picture ? 0 : 256), word(0), shape)
  const elst = box('elst', uint(2 ** 24), uint(edits.length),
    ...edits.map(({ start }, i) => join(long(ticks[i]), start < 0 ? new Uint8Array(8).fill(255) : long(start), uint(65536))))
  return box('trak', tkhd, box('edts', elst), box('mdia', mdhd, hdlr, box('minf', about, dinf, stbl)))
}

/**
 * Writes a file with these tracks, which are as `readMovie` gives them with a `source`, the file that holds the samples. The
 * times of the samples may begin anywhere, and the edits count from the first of them. Sound without compression has
 * `samples` `{ each, count, start }` instead: bytes per frame, frames, and where they begin. `head` is the `ftyp` box, and
 * `about` holds more boxes for the header.
 */
export function writeMovie({ head, tracks, about = [], type }) {
  const laid = tracks.map(layTrack)
  const all = laid.flatMap(({ chunks }) => chunks).sort((a, b) => a.time - b.time)
  const total = all.reduce((sum, { bytes }) => sum + bytes, 0)
  const seconds = Math.max(...tracks.map(({ edits }) => edits.reduce((sum, { length }) => sum + length, 0)))
  if (seconds * TICKS >= 2 ** 32) throw Error('The video is too long.')
  const mvhd = full('mvhd', zeros(8), uint(TICKS), uint(Math.round(seconds * TICKS)), uint(65536), word(256), zeros(10), MATRIX, zeros(24), uint(tracks.length + 1))
  const header = (wide) => box('moov', mvhd, ...tracks.map((track, i) => trackBox(track, laid[i], i + 1, wide)), ...about)
  // The header comes first, so that a player can start before it has the whole file. Its size does not depend on the places.
  for (const chunk of all) chunk.at = 0
  const wide = total + header(true).length + head.length + 16 > 0xffffffff
  let at = head.length + header(wide).length + (wide ? 16 : 8)
  for (const chunk of all) {
    chunk.at = at
    at += chunk.bytes
  }
  const mdat = wide ? join(uint(1), Uint8Array.from('mdat', (c) => c.charCodeAt(0)), long(total + 16)) : join(uint(total + 8), Uint8Array.from('mdat', (c) => c.charCodeAt(0)))
  return new Blob([head, header(wide), mdat, ...all.flatMap(({ parts }) => parts)], { type })
}
