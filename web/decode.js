// Streaming WAV and AIFF decoder using the engine's `wave` and `convert` exports.
// Reads large files in bounded slices so peak memory stays well below twice the file size.
import { alloc, CHUNK } from './wasm.js'

const FULL_OPEN_LIMIT = 8 * 1024 * 1024
const PREFIX_SIZES = [65536, 262144, 1048576, 4194304]
const MAX_U32 = 0xffffffff
const MIN_RATE = 8000
const MAX_RATE = 192000
const INFO_WORDS = 9
/** Recordings longer than this many seconds are imported in pieces, like the ones the player reads in pieces. */
export const LONG_SECONDS = 300

const fourCC = (bytes, at) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3])

/** Whether the first 12 bytes begin a WAV, RF64 or BW64 container. */
export function isWave(header) {
  if (!header || header.length < 12) return false
  const id = fourCC(header, 0)
  return (id === 'RIFF' || id === 'RF64' || id === 'BW64') && fourCC(header, 8) === 'WAVE'
}

/** Whether the first 12 bytes begin an AIFF or AIFF-C container. */
export function isAiff(header) {
  if (!header || header.length < 12) return false
  const kind = fourCC(header, 8)
  return fourCC(header, 0) === 'FORM' && (kind === 'AIFF' || kind === 'AIFC')
}

/** Whether the first 12 bytes begin a WAV/RF64/BW64 or AIFF/AIFC container. */
export function isWaveOrAiff(header) {
  return isWave(header) || isAiff(header)
}

/** Checks that a file signature matches WAV/AIFF using only a 12-byte slice. */
export async function sniffFormat(blob, compressed = false) {
  const named = compressed && /\.(?:mp3|m4a|flac)$/i.test(blob?.name)
  if (named && blob.size < 12) throw Error('The audio file is incomplete.')
  if (!blob || blob.size < 12) return null
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer())
  if (isWave(head)) return 'wav'
  if (isAiff(head)) return 'aiff'
  if (compressed) {
    if (fourCC(head, 0) === 'fLaC') return 'flac'
    if (fourCC(head, 4) === 'ftyp') return 'm4a'
    if (fourCC(head, 0).startsWith('ID3') || (head[0] === 255 && (head[1] & 0xe6) === 0xe2)) return 'mp3'
    // A mislabeled text file can be arbitrarily large. Avoid a whole-file copy.
    if (named && fourCC(head, 0) !== 'OggS' && head.every(b => b >= 32 && b <= 126)) {
      throw Error('This file has no recognizable audio header.')
    }
  }
  return null
}

function readInfo(x, handle) {
  const byteLen = INFO_WORDS * 8
  const ptr = alloc(x, byteLen)
  try {
    const n = x.bl_wave_info(handle, ptr, INFO_WORDS) >>> 0
    if (n < INFO_WORDS) return null
    const values = new Float64Array(x.memory.buffer, ptr, INFO_WORDS).slice()
    return {
      container: values[0],
      rate: values[1],
      channels: values[2],
      bits: values[3],
      offset: values[4],
      frames: values[5],
      tempo: values[6],
      recovered: values[7] !== 0,
      recorded: values[8],
    }
  } finally {
    x.blood_free(ptr, byteLen)
  }
}

function openWithBytes(x, bytes, fileSize) {
  const ptr = bytes.length ? alloc(x, bytes.length) : 0
  try {
    if (ptr) new Uint8Array(x.memory.buffer, ptr, bytes.length).set(bytes)
    return x.bl_wave_open(ptr, bytes.length, BigInt(fileSize))
  } finally {
    if (ptr) x.blood_free(ptr, bytes.length)
  }
}

