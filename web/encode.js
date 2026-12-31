// WebCodecs supplies the compressed packets of Opus and AAC, and `mp3.wasm` those of MP3. We keep only these and a small
// window of stereo PCM.
import { id3, join, movieChapters, movieTags, opusTags } from './file-tags.js'
import { breathe, instantiate, lend, pull } from './wasm.js'
import { fetchPart } from './late.js'

const utf8 = (s) => new TextEncoder().encode(s)
const bytes = (...values) => Uint8Array.of(...values)
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let word = i << 24
  for (let bit = 0; bit < 8; bit++) word = (word << 1) ^ (word < 0 ? 0x04c11db7 : 0)
  return word
})

// `open` leaves the last packet unfinished: it goes on in the next page.
function page(serial, index, flags, granule, packets, open = false) {
  const lengths = []
  for (const packet of packets) {
    // A multiple of 255 still needs a terminating zero.
    for (let n = packet.length; n >= 255; n -= 255) lengths.push(255)
    if (!open) lengths.push(packet.length % 255)
  }
  if (lengths.length > 255) throw Error('An Ogg page is too large')
  const data = join(utf8('OggS'), bytes(0, flags), new Uint8Array(20), bytes(lengths.length), lengths, ...packets)
  const view = new DataView(data.buffer)
  view.setBigUint64(6, BigInt(granule), true)
  view.setUint32(14, serial, true)
  view.setUint32(18, index, true)
  let crc = 0
  for (const byte of data) crc = (crc << 8) ^ crcTable[(crc >>> 24) ^ byte]
  view.setUint32(22, crc, true)
  return data
}

const little = (n) => bytes(n, n >> 8, n >> 16, n >> 24)

// The comments, over several pages if a picture makes them long.
function commentPages(serial, packet) {
  const most = 255 * 255
  const pages = []
  for (let at = 0; at <= packet.length; at += most) {
    const open = packet.length - at >= most
    // Minus one, when no packet ends on the page.
    pages.push(page(serial, 1 + pages.length, at ? 1 : 0, open ? 0xffffffffffffffffn : 0, [packet.subarray(at, at + most)], open))
  }
  return pages
}

const described = (tags) => (typeof tags === 'object' ? tags : { title: tags })

/**
 * RFC 7845. Each packet is 20 ms at 48 kHz. The last page trims only the last packet. `tags` is as in `file-tags.js`, or
 * only a title.
 */
export async function ogg(packets, frames, delay, tags, signal, channels = 2) {
  const serial = crypto.getRandomValues(new Uint32Array(1))[0]
  const head = join(utf8('OpusHead'), bytes(1, channels, delay, delay >> 8), little(48000), bytes(0, 0, 0))
  const parts = [page(serial, 0, 2, 0, [head]), ...commentPages(serial, opusTags(described(tags)))]
  const end = frames + delay
  const count = Math.ceil(end / 960)
  if (packets.length < count) throw Error('The Opus encoder stopped early')
  for (let i = 0; i < count; i += 25) {
    const last = Math.min(i + 25, count)
    parts.push(page(serial, parts.length, last === count ? 4 : 0, Math.min(end, last * 960), packets.slice(i, last)))
    if (parts.length % 16 === 0) await breathe()
    signal?.throwIfAborted()
  }
  return new Blob(parts, { type: 'audio/ogg' })
}

// ISO base media files use big-endian sizes, including the box header itself.
export const word = (n) => bytes(n >> 8, n)
export const uint = (n) => bytes(n >>> 24, n >>> 16, n >>> 8, n)
export const zeros = (n) => new Uint8Array(n)
export function box(type, ...parts) {
  const size = 8 + parts.reduce((sum, p) => sum + p.length, 0)
  return join(uint(size), Uint8Array.from(type, (c) => c.charCodeAt(0)), ...parts)
}
export const full = (type, ...parts) => box(type, uint(0), ...parts)
function descriptor(tag, ...parts) {
  const body = join(...parts)
  const size = [body.length & 127]
  for (let n = body.length >>> 7; n; n >>>= 7) size.unshift(128 | (n & 127))
  return join(bytes(tag), size, body)
}

/** How a player decodes the sound: AAC with its `config`, or MP3 without one. */
export function sampleEntry(rate, bitrate, config, channels) {
  const decoder = descriptor(4, bytes(config ? 0x40 : 0x6b, 0x15, 0, 0x20, 0), uint(bitrate), uint(bitrate), config ? descriptor(5, config) : [])
  const esds = full('esds', descriptor(3, word(1), bytes(0), decoder, descriptor(6, bytes(2))))
  return box('mp4a', zeros(6), word(1), zeros(8), word(channels), word(16), zeros(4), word(rate), word(0), esds)
}

