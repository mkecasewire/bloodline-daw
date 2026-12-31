// Run after `node tools/build.mjs`: node --test web/wav.test.mjs
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Engine } from './engine.js'
import { chunks, instantiate, lend, pull } from './wasm.js'
import {
  encodeFlac,
  encodeWav,
  exportFilename,
  exportMix,
  loadExportPrefs,
  measureAudio,
  renderMix,
  resampleMix,
  saveExportPrefs,
} from './wav.js'

const RATE = 48000
const engineModule = new WebAssembly.Module(await readFile(new URL('../dist/engine.wasm', import.meta.url)))
const appModule = new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url)))

const track = (id, gain = 1, pan = 0) => [id, gain, pan, 1, 0, 1]
const clip = (sample, start, seconds, gain = 1, offset = 0) => [0, sample, start, offset, seconds, gain, 0, 0, 1]

/** Builds a v2 plan with one track, metronome and loop flags configurable. */
function makePlan({ bpm = 120, beats = 4, loopStart = 0, loopEnd = 1, clips = [] } = {}) {
  return Float64Array.from([
    2, bpm, beats, 1, 1, loopStart, loopEnd, 1, 1, 0, 0, 0, 0, 1, 1, clips.length, 0, 0, 0, 0,
    ...track(1),
    ...clips.flat(),
    0,
  ])
}

/** Verbatim copy of the original 24-bit WAV encoder, to prove bit-for-bit identity on the default choice. */
function originalEncodeWav24({ blocks, frames, peak }, rate) {
  const HEADER_BYTES = 44
  const FRAME_BYTES = 6
  const view = new DataView(new ArrayBuffer(HEADER_BYTES))
  const text = (at, word) => [...word].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  const size = frames * FRAME_BYTES
  text(0, 'RIFF')
  view.setUint32(4, HEADER_BYTES - 8 + size, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 2, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * FRAME_BYTES, true)
  view.setUint16(32, FRAME_BYTES, true)
  view.setUint16(34, 24, true)
  text(36, 'data')
  view.setUint32(40, size, true)
  const scale = 0x7fffff / Math.max(1, peak)
  const parts = [new Uint8Array(view.buffer)]
  for (const [left, right] of blocks) {
    const bytes = new Uint8Array(left.length * FRAME_BYTES)
    let to = 0
    for (let i = 0; i < left.length; i++) {
      for (const value of [left[i], right[i]]) {
        const word = Math.round(value * scale)
        bytes[to++] = word
        bytes[to++] = word >> 8
        bytes[to++] = word >> 16
      }
    }
    parts.push(bytes)
  }
  return Buffer.concat(parts)
}

/** Reads a stereo WAV file (16-bit PCM, 24-bit PCM, or 32-bit IEEE float) back into `{ formatTag, rate, bits, frames, left, right }`. */
function decodeWav(parts) {
  const bytes = Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength)))
  assert.equal(bytes.toString('latin1', 0, 4), 'RIFF')
  assert.equal(bytes.readUInt32LE(4), bytes.length - 8)
  assert.equal(bytes.toString('latin1', 8, 12), 'WAVE')
  let formatTag = 0, channels = 0, rate = 0, bits = 0, factFrames = null, data = null
  let pos = 12
  while (pos + 8 <= bytes.length) {
    const id = bytes.toString('latin1', pos, pos + 4)
    const size = bytes.readUInt32LE(pos + 4)
    pos += 8
    assert.ok(pos + size <= bytes.length)
    if (id === 'fmt ') {
      formatTag = bytes.readUInt16LE(pos)
      channels = bytes.readUInt16LE(pos + 2)
      rate = bytes.readUInt32LE(pos + 4)
      bits = bytes.readUInt16LE(pos + 14)
      assert.equal(bytes.readUInt16LE(pos + 12), channels * (bits / 8))
      assert.equal(bytes.readUInt32LE(pos + 8), rate * channels * (bits / 8))
    } else if (id === 'fact') {
      assert.equal(size, 4)
      factFrames = bytes.readUInt32LE(pos)
    } else if (id === 'data') {
      data = bytes.subarray(pos, pos + size)
    }
    pos += size + (size & 1)
  }
  assert.equal(channels, 2)
  assert.ok(data, 'WAV missing data chunk')
  const frameBytes = 2 * (bits / 8)
  assert.equal(data.length % frameBytes, 0)
  const frames = data.length / frameBytes
  if (factFrames !== null) assert.equal(factFrames, frames)
  const left = new Float64Array(frames)
  const right = new Float64Array(frames)
  if (formatTag === 1 && bits === 16) {
    for (let i = 0; i < frames; i++) {
      left[i] = data.readInt16LE(i * 4) / 32767
      right[i] = data.readInt16LE(i * 4 + 2) / 32767
    }
  } else if (formatTag === 1 && bits === 24) {
    for (let i = 0; i < frames; i++) {
      left[i] = data.readIntLE(i * 6, 3) / 0x7fffff
      right[i] = data.readIntLE(i * 6 + 3, 3) / 0x7fffff
    }
  } else if (formatTag === 3 && bits === 32) {
    for (let i = 0; i < frames; i++) {
      left[i] = data.readFloatLE(i * 8)
      right[i] = data.readFloatLE(i * 8 + 4)
    }
  } else {
    assert.fail(`Unexpected WAV format tag ${formatTag} / ${bits} bits`)
  }
  return { formatTag, rate, bits, frames, left, right }
}