async function openWaveHandle(x, blob) {
  const size = blob.size
  if (!size) return { handle: 0n, info: null }
  if (size <= FULL_OPEN_LIMIT) {
    const all = new Uint8Array(await blob.slice(0, size).arrayBuffer())
    const handle = openWithBytes(x, all, size)
    if (!handle) return { handle: 0n, info: null }
    const info = readInfo(x, handle)
    if (!info) {
      x.bl_wave_close(handle)
      return { handle: 0n, info: null }
    }
    return { handle, info }
  }
  for (const prefixLen of PREFIX_SIZES) {
    const take = Math.min(size, prefixLen)
    const head = new Uint8Array(await blob.slice(0, take).arrayBuffer())
    const handle = openWithBytes(x, head, size)
    if (handle) {
      const info = readInfo(x, handle)
      if (info) return { handle, info }
      x.bl_wave_close(handle)
    }
    if (take === size) break
  }
  return { handle: 0n, info: null }
}

function mixChunk(channels, left, right, count, speakers) {
  // Match the Web Audio speaker downmix used by audio.js for whole compressed files.
  // WAV and AIFF retain their existing channel mix.
  if (speakers && channels.length === 4) {
    const [l, r, sl, sr] = channels
    for (let i = 0; i < count; i++) {
      left[i] = (l[i] + sl[i]) * 0.5
      right[i] = (r[i] + sr[i]) * 0.5
    }
    return
  }
  if (speakers && channels.length === 6) {
    const [l, r, center, , sl, sr] = channels
    for (let i = 0; i < count; i++) {
      left[i] = l[i] + Math.SQRT1_2 * (center[i] + sl[i])
      right[i] = r[i] + Math.SQRT1_2 * (center[i] + sr[i])
    }
    return
  }
  if (channels.length === 1) {
    left.set(channels[0].subarray(0, count))
    return
  }
  left.set(channels[0].subarray(0, count))
  right.set(channels[1].subarray(0, count))
  if (channels.length > 2) {
    const g = Math.SQRT1_2
    for (let ch = 2; ch < channels.length; ch++) {
      // The fourth channel of 5.1 is the subwoofer, which stereo leaves out.
      if (channels.length === 6 && ch === 3) continue
      const data = channels[ch]
      for (let i = 0; i < count; i++) {
        const mid = data[i] * g
        left[i] += mid
        right[i] += mid
      }
    }
  }
}

/**
 * Decodes a WAV, RF64, BW64, AIFF or AIFF-C Blob using `exports` (`engine.wasm`) in bounded slices.
 * A `targetRate` of 0 keeps the rate of the file, and `pick` gives only this channel, counted from 0.
 * Returns `{ rate, channels, tempo, container, sourceRate, bits, sides, recovered, recorded }`: how many channels the file has as
 * `sides`, and as the last the time in seconds where it was recorded or -1. `null` if unsupported/damaged.
 * With `take`, a recording of over `LONG_SECONDS` never lies in memory whole: `take({ rate, frames, recorded, at, channels })` gets
 * its next `pieceFrames` frames from `at` on, in buffers of their own, and the result has no `channels`.
 */
