import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { decodeWaveBlob, isAiff, isWave, isWaveOrAiff, resolveImportTempo, sniffFormat } from './decode.js'
import { readTags } from './tags.js'
import { instantiate, recogniseTempo } from './wasm.js'

const ENGINE_WASM = readFileSync(new URL('../dist/engine.wasm', import.meta.url))
const module = new WebAssembly.Module(ENGINE_WASM)

function makeEngine() {
  return instantiate(module)
}

/** Builds a 16-bit PCM WAV buffer with optional `acid` tempo chunk (before or after `data`). */
function buildWav16({ rate = 48000, channels = 2, samples, acidTempo = 0, acidAfterData = false }) {
  const frames = samples[0].length
  const dataBytes = frames * channels * 2
  const hasAcid = acidTempo > 0
  const acidSize = hasAcid ? 8 + 24 : 0
  const totalSize = 12 + 24 + 8 + dataBytes + acidSize
  const buf = new ArrayBuffer(totalSize)
  const view = new DataView(buf)
  const bytes = new Uint8Array(buf)
  const writeStr = (at, s) => {
    for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i)
  }

  writeStr(0, 'RIFF')
  view.setUint32(4, totalSize - 8, true)
  writeStr(8, 'WAVE')

  let at = 12
  writeStr(at, 'fmt ')
  view.setUint32(at + 4, 16, true)
  view.setUint16(at + 8, 1, true) // PCM
  view.setUint16(at + 10, channels, true)
  view.setUint32(at + 12, rate, true)
  view.setUint32(at + 16, rate * channels * 2, true)
  view.setUint16(at + 20, channels * 2, true)
  view.setUint16(at + 22, 16, true)
  at += 24

  const writeAcid = () => {
    writeStr(at, 'acid')
    view.setUint32(at + 4, 24, true)
    view.setUint32(at + 8, 0, true) // loop flags
    view.setUint16(at + 12, 60, true) // root note
    view.setUint16(at + 14, 0x8000, true)
    view.setFloat32(at + 16, 0, true)
    view.setUint32(at + 20, 4, true) // beats
    view.setUint16(at + 24, 4, true) // meter num
    view.setUint16(at + 26, 4, true) // meter den
    view.setFloat32(at + 28, acidTempo, true)
    at += 32
  }

  if (hasAcid && !acidAfterData) writeAcid()

  writeStr(at, 'data')
  view.setUint32(at + 4, dataBytes, true)
  at += 8
  for (let i = 0; i < frames; i++) {
    for (let ch = 0; ch < channels; ch++) {
      const s = Math.max(-1, Math.min(1, samples[ch][i]))
      view.setInt16(at, Math.round(s * 32767), true)
      at += 2
    }
  }

  if (hasAcid && acidAfterData) writeAcid()
  return bytes
}

/** Generates a clear click track at `bpm` for tempo recognition tests. */
function clickTrack(rate, seconds, bpm) {
  const frames = Math.floor(rate * seconds)
  const out = new Float32Array(frames)
  const period = (rate * 60) / bpm
  for (let beat = 0; beat * period < frames; beat++) {
    const start = Math.round(beat * period)
    for (let k = 0; k < 400 && start + k < frames; k++) {
      out[start + k] = Math.exp(-k / 60) * Math.sin((2 * Math.PI * 1000 * k) / rate) * 0.9
    }
  }
  return out
}

/** Builds a minimal FLAC buffer with a STREAMINFO and VORBIS_COMMENT BPM tag. */
function buildFlacWithBpm(bpm) {
  const comment = new TextEncoder().encode(`BPM=${bpm}`)
  const vendor = new TextEncoder().encode('test')
  const vorbisLen = 4 + vendor.length + 4 + 4 + comment.length
  const total = 4 + 4 + 34 + 4 + vorbisLen
  const buf = new Uint8Array(total)
  const view = new DataView(buf.buffer)
  buf.set([0x66, 0x4c, 0x61, 0x43], 0) // fLaC
  buf[4] = 0 // STREAMINFO, not last
  buf[7] = 34
  let at = 42
  buf[at] = 0x84 // VORBIS_COMMENT, last
  buf[at + 1] = (vorbisLen >>> 16) & 255
  buf[at + 2] = (vorbisLen >>> 8) & 255
  buf[at + 3] = vorbisLen & 255
  at += 4
  view.setUint32(at, vendor.length, true)
  at += 4
  buf.set(vendor, at)
  at += vendor.length
  view.setUint32(at, 1, true)
  at += 4
  view.setUint32(at, comment.length, true)
  at += 4
  buf.set(comment, at)
  return buf
}