/** Pure-JS RFC 9639 FLAC decoder that verifies STREAMINFO, CRC-8, CRC-16, MD5 and returns exact PCM samples. */
function decodeFlac(parts) {
  const bytes = Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength)))
  assert.equal(bytes.toString('latin1', 0, 4), 'fLaC')
  assert.equal(bytes[4] & 0x7f, 0) // STREAMINFO
  const metaLen = (bytes[5] << 16) | (bytes[6] << 8) | bytes[7]
  assert.equal(metaLen, 34)
  const rate = (bytes[18] << 12) | (bytes[19] << 4) | (bytes[20] >>> 4)
  const channels = ((bytes[20] >>> 1) & 7) + 1
  const bits = (((bytes[20] & 1) << 4) | (bytes[21] >>> 4)) + 1
  const totalSamples = Number((BigInt(bytes[21] & 0x0f) << 32n) | BigInt(bytes.readUInt32BE(22)))
  const expectedMd5 = bytes.subarray(26, 42)

  // Skip any additional metadata blocks.
  let pos = 8 + metaLen
  let lastMeta = (bytes[4] & 0x80) !== 0
  while (!lastMeta) {
    lastMeta = (bytes[pos] & 0x80) !== 0
    const len = (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]
    pos += 4 + len
  }

  let bitPos = pos * 8
  const readBits = (n) => {
    let val = 0
    for (let i = 0; i < n; i++) {
      const byte = bytes[bitPos >>> 3]
      const bit = (byte >>> (7 - (bitPos & 7))) & 1
      val = val * 2 + bit
      bitPos++
    }
    return val
  }
  const readSigned = (n) => {
    const u = readBits(n)
    const sign = 2 ** (n - 1)
    return u >= sign ? u - sign * 2 : u
  }
  const readUnary = () => {
    let zeros = 0
    while (readBits(1) === 0) zeros++
    return zeros
  }
  const readUtf8 = () => {
    const first = readBits(8)
    let extra = 0
    if ((first & 0x80) === 0) return first
    if ((first & 0xe0) === 0xc0) extra = 1
    else if ((first & 0xf0) === 0xe0) extra = 2
    else if ((first & 0xf8) === 0xf0) extra = 3
    else if ((first & 0xfc) === 0xf8) extra = 4
    else if ((first & 0xfe) === 0xfc) extra = 5
    else extra = 6
    let v = first & ((1 << (6 - extra)) - 1)
    for (let i = 0; i < extra; i++) v = v * 64 + (readBits(8) & 0x3f)
    return v
  }
  const crc8 = (slice) => {
    let c = 0
    for (const b of slice) {
      c ^= b
      for (let i = 0; i < 8; i++) c = (c & 0x80) ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff
    }
    return c
  }
  const crc16 = (slice) => {
    let c = 0
    for (const b of slice) {
      c ^= b << 8
      for (let i = 0; i < 8; i++) c = (c & 0x8000) ? ((c << 1) ^ 0x8005) & 0xffff : (c << 1) & 0xffff
    }
    return c
  }

  const outChannels = Array.from({ length: channels }, () => [])
  const sampleRates = [0, 88200, 176400, 192000, 8000, 16000, 22050, 24000, 32000, 44100, 48000, 96000]
  const sampleSizes = [0, 8, 12, 0, 16, 20, 24, 32]

  while ((bitPos >>> 3) < bytes.length) {
    const frameStart = bitPos >>> 3
    assert.equal(readBits(14), 0x3ffe) // FLAC sync code
    assert.equal(readBits(1), 0)
    readBits(1) // blocking strategy
    const bsCode = readBits(4)
    const srCode = readBits(4)
    const chAssign = readBits(4)
    const ssCode = readBits(3)
    assert.equal(readBits(1), 0)
    readUtf8()

    let blockSize = 0
    if (bsCode === 1) blockSize = 192
    else if (bsCode >= 2 && bsCode <= 5) blockSize = 576 << (bsCode - 2)
    else if (bsCode === 6) blockSize = readBits(8) + 1
    else if (bsCode === 7) blockSize = readBits(16) + 1
    else blockSize = 256 << (bsCode - 8)

    let frameRate = rate
    if (srCode >= 1 && srCode <= 11) frameRate = sampleRates[srCode]
    else if (srCode === 12) frameRate = readBits(8) * 1000
    else if (srCode === 13) frameRate = readBits(16)
    else if (srCode === 14) frameRate = readBits(16) * 10
    assert.equal(frameRate, rate)

    const frameBits = ssCode === 0 ? bits : sampleSizes[ssCode]
    assert.equal(frameBits, bits)

    const headerEnd = bitPos >>> 3
    const gotCrc8 = readBits(8)
    assert.equal(gotCrc8, crc8(bytes.subarray(frameStart, headerEnd)))

    const frameCh = []
    for (let ch = 0; ch < channels; ch++) {
      let bps = bits
      if ((chAssign === 8 && ch === 1) || (chAssign === 9 && ch === 0) || (chAssign === 10 && ch === 1)) bps++
      assert.equal(readBits(1), 0)
      const type = readBits(6)
      let wasted = 0
      if (readBits(1) === 1) wasted = readUnary() + 1
      const subBps = bps - wasted
      const samples = new Int32Array(blockSize)
      if (type === 0) {
        samples.fill(readSigned(subBps))
      } else if (type === 1) {
        for (let i = 0; i < blockSize; i++) samples[i] = readSigned(subBps)
      } else if ((type >= 8 && type <= 12) || (type >= 32 && type <= 63)) {
        const isLpc = type >= 32
        const order = isLpc ? type - 31 : type - 8
        for (let i = 0; i < order; i++) samples[i] = readSigned(subBps)
        let qlpShift = 0
        const coeffs = []
        if (isLpc) {
          const prec = readBits(4) + 1
          qlpShift = readSigned(5)
          for (let i = 0; i < order; i++) coeffs.push(BigInt(readSigned(prec)))
        }
        const method = readBits(2)
        const paramBits = method === 0 ? 4 : 5
        const escape = method === 0 ? 15 : 31
        const partOrder = readBits(4)
        const partitions = 1 << partOrder
        let idx = order
        for (let p = 0; p < partitions; p++) {
          const count = (blockSize >>> partOrder) - (p === 0 ? order : 0)
          const param = readBits(paramBits)
          if (param === escape) {
            const rawBits = readBits(5)
            for (let i = 0; i < count; i++) samples[idx++] = rawBits === 0 ? 0 : readSigned(rawBits)
          } else {
            for (let i = 0; i < count; i++) {
              const q = readUnary()
              const r = param ? readBits(param) : 0
              const folded = q * 2 ** param + r
              samples[idx++] = folded % 2 === 0 ? folded / 2 : -(folded + 1) / 2
            }
          }
        }
        for (let i = order; i < blockSize; i++) {
          let pred = 0
          if (!isLpc) {
            if (order === 1) pred = samples[i - 1]
            else if (order === 2) pred = 2 * samples[i - 1] - samples[i - 2]
            else if (order === 3) pred = 3 * samples[i - 1] - 3 * samples[i - 2] + samples[i - 3]
            else if (order === 4) pred = 4 * samples[i - 1] - 6 * samples[i - 2] + 4 * samples[i - 3] - samples[i - 4]
          } else {
            let sum = 0n
            for (let j = 0; j < order; j++) sum += coeffs[j] * BigInt(samples[i - 1 - j])
            pred = Number(sum >> BigInt(qlpShift))
          }
          samples[i] = pred + samples[i]
        }
      } else {
        assert.fail(`Unsupported FLAC subframe type ${type}`)
      }
      if (wasted) for (let i = 0; i < blockSize; i++) samples[i] <<= wasted
      frameCh.push(samples)
    }

    // Channel decorrelation.
    if (chAssign === 8) {
      for (let i = 0; i < blockSize; i++) frameCh[1][i] = frameCh[0][i] - frameCh[1][i]
    } else if (chAssign === 9) {
      for (let i = 0; i < blockSize; i++) frameCh[0][i] = frameCh[1][i] + frameCh[0][i]
    } else if (chAssign === 10) {
      for (let i = 0; i < blockSize; i++) {
        const s = frameCh[1][i]
        const m = frameCh[0][i] * 2 + (s & 1)
        frameCh[0][i] = (m + s) >> 1
        frameCh[1][i] = (m - s) >> 1
      }
    }

    if (bitPos & 7) bitPos += 8 - (bitPos & 7)
    const footerStart = bitPos >>> 3
    const gotCrc16 = readBits(16)
    assert.equal(gotCrc16, crc16(bytes.subarray(frameStart, footerStart)))

    for (let ch = 0; ch < channels; ch++) for (let i = 0; i < blockSize; i++) outChannels[ch].push(frameCh[ch][i])
  }

  assert.equal(outChannels[0].length, totalSamples)
  // Verify MD5 over little-endian interleaved PCM matches STREAMINFO.
  const bytesPerSample = bits / 8
  const pcm = Buffer.alloc(totalSamples * channels * bytesPerSample)
  let off = 0
  for (let i = 0; i < totalSamples; i++) {
    for (let ch = 0; ch < channels; ch++) {
      const v = outChannels[ch][i]
      if (bits === 16) pcm.writeInt16LE(v, off)
      else pcm.writeIntLE(v, off, 3)
      off += bytesPerSample
    }
  }
  assert.deepEqual(createHash('md5').update(pcm).digest(), expectedMd5)

  const top = bits === 16 ? 32767 : 0x7fffff
  return {
    rate,
    channels,
    bits,
    frames: totalSamples,
    intLeft: Int32Array.from(outChannels[0]),
    intRight: Int32Array.from(outChannels[1]),
    left: Float64Array.from(outChannels[0], (v) => v / top),
    right: Float64Array.from(outChannels[1], (v) => v / top),
  }
}