export async function decodeWaveBlob(x, blob, wantedRate, { chunkFrames = CHUNK, quality = 0, pick = -1, take, pieceFrames = 0 } = {}) {
  if (!blob || !blob.size) return null
  const { handle, info } = await openWaveHandle(x, blob)
  if (!handle || !info) return null

  let rawPtr = 0
  let rawCap = 0
  let decPtr = 0
  let decCap = 0
  try {
    const { rate: rawRate, channels, bits, offset, frames } = info
    const srcRate = Math.round(rawRate)
    const targetRate = wantedRate || srcRate
    if (
      !Number.isFinite(rawRate) ||
      rawRate <= 0 ||
      channels < 1 ||
      channels > 8 ||
      pick >= channels ||
      bits < 8 ||
      bits % 8 !== 0 ||
      frames < 1 ||
      !Number.isSafeInteger(offset) ||
      !Number.isSafeInteger(frames)
    ) {
      return null
    }
    const stride = channels * (bits / 8)
    const step = Math.max(256, chunkFrames)
    const sameRate = srcRate === targetRate && Math.abs(rawRate - srcRate) < 1e-6

    // Allocate reusable wasm buffers for decoding.
    rawCap = step * stride
    rawPtr = alloc(x, rawCap)
    decCap = step * 4
    decPtr = alloc(x, decCap)

    const decodeFramesAt = async (startFrame, count, chanBufs) => {
      const n = Math.min(count, frames - startFrame)
      if (n <= 0) return 0
      const byteStart = offset + startFrame * stride
      const byteEnd = byteStart + n * stride
      const raw = new Uint8Array(await blob.slice(byteStart, byteEnd).arrayBuffer())
      const availFrames = Math.min(n, Math.floor(raw.length / stride))
      if (availFrames <= 0) return 0
      const useBytes = availFrames * stride
      new Uint8Array(x.memory.buffer, rawPtr, useBytes).set(raw.subarray(0, useBytes))
      for (let ch = 0; ch < channels; ch++) {
        const got = x.bl_wave_decode(handle, rawPtr, useBytes, ch, decPtr, availFrames) >>> 0
        if (got < availFrames) return 0
        chanBufs[ch].set(new Float32Array(x.memory.buffer, decPtr, availFrames))
      }
      return availFrames
    }

    return await convertPieces(x, info, targetRate, decodeFramesAt, { step, sameRate, quality, pick, take, pieceFrames })
  } finally {
    if (handle) x.bl_wave_close(handle)
    if (rawPtr) x.blood_free(rawPtr, rawCap)
    if (decPtr) x.blood_free(decPtr, decCap)
  }
}

/** WAV, AIFF and compressed imports use the same continuous resampler and output boundaries.
 * read fills the channel buffers, starting at the requested frame, in ascending order. */