test('format sniffing identifies WAV, RF64, BW64, AIFF and AIFC by signature only', async () => {
  const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0))
  assert.equal(isWave(ascii('RIFF\0\0\0\0WAVE')), true)
  assert.equal(isWave(ascii('RF64\0\0\0\0WAVE')), true)
  assert.equal(isWave(ascii('BW64\0\0\0\0WAVE')), true)
  assert.equal(isAiff(ascii('FORM\0\0\0\0AIFF')), true)
  assert.equal(isAiff(ascii('FORM\0\0\0\0AIFC')), true)
  assert.equal(isWaveOrAiff(ascii('fLaC\0\0\0\0\0\0\0\0')), false)
  assert.equal(await sniffFormat(new Blob([ascii('RIFF\0\0\0\0WAVE')])), 'wav')
  assert.equal(await sniffFormat(new Blob([ascii('FORM\0\0\0\0AIFF')])), 'aiff')
  assert.equal(await sniffFormat(new Blob([ascii('ID3\x04\0\0\0\0\0\0\0\0')])), null)
  assert.equal(await sniffFormat(new Blob([ascii('short')])), null)
})

test('WAV 16-bit stereo decodes identically to reference within rounding', async () => {
  const rate = 48000
  const frames = 2048
  const left = Float32Array.from({ length: frames }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / rate))
  const right = Float32Array.from({ length: frames }, (_, i) => 0.5 * Math.cos((2 * Math.PI * 660 * i) / rate))
  const bytes = buildWav16({ rate, channels: 2, samples: [left, right] })
  const x = makeEngine()
  const got = await decodeWaveBlob(x, new Blob([bytes]), rate)
  assert.ok(got)
  assert.equal(got.rate, rate)
  assert.equal(got.channels.length, 2)
  assert.equal(got.channels[0].length, frames)
  assert.equal(got.tempo, 0)
  let maxErr = 0
  for (let i = 0; i < frames; i++) {
    maxErr = Math.max(maxErr, Math.abs(got.channels[0][i] - left[i]), Math.abs(got.channels[1][i] - right[i]))
  }
  assert.ok(maxErr <= 1 / 32767 + 1e-6, `max error too high: ${maxErr}`)
})

test('WAV resampling 44.1 kHz to 48 kHz preserves exact length and sine accuracy', async () => {
  const srcRate = 44100
  const dstRate = 48000
  const frames = 44100
  const freq = 1000
  const src = Float32Array.from({ length: frames }, (_, i) => 0.5 * Math.sin((2 * Math.PI * freq * i) / srcRate))
  const bytes = buildWav16({ rate: srcRate, channels: 1, samples: [src] })
  const x = makeEngine()
  const got = await decodeWaveBlob(x, new Blob([bytes]), dstRate)
  assert.ok(got)
  const expectedFrames = Math.max(1, Math.round((frames * dstRate) / srcRate))
  assert.equal(got.channels.length, 1)
  assert.equal(got.channels[0].length, expectedFrames)
  assert.equal(got.rate, dstRate)

  // Check interior away from start/end edges against exact 1 kHz sine at 48 kHz.
  let maxErr = 0
  let errSq = 0
  let sigSq = 0
  const start = 4800
  const end = expectedFrames - 4800
  for (let i = start; i < end; i++) {
    const ref = 0.5 * Math.sin((2 * Math.PI * freq * i) / dstRate)
    const e = got.channels[0][i] - ref
    maxErr = Math.max(maxErr, Math.abs(e))
    errSq += e * e
    sigSq += ref * ref
  }
  const snrDb = 10 * Math.log10(sigSq / errSq)
  assert.ok(maxErr < 2e-4, `max resample error ${maxErr}`)
  assert.ok(snrDb > 80, `SNR too low: ${snrDb.toFixed(2)} dB`)
})