test('both wasm modules keep zero host imports', () => {
  assert.equal(WebAssembly.Module.imports(engineModule).length, 0)
  assert.equal(WebAssembly.Module.imports(appModule).length, 0)
})

test('default export matches the previous 24-bit WAV output bit for bit', async () => {
  for (const amp of [0.4, 1.75]) {
    const left = Float32Array.from({ length: RATE }, (_, i) => amp * Math.sin((2 * Math.PI * 330 * i) / RATE))
    const right = Float32Array.from({ length: RATE }, (_, i) => amp * 0.7 * Math.cos((2 * Math.PI * 440 * i) / RATE))
    const plan = makePlan({ clips: [clip(1, 0.25, 1)] })

    const engine = new Engine(engineModule, RATE)
    assert.equal(engine.begin(1, 2, RATE), true)
    for (const { at, parts } of chunks([left, right])) assert.equal(engine.write(1, at, parts), true)
    const reference = originalEncodeWav24(await renderMix(engine, plan, RATE), RATE)
    engine.x.bl_close(engine.handle)

    const result = await exportMix({
      module: engineModule,
      plan,
      samples: new Map([[1, { rate: RATE, channels: [left, right] }]]),
      projectRate: RATE,
      settings: { range: 'song', format: 'wav', bits: 24, rate: 0, normalize: false, fold_tail: false },
    })
    const actual = Buffer.concat(result.parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength)))
    assert.equal(Buffer.compare(actual, reference), 0)
  }
})

test('every lossless format (WAV 16, 24, 32-bit float and FLAC 16, 24-bit) reads back accurately', async () => {
  const frames = 24000
  const left = Float32Array.from({ length: frames }, (_, i) => 0.6 * Math.sin((2 * Math.PI * 440 * i) / RATE))
  const right = Float32Array.from({ length: frames }, (_, i) => 0.4 * Math.sin((2 * Math.PI * 660 * i) / RATE))
  const plan = makePlan({ clips: [clip(1, 0, 0.5)] })
  const samples = new Map([[1, { rate: RATE, channels: [left, right] }]])

  for (const [format, bits, tol] of [
    ['wav', 16, 2 / 32767],
    ['wav', 24, 1e-6],
    ['wav', 32, 1e-6],
    ['flac', 16, 2 / 32767],
    ['flac', 24, 1e-6],
  ]) {
    const out = await exportMix({
      module: engineModule,
      plan,
      samples,
      projectRate: RATE,
      settings: { range: 'song', format, bits, rate: RATE, normalize: false },
    })
    const decoded = format === 'wav' ? decodeWav(out.parts) : decodeFlac(out.parts)
    assert.equal(decoded.rate, RATE, `${format} ${bits}`)
    assert.equal(decoded.bits, bits, `${format} ${bits}`)
    assert.equal(decoded.frames, frames, `${format} ${bits}`)
    if (format === 'wav') assert.equal(decoded.formatTag, bits === 32 ? 3 : 1)
    let maxErr = 0
    for (let i = 0; i < frames; i++) {
      maxErr = Math.max(maxErr, Math.abs(decoded.left[i] - left[i]), Math.abs(decoded.right[i] - right[i]))
    }
    assert.ok(maxErr <= tol, `${format} ${bits}: maxErr ${maxErr} > ${tol}`)
  }

  // 32-bit float WAV preserves headroom above 1.0 when normalisation is off.
  const hot = new Float32Array(2400).fill(1.5)
  const hotPlan = makePlan({ clips: [clip(1, 0, 0.05)] })
  const hotOut = await exportMix({
    module: engineModule,
    plan: hotPlan,
    samples: new Map([[1, { rate: RATE, channels: [hot, hot] }]]),
    projectRate: RATE,
    settings: { range: 'song', format: 'wav', bits: 32, rate: RATE, normalize: false },
  })
  const hotDecoded = decodeWav(hotOut.parts)
  assert.ok(Math.abs(hotDecoded.left[100] - 1.5) < 1e-6)
  assert.equal(hotOut.clippedDb, 0)
})

