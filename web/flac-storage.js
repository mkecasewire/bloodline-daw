// Lossless FLAC storage for IndexedDB samples: detects exact 16/24-bit float32 audio,
// encodes and decodes via engine.wasm, and verifies every float bit before accepting FLAC.
import { alloc, instantiate } from './wasm.js'
import { workerFault } from './late.js'

const MIN_RATE = 8000
const MAX_RATE = 192000
const MAX_CHANNELS = 8
const INV_32768 = 1 / 32768
const INV_32767_F32 = Math.fround(1 / 32767)
const INV_8388608 = 1 / 8388608
const MAX_WRITE_SAMPLES = 262144
const PUSH_BYTES = 262144
const FLAC_DEC_MORE = 0
const FLAC_DEC_AUDIO = 1
const FLAC_DEC_END = 2
const IDLE_TERMINATE_MS = 5000
// How often to look whether something more urgent has ended.
const BUSY_MS = 500

/**
 * Returns the narrowest FLAC PCM format (`{ bits, scale }`) that reproduces `sample` bit-for-bit,
 * or null if any sample cannot be represented exactly (e.g. processed float32, -0.0, NaN or >1.0).
 */
export const detectFlacFormat = (sample) => formatOf(formatsOf(sample))

function formatOf(mask) {
  if (mask & 1) return { bits: 16, scale: 'pow2' }
  if (mask & 2) return { bits: 16, scale: 'asym' }
  return mask ? { bits: 24, scale: 'pow2' } : null
}

// Candidate bitmask: 1 = 16-bit pow2 (s/32768), 2 = 16-bit asym (Chrome decodeAudioData), 4 = 24-bit pow2 (s/8388608).
const ANY_FORMAT = 7

/** Which of the formats in `mask` reproduce `sample`, 0 if none. */
function formatsOf(sample, mask = ANY_FORMAT) {
  if (!sample || typeof sample !== 'object') return 0
  const { rate, channels } = sample
  if (!Number.isInteger(rate) || rate < MIN_RATE || rate > MAX_RATE) return 0
  if (!Array.isArray(channels) || channels.length < 1 || channels.length > MAX_CHANNELS) return 0
  const frames = channels[0]?.length ?? 0
  if (frames <= 0) return 0
  for (const ch of channels) {
    if (!(ch instanceof Float32Array) || ch.length !== frames) return 0
  }
  for (const ch of channels) {
    const words = new Uint32Array(ch.buffer, ch.byteOffset, frames)
    for (let i = 0; i < frames; i++) {
      const w = words[i]
      if (w === 0) continue
      if (w === 0x80000000) return 0 // -0.0 cannot round-trip through integer 0.
      const x = ch[i]
      if (!(x >= -1 && x <= 1)) return 0
      if (mask & 1) {
        const v = x * 32768
        if ((v | 0) !== v || v > 32767) mask &= ~1
      }
      if (mask & 2) {
        if (x < 0) {
          const v = x * 32768
          if ((v | 0) !== v) mask &= ~2
        } else {
          const q = Math.round(x * 32767)
          if (q > 32767 || Math.fround(q * INV_32767_F32) !== x) mask &= ~2
        }
      }
      if (mask & 4) {
        const v = x * 8388608
        if ((v | 0) !== v || v > 8388607) mask &= ~4
      }
      if (!mask) return 0
    }
  }
  return mask
}

/** True iff `a` and `b` have identical rate, channels and every single float32 bit pattern. */
export function sameFloatBits(a, b) {
  if (!a || !b || a.rate !== b.rate || a.channels.length !== b.channels.length) return false
  for (let ch = 0; ch < a.channels.length; ch++) {
    const ca = a.channels[ch]
    const cb = b.channels[ch]
    if (ca.length !== cb.length) return false
    const wa = new Uint32Array(ca.buffer, ca.byteOffset, ca.length)
    const wb = new Uint32Array(cb.buffer, cb.byteOffset, cb.length)
    for (let i = 0; i < wa.length; i++) if (wa[i] !== wb[i]) return false
  }
  return true
}

/**
 * Encodes sound that comes bit by bit, `frames` in all. `write(channels)` gives the finished blocks as `{ parts, sizes }`: their bytes, and how
 * many each block has. `finish()` adds the `header` that belongs in front. Both give null if FLAC is not smaller than raw float32.
 */