test('a 5.1 file becomes stereo without its subwoofer, and other files keep every channel', async () => {
  for (const channels of [3, 4, 5, 6, 7, 8]) {
    for (let on = 0; on < channels; on++) {
      const samples = Array.from({ length: channels }, (_, k) => new Float32Array(480).fill(k === on ? 0.5 : 0))
      for (const rate of [48000, 44100]) {
        const result = await decodeWaveBlob(makeEngine(), new Blob([buildWav16({ rate, channels, samples })]), 48000)
        const peak = Math.max(...result.channels.map((data) => data[240]))
        assert.equal(peak > 0.3, !(channels === 6 && on === 3), `channel ${on + 1} of ${channels} at ${rate} Hz`)
      }
    }
  }
})

test('one channel of a file with several comes alone and unmixed', async () => {
  const samples = [0.1, 0.2, 0.3].map((level) => new Float32Array(480).fill(level))
  const blob = new Blob([buildWav16({ rate: 48000, channels: 3, samples })])
  const { channels, picked } = await decodeWaveBlob(makeEngine(), blob, 48000, { pick: 2 })
  assert.deepEqual([channels.length, picked, Math.round(channels[0][240] * 10)], [1, true, 3])
  assert.equal(await decodeWaveBlob(makeEngine(), blob, 48000, { pick: 3 }), null)
})

test('AIFF generated by SoX v14.4.2 decodes cleanly and matches expected frequencies', async () => {
  // sox -n -r 48000 -c 2 -b 16 -e signed-integer tone.aiff synth 0.1 sine 440 sine 660 gain -6
  const bytes = readFileSync(new URL('../e2e/page/fixtures/tone.aiff', import.meta.url))
  const x = makeEngine()
  const got = await decodeWaveBlob(x, new Blob([bytes]), 48000)
  assert.ok(got)
  assert.equal(got.rate, 48000)
  assert.equal(got.channels.length, 2)
  assert.equal(got.channels[0].length, 4800)
  const expectedAmp = Math.pow(10, -6 / 20)
  let maxErr = 0
  for (let i = 0; i < 4800; i++) {
    const refL = expectedAmp * Math.sin((2 * Math.PI * 440 * i) / 48000)
    const refR = expectedAmp * Math.sin((2 * Math.PI * 660 * i) / 48000)
    maxErr = Math.max(maxErr, Math.abs(got.channels[0][i] - refL), Math.abs(got.channels[1][i] - refR))
  }
  assert.ok(maxErr < 2e-4, `AIFF max error ${maxErr}`)
})

test('WAV acid tempo chunk wins over recognised tempo even when placed after data', async () => {
  const rate = 48000
  const clicks = clickTrack(rate, 6, 100)
  const bytes = buildWav16({ rate, channels: 1, samples: [clicks], acidTempo: 140, acidAfterData: true })
  const blob = new Blob([bytes], { type: 'audio/wav' })
  const x = makeEngine()
  const sample = await decodeWaveBlob(x, blob, rate)
  assert.ok(sample)
  assert.equal(sample.tempo, 140)

  const recognised = recogniseTempo(x, sample.channels, rate)
  assert.ok(recognised >= 95 && recognised <= 105, `expected ~100 BPM recognised, got ${recognised}`)

  let findCalled = false
  const chosen = await resolveImportTempo(blob, sample, {
    readTags,
    findTempo: () => {
      findCalled = true
      return recognised
    },
  })
  assert.equal(chosen, 140)
  assert.equal(findCalled, false)
})

test('FLAC BPM tag via readTags wins over recognised tempo', async () => {
  const bytes = buildFlacWithBpm(128)
  const file = new Blob([bytes], { type: 'audio/flac' })
  let findCalled = false
  const chosen = await resolveImportTempo(file, { rate: 48000, channels: [new Float32Array(4800)] }, {
    readTags,
    findTempo: () => {
      findCalled = true
      return 92
    },
  })
  assert.equal(chosen, 128)
  assert.equal(findCalled, false)
})