test('16-bit WAV and FLAC apply triangular dither from convert on low-level audio and preserve silence', async () => {
  // A -86 dBFS sine (amplitude ~1.6 LSB at 16 bits): TPDF dither adds noise floor and removes harmonic distortion.
  const n = 16384
  const amp = 1.6 / 32767
  const sine = Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * 1000 * i) / RATE))
  const mix = { blocks: [[sine, sine]], frames: n, peak: amp }
  const x = instantiate(engineModule)

  const dithered = decodeWav(await encodeWav(mix, RATE, { bits: 16, dither: true, wasm: x }))
  const undithered = decodeWav(await encodeWav(mix, RATE, { bits: 16, dither: false, wasm: x }))
  // Dithered output differs from plain rounding and stays within 1.5 LSB of the input.
  let diffs = 0
  let maxErr = 0
  for (let i = 0; i < n; i++) {
    if (dithered.left[i] !== undithered.left[i]) diffs++
    maxErr = Math.max(maxErr, Math.abs(dithered.left[i] - sine[i]))
  }
  assert.ok(diffs > n / 4)
  assert.ok(maxErr <= 1.55 / 32767)

  // FLAC 16-bit uses the exact same convert.Dither stream as WAV 16-bit.
  const flac16 = decodeFlac(await encodeFlac(x, mix, RATE, { bits: 16, dither: true }))
  for (let i = 0; i < n; i++) {
    assert.ok(Math.abs(flac16.left[i] - dithered.left[i]) < 1e-9)
    assert.ok(Math.abs(flac16.right[i] - dithered.right[i]) < 1e-9)
  }

  // convert.Dither preserves digital silence as exact 0.
  const zero = new Float32Array(256)
  const silent = decodeWav(await encodeWav({ blocks: [[zero, zero]], frames: 256, peak: 0 }, RATE, { bits: 16, dither: true, wasm: x }))
  assert.ok(silent.left.every((v) => v === 0) && silent.right.every((v) => v === 0))

  // Standalone encodeWav without wasm still applies JS TPDF dither cleanly.
  const jsDither = decodeWav(await encodeWav(mix, RATE, { bits: 16, dither: true }))
  assert.ok(jsDither.left.some((v, i) => v !== undithered.left[i]))
})

test('Opus and AAC exports produce valid Ogg and M4A containers and respect normalisation', async (t) => {
  const saved = {
    AudioData: globalThis.AudioData,
    AudioEncoder: globalThis.AudioEncoder,
    AudioDecoder: globalThis.AudioDecoder,
    EncodedAudioChunk: globalThis.EncodedAudioChunk,
  }
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v) globalThis[k] = v
      else delete globalThis[k]
    }
  })

  const seenPeaks = { opus: [], aac: [] }
  globalThis.AudioData = class {
    constructor({ data }) {
      this.data = data.slice()
    }
    close() {}
  }
  globalThis.EncodedAudioChunk = class {
    constructor({ data }) {
      this.data = data
    }
  }
  globalThis.AudioEncoder = class {
    static async isConfigSupported({ codec }) {
      return { supported: codec === 'opus' || codec === 'mp4a.40.2' }
    }
    constructor({ output }) {
      this.output = output
      this.peak = 0
    }
    configure(config) {
      this.codec = config.codec
      this.key = this.codec === 'opus' ? 'opus' : 'aac'
      this.slot = seenPeaks[this.key].push(0) - 1
    }
    encode(frame) {
      for (const v of frame.data) this.peak = Math.max(this.peak, Math.abs(v))
      seenPeaks[this.key][this.slot] = this.peak
      if (this.codec === 'opus') {
        const head = Buffer.alloc(19)
        head.write('OpusHead')
        head.writeUInt16LE(312, 10)
        this.output({ byteLength: 16, copyTo(dst) { dst.fill(7) } }, { decoderConfig: { description: head } })
      } else {
        const pkt = Buffer.alloc(24, 3)
        // Carry an impulse marker through when aacDelay probes frame at 4096.
        if (frame.data[0] > 0.5) pkt[0] = 0xff
        this.output({ byteLength: pkt.length, copyTo(dst) { dst.set(pkt) } }, { decoderConfig: { description: Uint8Array.of(0x12, 0x10) } })
      }
    }
    async flush() {}
    close() {
      this.state = 'closed'
    }
  }
  globalThis.AudioDecoder = class {
    constructor({ output }) {
      this.output = output
    }
    configure() {}
    decode(chunk) {
      const values = new Float32Array(1024)
      if (chunk.data[0] === 0xff) values[512] = 1 // Simulated 512-sample AAC encoder delay.
      this.output({
        numberOfFrames: 1024,
        copyTo(dest) { dest.set(values) },
        close() {},
      })
    }
    async flush() {}
    close() {
      this.state = 'closed'
    }
  }

  const frames = 24000
  const wave = Float32Array.from({ length: frames }, (_, i) => 0.25 * Math.sin((2 * Math.PI * 440 * i) / RATE))
  const plan = makePlan({ clips: [clip(1, 0, 0.5)] })
  const samples = new Map([[1, { rate: RATE, channels: [wave, wave] }]])

  const opus = await exportMix({
    module: engineModule,
    plan,
    samples,
    projectRate: RATE,
    settings: { range: 'song', format: 'opus', bitrate: 192000, normalize: true, target_db: -3, name: 'Test Song' },
  })
  const oggBytes = Buffer.from(opus.parts[0])
  assert.equal(oggBytes.toString('ascii', 0, 4), 'OggS')
  assert.ok(oggBytes.includes(Buffer.from('OpusHead')))
  assert.ok(oggBytes.includes(Buffer.from('TITLE=Test Song')))
  assert.ok(Math.abs(seenPeaks.opus.at(-1) - 10 ** (-3 / 20)) < 1e-3)

  const aac = await exportMix({
    module: engineModule,
    plan,
    samples,
    projectRate: RATE,
    settings: { range: 'song', format: 'aac', bitrate: 192000, rate: 44100, normalize: true, target_db: -1, name: 'Test Song' },
  })
  const m4aBytes = Buffer.from(aac.parts[0])
  assert.equal(m4aBytes.toString('latin1', 4, 8), 'ftyp')
  assert.ok(m4aBytes.includes(Buffer.from('moov')))
  assert.ok(m4aBytes.includes(Buffer.from('elst')))
  assert.equal(aac.rate, 44100)
  assert.equal(aac.frames, 22050)
  assert.ok(Math.abs(seenPeaks.aac.at(-1) - 10 ** (-1 / 20)) < 1e-2)
})