/** The box with title, artist, picture and the like for the header of an M4A or video file. */
export const movieDetails = (tags) =>
  box('udta', full('meta', full('hdlr', uint(0), utf8('mdirappl'), zeros(9)), box('ilst', ...movieTags(tags, box))), ...movieChapters(tags, box))

/** AAC-LC, one 1024-sample packet per sample. All time scales are the sample rate to avoid rounding edits. */
export async function m4a(packets, frames, delay, rate, bitrate, config, tags, signal, channels = 2) {
  const count = Math.ceil((frames + delay) / 1024)
  if (packets.length < count) throw Error('The AAC encoder stopped early')
  const ftyp = box('ftyp', utf8('M4A '), uint(0), utf8('M4A isommp42'))
  const sizes = new DataView(new ArrayBuffer(count * 4))
  const offsets = new DataView(new ArrayBuffer(Math.ceil(count / 32) * 4))
  const parts = []
  let size = 8
  for (let i = 0; i < count; i++) {
    if (i % 32 === 0) offsets.setUint32(i / 8, ftyp.length + size)
    sizes.setUint32(i * 4, packets[i].length)
    size += packets[i].length
    if (size + ftyp.length > 0xffffffff) throw Error('The M4A file is too large')
    if ((i + 1) % 512 === 0 || i + 1 === count) {
      parts.push(new Blob(packets.slice(i - i % 512, i + 1)))
      await breathe()
      signal?.throwIfAborted()
    }
  }

  // Map each chunk to 32 packets, with a shorter final chunk when needed.
  const last = Math.floor(count / 32) + 1
  const entries = []
  if (count >= 32) entries.push(uint(1), uint(32), uint(1))
  if (count % 32) entries.push(uint(last), uint(count % 32), uint(1))
  const stbl = box('stbl',
    full('stsd', uint(1), sampleEntry(rate, bitrate, config, channels)),
    full('stts', uint(1), uint(count), uint(1024)),
    full('stsc', uint(entries.length / 3), ...entries),
    full('stsz', uint(0), uint(count), new Uint8Array(sizes.buffer)),
    full('stco', uint(offsets.byteLength / 4), new Uint8Array(offsets.buffer)),
  )
  const dinf = box('dinf', full('dref', uint(1), box('url ', uint(1))))
  const minf = box('minf', full('smhd', zeros(4)), dinf, stbl)
  const mdhd = full('mdhd', zeros(8), uint(rate), uint(count * 1024), word(0x55c4), word(0))
  const hdlr = full('hdlr', uint(0), utf8('soun'), zeros(13))
  const matrix = join(uint(65536), zeros(12), uint(65536), zeros(12), uint(0x40000000))
  const tkhd = box('tkhd', uint(3), zeros(8), uint(1), uint(0), uint(frames), zeros(12),
    word(256), word(0), matrix, zeros(8))
  const edits = box('edts', full('elst', uint(1), uint(frames), uint(delay), uint(65536)))
  const track = box('trak', tkhd, edits, box('mdia', mdhd, hdlr, minf))
  const mvhd = full('mvhd', zeros(8), uint(rate), uint(frames), uint(65536), word(256),
    zeros(10), matrix, zeros(24), uint(2))
  return new Blob([ftyp, uint(size), utf8('mdat'), ...parts, box('moov', mvhd, track, movieDetails(described(tags)))],
    { type: 'audio/mp4' })
}

// A short windowed sinc filter keeps frequencies above the new Nyquist limit out of a downsample.
// Index from the absolute output frame, so neither timing nor the filter resets at a mix block boundary.
function reader({ blocks, peak, frames }, source, target) {
  const scale = 1 / Math.max(1, peak)
  const cutoff = Math.min(1, target / source)
  const phases = []
  let block = 0
  let start = 0
  function sample(index, channel) {
    if (index < 0 || index >= frames) return 0
    while (index < start) start -= blocks[--block][0].length
    while (index >= start + blocks[block][0].length) start += blocks[block++][0].length
    return blocks[block][channel][index - start]
  }
  function kernel(phase) {
    const taps = new Float64Array(32)
    let sum = 0
    for (let i = 0; i < taps.length; i++) {
      const distance = i - 15 - phase / 1024
      const x = Math.PI * distance * cutoff
      taps[i] = (x ? Math.sin(x) / x : 1) * (1 + Math.cos(Math.PI * distance / 16))
      sum += taps[i]
    }
    return taps.map((weight) => weight / sum)
  }
  return (at, n, length) => {
    const data = new Float32Array(2 * n)
    for (let i = 0; i < length; i++) {
      if (source === target) {
        data[i] = sample(at + i, 0) * scale
        data[i + n] = sample(at + i, 1) * scale
        continue
      }
      const position = ((at + i) * source) / target
      const base = Math.floor(position)
      const phase = Math.round((position - base) * 1024)
      const taps = phases[phase] ??= kernel(phase)
      let left = 0, right = 0
      for (let j = 0; j < taps.length; j++) {
        left += sample(base + j - 15, 0) * taps[j]
        right += sample(base + j - 15, 1) * taps[j]
      }
      data[i] = left * scale
      data[i + n] = right * scale
    }
    return data
  }
}

