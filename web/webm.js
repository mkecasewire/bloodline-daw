// WebM stores a track number and a time relative to the cluster before each picture.
// Keep only that index and the decoder settings in memory. The pictures stay in the file.
import { join } from './file-tags.js'
import { breathe } from './wasm.js'

const SEGMENT = 0x18538067, INFO = 0x1549a966, TRACKS = 0x1654ae6b, CLUSTER = 0x1f43b675
const levelOne = new Set([INFO, TRACKS, CLUSTER, 0x114d9b74, 0x1c53bb6b, 0x1941a469, 0x1043a770, 0x1254c367])
const text = (s) => new TextEncoder().encode(s)
const decode = (data) => new TextDecoder().decode(data)

function need(ok) {
  if (!ok) throw Error('The WebM file is damaged or incomplete.')
}

// A small read-ahead window also serves many consecutive headers and small packets.
function reader(file, signal) {
  let base = 0, data = new Uint8Array()
  return async (at, count) => {
    signal?.throwIfAborted()
    need(at >= 0 && count >= 0 && at + count <= file.size && count <= 2 ** 20)
    if (at < base || at + count > base + data.length) {
      base = at
      data = new Uint8Array(await file.slice(at, at + Math.max(count, 32768)).arrayBuffer())
      need(data.length >= count)
    }
    return data.subarray(at - base, at - base + count)
  }
}

function integer(data) {
  let n = 0
  for (const b of data) n = n * 256 + b
  need(data.length > 0 && data.length <= 8 && Number.isSafeInteger(n))
  return n
}

// EBML variable integers. The first set bit gives the width. IDs retain that bit.
function vint(data, at, id = false) {
  const width = Math.clz32(data[at]) - 23
  need(width <= (id ? 4 : 8) && at + width <= data.length)
  const marker = 256 >> width
  let value = id ? data[at] : data[at] - marker
  let unknown = !id && value === marker - 1
  for (let i = 1; i < width; i++) {
    value = value * 256 + data[at + i]
    unknown &&= data[at + i] === 255
  }
  need(unknown || Number.isSafeInteger(value))
  return { value, width, unknown }
}

async function element(read, at, limit) {
  const data = await read(at, Math.min(12, limit - at))
  const id = vint(data, 0, true)
  const size = vint(data, id.width)
  const start = at + id.width + size.width
  const end = size.unknown ? limit : start + size.value
  need(end <= limit && (!size.unknown || id.value === SEGMENT || id.value === CLUSTER))
  return { id: id.value, start, end, unknown: size.unknown }
}

async function fields(read, parent) {
  const items = []
  for (let at = parent.start; at < parent.end;) {
    const item = await element(read, at, parent.end)
    need(items.length < 1024 && !item.unknown)
    items.push(item)
    at = item.end
  }
  return items
}

async function videoTrack(read, tracks) {
  for (const entry of await fields(read, tracks)) {
    if (entry.id !== 0xae) continue
    const items = await fields(read, entry)
    const get = async (id) => {
      const item = items.find((x) => x.id === id)
      return item && read(item.start, item.end - item.start)
    }
    if (integer(await get(0x83) ?? []) !== 1) continue
    const codec = decode(await get(0x86) ?? []).replace(/\0+$/, '')
    if (!['V_VP8', 'V_VP9', 'V_AV1'].includes(codec)) continue
    const number = integer(await get(0xd7) ?? [])
    const video = await get(0xe0)
    need(number && video?.length && !items.some((x) => x.id === 0x6d80))
    const duration = await get(0x23e383)
    return { number, codec, video, config: await get(0x63a2), frameNs: duration ? integer(duration) : 0 }
  }
  throw Error('Choose a WebM video with VP8, VP9 or AV1 pictures.')
}

async function cluster(read, parent, track, frames) {
  let time
  let at = parent.start
  while (at < parent.end) {
    const item = await element(read, at, parent.end)
    // Screen recorders often leave both the segment and its clusters open.
    if (parent.unknown && levelOne.has(item.id)) break
    at = item.end
    if (item.id === 0xe7) time = integer(await read(item.start, item.end - item.start))
    if (item.id !== 0xa3 && item.id !== 0xa0) continue
    const group = item.id === 0xa0 ? await fields(read, item) : null
    const block = group ? group.find((x) => x.id === 0xa1) : item
    need(block && time !== undefined)
    const head = await read(block.start, Math.min(11, block.end - block.start))
    const { value, width } = vint(head, 0)
    if (value !== track.number) continue
    if (group?.some((x) => x.id === 0x75a1)) throw Error('Choose a WebM without extra picture layers such as transparency.')
    const offset = block.start + width + 3
    need(offset < block.end && frames.length < 5_000_000)
    const flags = head[width + 2]
    if (flags & 6) throw Error('This WebM packs several pictures into one block. Choose a video with one picture per block.')
    const delta = new DataView(head.buffer, head.byteOffset).getInt16(width)
    const key = group ? !group.some((x) => x.id === 0xfb) : !!(flags & 128)
    const duration = group?.find((x) => x.id === 0x9b)
    const ticks = duration ? integer(await read(duration.start, duration.end - duration.start)) : 0
    frames.push({ time: time + delta, ticks, offset, end: block.end, key, flags: flags & 8 })
  }
  return at
}