test('a range before a clip with a level line can be exported, and other clips keep their own lines', async () => {
  const song = Array.from(makePlan({ clips: [clip(1, 4, 1), clip(1, 0, 1), clip(1, 5, 1)] }))
  song[17] = 2
  song[18] = 4
  // The second clip is at half its level, and the third, which is left out, is silent.
  song.push(5, 1, 0, 2, 5, 2, 0, 2, 0, 0.5, 1, 0.5, 5, 0, 6, 0)
  const engine = new Engine(engineModule, RATE)
  engine.begin(1, 1, RATE)
  for (const { at, parts } of chunks([new Float32Array(RATE).fill(0.5)])) engine.write(1, at, parts)
  const { blocks, frames } = await renderMix(engine, Float64Array.from(song), RATE, { startSec: 0, endSec: 1 })
  assert.equal(frames, RATE)
  assert.ok(Math.abs(blocks[Math.floor(blocks.length / 2)][0][100] - 0.25) < 1e-4)
})

test('exact sample length across tempos, ranges and sample-rate conversions', async () => {
  const sampleDur = 10
  const tone = Float32Array.from({ length: RATE * sampleDur }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / RATE))
  const samples = new Map([[1, { rate: RATE, channels: [tone, tone] }]])

  for (const bpm of [112, 120, 135]) {
    const barSec = (60 / bpm) * 4
    const plan = makePlan({ bpm, loopStart: barSec * 0.5, loopEnd: barSec * 1.5, clips: [clip(1, 0, barSec * 2)] })
    for (const targetRate of [44100, 48000, 96000]) {
      // Loop range: exact to the sample.
      const loopOut = await exportMix({
        module: engineModule,
        plan,
        samples,
        projectRate: RATE,
        settings: { range: 'loop', start_s: barSec * 0.5, end_s: barSec * 1.5, format: 'wav', bits: 24, rate: targetRate },
      })
      const wantLoop = Math.round(barSec * targetRate)
      assert.equal(loopOut.frames, wantLoop, `loop ${bpm} bpm @ ${targetRate}`)
      assert.equal(decodeWav(loopOut.parts).frames, wantLoop)

      // Selected range: exact to the sample.
      const selStart = barSec * 0.25
      const selEnd = barSec * 0.75
      const selOut = await exportMix({
        module: engineModule,
        plan,
        samples,
        projectRate: RATE,
        settings: { range: 'selection', start_s: selStart, end_s: selEnd, format: 'flac', bits: 24, rate: targetRate },
      })
      const wantSel = Math.round((selEnd - selStart) * targetRate)
      assert.equal(selOut.frames, wantSel, `selection ${bpm} bpm @ ${targetRate}`)
      assert.equal(decodeFlac(selOut.parts).frames, wantSel)
    }
  }
})

test('a folded loop tail repeats back-to-back without a seam and excludes clips after the loop', async () => {
  // Loop is [0, 1.0 s). A clip starts at 0.5 s and rings for 1.8 s (1.3 s of tail — longer than the loop itself!).
  // A loud distractor clip starts right at 1.0 s and must NOT bleed into the folded loop.
  const loopSec = 1.0
  const clipFrames = Math.round(1.8 * RATE)
  const ringing = Float32Array.from({ length: clipFrames }, (_, i) => {
    const t = i / RATE
    // Smooth ramp-in over 20 ms so the clip start has no transient, then exponential decay.
    // Cosine puts a non-zero crest right at t = 0.5 s (the loop boundary).
    const env = Math.min(1, t / 0.02) * Math.exp(-t * 1.5)
    return 0.4 * env * Math.cos(2 * Math.PI * 220 * t)
  })
  const distractor = new Float32Array(RATE).fill(0.95)
  const plan = makePlan({
    loopStart: 0,
    loopEnd: loopSec,
    clips: [clip(1, 0.5, 1.8), clip(2, 1.0, 0.5)],
  })
  const samples = new Map([
    [1, { rate: RATE, channels: [ringing, ringing] }],
    [2, { rate: RATE, channels: [distractor, distractor] }],
  ])

  // Compare unfolded vs folded at 48 kHz (WAV 24-bit and FLAC 24-bit) and resampled to 44.1 kHz.
  const unfolded = decodeWav(
    (
      await exportMix({
        module: engineModule,
        plan,
        samples,
        projectRate: RATE,
        settings: { range: 'loop', start_s: 0, end_s: loopSec, fold_tail: false, format: 'wav', bits: 24, rate: RATE },
      })
    ).parts,
  )
  // Without fold_tail, the first half of the loop is silent so the join from frame N-1 to frame 0 has a big jump.
  const unfoldedJump = Math.abs(unfolded.left[0] - unfolded.left[unfolded.frames - 1])
  assert.ok(unfoldedJump > 0.05, `expected big seam without fold_tail, got ${unfoldedJump}`)

  for (const [format, targetRate, maxCurvature] of [
    ['wav', 48000, 5e-4],
    ['flac', 48000, 5e-4],
    ['wav', 44100, 2e-3],
  ]) {
    const out = await exportMix({
      module: engineModule,
      plan,
      samples,
      projectRate: RATE,
      settings: { range: 'loop', start_s: 0, end_s: loopSec, fold_tail: true, format, bits: 24, rate: targetRate },
    })
    const decoded = format === 'wav' ? decodeWav(out.parts) : decodeFlac(out.parts)
    assert.equal(decoded.frames, targetRate)
    // Distractor (0.95) must never appear.
    let peak = 0
    for (let i = 0; i < decoded.frames; i++) peak = Math.max(peak, Math.abs(decoded.left[i]))
    assert.ok(peak < 0.55, `distractor leaked into folded loop: peak ${peak}`)

    // Repeat the exported loop back-to-back and inspect the second difference right across the join (N-2, N-1, 0, 1).
    const n = decoded.frames
    const seamError = Math.abs(decoded.left[0] - 2 * decoded.left[n - 1] + decoded.left[n - 2])
    const seamError2 = Math.abs(decoded.left[1] - 2 * decoded.left[0] + decoded.left[n - 1])
    assert.ok(seamError < maxCurvature && seamError2 < maxCurvature,
      `${format} @ ${targetRate}: seam second-differences (${seamError}, ${seamError2}) exceeded ${maxCurvature}`)
  }
})

