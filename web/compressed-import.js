// One decoder for the entire track. In particular, an MP3 frame can borrow bits from earlier frames.
import { convertPieces, LONG_SECONDS } from './decode.js'
import { flacSource } from './flac-pieces.js'
import { mp3Source } from './mp3-pieces.js'
import { m4aSource } from './m4a-pieces.js'

async function* decodedPackets({ config, frames, packets, skip }) {
  const queue = []
  let failure, resume
  const wake = () => resume?.()
  const decoder = new AudioDecoder({
    output(data) { queue.push(data); wake() },
    error(error) { failure = error; wake() },
  })
  decoder.ondequeue = wake
  let position = -skip
  function* drain() {
    if (failure) throw failure
    while (queue.length) {
      const data = queue.shift()
      try {
        if (data.sampleRate !== config.sampleRate || data.numberOfChannels !== config.numberOfChannels) {
          throw Error('The audio format changed during the recording.')
        }
        const offset = Math.max(0, -position)
        const count = Math.min(data.numberOfFrames, frames - position) - offset
        position += data.numberOfFrames
        if (count > 0) yield Array.from({ length: data.numberOfChannels }, (_, planeIndex) => {
          const samples = new Float32Array(count)
          data.copyTo(samples, { format: 'f32-planar', planeIndex, frameOffset: offset, frameCount: count })
          return samples
        })
      } finally {
        data.close()
      }
    }
  }
  try {
    decoder.configure(config)
    let index = 0
    const samples = config.codec === 'mp3' ? (config.sampleRate >= 32000 ? 1152 : 576) : 1024
    for await (const data of packets()) {
      while (decoder.decodeQueueSize >= 16 && !failure) {
        await new Promise(resolve => { resume = resolve })
        resume = undefined
      }
      yield* drain()
      const timestamp = Math.round(index++ * samples * 1e6 / config.sampleRate)
      decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp, data }))
    }
    await decoder.flush()
    yield* drain()
    if (position < frames) throw Error('The recording ended early.')
  } finally {
    if (decoder.state !== 'closed') decoder.close()
    for (const data of queue) data.close()
  }
}

/** Fill the same sequential buffers as the WAV reader, regardless of codec block sizes. */
export async function storeBlocks(x, { rate, frames, count, blocks }, targetRate, options) {
  const source = blocks()
  let block, offset = 0, position = 0
  async function read(at, length, channels) {
    if (at !== position) throw Error('Unexpected seek in compressed audio.')
    let copied = 0
    while (copied < length) {
      if (!block || offset === block[0].length) {
        block = (await source.next()).value
        offset = 0
        if (!block?.[0]?.length) throw Error('The recording ended early.')
      }
      const n = Math.min(length - copied, block[0].length - offset)
      for (let i = 0; i < count; i++) channels[i].set(block[i].subarray(offset, offset + n), copied)
      offset += n
      copied += n
    }
    position += copied
    return copied
  }
  try {
    const result = await convertPieces(x, { rate, channels: count, frames, recorded: -1, speakers: true }, targetRate, read, options)
    if (!result) throw Error('The recording could not be converted.')
    // Finish checksum, frame-count and padding checks before committing the staged pieces.
    if (position !== frames || offset !== block[0].length || !(await source.next()).done) throw Error('Incorrect recording length.')
    return result
  } finally {
    await source.return()
  }
}

export async function compressedImport(x, blob, kind, targetRate, options) {
  let source
  if (kind === 'flac') source = await flacSource(x, blob)
  else {
    const track = await (kind === 'mp3' ? mp3Source(blob) : m4aSource(blob))
    if (!track || typeof globalThis.AudioDecoder?.isConfigSupported !== 'function') return null
    // Some browsers expose WebCodecs but reject the configuration probe.
    if (!await AudioDecoder.isConfigSupported(track.config).then(answer => answer.supported, () => false)) return null
    source = { rate: track.config.sampleRate, count: track.config.numberOfChannels, frames: track.frames, blocks: () => decodedPackets(track) }
  }
  if (!source || source.frames <= LONG_SECONDS * source.rate) return null
  return storeBlocks(x, source, targetRate, options)
}