export async function convertPieces(x, info, targetRate, read, {
  step = CHUNK, sameRate = info.rate === targetRate, quality = 0, pick = -1, take, pieceFrames,
}) {
  const { rate: rawRate, channels, frames, tempo, container, bits, recorded, recovered } = info
  const srcRate = Math.round(rawRate)
  const outChannels = channels === 1 || pick >= 0 ? 1 : 2
  const chanBufs = Array.from({ length: channels }, () => new Float32Array(step))
  const decodeFramesAt = (at, count) => read(at, count, chanBufs)
  let resampler = 0n
  let fedLPtr = 0
  let fedRPtr = 0
  let outLPtr = 0
  let outRPtr = 0
  let ioCap = 0

  try {
    // What was decoded last, from frame `base` on: all of it, or the next piece of a long one.
    let out, base = 0, total = 0, length = 0
    const room = (at) => {
      base = at
      out = Array.from({ length: outChannels }, () => new Float32Array(Math.min(length, total - at)))
    }
    const begin = (count) => {
      total = count
      length = take && total > LONG_SECONDS * targetRate ? pieceFrames : total
      room(0)
    }
    const left = (at) => base + out[0].length - at
    const advance = async (at) => {
      if (length === total || left(at)) return
      await take({ rate: targetRate, frames: total, recorded, at: base, channels: out })
      if (at < total) room(at)
    }
    const done = () => length === total && { channels: out }

    if (sameRate) {
      if (frames > MAX_U32) return null
      begin(frames)
      let pos = 0
      while (pos < frames) {
        const got = await decodeFramesAt(pos, Math.min(step, left(pos)))
        if (got <= 0) return null
        mixChunk(pick >= 0 ? [chanBufs[pick]] : chanBufs, out[0].subarray(pos - base), out[1]?.subarray(pos - base), got, info.speakers)
        pos += got
        await advance(pos)
      }
      return {
        rate: targetRate,
        ...done(),
        tempo: tempo > 0 && Number.isFinite(tempo) ? tempo : 0,
        container,
        sourceRate: rawRate,
        bits,
        sides: channels,
        picked: pick >= 0,
        recovered,
        recorded,
      }
    }

    if (srcRate < MIN_RATE || srcRate > MAX_RATE || targetRate < MIN_RATE || targetRate > MAX_RATE) {
      return null
    }
    resampler = x.bl_resample_open(srcRate, targetRate, BigInt(frames), outChannels, quality)
    if (!resampler) return null
    const outFramesBig = x.bl_resample_out_frames(resampler)
    if (outFramesBig <= 0n || outFramesBig > BigInt(MAX_U32)) return null
    const outFrames = Number(outFramesBig)

    begin(outFrames)

    ioCap = step * 4
    fedLPtr = alloc(x, ioCap)
    outLPtr = alloc(x, ioCap)
    if (outChannels === 2) {
      fedRPtr = alloc(x, ioCap)
      outRPtr = alloc(x, ioCap)
    }

    const srcL = new Float32Array(step)
    const srcR = outChannels === 2 ? new Float32Array(step) : null
    let bufStart = 0
    let bufLen = 0
    let written = 0

    const ensureSource = async (atFrame) => {
      if (atFrame >= bufStart && atFrame < bufStart + bufLen) return true
      const got = await decodeFramesAt(atFrame, Math.min(step, frames - atFrame))
      if (got <= 0) return false
      mixChunk(pick >= 0 ? [chanBufs[pick]] : chanBufs, srcL, srcR, got, info.speakers)
      bufStart = atFrame
      bufLen = got
      return true
    }

    let stalls = 0
    while (written < outFrames) {
      let progressed = false
      const nextBig = x.bl_resample_next_frame(resampler)
      if (nextBig >= 0n) {
        const nextFrame = Number(nextBig)
        if (!(await ensureSource(nextFrame))) return null
        const off = nextFrame - bufStart
        const avail = bufLen - off
        new Float32Array(x.memory.buffer, fedLPtr, avail).set(srcL.subarray(off, bufLen))
        if (outChannels === 2) {
          new Float32Array(x.memory.buffer, fedRPtr, avail).set(srcR.subarray(off, bufLen))
        }
        const consumed = Number(
          x.bl_resample_feed(resampler, fedLPtr, avail, outChannels === 2 ? fedRPtr : 0, outChannels === 2 ? avail : 0),
        )
        if (consumed > 0) progressed = true
      }

      const want = Math.min(step, left(written))
      const got = Number(
        x.bl_resample_read(resampler, outLPtr, want, outChannels === 2 ? outRPtr : 0, outChannels === 2 ? want : 0),
      )
      if (got > 0) {
        out[0].set(new Float32Array(x.memory.buffer, outLPtr, got), written - base)
        if (outChannels === 2) {
          out[1].set(new Float32Array(x.memory.buffer, outRPtr, got), written - base)
        }
        written += got
        await advance(written)
        progressed = true
      }

      if (progressed) {
        stalls = 0
      } else if (++stalls > 4) {
        return null
      }
    }

    return {
      rate: targetRate,
      ...done(),
      tempo: tempo > 0 && Number.isFinite(tempo) ? tempo : 0,
      container,
      sourceRate: rawRate,
      bits,
      sides: channels,
      picked: pick >= 0,
      recovered,
      recorded,
    }
  } finally {
    if (resampler) x.bl_resample_close(resampler)
    if (fedLPtr) x.blood_free(fedLPtr, ioCap)
    if (fedRPtr) x.blood_free(fedRPtr, ioCap)
    if (outLPtr) x.blood_free(outLPtr, ioCap)
    if (outRPtr) x.blood_free(outRPtr, ioCap)
  }
}

/**
 * Chooses the tempo for an imported file. A tempo written inside the file wins over recognition.
 */
export async function resolveImportTempo(file, sample, { readTags, findTempo }) {
  const embedded = sample?.tempo > 0 && Number.isFinite(sample.tempo) ? sample.tempo : 0
  if (embedded) return embedded
  const kind = await sniffFormat(file)
  if (!kind && readTags) {
    const tagged = (await readTags(file))?.bpm
    if (tagged > 0 && Number.isFinite(tagged)) return tagged
  }
  return (await findTempo(sample)) || 0
}