test('peak normalisation hits the target level and BS.1770 loudness measures accurately across rates', async () => {
  // 1 kHz stereo sine at -20 dBFS for 1.2 s -> peak = -20 dBFS, BS.1770-4 integrated loudness ≈ -20.0 LUFS.
  for (const rate of [44100, 48000, 96000]) {
    const n = Math.round(rate * 1.2)
    const amp = 10 ** (-20 / 20)
    const sine = Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * 1000 * i) / rate))
    const m = measureAudio({ blocks: [[sine, sine]], frames: n, peak: amp }, rate)
    assert.ok(Math.abs(m.peakDb - -20) < 0.05, `peakDb at ${rate}: ${m.peakDb}`)
    assert.ok(Math.abs(m.lufs - -20) < 0.25, `lufs at ${rate}: ${m.lufs}`)
  }

  // Silence reports -Infinity for both peak and loudness and stays silent under normalisation.
  const silent = new Float32Array(4800)
  const silentMeas = measureAudio({ blocks: [[silent, silent]], frames: 4800, peak: 0 }, RATE)
  assert.equal(silentMeas.peakDb, -Infinity)
  assert.equal(silentMeas.lufs, -Infinity)

  // Normalise a quiet mix (0.1 peak) to -0.1, -1.0, and -3.0 dBFS.
  const quiet = Float32Array.from({ length: 24000 }, (_, i) => 0.1 * Math.sin((2 * Math.PI * 440 * i) / RATE))
  const plan = makePlan({ clips: [clip(1, 0, 0.5)] })
  const samples = new Map([[1, { rate: RATE, channels: [quiet, quiet] }]])
  for (const targetDb of [-0.1, -1.0, -3.0]) {
    const out = await exportMix({
      module: engineModule,
      plan,
      samples,
      projectRate: RATE,
      settings: { range: 'song', format: 'flac', bits: 24, rate: RATE, normalize: true, target_db: targetDb },
    })
    assert.ok(Math.abs(out.peakDb - targetDb) < 0.02)
    const decoded = decodeFlac(out.parts)
    let peak = 0
    for (let i = 0; i < decoded.frames; i++) peak = Math.max(peak, Math.abs(decoded.left[i]), Math.abs(decoded.right[i]))
    assert.ok(Math.abs(20 * Math.log10(peak) - targetDb) < 0.02)
  }
})

test('bl_flac_* exports refuse every invalid argument without trapping', () => {
  const x = instantiate(engineModule)
  // Bad rates, channels, bit depths.
  assert.equal(x.bl_flac_open(7999, 2, 16), 0n)
  assert.equal(x.bl_flac_open(192001, 2, 16), 0n)
  assert.equal(x.bl_flac_open(48000, 0, 16), 0n)
  assert.equal(x.bl_flac_open(48000, 9, 16), 0n)
  assert.equal(x.bl_flac_open(48000, 2, 32), 0n)
  assert.equal(x.bl_flac_open(48000, 2, 8), 0n)
  // Bad handles never trap.
  assert.equal(x.bl_flac_write(0n, 0, 0), 0)
  assert.equal(x.bl_flac_finish(0n), 0)
  assert.equal(x.bl_flac_take(0n, 0, 0), 0)
  assert.equal(x.bl_flac_header(0n, 0, 0), 0)
  assert.equal(x.bl_flac_close(0n), 0)

  const h = x.bl_flac_open(48000, 2, 16)
  assert.notEqual(h, 0n)
  // Header is unavailable before finish.
  assert.equal(x.bl_flac_header(h, 0, 0), 0)
  // Incomplete stereo frame (odd length) and out-of-range sample (> 32767) are refused.
  assert.equal(lend(x, [Int32Array.of(100, 200, 300)], (p, n) => x.bl_flac_write(h, p, n)), 0)
  assert.equal(lend(x, [Int32Array.of(40000, 0)], (p, n) => x.bl_flac_write(h, p, n)), 0)
  assert.equal(lend(x, [Int32Array.of(-32769, 0)], (p, n) => x.bl_flac_write(h, p, n)), 0)
  // Valid write, finish, double finish refused, post-finish write refused, double close refused.
  assert.equal(lend(x, [Int32Array.of(1000, -1000, 500, -500)], (p, n) => x.bl_flac_write(h, p, n)), 1)
  assert.equal(x.bl_flac_finish(h), 1)
  assert.equal(x.bl_flac_finish(h), 0)
  assert.equal(lend(x, [Int32Array.of(0, 0)], (p, n) => x.bl_flac_write(h, p, n)), 0)
  assert.equal(x.bl_flac_header(h, 0, 0), 42)
  assert.equal(x.bl_flac_close(h), 1)
  assert.equal(x.bl_flac_close(h), 0)

  // bl_dither_* refuses bad rates, bits, modes, handles, and mismatched lengths without trapping.
  assert.equal(x.bl_dither_open(1000, 16, 1, 1n), 0n)
  assert.equal(x.bl_dither_open(48000, 32, 1, 1n), 0n)
  assert.equal(x.bl_dither_open(48000, 16, 9, 1n), 0n)
  assert.equal(x.bl_dither_process(0n, 0, 0, 0, 0, 0, 0, 0, 0), -1)
  assert.equal(x.bl_dither_close(0n), 0)
  const dh = x.bl_dither_open(48000, 16, 1, 7n)
  assert.notEqual(dh, 0n)
  assert.equal(
    lend(x, [Float32Array.of(0.5, 2.0), Float32Array.of(-0.5), new Int32Array(2), new Int32Array(2)],
      (a, an, b, bn, c, cn, d, dn) => x.bl_dither_process(dh, a, an, b, bn, c, cn, d, dn)),
    -1,
  )
  assert.equal(
    lend(x, [Float32Array.of(0.5, 2.0), Float32Array.of(-0.5, NaN), new Int32Array(2), new Int32Array(2)],
      (a, an, b, bn, c, cn, d, dn) => x.bl_dither_process(dh, a, an, b, bn, c, cn, d, dn)),
    1,
  )
  assert.equal(x.bl_dither_close(dh), 1)
  assert.equal(x.bl_dither_close(dh), 0)
})