function openFlacEncoder(x, { rate, count, frames, bits, scale }) {
  const rawBytes = frames * count * 4
  const handle = x.bl_flac_open(rate, count, bits)
  if (!handle) return null

  const blockFrames = Math.max(1, Math.min(frames, Math.floor(MAX_WRITE_SAMPLES / count)))
  const inBytes = blockFrames * count * 4
  let inPtr = 0
  let outPtr = 0
  let outCap = 0
  let totalBytes = 42

  const reserve = (bytes) => {
    if (bytes <= outCap) return
    if (outPtr) {
      x.blood_free(outPtr, outCap)
      outPtr = 0
      outCap = 0
    }
    outPtr = alloc(x, bytes)
    outCap = bytes
  }

  // Adds what the encoder has ready to `parts` and `sizes`.
  const take = (parts, sizes) => {
    const need = x.bl_flac_take(handle, outPtr, outCap) >>> 0
    if (need) {
      if (need > outCap) {
        reserve(need)
        if ((x.bl_flac_take(handle, outPtr, outCap) >>> 0) !== need) return false
      }
      totalBytes += need
      if (totalBytes >= rawBytes) return false
      parts.push(new Uint8Array(x.memory.buffer, outPtr, need).slice())
    }
    const blocks = x.bl_flac_take_sizes(handle, outPtr, Math.floor(outCap / 4)) >>> 0
    if (blocks) {
      if (blocks * 4 > outCap) {
        reserve(blocks * 4)
        if ((x.bl_flac_take_sizes(handle, outPtr, blocks) >>> 0) !== blocks) return false
      }
      sizes.push(new Uint32Array(x.memory.buffer, outPtr, blocks).slice())
    }
    return true
  }

  return {
    write(channels) {
      if (!inPtr) inPtr = alloc(x, inBytes)
      const parts = []
      const sizes = []
      const mul = bits === 16 ? 32768 : 8388608
      const length = channels[0].length
      for (let at = 0; at < length; at += blockFrames) {
        const n = Math.min(blockFrames, length - at)
        const samples = n * count
        const dst = new Int32Array(x.memory.buffer, inPtr, samples)
        if (scale === 'pow2') {
          if (count === 2) {
            const l = channels[0]
            const r = channels[1]
            for (let i = 0, o = 0; i < n; i++, o += 2) {
              dst[o] = l[at + i] * mul
              dst[o + 1] = r[at + i] * mul
            }
          } else if (count === 1) {
            const c0 = channels[0]
            for (let i = 0; i < n; i++) dst[i] = c0[at + i] * mul
          } else {
            for (let i = 0, o = 0; i < n; i++) {
              for (let ch = 0; ch < count; ch++) dst[o++] = channels[ch][at + i] * mul
            }
          }
        } else {
          for (let i = 0, o = 0; i < n; i++) {
            for (let ch = 0; ch < count; ch++) {
              const v = channels[ch][at + i]
              dst[o++] = v < 0 ? v * 32768 : Math.round(v * 32767)
            }
          }
        }
        if (!x.bl_flac_write(handle, inPtr, samples) || !take(parts, sizes)) return null
      }
      return { parts, sizes }
    },
    finish() {
      const parts = []
      const sizes = []
      if (!x.bl_flac_finish(handle) || !take(parts, sizes)) return null
      reserve(42)
      if ((x.bl_flac_header(handle, outPtr, outCap) >>> 0) !== 42) return null
      return { header: new Uint8Array(x.memory.buffer, outPtr, 42).slice(), parts, sizes }
    },
    close() {
      if (inPtr) x.blood_free(inPtr, inBytes)
      if (outPtr) x.blood_free(outPtr, outCap)
      x.bl_flac_close(handle)
    },
  }
}