test('damaged and truncated WAV/AIFF files return null without trapping', async () => {
  const x = makeEngine()
  const badInputs = [
    new Uint8Array(0),
    Uint8Array.from('RIFF\x10\0\0\0WAVE', (c) => c.charCodeAt(0)),
    Uint8Array.from('RIFF\x10\0\0\0WAVEfmt \x10\0\0\0\x01\0', (c) => c.charCodeAt(0)),
    Uint8Array.from('FORM\x10\0\0\0AIFFCOMM', (c) => c.charCodeAt(0)),
    new Uint8Array(64).fill(0xff),
  ]
  for (const data of badInputs) {
    assert.equal(await decodeWaveBlob(x, new Blob([data]), 48000), null)
  }

  // Bad / mismatched handles directly on exports must not trap.
  assert.equal(x.bl_wave_open(0, 0, 0n), 0n)
  assert.equal(x.bl_wave_info(0n, 0, 0), 0)
  assert.equal(x.bl_wave_decode(0n, 0, 0, 0, 0, 0), 0)
  assert.equal(x.bl_wave_close(0n), 0)
  assert.equal(x.bl_resample_open(0, 48000, 100n, 2, 0), 0n)
  assert.equal(x.bl_resample_out_frames(0n), 0n)
  assert.equal(x.bl_resample_next_frame(0n), -1n)
  assert.equal(x.bl_resample_feed(0n, 0, 0, 0, 0), 0n)
  assert.equal(x.bl_resample_read(0n, 0, 0, 0, 0), 0n)
  assert.equal(x.bl_resample_close(0n), 0)
})

test('large file uses bounded slice() reads and never reads the whole file at once', async () => {
  // Build a valid 16-bit mono WAV header + silence slightly over FULL_OPEN_LIMIT (8 MiB) or test with a
  // fake blob that reports a 1 GiB-style size using slice tracking.
  const rate = 48000
  const frames = 20000
  const sample = Float32Array.from({ length: frames }, (_, i) => 0.25 * Math.sin((2 * Math.PI * 220 * i) / rate))
  const wav = buildWav16({ rate, channels: 1, samples: [sample] })

  const slices = []
  // Wrap the real WAV bytes in a Blob-like object whose reported size triggers prefix mode (> 8 MiB)
  // while keeping data valid via slice(start, end).
  const fakeSize = 10 * 1024 * 1024
  const blob = {
    size: fakeSize,
    slice(start, end) {
      slices.push(end - start)
      const safeStart = Math.min(start, wav.length)
      const safeEnd = Math.min(end, wav.length)
      return new Blob([wav.subarray(safeStart, safeEnd)])
    },
  }
  const x = makeEngine()
  const got = await decodeWaveBlob(x, blob, rate, { chunkFrames: 4096 })
  assert.ok(got)
  assert.ok(slices.length >= 2, `expected multiple slices, got ${slices.length}`)
  const maxSlice = Math.max(...slices)
  assert.ok(maxSlice < fakeSize, `slice read entire file: ${maxSlice}`)
  assert.ok(maxSlice <= 65536, `expected bounded slices <= 64 KiB, got ${maxSlice}`)
})

test('a long file comes in pieces that are the same as the whole, also at another rate', async () => {
  const rate = 8000
  const samples = [3, 7].map((step) => Int16Array.from({ length: 301 * rate + 5 }, (_, i) => ((i * step) % 2001) - 1000))
  const file = new Blob([buildWav16({ rate, samples })])
  const x = makeEngine()
  for (const wanted of [rate, 11025]) {
    const whole = await decodeWaveBlob(x, file, wanted)
    const frames = whole.channels[0].length
    let next = 0
    const take = async (piece) => {
      assert.deepEqual([piece.at, piece.frames, piece.rate], [next, frames, wanted])
      for (const [side, data] of piece.channels.entries()) {
        assert.deepEqual(data, whole.channels[side].slice(next, next + 2 ** 19))
        assert.equal(data.buffer.byteLength, data.byteLength)
      }
      next += piece.channels[0].length
    }
    const { channels, ...rest } = await decodeWaveBlob(x, file, wanted, { take, pieceFrames: 2 ** 19 })
    assert.equal(channels, undefined)
    assert.equal(next, frames)
    assert.deepEqual({ ...rest, channels: whole.channels }, whole)
  }
  const short = new Blob([buildWav16({ rate, samples: samples.map((data) => data.subarray(0, 299 * rate)) })])
  assert.equal((await decodeWaveBlob(x, short, rate, { take: assert.fail, pieceFrames: 2 ** 19 })).channels.length, 2)
})