test('progress increases to 1, cancellation stops cleanly, and preferences and filenames behave safely', async () => {
  const frames = RATE * 4
  const wave = Float32Array.from({ length: frames }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 330 * i) / RATE))
  const plan = makePlan({ clips: [clip(1, 0, 4)] })
  const samples = new Map([[1, { rate: RATE, channels: [wave, wave] }]])

  const seen = []
  await exportMix({
    module: engineModule,
    plan,
    samples,
    projectRate: RATE,
    settings: { range: 'song', format: 'flac', bits: 24, rate: RATE },
    onProgress: (p) => seen.push(p),
  })
  assert.ok(seen.length >= 3)
  assert.equal(seen.at(-1), 1)
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i] >= seen[i - 1], `progress went backwards: ${seen[i - 1]} -> ${seen[i]}`)

  // Abort midway through rendering.
  const controller = new AbortController()
  await assert.rejects(
    exportMix({
      module: engineModule,
      plan,
      samples,
      projectRate: RATE,
      settings: { range: 'song', format: 'wav', bits: 24, rate: RATE },
      onProgress(p) {
        if (p >= 0.2) controller.abort()
      },
      signal: controller.signal,
    }),
    { name: 'AbortError' },
  )

  // Preferences storage helper round-trips and survives storage failures.
  const mem = new Map()
  const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) }
  assert.equal(loadExportPrefs(store), null)
  assert.equal(saveExportPrefs('{"format":"flac"}', store), true)
  assert.equal(loadExportPrefs(store), '{"format":"flac"}')
  const broken = { getItem() { throw Error('denied') }, setItem() { throw Error('quota') } }
  assert.equal(loadExportPrefs(broken), null)
  assert.equal(saveExportPrefs('{}', broken), false)

  // Filenames.
  assert.equal(exportFilename('Untitled', 'wav'), 'Bloodline mix.wav')
  assert.equal(exportFilename('My:Song/1', 'flac'), 'My_Song_1.flac')
  assert.equal(exportFilename('Night', 'opus'), 'Night.ogg')
  assert.equal(exportFilename('Night', 'aac'), 'Night.m4a')
})

test('clips starting at the range end never leak when start and length both round up', async () => {
  // Both cases have startSec*48000 and (endSec-startSec)*48000 rounding up so startFrame + frames == toFrame(endSec) + 1.
  const loud = new Float32Array(RATE).fill(0.95)
  const samples = new Map([[1, { rate: RATE, channels: [loud, loud] }]])
  for (const [bpm, fromBeat, toBeat] of [
    [127, 4, 8],
    [112, 2, 4],
  ]) {
    const startSec = (fromBeat * 60) / bpm
    const endSec = (toBeat * 60) / bpm
    const wantFrames = Math.round((endSec - startSec) * RATE)
    // Silent inside [startSec, endSec), with a loud clip starting right at endSec.
    const plan = makePlan({ bpm, loopStart: startSec, loopEnd: endSec, clips: [clip(1, endSec, 0.5)] })
    for (const [range, foldTail] of [
      ['loop', true],
      ['loop', false],
      ['selection', false],
    ]) {
      const out = await exportMix({
        module: engineModule,
        plan,
        samples,
        projectRate: RATE,
        settings: { range, start_s: startSec, end_s: endSec, fold_tail: foldTail, format: 'wav', bits: 24, rate: RATE },
      })
      const decoded = decodeWav(out.parts)
      assert.equal(decoded.frames, wantFrames, `${bpm} bpm ${range} fold=${foldTail}`)
      let peak = 0
      for (let i = 0; i < decoded.frames; i++) peak = Math.max(peak, Math.abs(decoded.left[i]), Math.abs(decoded.right[i]))
      assert.equal(peak, 0, `${bpm} bpm ${range} fold=${foldTail}: post-range clip leaked with peak ${peak}`)
    }
  }
})

test('export-worker handles export, progress, cancellation and follow-up jobs cleanly', async (t) => {
  const prevOn = Object.getOwnPropertyDescriptor(globalThis, 'onmessage')
  const prevPost = Object.getOwnPropertyDescriptor(globalThis, 'postMessage')
  t.after(() => {
    if (prevOn) Object.defineProperty(globalThis, 'onmessage', prevOn)
    else delete globalThis.onmessage
    if (prevPost) Object.defineProperty(globalThis, 'postMessage', prevPost)
    else delete globalThis.postMessage
  })

  await import('./export-worker.js')
  const wasm = (await readFile(new URL('../dist/engine.wasm', import.meta.url))).buffer

  const bytesOf = async ({ files }) => [new Uint8Array(await files[0].blob.arrayBuffer())]
  const runJob = (payload, onMsg) =>
    new Promise((resolve) => {
      const messages = []
      globalThis.postMessage = (msg) => {
        messages.push(msg)
        onMsg?.(msg)
        if (['done', 'stems', 'error', 'cancelled'].includes(msg.type)) {
          resolve({ final: msg, messages })
        }
      }
      globalThis.onmessage({ data: payload })
    })

  // 1. Long enough export to emit multiple monotonic progress updates and finish with valid FLAC.
  const longWave = Float32Array.from({ length: RATE * 3 }, (_, i) => 0.4 * Math.sin((2 * Math.PI * 440 * i) / RATE))
  const longPlan = makePlan({ clips: [clip(1, 0, 3)] })
  const first = await runJob({
    wasm,
    plan: longPlan,
    samples: [{ id: 1, rate: RATE, channels: [longWave, longWave] }],
    projectRate: RATE,
    settings: { range: 'song', format: 'flac', bits: 24, rate: 44100 },
  })
  assert.equal(first.final.type, 'done')
  assert.equal(first.final.files[0].blob.type, 'audio/flac')
  const progress = first.messages.filter((m) => m.type === 'progress')
  assert.ok(progress.length >= 2, `expected multiple progress updates, got ${progress.length}`)
  assert.equal(progress.at(-1).value, 1)
  for (let i = 1; i < progress.length; i++) {
    assert.ok(progress[i].value >= progress[i - 1].value)
    assert.ok(typeof progress[i].stage === 'string' && progress[i].stage.length > 0)
  }
  const decodedFirst = decodeFlac(await bytesOf(first.final))
  assert.equal(decodedFirst.frames, 44100 * 3)

  // 2. Sending `{ type: 'cancel' }` mid-export stops cleanly with `{ type: 'cancelled' }`.
  let sentCancel = false
  const cancelled = await runJob(
    {
      wasm,
      plan: longPlan,
      samples: [{ id: 1, rate: RATE, channels: [longWave, longWave] }],
      projectRate: RATE,
      settings: { range: 'song', format: 'flac', bits: 24, rate: 96000 },
    },
    (msg) => {
      if (!sentCancel && msg.type === 'progress') {
        sentCancel = true
        globalThis.onmessage({ data: { type: 'cancel' } })
      }
    },
  )
  assert.equal(sentCancel, true)
  assert.equal(cancelled.final.type, 'cancelled')

  // 3. Follow-up job after cancellation succeeds cleanly.
  const shortWave = Float32Array.from({ length: 12000 }, (_, i) => 0.4 * Math.sin((2 * Math.PI * 440 * i) / RATE))
  const shortPlan = makePlan({ clips: [clip(1, 0, 0.25)] })
  const followUp = await runJob({
    wasm,
    plan: shortPlan,
    samples: [{ id: 1, rate: RATE, channels: [shortWave, shortWave] }],
    projectRate: RATE,
    settings: { range: 'song', format: 'flac', bits: 24, rate: RATE },
  })
  assert.equal(followUp.final.type, 'done')
  assert.equal(decodeFlac(await bytesOf(followUp.final)).frames, 12000)

  // 4. Every track on its own asks for one recording at a time.
  let waiting = 0
  const tracks = await runJob(
    {
      wasm,
      plan: longPlan,
      saved: new TextEncoder().encode(JSON.stringify({ project: { name: 'Song', tracks: [] } })),
      projectRate: RATE,
      settings: { stems: true, effects: true, groups: false, range: 'song', bits: 24, rate: 44100 },
    },
    (msg) => {
      if (msg.type !== 'need') return
      assert.equal(waiting++, 0)
      setTimeout(() => {
        waiting--
        globalThis.onmessage({ data: { type: 'sample', id: msg.id, sample: { rate: RATE, channels: [longWave, longWave] } } })
      })
    },
  )
  assert.equal(tracks.final.type, 'stems')
  assert.deepEqual([tracks.final.name, tracks.final.count, tracks.final.missing], ['Song stems.zip', 1, 0])
  assert.ok(tracks.final.file.size > 44100 * 3 * 6)
  assert.equal(tracks.messages.filter((m) => m.type === 'progress').at(-1).value, 1)

  // Resampling smoke check on a pure 440 Hz tone from 48 kHz to 44.1 kHz.
  const src = Float32Array.from({ length: RATE }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / RATE))
  const resampled = await resampleMix({ blocks: [[src, src]], frames: RATE, peak: 0.5 }, 48000, 44100)
  assert.equal(resampled.frames, 44100)
  let crossings = 0
  let prev = 0
  for (const [l] of resampled.blocks) {
    for (let i = 0; i < l.length; i++) {
      if (prev < 0 && l[i] >= 0) crossings++
      prev = l[i]
    }
  }
  assert.ok(Math.abs(crossings - 440) <= 1)
})