/** One array with all of `parts`, which are of the kind `Type`. */
function joined(Type, parts) {
  const all = new Type(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return all
}

/** Encodes `sample` with `engine.wasm`'s `bl_flac_*` exports, returning null if FLAC is not smaller than raw float32. */
export function encodeFlacSample(x, { rate, channels }, { bits, scale }) {
  const head = { rate, count: channels.length, frames: channels[0].length, bits, scale }
  const encoder = openFlacEncoder(x, head)
  if (!encoder) return null
  try {
    const made = encoder.write(channels)
    const end = made && encoder.finish()
    if (!end) return null
    const data = joined(Uint8Array, [end.header, ...made.parts, ...end.parts])
    return { format: 'flac', ...head, data, frameSizes: joined(Uint32Array, [...made.sizes, ...end.sizes]) }
  } finally {
    encoder.close()
  }
}

/**
 * Packs a long recording piece by piece, so that it never lies in memory whole. All pieces but the last have whole blocks. `add(channels)`
 * gives `{ data, sizes }`, the next bytes of the file behind its header, once they were decoded again and are the same in every bit, and with the last
 * piece `bits`, `scale` and the `header`. Where that format does not hold for all of it, it gives only `{ formats }`, those of `formats` to begin again with,
 * or 0 if it stays as it is.
 */
export function openFlacPacker(x, { rate, count, frames, formats = ANY_FORMAT }) {
  let encoder, format
  let at = 0
  return {
    add(channels) {
      formats = formatsOf({ rate, channels }, formats)
      const narrowest = formatOf(formats)
      if (!narrowest) return { formats: 0 }
      format ??= narrowest
      if (narrowest.bits !== format.bits || narrowest.scale !== format.scale) return { formats }
      encoder ??= openFlacEncoder(x, { rate, count, frames, ...format })
      const made = encoder?.write(channels)
      if (!made) return { formats: 0 }
      const length = channels[0].length
      const end = at + length === frames ? encoder.finish() : { parts: [], sizes: [] }
      if (!end) return { formats: 0 }
      const data = joined(Uint8Array, [...made.parts, ...end.parts])
      const sizes = joined(Uint32Array, [...made.sizes, ...end.sizes])
      if (sizes.length !== Math.ceil(length / BLOCK_FRAMES)) return { formats: 0 }
      const back = decodeFlacPart(x, { rate, count, frames, ...format, part: { first: at / BLOCK_FRAMES, at, sizes, data } })
      if (!sameFloatBits({ rate, channels }, back)) return { formats: 0 }
      at += length
      return { data, sizes, ...(end.header && { ...format, header: end.header }) }
    },
    close() { encoder?.close() },
  }
}

function readU24Be(bytes, at) {
  return (bytes[at] << 16) | (bytes[at + 1] << 8) | bytes[at + 2]
}

function readBytesSlice(parts, state, len, dst) {
  let written = 0
  while (written < len) {
    while (state.partIndex < parts.length && state.partOffset >= parts[state.partIndex].length) {
      state.partIndex++
      state.partOffset = 0
    }
    if (state.partIndex >= parts.length) throw Error('Stored FLAC audio ended early')
    const part = parts[state.partIndex]
    const n = Math.min(len - written, part.length - state.partOffset)
    dst.set(part.subarray(state.partOffset, state.partOffset + n), written)
    state.partOffset += n
    written += n
  }
}

// The frames in each block of a stored file but the last; see `flac/encoder.blood`.
const BLOCK_FRAMES = 4096

/**
 * Which bytes of a stored FLAC file hold frames `from` to `from + count`: `{ first, at, sizes, start, end }`, where `first` is the first of
 * its blocks, `at` the first frame of that, and `sizes` the bytes of each. Nothing if the file has no list of its blocks and has to be read whole.
 */
export function flacPart({ frames, frameSizes }, from, count) {
  if (!(frameSizes instanceof Uint32Array) || frameSizes.length !== Math.ceil(frames / BLOCK_FRAMES)) return
  const first = Math.floor(from / BLOCK_FRAMES)
  const last = Math.max(first, Math.ceil(Math.min(frames, from + count) / BLOCK_FRAMES))
  let start = 42
  for (let i = 0; i < first; i++) start += frameSizes[i]
  const sizes = frameSizes.slice(first, last)
  return { first, at: first * BLOCK_FRAMES, sizes, start, end: sizes.reduce((sum, size) => sum + size, start) }
}

/** The blocks of `part` as `flacPart` gives it, with its bytes in `data`: sound from frame `at` on. */
function decodeFlacPart(x, { rate, count, frames, bits, scale = 'pow2', part }) {
  const { first, at: from, sizes, data } = part
  const total = Math.min(frames - from, sizes.length * BLOCK_FRAMES)
  const channels = Array.from({ length: count }, () => new Float32Array(Math.max(0, total)))
  if (total <= 0) return { rate, channels }
  // The head of a file with these numbers. How long it is and its checksum are left out.
  const header = new Uint8Array(42)
  header.set([0x66, 0x4c, 0x61, 0x43, 0x80, 0, 0, 34, BLOCK_FRAMES >> 8, BLOCK_FRAMES & 255, BLOCK_FRAMES >> 8, BLOCK_FRAMES & 255])
  header.set([rate >> 12, (rate >> 4) & 255, ((rate & 15) << 4) | ((count - 1) << 1) | ((bits - 1) >> 4), ((bits - 1) & 15) << 4], 18)
  const most = sizes.reduce((high, size) => Math.max(high, size), 0)
  const room = BLOCK_FRAMES * count
  let handle = 0n
  const memory = []
  const take = (bytes) => (memory.push([alloc(x, bytes), bytes]), memory.at(-1)[0])
  try {
    const headerPtr = take(42)
    new Uint8Array(x.memory.buffer, headerPtr, 42).set(header)
    handle = x.bl_flac_fdec_open(headerPtr, 42)
    if (!handle || !x.bl_flac_fdec_from(handle, first)) throw Error('Could not open frame-indexed FLAC decoder')
    const packetPtr = take(most)
    const outPtr = take(room * 4)
    let at = 0
    let offset = 0
    for (const size of sizes) {
      new Uint8Array(x.memory.buffer, packetPtr, size).set(data.subarray(offset, offset + size))
      offset += size
      const n = x.bl_flac_fdec_frame_f32(handle, packetPtr, size, scale === 'asym' ? 1 : 0, outPtr, room)
      if (n !== Math.min(BLOCK_FRAMES, total - at) * count) throw Error('Stored FLAC audio is damaged')
      const view = new Float32Array(x.memory.buffer, outPtr, n)
      for (const [side, channel] of channels.entries()) for (let i = side, to = at; i < n; i += count, to++) channel[to] = view[i]
      at += n / count
    }
    return { rate, channels }
  } finally {
    for (const [ptr, bytes] of memory) x.blood_free(ptr, bytes)
    if (handle) x.bl_flac_fdec_close(handle)
  }
}

function decodeFlacIndexed(x, record, parts) {
  const { rate, count, frames, bits, scale = 'pow2', frameSizes } = record
  let totalBytes = 0
  for (const p of parts) totalBytes += p.byteLength
  if (totalBytes < 42) throw Error('Stored FLAC header is truncated')
  if (!(frameSizes instanceof Uint32Array) || !frameSizes.length) throw Error('Invalid FLAC frame size table')
  let maxPacket = 0
  let sumBytes = 42
  for (let i = 0; i < frameSizes.length; i++) {
    const sz = frameSizes[i]
    if (!sz) throw Error('Invalid FLAC frame size')
    sumBytes += sz
    if (sumBytes > totalBytes) throw Error('Stored FLAC frame sizes exceed stored bytes')
    if (sz > maxPacket) maxPacket = sz
  }
  if (sumBytes !== totalBytes) throw Error('Stored FLAC frame sizes do not match stored bytes')

  const header = new Uint8Array(42)
  const cursor = { partIndex: 0, partOffset: 0 }
  readBytesSlice(parts, cursor, 42, header)
  const hRate = readU24Be(header, 18) >>> 4
  const hChannels = ((header[20] >> 1) & 7) + 1
  const hBits = (((header[20] & 1) << 4) | (header[21] >> 4)) + 1
  const hFramesHi = header[21] & 0x0f
  const hFramesLo = ((header[22] << 24) | (header[23] << 16) | (header[24] << 8) | header[25]) >>> 0
  const hFrames = hFramesHi * 4294967296 + hFramesLo
  if (hRate !== rate || hChannels !== count || hBits !== bits || (hFrames && hFrames !== frames)) {
    throw Error('Stored FLAC stream info does not match metadata')
  }

  const maxBlockFrames = Math.max(1, ((header[10] << 8) | header[11]))
  // Only these frames are kept, and nothing after them is decoded.
  const { at: first, count: wanted } = record.part ?? { at: 0, count: frames }
  const end = first + wanted
  const channels = Array.from({ length: count }, () => new Float32Array(wanted))
  const scaleMode = scale === 'asym' ? 1 : 0
  const outCap = Math.max(maxBlockFrames, 4096) * count
  let hdrPtr = 0
  let pktPtr = 0
  let outPtr = 0
  let handle = 0n
  try {
    hdrPtr = alloc(x, 42)
    new Uint8Array(x.memory.buffer, hdrPtr, 42).set(header)
    handle = x.bl_flac_fdec_open(hdrPtr, 42)
    x.blood_free(hdrPtr, 42)
    hdrPtr = 0
    if (!handle) throw Error('Could not open frame-indexed FLAC decoder')
    pktPtr = alloc(x, maxPacket)
    outPtr = alloc(x, outCap * 4)

    const singlePart = parts.length === 1 ? parts[0] : null
    let at = 0
    let off = 42
    for (let fi = 0; fi < frameSizes.length && at < end; fi++) {
      const sz = frameSizes[fi]
      const dstBytes = new Uint8Array(x.memory.buffer, pktPtr, sz)
      if (singlePart) {
        dstBytes.set(singlePart.subarray(off, off + sz))
        off += sz
      } else {
        readBytesSlice(parts, cursor, sz, dstBytes)
      }
      const n = x.bl_flac_fdec_frame_f32(handle, pktPtr, sz, scaleMode, outPtr, outCap)
      if (n < 0) throw Error('Stored FLAC audio is damaged')
      if (n % count !== 0) throw Error('Incomplete FLAC frame')
      const blockFrames = n / count
      if (at + blockFrames > frames) throw Error('Stored FLAC audio is longer than expected')
      const from = Math.max(0, first - at)
      const to = Math.min(blockFrames, end - at)
      const view = new Float32Array(x.memory.buffer, outPtr, n)
      if (count === 2) {
        const l = channels[0]
        const r = channels[1]
        for (let i = from, s = 2 * from, o = at + from - first; i < to; i++, s += 2, o++) {
          l[o] = view[s]
          r[o] = view[s + 1]
        }
      } else if (count === 1) {
        if (to > from) channels[0].set(view.subarray(from, to), at + from - first)
      } else {
        for (let i = from, s = count * from, o = at + from - first; i < to; i++, o++) {
          for (let ch = 0; ch < count; ch++, s++) channels[ch][o] = view[s]
        }
      }
      at += blockFrames
    }
    if (at < end || (!record.part && at !== frames)) throw Error('Stored FLAC audio ended early')
    return record.part ? { rate, frames, at: first, channels } : { rate, channels }
  } finally {
    if (hdrPtr) x.blood_free(hdrPtr, 42)
    if (pktPtr) x.blood_free(pktPtr, maxPacket)
    if (outPtr) x.blood_free(outPtr, outCap * 4)
    if (handle) x.bl_flac_fdec_close(handle)
  }
}

/**
 * Decodes a stored FLAC record (`{ rate, count, frames, bits, scale, data | parts, frameSizes? }`) back to `{ rate, channels }`. Its `part`
 * can be blocks with their bytes, as `flacPart` gives them, or `{ at, count }`: only those frames, as `{ rate, frames, at, channels }`.
 */
export function decodeFlacSample(x, record) {
  if (!record || record.format !== 'flac') throw Error('Not a stored FLAC record')
  const { rate, count, frames, bits, scale = 'pow2' } = record
  if (!Number.isInteger(rate) || rate < MIN_RATE || rate > MAX_RATE) throw Error('Invalid FLAC sample rate')
  if (!Number.isInteger(count) || count < 1 || count > MAX_CHANNELS) throw Error('Invalid FLAC channel count')
  if (!Number.isSafeInteger(frames) || frames <= 0) throw Error('Invalid FLAC frame count')
  if (bits !== 16 && bits !== 24) throw Error('Unsupported FLAC bit depth')
  if (scale !== 'pow2' && !(scale === 'asym' && bits === 16)) throw Error('Unsupported FLAC float mapping')
  if (record.part?.data) return decodeFlacPart(x, record)
  const parts = record.parts ?? (record.data ? [record.data] : null)
  if (!Array.isArray(parts) || !parts.length || !parts.every((p) => p instanceof Uint8Array)) {
    throw Error('Missing stored FLAC audio bytes')
  }
  if (record.frameSizes !== undefined) {
    return decodeFlacIndexed(x, record, parts)
  }
  const sample = decodeFlacStream(x, record, parts)
  if (!record.part) return sample
  const { at, count: wanted } = record.part
  return { rate, frames, at, channels: sample.channels.map((data) => data.slice(at, at + wanted)) }
}

function decodeFlacStream(x, record, parts) {
  const { rate, count, frames, bits, scale = 'pow2' } = record
  const channels = Array.from({ length: count }, () => new Float32Array(frames))
  const handle = x.bl_flac_dec_open()
  if (!handle) throw Error('Could not open FLAC decoder')

  let inPtr = 0
  let outPtr = 0
  let infoPtr = 0
  let outCap = Math.max(8192 * count, 16384)
  try {
    inPtr = alloc(x, PUSH_BYTES)
    outPtr = alloc(x, outCap * 4)
    infoPtr = alloc(x, 20)

    let partIndex = 0
    let partOffset = 0
    let finished = false
    let checkedInfo = false
    let at = 0
    const inv = bits === 16 ? INV_32768 : INV_8388608

    while (true) {
      const step = x.bl_flac_dec_step(handle) >>> 0
      if (step === FLAC_DEC_AUDIO) {
        if (!checkedInfo) {
          if ((x.bl_flac_dec_info(handle, infoPtr, 5) >>> 0) !== 5) throw Error('Missing FLAC stream info')
          const info = new Uint32Array(x.memory.buffer, infoPtr, 5)
          const infoFrames = info[3] + info[4] * 4294967296
          if (info[0] !== rate || info[1] !== count || info[2] !== bits || (infoFrames && infoFrames !== frames)) {
            throw Error('Stored FLAC stream info does not match metadata')
          }
          checkedInfo = true
        }
        const n = x.bl_flac_dec_take(handle, outPtr, outCap) >>> 0
        if (n > outCap) {
          x.blood_free(outPtr, outCap * 4)
          outPtr = 0
          outCap = 0
          outPtr = alloc(x, n * 4)
          outCap = n
          if ((x.bl_flac_dec_take(handle, outPtr, outCap) >>> 0) !== n) throw Error('FLAC decoded block size changed')
        }
        if (n % count !== 0) throw Error('Incomplete FLAC frame')
        const blockFrames = n / count
        if (at + blockFrames > frames) throw Error('Stored FLAC audio is longer than expected')
        const view = new Int32Array(x.memory.buffer, outPtr, n)
        if (scale === 'pow2') {
          if (count === 2) {
            const l = channels[0]
            const r = channels[1]
            for (let i = 0, s = 0; i < blockFrames; i++, s += 2) {
              l[at + i] = view[s] * inv
              r[at + i] = view[s + 1] * inv
            }
          } else if (count === 1) {
            const c0 = channels[0]
            for (let i = 0; i < blockFrames; i++) c0[at + i] = view[i] * inv
          } else {
            for (let i = 0, s = 0; i < blockFrames; i++) {
              for (let ch = 0; ch < count; ch++, s++) channels[ch][at + i] = view[s] * inv
            }
          }
        } else {
          for (let i = 0, s = 0; i < blockFrames; i++) {
            for (let ch = 0; ch < count; ch++, s++) {
              const v = view[s]
              channels[ch][at + i] = v < 0 ? v * INV_32768 : Math.fround(v * INV_32767_F32)
            }
          }
        }
        at += blockFrames
      } else if (step === FLAC_DEC_MORE) {
        while (partIndex < parts.length && partOffset >= parts[partIndex].length) {
          partIndex++
          partOffset = 0
        }
        if (partIndex < parts.length) {
          const part = parts[partIndex]
          const n = Math.min(PUSH_BYTES, part.length - partOffset)
          new Uint8Array(x.memory.buffer, inPtr, n).set(part.subarray(partOffset, partOffset + n))
          if (!x.bl_flac_dec_push(handle, inPtr, n)) throw Error('FLAC decoder refused stored bytes')
          partOffset += n
        } else if (!finished) {
          if (!x.bl_flac_dec_finish(handle)) throw Error('FLAC decoder could not finish')
          finished = true
        } else {
          throw Error('FLAC decoder stalled')
        }
      } else if (step === FLAC_DEC_END) {
        break
      } else {
        throw Error('Stored FLAC audio is damaged')
      }
    }

    if (!checkedInfo || at !== frames) throw Error('Stored FLAC audio ended early')
    return { rate, channels }
  } finally {
    if (infoPtr) x.blood_free(infoPtr, 20)
    if (outPtr) x.blood_free(outPtr, outCap * 4)
    if (inPtr) x.blood_free(inPtr, PUSH_BYTES)
    x.bl_flac_dec_close(handle)
  }
}

/** Encodes `sample` to FLAC, decodes it back with full MD5 verification, and returns the record only when every float32 bit matches. */
export function compressAndVerify(x, sample) {
  const format = detectFlacFormat(sample)
  if (!format) return null
  const encoded = encodeFlacSample(x, sample, format)
  if (!encoded) return null
  let decoded
  try {
    decoded = decodeFlacStream(x, encoded, [encoded.data])
  } catch {
    return null
  }
  return sameFloatBits(sample, decoded) ? encoded : null
}

function defaultIdle(run) {
  if (typeof globalThis.requestIdleCallback === 'function') {
    const id = globalThis.requestIdleCallback(() => run(), { timeout: 2000 })
    return () => globalThis.cancelIdleCallback?.(id)
  }
  const id = setTimeout(run, 50)
  return () => clearTimeout(id)
}

/** An `idle` that also waits until `busy()` is false, for work that would hold up something more urgent. */
export function idleUnless(busy, idle = defaultIdle, later = setTimeout) {
  return (run) => {
    let stopped = false
    let cancel = () => {}
    function look() {
      if (stopped) return
      if (busy()) return void later(look, BUSY_MS)
      cancel = idle(() => (busy() ? look() : run()))
    }
    look()
    return () => {
      stopped = true
      cancel()
    }
  }
}

function defaultPoolSize() {
  return Math.min(4, Math.max(1, globalThis.navigator?.hardwareConcurrency || 4))
}

/** One lazy Web Worker channel; optional `idleMs` terminates the worker after quiet periods to free wasm memory. */
function workerChannel(loadWasm, workerUrl, idleMs = 0) {
  let worker = null
  let sentWasm = false
  let closed = false
  let seq = 0
  let timer = 0
  let inflight = 0
  const pending = new Map()

  function drop(error) {
    clearTimeout(timer)
    timer = 0
    if (worker) {
      worker.terminate()
      worker = null
      sentWasm = false
    }
    for (const { reject } of pending.values()) reject(error)
    pending.clear()
    inflight = 0
  }

  function armIdle() {
    if (!idleMs || inflight || !worker) return
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (!inflight && worker) {
        worker.terminate()
        worker = null
        sentWasm = false
      }
      timer = 0
    }, idleMs)
  }

  async function ask(payload, transfer = []) {
    if (closed) throw Error('FLAC storage closed')
    clearTimeout(timer)
    timer = 0
    inflight++
    try {
      let wasm = sentWasm ? null : await loadWasm()
      if (closed) throw Error('FLAC storage closed')
      if (!worker) {
        wasm ??= await loadWasm()
        if (closed) throw Error('FLAC storage closed')
        worker = new Worker(workerUrl, { type: 'module' })
        sentWasm = false
        worker.onmessage = ({ data }) => {
          const job = pending.get(data.seq)
          if (!job) return
          pending.delete(data.seq)
          inflight--
          armIdle()
          if (data.ok) job.resolve(data.result)
          else job.reject(Error(data.message || 'FLAC worker failed'))
        }
        worker.onmessageerror = () => drop(Error('FLAC worker message failed'))
        worker.onerror = (event) => drop(Error(workerFault(event)))
      }
      const id = ++seq
      const first = !sentWasm
      const message = first ? { seq: id, wasm, ...payload } : { seq: id, ...payload }
      return await new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject })
        try {
          worker.postMessage(message, [...new Set(transfer)])
          if (first) sentWasm = true
        } catch (error) {
          pending.delete(id)
          inflight--
          armIdle()
          reject(error)
        }
      })
    } catch (error) {
      if (pending.size < inflight) {
        inflight--
        armIdle()
      }
      throw error
    }
  }

  return {
    ask,
    busy: () => inflight,
    close() {
      closed = true
      drop(Error('FLAC storage closed'))
    },
  }
}