async function compress(config, read, frames, onProgress, signal) {
  const { sampleRate } = config
  const packets = []
  let description, error
  const encoder = new AudioEncoder({
    output(chunk, metadata) {
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      packets.push(data)
      description ??= metadata?.decoderConfig?.description
    },
    error(problem) { error = problem },
  })
  function close() {
    if (encoder.state !== 'closed') encoder.close()
  }
  signal?.addEventListener('abort', close)
  try {
    encoder.configure(config)
    const n = config.codec === 'opus' ? 960 : 1024
    // Some encoders do not drain delayed samples on flush. The container drops all surplus packets.
    const end = frames + 4 * n
    for (let at = 0; at < end; at += n) {
      signal?.throwIfAborted()
      if (error) throw error
      const frame = new AudioData({
        data: read(at, n, Math.min(n, frames - at)).subarray(0, n * config.numberOfChannels),
        format: 'f32-planar', numberOfChannels: config.numberOfChannels, numberOfFrames: n, sampleRate,
        timestamp: Math.round((at * 1e6) / sampleRate),
      })
      try {
        encoder.encode(frame)
      } finally {
        frame.close()
      }
      if (encoder.encodeQueueSize >= 8 || at % (n * 8) === 0) {
        onProgress(at / end * 0.95)
        do {
          await breathe()
          signal?.throwIfAborted()
        } while (encoder.encodeQueueSize >= 8 && !error)
      }
    }
    await encoder.flush()
    if (error) throw error
    if (!description) throw Error('The encoder did not provide its audio configuration')
    return { packets, description: new Uint8Array(description) }
  } catch (problem) {
    signal?.throwIfAborted()
    throw error ?? problem
  } finally {
    signal?.removeEventListener('abort', close)
    close()
  }
}

// Raw AAC access units carry no edit list. Locate a known impulse in the decoded PCM for this encoder.
async function aacDelay(config, signal) {
  const marker = 4096
  const { packets, description } = await compress(config, (at, n) => {
    const data = new Float32Array(2 * n)
    if (at === marker) data[0] = data[n] = 1
    return data
  }, 12288, () => {}, signal)
  let offset = 0, peak = 0, delay = -1, error
  const decoder = new AudioDecoder({
    output(data) {
      const values = new Float32Array(data.numberOfFrames)
      data.copyTo(values, { planeIndex: 0, format: 'f32-planar' })
      data.close()
      for (let i = 0; i < values.length; i++) {
        if (Math.abs(values[i]) > peak) {
          peak = Math.abs(values[i])
          delay = offset + i - marker
        }
      }
      offset += values.length
    },
    error(problem) { error = problem },
  })
  try {
    decoder.configure({ codec: config.codec, sampleRate: config.sampleRate, numberOfChannels: config.numberOfChannels, description })
    for (const [i, data] of packets.entries()) {
      signal?.throwIfAborted()
      const timestamp = Math.round((i * 1024 * 1e6) / config.sampleRate)
      decoder.decode(new EncodedAudioChunk({ data, type: 'key', timestamp }))
    }
    await decoder.flush()
    signal?.throwIfAborted()
    if (error) throw error
    if (delay < 0 || delay > 4096 || peak < 0.01) throw Error('Could not measure AAC encoder delay')
    return delay
  } finally {
    if (decoder.state !== 'closed') decoder.close()
  }
}

let mp3Module