test('a recording at another rate and a file at another rate keep their treble', async () => {
  const hz = 15000
  const wave = Float32Array.from({ length: 2 * 44100 }, (_, i) => 0.25 * Math.sin((2 * Math.PI * hz * i) / 44100))
  const { parts } = await exportMix({
    module: engineModule, plan: makePlan({ clips: [clip(1, 0, 2)] }), samples: new Map([[1, { rate: 44100, channels: [wave] }]]),
    projectRate: RATE, settings: { format: 'wav', bits: 32, rate: 44100 },
  })
  const left = decodeWav(parts).left.slice(22050, 66150)
  // What is left of the sound without its tone. A whole second holds whole turns of it.
  const turn = left.map((_, i) => (2 * Math.PI * hz * i) / 44100)
  const [a, b] = [Math.sin, Math.cos].map((f) => left.reduce((sum, v, i) => sum + v * f(turn[i]), 0) * 2 / left.length)
  const rest = left.reduce((sum, v, i) => sum + (v - a * Math.sin(turn[i]) - b * Math.cos(turn[i])) ** 2, 0)
  const db = 10 * Math.log10(rest / left.reduce((sum, v) => sum + v * v, 0))
  assert.ok(db < -110, `${db} dB`)
})

test('app.wasm export exports round-trip preferences and format availability cleanly', () => {
  const x = instantiate(appModule)
  const h = x.open_surface(1440, 900, 0)
  assert.notEqual(h, 0n)
  x.app_host_state(h, 0, 1, 44100)
  x.app_export_formats(h, 3) // Opus + AAC
  const prefs = new TextEncoder().encode(JSON.stringify({
    range: 'loop', format: 'aac', bits: 16, bitrate: 192000, rate: 44100, normalize: true, target_db: -1, fold_tail: true,
  }))
  assert.equal(lend(x, [prefs], (p, n) => x.app_export_load(h, p, n)), 1)
  const out = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (p, n) => x.app_export_settings(h, p, n))))
  assert.equal(out.format, 'aac')
  assert.equal(out.range, 'loop')
  assert.equal(out.bitrate, 192000)
  assert.equal(out.effective_rate, 44100)
  assert.equal(out.normalize, true)
  assert.equal(out.fold_tail, true)
  x.app_export_formats(h, 0)
  const fallback = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (p, n) => x.app_export_settings(h, p, n))))
  assert.equal(fallback.format, 'wav')
  assert.equal(x.close_surface(h), 1)
})

test('pitch and harmony is exported in its place in time, at both of its ways, with its automation', async () => {
  const sound = new Float32Array(RATE)
  sound[1000] = 0.5
  sound[RATE - 2] = 0.25
  for (const way of [0, 1]) {
    // One voice at its own pitch and nothing of the original. A lane holds its level at 50%.
    const settings = [0, 100, 7, 0, 0, 2, 4, 0, 0, 0, 0, way, 0, 0, 0, 0, 0, 0, 100]
    const plan = Float64Array.from([
      2, 120, 4, 0, 0, 0, 8, 1, 1, 1, settings.length, 0, 0, 1, 1, 1, 0, 1, 1, 0,
      ...track(1), 2, 0, 0, 25, settings.length, 0, ...settings, ...clip(1, 0, 1), 0,
      1, 0, 1, 1, 0, 50,
    ])
    const engine = new Engine(engineModule, RATE)
    assert.ok(engine.begin(1, 1, RATE))
    for (const { at, parts } of chunks([sound])) assert.ok(engine.write(1, at, parts))
    const heard = []
    let at = 0
    for (const [left] of (await renderMix(engine, plan, RATE)).blocks) {
      left.forEach((x, i) => { if (x !== 0) heard.push([at + i, x]) })
      at += left.length
    }
    engine.x.bl_close(engine.handle)
    assert.deepEqual(heard, [[1000, 0.25], [RATE - 2, 0.125]])
  }
})