/** Lazy pool of up to `size` decode workers, always picking an idle worker first and terminating quiet ones. */
function workerPool(loadWasm, workerUrl, size, idleMs) {
  const max = Math.max(1, Math.floor(size) || 1)
  const channels = []
  let closed = false

  function pick() {
    let best = null
    for (const ch of channels) {
      if (ch.busy() === 0) return ch
      if (!best || ch.busy() < best.busy()) best = ch
    }
    if (channels.length < max) {
      const ch = workerChannel(loadWasm, workerUrl, idleMs)
      channels.push(ch)
      return ch
    }
    return best
  }

  return {
    ask(payload, transfer = []) {
      if (closed) return Promise.reject(Error('FLAC storage closed'))
      return pick().ask(payload, transfer)
    },
    size: () => channels.length,
    close() {
      closed = true
      for (const ch of channels) ch.close()
      channels.length = 0
    },
  }
}

/** Browser FLAC storage backend: parallel decode workers and a separate background-compress worker. */
export function createFlacStorage(
  loadWasm,
  {
    workerUrl = new URL('./flac-storage-worker.js', import.meta.url),
    idle = defaultIdle,
    idleMs = IDLE_TERMINATE_MS,
    poolSize = defaultPoolSize(),
  } = {},
) {
  const decoders = workerPool(loadWasm, workerUrl, poolSize, idleMs)
  const encoder = workerChannel(loadWasm, workerUrl, idleMs)
  return {
    compress(sample) {
      const transfer = Array.isArray(sample?.channels)
        ? sample.channels.filter((ch) => ch?.buffer instanceof ArrayBuffer).map((ch) => ch.buffer)
        : []
      return encoder.ask({ type: 'compress', sample }, transfer)
    },
    decode(record) {
      const buffers = Array.isArray(record?.parts)
        ? record.parts.filter((p) => p?.buffer instanceof ArrayBuffer).map((p) => p.buffer)
        : record?.data?.buffer instanceof ArrayBuffer ? [record.data.buffer] : []
      if (record?.part) buffers.push(record.part.data.buffer)
      if (record?.frameSizes?.buffer instanceof ArrayBuffer) buffers.push(record.frameSizes.buffer)
      return decoders.ask({ type: 'decode', record }, buffers)
    },
    /** As `openFlacPacker`, in a worker of its own, which ends with it. */
    packer(head) {
      const worker = workerChannel(loadWasm, workerUrl)
      return {
        add: (channels) => worker.ask({ type: 'pack', head, channels }, channels.map((data) => data.buffer)),
        close: () => worker.close(),
      }
    },
    idle,
    close() {
      decoders.close()
      encoder.close()
    },
  }
}