/** Index a WebM, including recordings without a declared duration. Times in the index are milliseconds. */
export async function readWebM(file, signal) {
  const read = reader(file, signal)
  const header = await element(read, 0, file.size)
  const type = (await fields(read, header)).find((x) => x.id === 0x4282)
  need(type && decode(await read(type.start, type.end - type.start)).replace(/\0+$/, '') === 'webm')
  let segment
  for (let at = header.end; at < file.size; at = segment.end) {
    segment = await element(read, at, file.size)
    if (segment.id === SEGMENT) break
  }
  need(segment?.id === SEGMENT)
  let scale = 1, track, duration = 0
  const frames = []
  for (let at = segment.start; at < segment.end;) {
    const item = await element(read, at, segment.end)
    at = item.end
    if (item.id === INFO) {
      for (const field of await fields(read, item)) {
        if (field.id === 0x2ad7b1) scale = integer(await read(field.start, field.end - field.start)) / 1e6
        if (field.id === 0x4489) {
          const data = await read(field.start, field.end - field.start)
          need(data.length === 4 || data.length === 8)
          const view = new DataView(data.buffer, data.byteOffset)
          duration = data.length === 4 ? view.getFloat32(0) : view.getFloat64(0)
        }
      }
    } else if (item.id === TRACKS) {
      need(!track)
      track = await videoTrack(read, item)
    } else if (item.id === CLUSTER) {
      need(track)
      at = await cluster(read, item, track, frames)
    }
  }
  need(scale > 0 && frames[0]?.key)
  let last = 0, step = track.frameNs / 1e6
  for (const frame of frames) {
    frame.time *= scale
    need(Math.abs(frame.time) < 1e9)
    if (frame.time > last) {
      if (!track.frameNs && frame !== frames[0]) step = frame.time - last
      last = frame.time
    }
  }
  const tail = frames.at(-1).ticks * scale || step || 1000 / 30
  const seconds = (duration * scale > last ? duration * scale : last + tail) / 1000
  need(seconds > 0 && seconds < 1e6)
  return { webm: true, track, frames, seconds }
}

// Only the Ogg stream made by encode.js: stereo Opus, whole 20 ms packets after the two headers.
async function opusTrack(sound, signal) {
  const read = reader(sound, signal)
  const packets = []
  let head, end, comments = true
  for (let at = 0; at < sound.size;) {
    const page = await read(at, 27)
    need(decode(page.subarray(0, 4)) === 'OggS')
    const lengths = await read(at + 27, page[26])
    at += 27 + lengths.length
    let start = at
    for (const n of lengths) {
      at += n
      need(at <= sound.size)
      if (n === 255) continue
      if (!head) {
        head = await read(start, at - start)
        need(head.length === 19 && decode(head.subarray(0, 8)) === 'OpusHead')
      } else if (comments) comments = false
      else packets.push({ offset: start, end: at })
      start = at
    }
    if (page[5] & 4) end = Number(new DataView(page.buffer, page.byteOffset).getBigUint64(6, true))
  }
  const delay = head && head[10] + head[11] * 256
  const extra = packets.length * 960 - end
  need(end > delay && extra >= 0 && extra < 960)
  return { packets, head, delay, extra, ms: (end - delay) / 48 }
}

function bytes(n, width = 1) {
  while (n >= 256 ** width) width++
  const out = new Uint8Array(width)
  for (let i = width - 1; i >= 0; i--) {
    out[i] = n % 256
    n = Math.floor(n / 256)
  }
  return out
}

function header(id, length) {
  let width = 1
  while (length >= 128 ** width - 1) width++
  return join(bytes(id), bytes(length + 128 ** width, width))
}

function box(id, ...parts) {
  return join(header(id, parts.reduce((n, part) => n + part.length, 0)), ...parts)
}

const num = (id, n) => box(id, bytes(n))
function real(id, n) {
  const view = new DataView(new ArrayBuffer(8))
  view.setFloat64(0, n)
  return box(id, new Uint8Array(view.buffer))
}