/** An MP3 file with an ID3 tag. Its first frame says how much silence a player must leave out, so that nothing gets a gap. */
async function mp3(read, frames, rate, channels, bitrate, tags, onProgress, signal) {
  mp3Module ??= fetchPart(new URL('./mp3.wasm', import.meta.url)).then(async (response) => {
    if (!response.ok) throw Error('Could not load the MP3 encoder')
    return WebAssembly.compile(await response.arrayBuffer())
  }).catch((error) => {
    mp3Module = null // the next export may have more luck
    throw error
  })
  const x = instantiate(await mp3Module)
  signal?.throwIfAborted()
  const handle = x.mp3_open(rate, channels, bitrate / 1000)
  if (!handle) throw Error('The MP3 encoder refused these settings')
  const parts = []
  const take = () => {
    const data = pull(x, Uint8Array, (ptr, length) => x.mp3_take(handle, ptr, length))
    if (data.length) parts.push(data)
  }
  try {
    const n = 8 * 1152
    for (let at = 0; at < frames; at += n) {
      const length = Math.min(n, frames - at)
      const data = read(at, n, length)
      const sides = [data.subarray(0, length), channels === 2 ? data.subarray(n, n + length) : new Float32Array(0)]
      if (!lend(x, sides, (...slices) => x.mp3_write(handle, ...slices))) throw Error('The MP3 encoder refused an audio block')
      take()
      onProgress(at / frames * 0.95)
      await breathe()
      signal?.throwIfAborted()
    }
    if (!x.mp3_finish(handle)) throw Error('The MP3 encoder could not finish the file')
    take()
    const head = pull(x, Uint8Array, (ptr, length) => x.mp3_head(handle, ptr, length))
    return new Blob([id3(tags) ?? new Uint8Array(0), head, ...parts], { type: 'audio/mpeg' })
  } finally {
    x.mp3_close(handle)
  }
}

/** Returns the formats of WebCodecs that actually produce packets in this browser at the default bit rate. */
export async function available() {
  const silence = new Float32Array(1024)
  const mix = { blocks: [[silence, silence]], frames: silence.length, peak: 0 }
  const formats = []
  for (const format of ['opus', 'aac']) {
    try {
      await encode(mix, 48000, { format })
      formats.push(format)
    } catch {
      // A platform may recognise the configuration but fail to create the codec.
    }
  }
  return formats
}

/** Encode a stereo renderMix result. Bit rate is in bits per second, progress runs from 0 to 1. */
export async function encode(mix, rate, { format, bitrate = 128000, title = '', tags = { title } }, onProgress = () => {}, signal) {
  signal?.throwIfAborted()
  if (format !== 'mp3' && format !== 'opus' && format !== 'aac') throw Error('Choose MP3, Opus or AAC')
  if (format !== 'mp3' && typeof AudioEncoder === 'undefined') throw Error('This browser cannot encode compressed audio')
  if (!Number.isInteger(rate) || rate < 8000 || rate > 192000 || !Number.isSafeInteger(mix.frames) ||
      mix.frames <= 0 || !Number.isFinite(mix.peak)) throw Error('Invalid mix or sample rate')
  if (mix.blocks.some(([left, right]) => !left.length || left.length !== right.length) ||
      mix.blocks.reduce((total, [left]) => total + left.length, 0) !== mix.frames) throw Error('Invalid mix blocks')
  if (!Number.isInteger(bitrate) || bitrate < 6000 || bitrate > 512000) throw Error('Invalid audio bit rate')
  const opus = format === 'opus'
  const codec = opus ? { codec: 'opus', opus: { format: 'opus', frameDuration: 20000 } }
    : { codec: 'mp4a.40.2', aac: { format: 'aac' } }
  const channels = mix.mono ? 1 : 2
  if (format === 'mp3') {
    const sampleRate = rate === 44100 ? 44100 : 48000
    const frames = Math.max(1, Math.round((mix.frames * sampleRate) / rate))
    const file = await mp3(reader(mix, rate, sampleRate), frames, sampleRate, channels, bitrate, described(tags), onProgress, signal)
    onProgress(1)
    signal?.throwIfAborted()
    return file
  }
  const config = { ...codec, sampleRate: 48000, numberOfChannels: channels, bitrate }
  if (!opus && rate === 44100 && (await AudioEncoder.isConfigSupported({ ...config, sampleRate: rate })).supported) {
    config.sampleRate = rate
  }
  const { sampleRate } = config
  if (!(await AudioEncoder.isConfigSupported(config)).supported) {
    throw Error('This browser cannot encode ' + format + ' at this bit rate')
  }
  const frames = Math.max(1, Math.round((mix.frames * sampleRate) / rate))
  if (frames > 0xffffffff - 5120) throw Error('The mix is too long')
  signal?.throwIfAborted()
  const delay = opus ? 0 : await aacDelay(config, signal)
  const { packets, description } = await compress(config, reader(mix, rate, sampleRate), frames, onProgress, signal)
  if (opus && (description.length < 19 || new TextDecoder().decode(description.subarray(0, 8)) !== 'OpusHead')) {
    throw Error('The Opus encoder did not declare its delay')
  }
  const result = opus
    ? await ogg(packets, frames, description[10] + 256 * description[11], tags, signal, channels)
    : await m4a(packets, frames, delay, sampleRate, bitrate, description, tags, signal, channels)
  signal?.throwIfAborted()
  onProgress(1)
  signal?.throwIfAborted()
  return result
}