/** In-process FLAC storage backend for Node tests and benchmarks, using the exact same wasm codec path. */
export function createInProcessFlacStorage(module, { idle = (run) => { const id = setTimeout(run, 0); return () => clearTimeout(id) } } = {}) {
  const x = instantiate(module)
  return {
    compress: async (sample) => compressAndVerify(x, sample),
    decode: async (record) => decodeFlacSample(x, record),
    packer(head) {
      const packer = openFlacPacker(x, head)
      return { add: async (channels) => packer.add(channels), close: packer.close }
    },
    idle,
    close() {},
  }
}

/**
 * Runs background raw -> FLAC conversion one storage key at a time during idle windows.
 * Never throws, never delays saves, and leaves raw entries untouched on any failure.
 * Long ones are read and packed in the steps of `long`: `head(key)` is the head of one, `read(key, at)` its channels from a frame on,
 * `write(key, at, data)` stores bytes of the file from `at` on, in steps of `long.step`, and `drop(key)` deletes those again.
 */
export function startFlacConversion({ flac, checked, isLive, canWrite, readRaw, swapToFlac, markChecked, long }) {
  const pending = []
  const queued = new Set()
  let running = false
  let cancelIdle = null
  let closed = false
  let resolveWaiter = null
  let waitPromise = null

  function finishWaiter() {
    if (!running && !cancelIdle && !pending.length && resolveWaiter) {
      const done = resolveWaiter
      resolveWaiter = null
      waitPromise = null
      done()
    }
  }

  function kick() {
    if (closed || !canWrite()) {
      pending.length = 0
      queued.clear()
      if (cancelIdle) {
        cancelIdle()
        cancelIdle = null
      }
      return finishWaiter()
    }
    if (running || cancelIdle || !pending.length) return finishWaiter()
    const idle = flac.idle ?? defaultIdle
    cancelIdle = idle(() => {
      cancelIdle = null
      void drainOne()
    })
  }

  const canGoOn = (key) => !closed && canWrite() && isLive(key)

  /** The record of a packed long recording, of which all but the first `long.step` bytes are stored already. Undefined if it stays as it is, and a number if other formats are left to try. */
  async function packLong(key, { rate, count, frames }, formats) {
    const packer = flac.packer({ rate, count, frames, formats })
    const sizes = []
    // The header comes last, so the first bytes wait for it.
    let first
    let filling = new Uint8Array(long.step)
    let filled = 42
    let stored = 0
    const put = async (data) => {
      if (!first) first = data
      else {
        await long.write(key, long.step + stored, data)
        stored += data.length
      }
    }
    try {
      for (let at = 0; at < frames; ) {
        const channels = await long.read(key, at)
        if (!channels || !canGoOn(key)) throw Error('The recording is gone')
        at += channels[0].length
        const made = await packer.add(channels)
        if (!made.data) return made.formats || undefined
        sizes.push(made.sizes)
        for (let from = 0; from < made.data.length; ) {
          const part = made.data.subarray(from, from + long.step - filled)
          filling.set(part, filled)
          filled += part.length
          from += part.length
          if (filled < long.step) continue
          await put(filling)
          filling = new Uint8Array(long.step)
          filled = 0
        }
        if (!made.header) continue
        if (filled) await put(filling.slice(0, filled))
        first.set(made.header)
        return { format: 'flac', rate, count, frames, bits: made.bits, scale: made.scale, data: first, stored, frameSizes: joined(Uint32Array, sizes) }
      }
    } finally {
      packer.close()
    }
  }

  async function packed(key, head) {
    let made = ANY_FORMAT
    try {
      while (typeof made === 'number') made = await packLong(key, head, made)
      return made
    } finally {
      if (!made?.data) await long.drop(key)
    }
  }

  async function drainOne() {
    if (running || closed || !canWrite() || !pending.length) return kick()
    running = true
    try {
      const key = pending.shift()
      queued.delete(key)
      if (checked.has(key) || !isLive(key)) return
      let raw, head
      try {
        head = flac.packer && await long?.head(key)
        raw = head || await readRaw(key)
      } catch {
        return
      }
      if (closed || !canWrite() || !raw) return
      if (raw.format === 'flac') {
        await markChecked(key)
        return
      }
      let encoded
      try {
        encoded = head ? await packed(key, head) : await flac.compress(raw)
      } catch {
        return
      }
      if (closed || !canWrite() || !isLive(key)) return
      if (!encoded) {
        await markChecked(key)
        return
      }
      await swapToFlac(key, encoded)
      // Without room for the swap, the recording is still as it was.
      if (head) await long.drop(key)
    } finally {
      running = false
      kick()
    }
  }

  return {
    schedule(keys) {
      if (closed || !canWrite()) return
      let added = false
      for (const key of keys) {
        if (key === undefined || checked.has(key) || queued.has(key)) continue
        queued.add(key)
        pending.push(key)
        added = true
      }
      if (added) kick()
    },
    settled() {
      if (!running && !cancelIdle && !pending.length) return Promise.resolve()
      if (!waitPromise) waitPromise = new Promise((resolve) => { resolveWaiter = resolve })
      return waitPromise
    },
    close() {
      closed = true
      pending.length = 0
      queued.clear()
      if (cancelIdle) {
        cancelIdle()
        cancelIdle = null
      }
      flac.close?.()
      finishWaiter()
    },
  }
}