function tracks(video, audio) {
  const ns = (samples) => Math.round(samples * 1e9 / 48000)
  return box(TRACKS,
    box(0xae, num(0xd7, 1), num(0x73c5, 1), num(0x83, 1), box(0x86, text(video.codec)), box(0xe0, video.video),
      video.config ? box(0x63a2, video.config) : [], video.frameNs ? num(0x23e383, video.frameNs) : []),
    box(0xae, num(0xd7, 2), num(0x73c5, 2), num(0x83, 2), box(0x86, text('A_OPUS')), box(0x63a2, audio.head),
      num(0x56aa, ns(audio.delay)), num(0x56bb, 80000000), box(0xe1, real(0xb5, 48000), num(0x9f, 2))))
}

/** Interleave the copied pictures and the new sound, with an index for seeking. */
export async function writeWebM({ file, film, sound, start, whole, tags = {}, signal }) {
  const audio = await opusTrack(sound, signal)
  const { frames, track, seconds } = film
  const from = start * 1000
  const to = Math.min(seconds * 1000, whole ? Infinity : from + audio.ms)
  if (!(to > Math.max(0, from)) || !frames.some((f) => !f.flags && f.time < to)) throw Error('The video does not play in this range. Choose another range or turn off “With the video”.')
  // Decode from the preceding keyframe. Mark the pictures before the cut invisible.
  let first = 0, opening = 0
  for (let i = 0; i < frames.length; i++) {
    if (frames[i].time > from) break
    if (frames[i].key) first = i
    if (!frames[i].flags) opening = i
  }
  const ebml = box(0x1a45dfa3, num(0x4286, 1), num(0x42f7, 1), num(0x42f2, 4), num(0x42f3, 8),
    box(0x4282, text('webm')), num(0x4287, 4), num(0x4285, 2))
  const app = text('Bloodline')
  const info = box(INFO, num(0x2ad7b1, 1000000), real(0x4489, Math.max(audio.ms, to - from)),
    box(0x4d80, app), box(0x5741, app), tags.title ? box(0x7ba9, text(tags.title)) : [])
  const parts = [info, tracks(track, audio)]
  let position = parts[0].length + parts[1].length
  const cues = []
  let base, blocks
  function finish() {
    if (!blocks) return
    const cluster = new Blob(blocks)
    const prefix = header(CLUSTER, cluster.size)
    parts.push(prefix, cluster)
    position += prefix.length + cluster.size
  }
  function add(time, number, flags, data, padding = 0) {
    const key = number === 1 && (flags & 128)
    if (!blocks || time - base >= 1000 || key) {
      finish()
      base = time
      blocks = [num(0xe7, base)]
      if (key) cues.push(box(0xbb, num(0xb3, time), box(0xb7, num(0xf7, 1), num(0xf1, position))))
    }
    const dt = time - base
    need(dt >= -32768 && dt <= 32767)
    const block = Uint8Array.of(128 + number, dt >> 8, dt, flags)
    if (padding) {
      // Signed DiscardPadding on the last packet removes the encoder's trailing silence.
      const tail = box(0x75a2, bytes(Math.round(padding * 1e9 / 48000), 4))
      const prefix = header(0xa1, 4 + data.size)
      blocks.push(header(0xa0, prefix.length + 4 + data.size + tail.length), prefix, block, data, tail)
    } else blocks.push(header(0xa3, 4 + data.size), block, data)
  }
  let a = 0, i = first
  while (a < audio.packets.length || i < frames.length) {
    if ((a + i - first) % 1024 === 0) {
      await breathe()
      signal?.throwIfAborted()
    }
    const frame = frames[i]
    const time = frame && frame.time < to ? Math.max(0, Math.round(frame.time - from)) : Infinity
    if (a < audio.packets.length && a * 20 < time) {
      const packet = audio.packets[a]
      const padding = a === audio.packets.length - 1 ? audio.extra : 0
      add(a * 20, 2, padding ? 0 : 128, sound.slice(packet.offset, packet.end), padding)
      a++
    } else if (time < Infinity) {
      const flags = (frame.key ? 128 : 0) | (i < opening ? 8 : frame.flags)
      add(time, 1, flags, file.slice(frame.offset, frame.end))
      i++
    } else break
  }
  finish()
  const index = new Blob(cues)
  parts.push(header(0x1c53bb6b, index.size), index)
  const segment = new Blob(parts)
  return new Blob([ebml, header(SEGMENT, segment.size), segment], { type: 'video/webm' })
}
