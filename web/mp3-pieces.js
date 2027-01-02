// Layer III has a bit reservoir. Feed consecutive frames to one decoder, even across storage piece boundaries.
import { readTags } from './tags.js'

const MPEG1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
const MPEG2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
const LATE = 529 // The decoder's part of the delay, as in film-export.js.
const ascii = (data, at, size) => String.fromCharCode(...data.subarray(at, at + size))

function header(data, at = 0) {
  const version = (data[at + 1] >> 3) & 3
  if (data[at] !== 255 || (data[at + 1] & 0xe6) !== 0xe2 || version === 1 || at + 4 > data.length) return
  const code = data[at + 2]
  const rate = [44100, 48000, 32000][(code >> 2) & 3] >> [2, 0, 1, 0][version]
  const kbps = (version === 3 ? MPEG1 : MPEG2)[code >> 4]
  if (!rate || !kbps) return
  const samples = version === 3 ? 1152 : 576
  const size = Math.floor(samples * 125 * kbps / rate) + ((code >> 1) & 1)
  return { size, rate, samples, channels: data[at + 3] >> 6 === 3 ? 1 : 2 }
}

/** The number of audible PCM frames and an iterator of encoded frames. No per-frame index, even for variable bit rates. */
export async function mp3Source(blob, signal) {
  async function read(at, end) {
    signal?.throwIfAborted()
    return new Uint8Array(await blob.slice(at, end).arrayBuffer())
  }
  let start = 0, end = blob.size
  const tag = await read(0, 10)
  if (ascii(tag, 0, 3) === 'ID3') {
    if (tag.length !== 10 || tag.subarray(6).some(byte => byte > 127)) return null
    start = 10 + tag.subarray(6).reduce((size, byte) => size * 128 + byte, 0)
    if (tag[3] === 4 && tag[5] & 16) start += 10
  }
  const data = await read(start, start + 1441) // Largest possible Layer III frame, including the padding byte.
  const first = header(data)
  if (!first) return null
  if (end >= 128 && ascii(await read(end - 128, end), 0, 3) === 'TAG') end -= 128
  if (end >= 32) {
    const footer = await read(end - 32, end)
    if (ascii(footer, 0, 8) === 'APETAGEX') {
      const view = new DataView(footer.buffer)
      end -= view.getUint32(12, true) + (footer[23] & 128 ? 32 : 0)
    }
  }
  const { rate, channels, samples } = first
  const info = 4 + (samples === 1152 ? (channels === 1 ? 17 : 32) : channels === 1 ? 9 : 17)
  let count = 0, skip = 0, trim = 0
  const view = new DataView(data.buffer)
  if (start + first.size > end) throw Error('Incomplete MP3 frame')
  if (['Xing', 'Info'].includes(ascii(data, info, 4)) && info + 12 <= first.size) {
    if (view.getUint32(info + 4) & 1) count = view.getUint32(info + 8)
    const { lead = 0, padding = 0 } = await readTags(blob.slice(start, start + first.size))
    if (padding >= LATE) {
      skip = lead + LATE
      trim = lead + padding
    }
    start += first.size
  } else if (first.size >= 54 && ascii(data, 36, 4) === 'VBRI' && view.getUint16(40) === 1) {
    start += first.size
  }

  async function* packets(scan = false) {
    let block = new Uint8Array(), from = start, seen = 0
    for (let at = start; at < end;) {
      // Re-read just the frame crossing a block boundary, never split it between decoder calls.
      if (from + block.length < Math.min(end, at + 1441)) {
        from = at
        block = await read(at, Math.min(end, at + 256 * 1024))
      }
      const offset = at - from
      const frame = header(block, offset)
      if (!frame || frame.rate !== rate || frame.channels !== channels || offset + frame.size > block.length) {
        throw Error('Damaged or incomplete MP3 frame')
      }
      if (!scan) yield block.subarray(offset, offset + frame.size)
      seen++
      at += frame.size
    }
    if (count && seen !== count) throw Error('Wrong number of MP3 frames')
    if (scan) count = seen
  }

  // A wrong Xing count can send even a long track to the whole-file fallback.
  // Check the headers in bounded pages before decoding or reserving storage.
  await packets(true).next()
  const frames = count * samples - trim
  if (frames <= 0 || count * 24 > end - start) throw Error('Invalid MP3 length')
  const config = { codec: 'mp3', sampleRate: rate, numberOfChannels: channels }
  return { config, frames, skip, packets }
}
