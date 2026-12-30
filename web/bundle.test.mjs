// Run with: node --test web/bundle.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { packProject, unpackProject } from './bundle.js'

const enc = new TextEncoder()
const dec = new TextDecoder()

function u32Bits(float32) {
  return [...new Uint32Array(float32.buffer, float32.byteOffset, float32.length)]
}

function fromBits(words) {
  const u32 = Uint32Array.from(words)
  return new Float32Array(u32.buffer)
}

// Standalone CRC-32 for building test ZIP archives independently of web/bundle.js.
const CRC_TABLE = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let c = i
  for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  CRC_TABLE[i] = c >>> 0
}
function crc32(bytes) {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function concat(...arrays) {
  const total = arrays.reduce((sum, a) => sum + a.byteLength, 0)
  const out = new Uint8Array(total)
  let at = 0
  for (const a of arrays) {
    out.set(a, at)
    at += a.byteLength
  }
  return out
}

function ascii(text) {
  return Uint8Array.from([...text], (c) => c.charCodeAt(0))
}

function makeChunk(id, payload, pad = true) {
  const head = new Uint8Array(8)
  head.set(ascii(id), 0)
  new DataView(head.buffer).setUint32(4, payload.byteLength, true)
  const extra = pad && payload.byteLength % 2 ? new Uint8Array(1) : new Uint8Array(0)
  return concat(head, payload, extra)
}

function makeFmt({ format = 3, channels = 1, rate = 48000, bits = 32, blockAlign = channels * 4, byteRate = rate * blockAlign, cbSize = null } = {}) {
  const size = cbSize === null ? 16 : 18
  const buf = new ArrayBuffer(size)
  const view = new DataView(buf)
  view.setUint16(0, format, true)
  view.setUint16(2, channels, true)
  view.setUint32(4, rate, true)
  view.setUint32(8, byteRate, true)
  view.setUint16(12, blockAlign, true)
  view.setUint16(14, bits, true)
  if (cbSize !== null) view.setUint16(16, cbSize, true)
  return new Uint8Array(buf)
}

/** The 40-byte WAVE_FORMAT_EXTENSIBLE header, as ffmpeg writes it for 32-bit float above 48 kHz. */
function makeExtensibleFmt(subFormat, { rate = 96000 } = {}) {
  const fmt = concat(makeFmt({ format: 0xfffe, rate, cbSize: 22 }), new Uint8Array(22))
  const view = new DataView(fmt.buffer)
  view.setUint16(18, 32, true) // valid bits
  view.setUint32(20, 4, true) // front centre
  view.setUint16(24, subFormat, true)
  fmt.set([0, 0, 0, 0, 0x10, 0, 0x80, 0, 0, 0xaa, 0, 0x38, 0x9b, 0x71], 26) // fixed end of the sub-format GUID
  return fmt
}

function makeWav(chunks, { riffId = 'RIFF', waveId = 'WAVE', riffSizeOverride = null } = {}) {
  const body = concat(...chunks)
  const head = new Uint8Array(12)
  head.set(ascii(riffId), 0)
  new DataView(head.buffer).setUint32(4, riffSizeOverride ?? (4 + body.byteLength), true)
  head.set(ascii(waveId), 8)
  return concat(head, body)
}

function simpleFloatWav(floats = [0.25, -0.5], { channels = 1, rate = 48000, cbSize = null } = {}) {
  const f32 = Float32Array.from(floats)
  const dataBytes = new Uint8Array(f32.buffer.slice(0))
  return makeWav([makeChunk('fmt ', makeFmt({ channels, rate, cbSize })), makeChunk('data', dataBytes)])
}

/**
 * Builds a raw ZIP byte array with fine-grained control over headers, flags, extra fields,
 * comments, data descriptors and deliberate corruptions for testing untrusted input.
 */
function buildZip(rawEntries, { comment = new Uint8Array(0), eocd = {}, cdOrder = null, beforeEocd = new Uint8Array(0), afterCd = new Uint8Array(0), trailing = new Uint8Array(0) } = {}) {
  const locals = []
  const metas = []
  let offset = 0

  for (const item of rawEntries) {
    const nameBytes = item.nameBytes ?? enc.encode(item.name)
    const data = item.data instanceof Uint8Array ? item.data : enc.encode(item.data)
    const actualCrc = crc32(data)
    const crc = item.crc ?? actualCrc
    const compSize = item.compSize ?? data.byteLength
    const uncompSize = item.uncompSize ?? data.byteLength
    const lFlags = item.lFlags ?? item.flags ?? 0x0800
    const cdFlags = item.cdFlags ?? item.flags ?? 0x0800
    const lMethod = item.lMethod ?? item.method ?? 0
    const cdMethod = item.cdMethod ?? item.method ?? 0
    const lExtra = item.lExtra ?? new Uint8Array(0)
    const cdExtra = item.cdExtra ?? new Uint8Array(0)
    const cdComment = item.cdComment ?? new Uint8Array(0)
    const lNameBytes = item.lNameBytes ?? nameBytes
    const hasDD = (lFlags & 0x0008) !== 0

    const lfh = new Uint8Array(30 + lNameBytes.length + lExtra.length)
    const lv = new DataView(lfh.buffer)
    lv.setUint32(0, item.lfhSig ?? 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, lFlags, true)
    lv.setUint16(8, lMethod, true)
    lv.setUint16(10, 0, true)
    lv.setUint16(12, 0x0021, true)
    lv.setUint32(14, item.lCrc ?? (hasDD ? 0 : crc), true)
    lv.setUint32(18, item.lCompSize ?? (hasDD ? 0 : compSize), true)
    lv.setUint32(22, item.lUncompSize ?? (hasDD ? 0 : uncompSize), true)
    lv.setUint16(26, item.lNameLen ?? lNameBytes.length, true)
    lv.setUint16(28, lExtra.length, true)
    lfh.set(lNameBytes, 30)
    lfh.set(lExtra, 30 + lNameBytes.length)

    let dd = new Uint8Array(0)
    if (hasDD && item.dd !== null) {
      if (item.dd instanceof Uint8Array) {
        dd = item.dd
      } else if (item.ddNoSig) {
        dd = new Uint8Array(12)
        const dv = new DataView(dd.buffer)
        dv.setUint32(0, item.ddCrc ?? crc, true)
        dv.setUint32(4, item.ddCompSize ?? compSize, true)
        dv.setUint32(8, item.ddUncompSize ?? uncompSize, true)
      } else {
        dd = new Uint8Array(16)
        const dv = new DataView(dd.buffer)
        dv.setUint32(0, 0x08074b50, true)
        dv.setUint32(4, item.ddCrc ?? crc, true)
        dv.setUint32(8, item.ddCompSize ?? compSize, true)
        dv.setUint32(12, item.ddUncompSize ?? uncompSize, true)
      }
    }

    const localOffset = item.localOffsetOverride ?? offset
    if (!item.omitLocal) {
      locals.push(lfh, data, dd)
      offset += lfh.length + data.byteLength + dd.length
    }
    metas.push({
      nameBytes,
      cdFlags,
      cdMethod,
      crc,
      compSize,
      uncompSize,
      cdExtra,
      cdComment,
      diskStart: item.diskStart ?? 0,
      cdSig: item.cdSig ?? 0x02014b50,
      localOffset,
    })
  }

  const orderedMetas = cdOrder ? cdOrder.map((i) => metas[i]) : metas
  const cds = orderedMetas.map((m) => {
    const cd = new Uint8Array(46 + m.nameBytes.length + m.cdExtra.length + m.cdComment.length)
    const cv = new DataView(cd.buffer)
    cv.setUint32(0, m.cdSig, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, m.cdFlags, true)
    cv.setUint16(10, m.cdMethod, true)
    cv.setUint16(12, 0, true)
    cv.setUint16(14, 0x0021, true)
    cv.setUint32(16, m.crc, true)
    cv.setUint32(20, m.compSize, true)
    cv.setUint32(24, m.uncompSize, true)
    cv.setUint16(28, m.nameBytes.length, true)
    cv.setUint16(30, m.cdExtra.length, true)
    cv.setUint16(32, m.cdComment.length, true)
    cv.setUint16(34, m.diskStart, true)
    cv.setUint16(36, 0, true)
    cv.setUint32(38, 0, true)
    cv.setUint32(42, m.localOffset, true)
    cd.set(m.nameBytes, 46)
    cd.set(m.cdExtra, 46 + m.nameBytes.length)
    cd.set(m.cdComment, 46 + m.nameBytes.length + m.cdExtra.length)
    return cd
  })

  const cdBytes = concat(...cds, afterCd)
  const cdOffset = eocd.cdOffset ?? offset
  const cdSize = eocd.cdSize ?? cdBytes.byteLength
  const rec = new Uint8Array(22 + comment.byteLength)
  const ev = new DataView(rec.buffer)
  ev.setUint32(0, eocd.sig ?? 0x06054b50, true)
  ev.setUint16(4, eocd.diskNumber ?? 0, true)
  ev.setUint16(6, eocd.cdDisk ?? 0, true)
  ev.setUint16(8, eocd.entriesOnDisk ?? orderedMetas.length, true)
  ev.setUint16(10, eocd.totalEntries ?? orderedMetas.length, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, cdOffset, true)
  ev.setUint16(20, eocd.commentLen ?? comment.byteLength, true)
  rec.set(comment, 22)

  return concat(...locals, cdBytes, beforeEocd, rec, trailing)
}

function validEntries(wav = simpleFloatWav()) {
  return [
    { name: 'bloodline.json', data: JSON.stringify({ format: 1, samples: [{ id: 1, file: 'audio/1.wav' }] }) },
    { name: 'project.json', data: '{"version":1,"project":{"name":"Test"},"samples":[]}' },
    { name: 'audio/1.wav', data: wav },
  ]
}

// --- Round-trip tests ---

test('round trip: no samples and empty project name in JSON', async () => {
  for (const text of ['{"version":1,"project":{"name":""},"samples":[]}', '{"name":""}', '']) {
    const json = enc.encode(text)
    const blob = await packProject(json, new Map())
    const out = await unpackProject(blob)
    assert.deepEqual(out.json, json)
    assert.equal(out.samples.size, 0)
  }
})

test('round trip: mono and stereo samples at boundary rates, subarrays and multi-chunk audio', async () => {
  // Use a backing buffer with non-zero byteOffset to verify subarray handling.
  const jsonBacking = enc.encode('prefix{"name":"Studio","ok":true}suffix')
  const json = jsonBacking.subarray(6, jsonBacking.length - 6)

  const monoBacking = Float32Array.from({ length: 12 }, (_, i) => (i - 6) / 10)
  const mono = monoBacking.subarray(2, 10)

  // > 2 MB stereo audio (300,000 frames = 2.4 MB) and > 512 KB JSON so chunking, scratch reuse and breathe() all run.
  const longFrames = 300000
  const left = Float32Array.from({ length: longFrames }, (_, i) => Math.sin(i / 37))
  const right = Float32Array.from({ length: longFrames }, (_, i) => Math.cos(i / 53))
  const emptyStereo = [new Float32Array(0), new Float32Array(0)]

  const samples = new Map([
    [1, { rate: 8000, channels: [mono] }],
    [3, { rate: 48000, channels: [left, right] }],
    [9, { rate: 192000, channels: emptyStereo }],
  ])

  let yielded = false
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = () => {
    yielded = true
    port1.close()
  }
  port2.postMessage(0)
  const blob = await packProject(json, samples)
  assert.equal(yielded, true, 'packProject must yield to the event loop on multi-MB audio')

  // Mutating caller buffers after packProject must not affect the returned Blob.
  jsonBacking.fill(0)
  monoBacking.fill(0)

  const out = await unpackProject(blob)
  assert.equal(dec.decode(out.json), '{"name":"Studio","ok":true}')
  assert.deepEqual([...out.samples.keys()], [1, 3, 9])

  const s1 = out.samples.get(1)
  assert.equal(s1.rate, 8000)
  assert.equal(s1.channels.length, 1)
  assert.deepEqual(u32Bits(s1.channels[0]), u32Bits(Float32Array.from({ length: 8 }, (_, i) => (i - 4) / 10)))

  const s3 = out.samples.get(3)
  assert.equal(s3.rate, 48000)
  assert.equal(s3.channels.length, 2)
  assert.deepEqual(u32Bits(s3.channels[0]), u32Bits(left))
  assert.deepEqual(u32Bits(s3.channels[1]), u32Bits(right))

  const s9 = out.samples.get(9)
  assert.equal(s9.rate, 192000)
  assert.equal(s9.channels.length, 2)
  assert.deepEqual([s9.channels[0].length, s9.channels[1].length], [0, 0])

  // Also round-trip a multi-chunk project.json (> 512 KB).
  const bigJson = enc.encode(JSON.stringify({ name: 'Big', pad: 'x'.repeat(600_000) }))
  const bigOut = await unpackProject(await packProject(bigJson, new Map()))
  assert.deepEqual(bigOut.json, bigJson)
})

test('packed archive uses uncompressed ZIP layout with exact bloodline.json schema', async () => {
  const json = enc.encode('{"version":1,"project":{"name":"Schema"}}')
  const blob = await packProject(json, new Map([[3, { rate: 48000, channels: [Float32Array.of(0.5, -0.5)] }]]))
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const view = new DataView(bytes.buffer)

  // Walk the three local file headers directly.
  const found = []
  let at = 0
  for (let i = 0; i < 3; i++) {
    assert.equal(view.getUint32(at, true), 0x04034b50)
    assert.equal(view.getUint16(at + 8, true), 0) // STORE
    const size = view.getUint32(at + 18, true)
    assert.equal(view.getUint32(at + 22, true), size)
    const nameLen = view.getUint16(at + 26, true)
    const extraLen = view.getUint16(at + 28, true)
    const name = dec.decode(bytes.subarray(at + 30, at + 30 + nameLen))
    const data = bytes.subarray(at + 30 + nameLen + extraLen, at + 30 + nameLen + extraLen + size)
    assert.equal(crc32(data), view.getUint32(at + 14, true))
    found.push([name, data])
    at += 30 + nameLen + extraLen + size
  }
  assert.deepEqual(found.map(([name]) => name), ['bloodline.json', 'project.json', 'audio/3.wav'])
  assert.deepEqual(JSON.parse(dec.decode(found[0][1])), { format: 1, samples: [{ id: 3, file: 'audio/3.wav' }] })
  assert.deepEqual(found[1][1], json)
  assert.equal(found[2][1].byteLength, 58 + 8)
  const wav = new DataView(found[2][1].buffer, found[2][1].byteOffset)
  assert.equal(dec.decode(found[2][1].subarray(38, 42)), 'fact')
  assert.equal(wav.getUint32(46, true), 2, 'the fact chunk holds the frame count')
})

test('round trip: NaN bit payloads, +-Infinity, -0.0 and subnormals survive bit-for-bit', async () => {
  const monoWords = [
    0x00000000, // +0.0
    0x80000000, // -0.0
    0x7f800000, // +Infinity
    0xff800000, // -Infinity
    0x7fc00001, // quiet NaN payload A
    0x7fc12345, // quiet NaN payload B
    0x7fffffff, // quiet NaN max payload
    0xffc00001, // negative quiet NaN payload A
    0xffd54321, // negative quiet NaN payload B
    0xffffffff, // negative quiet NaN all-ones
    0x7f800001, // signaling NaN payload A
    0x7fbfffff, // signaling NaN payload B
    0xff800001, // negative signaling NaN
    0x00000001, // smallest positive subnormal
    0x80000001, // smallest negative subnormal
    0x007fffff, // largest positive subnormal
    0x807fffff, // largest negative subnormal
    0x3f800000, // +1.0
    0xbf800000, // -1.0
  ]
  const stereoLeftWords = [0x7fc54321, 0x80000000, 0x7f800000, 0xff800001, 0x00000001]
  const stereoRightWords = [0xffc98765, 0x00000000, 0xff800000, 0x7f800002, 0x807fffff]

  const json = Uint8Array.of(0, 1, 2, 127, 128, 255) // arbitrary non-UTF8 bytes stay byte-exact
  const samples = new Map([
    [10, { rate: 44100, channels: [fromBits(monoWords)] }],
    [20, { rate: 96000, channels: [fromBits(stereoLeftWords), fromBits(stereoRightWords)] }],
  ])

  const blob = await packProject(json, samples)
  const out = await unpackProject(blob)
  assert.deepEqual(out.json, json)
  assert.deepEqual(u32Bits(out.samples.get(10).channels[0]), monoWords)
  assert.deepEqual(u32Bits(out.samples.get(20).channels[0]), stereoLeftWords)
  assert.deepEqual(u32Bits(out.samples.get(20).channels[1]), stereoRightWords)
})

test('round trip: 200 small samples', async () => {
  const json = enc.encode('{"version":1,"count":200}')
  const samples = new Map()
  for (let id = 1; id <= 200; id++) {
    const rate = id % 2 === 0 ? 48000 : 44100
    const left = Float32Array.of(id / 200, -id / 400, 0)
    const channels = id % 3 === 0 ? [left, Float32Array.of(-id / 200, id / 400, 0.25)] : [left]
    samples.set(id, { rate, channels })
  }
  const blob = await packProject(json, samples)
  const out = await unpackProject(blob)
  assert.deepEqual(out.json, json)
  assert.equal(out.samples.size, 200)
  for (const [id, expected] of samples) {
    const got = out.samples.get(id)
    assert.equal(got.rate, expected.rate)
    assert.equal(got.channels.length, expected.channels.length)
    for (let c = 0; c < expected.channels.length; c++) {
      assert.deepEqual(u32Bits(got.channels[c]), u32Bits(expected.channels[c]))
    }
  }
})

// --- Archives not written by our code (real Info-ZIP 3.0 + SoX 14.4.2) ---

// Generated in a temporary directory with SoX v14.4.2 and Info-ZIP Zip 3.0 (July 5th 2008):
//   printf '%s' '{"format":1,"samples":[{"id":7,"file":"audio/7.wav"}]}' > bloodline.json
//   printf '%s' '{"name":"from-info-zip"}' > project.json
//   sox -n -r 48000 -c 1 -b 32 -e floating-point audio/7.wav synth 4s sine 12000
//   printf 'Made with Info-ZIP 3.0 and SoX 14.4.2\n' | zip -0 -z infozip.bloodline audio/ audio/7.wav project.json bloodline.json
// Contains a directory entry (`audio/`), Info-ZIP UT/ux extra fields, non-default entry order, and an archive comment.
const INFO_ZIP_WITH_COMMENT_B64 =
  'UEsDBAoAAAAAAGgNnl0AAAAAAAAAAAAAAAAGABwAYXVkaW8vVVQJAAO0YTRrtGE0a3V4CwABBOkDAAAE6QMAAFBLAwQKAAAAAABoDZ5dSbyTK0oAAABKAAAACwAcAGF1ZGlvLzcud2F2VVQJAAO0YTRrtGE0a3V4CwABBOkDAAAE6QMAAFJJRkZCAAAAV0FWRWZtdCASAAAAAwABAIC7AAAA7gIABAAgAAAAZmFjdAQAAAAEAAAAZGF0YRAAAAAAAAAA//9/PwAAAAD//3+/UEsDBAoAAAAAAGgNnl2lFsPjGAAAABgAAAAMABwAcHJvamVjdC5qc29uVVQJAAO0YTRrtGE0a3V4CwABBOkDAAAE6QMAAHsibmFtZSI6ImZyb20taW5mby16aXAifVBLAwQKAAAAAABoDZ5dLuLcIDYAAAA2AAAADgAcAGJsb29kbGluZS5qc29uVVQJAAO0YTRrtGE0a3V4CwABBOkDAAAE6QMAAHsiZm9ybWF0IjoxLCJzYW1wbGVzIjpbeyJpZCI6NywiZmlsZSI6ImF1ZGlvLzcud2F2In1dfVBLAQIeAwoAAAAAAGgNnl0AAAAAAAAAAAAAAAAGABgAAAAAAAAAEADtQQAAAABhdWRpby9VVAUAA7RhNGt1eAsAAQTpAwAABOkDAABQSwECHgMKAAAAAABoDZ5dSbyTK0oAAABKAAAACwAYAAAAAAAAAAAApIFAAAAAYXVkaW8vNy53YXZVVAUAA7RhNGt1eAsAAQTpAwAABOkDAABQSwECHgMKAAAAAABoDZ5dpRbD4xgAAAAYAAAADAAYAAAAAAAAAAAApIHPAAAAcHJvamVjdC5qc29uVVQFAAO0YTRrdXgLAAEE6QMAAATpAwAAUEsBAh4DCgAAAAAAaA2eXS7i3CA2AAAANgAAAA4AGAAAAAAAAAAAAKSBLQEAAGJsb29kbGluZS5qc29uVVQFAAO0YTRrdXgLAAEE6QMAAATpAwAAUEsFBgAAAAAEAAQAQwEAAKsBAAAlAE1hZGUgd2l0aCBJbmZvLVpJUCAzLjAgYW5kIFNvWCAxNC40LjI='

// Same files packed with Info-ZIP Zip 3.0 streaming to stdout (forces data descriptors with flag 0x0008 and PK\x07\x08):
//   zip -0 - audio/7.wav project.json bloodline.json > stream.bloodline
const INFO_ZIP_DATA_DESCRIPTOR_B64 =
  'UEsDBAoACAAAAGgNnl0AAAAASgAAAEoAAAALABwAYXVkaW8vNy53YXZVVAkAA7RhNGu0YTRrdXgLAAEE6QMAAATpAwAAUklGRkIAAABXQVZFZm10IBIAAAADAAEAgLsAAADuAgAEACAAAABmYWN0BAAAAAQAAABkYXRhEAAAAAAAAAD//38/AAAAAP//f79QSwcISbyTK0oAAABKAAAAUEsDBAoACAAAAGgNnl0AAAAAGAAAABgAAAAMABwAcHJvamVjdC5qc29uVVQJAAO0YTRrtGE0a3V4CwABBOkDAAAE6QMAAHsibmFtZSI6ImZyb20taW5mby16aXAifVBLBwilFsPjGAAAABgAAABQSwMECgAIAAAAaA2eXQAAAAA2AAAANgAAAA4AHABibG9vZGxpbmUuanNvblVUCQADtGE0a7RhNGt1eAsAAQTpAwAABOkDAAB7ImZvcm1hdCI6MSwic2FtcGxlcyI6W3siaWQiOjcsImZpbGUiOiJhdWRpby83LndhdiJ9XX1QSwcILuLcIDYAAAA2AAAAUEsBAh4DCgAIAAAAaA2eXUm8kytKAAAASgAAAAsAGAAAAAAAAAAAAKSBAAAAAGF1ZGlvLzcud2F2VVQFAAO0YTRrdXgLAAEE6QMAAATpAwAAUEsBAh4DCgAIAAAAaA2eXaUWw+MYAAAAGAAAAAwAGAAAAAAAAAAAAKSBnwAAAHByb2plY3QuanNvblVUBQADtGE0a3V4CwABBOkDAAAE6QMAAFBLAQIeAwoACAAAAGgNnl0u4twgNgAAADYAAAAOABgAAAAAAAAAAACkgQ0BAABibG9vZGxpbmUuanNvblVUBQADtGE0a3V4CwABBOkDAAAE6QMAAFBLBQYAAAAAAwADAPcAAACbAQAAAAA='

test('unpacks archives created by Info-ZIP 3.0 and SoX 14.4.2', async () => {
  const expectedBits = [0x00000000, 0x3f7fffff, 0x00000000, 0xbf7fffff]
  for (const [label, b64] of [
    ['Info-ZIP 3.0 with comment, dir entry and extra fields', INFO_ZIP_WITH_COMMENT_B64],
    ['Info-ZIP 3.0 streaming with data descriptors', INFO_ZIP_DATA_DESCRIPTOR_B64],
  ]) {
    const bytes = Uint8Array.from(Buffer.from(b64, 'base64'))
    const out = await unpackProject(new Blob([bytes]))
    assert.equal(dec.decode(out.json), '{"name":"from-info-zip"}', label)
    assert.deepEqual([...out.samples.keys()], [7], label)
    const sample = out.samples.get(7)
    assert.equal(sample.rate, 48000, label)
    assert.equal(sample.channels.length, 1, label)
    assert.deepEqual(u32Bits(sample.channels[0]), expectedBits, label)
  }
})

// --- Interoperability cases ---

test('accepts reordered entries, data descriptors, extra fields, comments, extra entries and WAV chunks', async () => {
  // 16-byte fmt + odd-sized JUNK + LIST + data before fmt + trailing fact.
  const f32 = Float32Array.of(0.125, -0.75)
  const wavWithExtraChunks = makeWav([
    makeChunk('JUNK', Uint8Array.of(1, 2, 3, 4, 5)), // odd size with pad byte
    makeChunk('data', new Uint8Array(f32.buffer.slice(0))),
    makeChunk('LIST', ascii('INFOtest')),
    makeChunk('fmt ', makeFmt({ channels: 1, rate: 44100, cbSize: null })), // 16-byte fmt
    makeChunk('fact', new Uint8Array(Uint32Array.of(2).buffer)),
  ])

  const lExtra = Uint8Array.of(0x55, 0x54, 0x05, 0x00, 0x03, 1, 2, 3, 4) // UT timestamp extra
  const cdExtra = Uint8Array.of(0x75, 0x78, 0x02, 0x00, 0x01, 0x00)
  const entries = [
    { name: 'audio/1.wav', data: wavWithExtraChunks, flags: 0x0808, lExtra, cdExtra, cdComment: enc.encode('wav note') }, // 16-byte DD with sig
    { name: '__proto__', data: 'harmless extra 1' },
    { name: 'constructor', data: 'harmless extra 2' },
    { name: '../outside.txt', data: 'harmless extra 3', flags: 0x0808, ddNoSig: true }, // 12-byte DD without sig
    { name: 'project.json', data: '{"ok":1}', flags: 0x0808, ddNoSig: true },
    { name: 'bloodline.json', data: JSON.stringify({ format: 1, samples: [{ id: 1, file: 'audio/1.wav' }] }), flags: 0x0808, ddNoSig: true },
  ]
  // CD in a different order from LFH, plus an archive comment containing the literal bytes PK\x05\x06.
  const comment = concat(ascii('comment with '), Uint8Array.of(0x50, 0x4b, 0x05, 0x06), ascii(' inside'))
  const zip = buildZip(entries, { cdOrder: [5, 4, 3, 2, 1, 0], comment })

  const out = await unpackProject(new Blob([zip]))
  assert.equal(dec.decode(out.json), '{"ok":1}')
  assert.deepEqual([...out.samples.keys()], [1])
  assert.equal(out.samples.get(1).rate, 44100)
  assert.deepEqual(u32Bits(out.samples.get(1).channels[0]), u32Bits(f32))
  assert.equal(({}).toString, Object.prototype.toString)

  // 32-bit float behind an extensible WAV header.
  const extensible = makeWav([makeChunk('fmt ', makeExtensibleFmt(3)), makeChunk('data', new Uint8Array(f32.buffer))])
  const extensibleOut = (await unpackProject(new Blob([buildZip(validEntries(extensible))]))).samples.get(1)
  assert.equal(extensibleOut.rate, 96000)
  assert.deepEqual(u32Bits(extensibleOut.channels[0]), u32Bits(f32))

  // Maximum 65,535-byte archive comment at the end.
  const maxCommentZip = buildZip(validEntries(), { comment: new Uint8Array(65535).fill(0x20) })
  const outMax = await unpackProject(new Blob([maxCommentZip]))
  assert.equal(outMax.samples.size, 1)

  // Central Directory larger than 512 KB (tests streaming CD refill across chunk boundaries).
  const bigComment = new Uint8Array(60000).fill(0x61)
  const bigCdEntries = [
    ...validEntries().map((e) => ({ ...e, cdComment: bigComment })),
    ...Array.from({ length: 8 }, (_, i) => ({ name: `extra/${i}.txt`, data: 'ok', cdComment: bigComment })),
  ]
  const outBigCd = await unpackProject(new Blob([buildZip(bigCdEntries)]))
  assert.equal(outBigCd.samples.size, 1)
})

// --- Damaged and hostile files table ---

test('refuses damaged and hostile files with user-facing errors', async () => {
  const wav = simpleFloatWav()
  const base = () => validEntries(wav)

  const zip64Extra = new Uint8Array(20)
  new DataView(zip64Extra.buffer).setUint16(0, 0x0001, true)
  new DataView(zip64Extra.buffer).setUint16(2, 16, true)

  const zip64Locator = new Uint8Array(20)
  new DataView(zip64Locator.buffer).setUint32(0, 0x07064b50, true)

  const cases = [
    // Non-blob and non-ZIP inputs
    ['null input', null, /project file/i],
    ['empty file', new Blob([]), /not a Bloodline project/i],
    ['21 zero bytes', new Blob([new Uint8Array(21)]), /not a Bloodline project/i],
    ['plain text', new Blob(['not a zip file at all, just plain text']), /not a Bloodline project/i],
    ['bare WAV file', new Blob([wav]), /not a Bloodline project/i],
    ['bare JSON file', new Blob(['{"format":1,"samples":[]}']), /not a Bloodline project/i],
    ['trailing garbage after EOCD', new Blob([buildZip(base(), { trailing: Uint8Array.of(0) })]), /not a Bloodline project/i],

    // ZIP structure, checksums, overlaps and tampering
    ['bad CRC on bloodline.json', new Blob([buildZip(base().map((e, i) => (i === 0 ? { ...e, crc: 0xdeadbeef } : e)))]), /checksum/i],
    ['bad CRC on project.json', new Blob([buildZip(base().map((e, i) => (i === 1 ? { ...e, crc: 0xdeadbeef } : e)))]), /checksum/i],
    ['bad CRC on audio WAV', new Blob([buildZip(base().map((e, i) => (i === 2 ? { ...e, crc: 0xdeadbeef } : e)))]), /checksum/i],
    ['bad CRC on unknown extra entry', new Blob([buildZip([...base(), { name: 'extra.txt', data: 'abc', crc: 0x12345678 }])]), /checksum/i],
    ['bad CRC on data-descriptor entry', new Blob([buildZip(base().map((e, i) => (i === 1 ? { ...e, flags: 0x0808, crc: 0x11223344 } : e)))]), /checksum/i],
    ['corrupted data descriptor', new Blob([buildZip(base().map((e, i) => (i === 1 ? { ...e, flags: 0x0808, ddCrc: 0x11223344 } : e)))]), /data descriptor/i],
    ['LFH/CD CRC mismatch', new Blob([buildZip(base().map((e, i) => (i === 1 ? { ...e, lCrc: 0x11223344 } : e)))]), /mismatched/i],
    ...[
      ['encrypted', { lFlags: 0x0801 }],
      ['patched', { lFlags: 0x0820 }],
      ['compressed', { lMethod: 8 }],
      ['compressed size', { lCompSize: 1 }],
      ['uncompressed size', { lUncompSize: 1 }],
    ].map(([what, change]) => [`LFH/CD mismatch: ${what}`, new Blob([buildZip(base().map((e, i) => (i === 1 ? { ...e, ...change } : e)))]), /mismatched entry header/i]),
    ['descriptor with a wrong compressed size', new Blob([buildZip(base().map((e, i) => (i === 1 ? { ...e, flags: 0x0808, ddCompSize: 1 } : e)))]), /data descriptor/i],
    ['descriptor with a wrong uncompressed size', new Blob([buildZip(base().map((e, i) => (i === 1 ? { ...e, flags: 0x0808, ddUncompSize: 1 } : e)))]), /data descriptor/i],
    ['entry data running into the directory', new Blob([buildZip(base().map((e, i) => (i === 2 ? { ...e, compSize: wav.length + 10, uncompSize: wav.length + 10 } : e)))]), /extends past/i],
    ['entry offset inside the directory', new Blob([buildZip(base().map((e, i) => (i === 2 ? { ...e, localOffsetOverride: 400 } : e)))]), /damaged/i],
    ['LFH/CD filename mismatch', new Blob([buildZip(base().map((e, i) => (i === 1 ? { ...e, lNameBytes: enc.encode('PROJECT.JSON') } : e)))]), /mismatched/i],
    ['bad LFH signature', new Blob([buildZip(base().map((e, i) => (i === 0 ? { ...e, lfhSig: 0x01020304 } : e)))]), /damaged/i],
    ['bad CD signature', new Blob([buildZip(base().map((e, i) => (i === 0 ? { ...e, cdSig: 0x01020304 } : e)))]), /damaged/i],
    ['overlapping local entries', new Blob([buildZip([...base(), { name: 'alias.txt', data: 'x', omitLocal: true, localOffsetOverride: 0 }])]), /overlapping/i],
    ['CD extends past EOCD', new Blob([buildZip(base(), { eocd: { cdSize: 999999 } })]), /damaged/i],
    ['unexpected gap before EOCD', new Blob([buildZip(base(), { beforeEocd: new Uint8Array(8) })]), /damaged/i],
    ['unexpected trailing bytes in CD', new Blob([buildZip(base(), { afterCd: new Uint8Array(4) })]), /damaged/i],
    ['empty filename in archive', new Blob([buildZip([...base(), { nameBytes: new Uint8Array(0), data: '' }])]), /damaged/i],
    ['invalid UTF-8 filename with UTF-8 flag', new Blob([buildZip([...base(), { nameBytes: Uint8Array.of(0xff, 0xfe), flags: 0x0800, data: '' }])]), /damaged/i],
    ['compressed vs uncompressed size mismatch', new Blob([buildZip(base().map((e, i) => (i === 1 ? { ...e, compSize: 1 } : e)))]), /damaged/i],

    // Missing required files and manifest validation
    ['empty valid ZIP (0 entries)', new Blob([buildZip([])]), /missing bloodline\.json/i],
    ['missing bloodline.json', new Blob([buildZip(base().slice(1))]), /missing bloodline\.json/i],
    ['missing project.json', new Blob([buildZip([base()[0], base()[2]])]), /missing project\.json/i],
    ['missing audio file', new Blob([buildZip(base().slice(0, 2))]), /missing an audio file/i],
    ['corrupt bloodline.json syntax', new Blob([buildZip([{ name: 'bloodline.json', data: '{bad' }, ...base().slice(1)])]), /bloodline\.json/i],
    ['invalid UTF-8 bloodline.json', new Blob([buildZip([{ name: 'bloodline.json', data: Uint8Array.of(0xff, 0xfe) }, ...base().slice(1)])]), /bloodline\.json/i],
    ['non-object bloodline.json', new Blob([buildZip([{ name: 'bloodline.json', data: '[]' }, ...base().slice(1)])]), /bloodline\.json/i],
    ['unknown format version 2', new Blob([buildZip([{ name: 'bloodline.json', data: '{"format":2,"samples":[]}' }, ...base().slice(1)])]), /format 2/i],
    ['unknown format version 0', new Blob([buildZip([{ name: 'bloodline.json', data: '{"format":0,"samples":[]}' }, ...base().slice(1)])]), /format 0/i],
    ['prototype-polluted format in manifest', new Blob([buildZip([{ name: 'bloodline.json', data: '{"__proto__":{"format":1},"samples":[]}' }, ...base().slice(1)])]), /format/i],
    ['non-array samples in manifest', new Blob([buildZip([{ name: 'bloodline.json', data: '{"format":1,"samples":{}}' }, ...base().slice(1)])]), /sample list/i],
    ['negative sample id', new Blob([buildZip([{ name: 'bloodline.json', data: '{"format":1,"samples":[{"id":-1,"file":"audio/1.wav"}]}' }, ...base().slice(1)])]), /sample id/i],
    ['sample id past 32 bits', new Blob([buildZip([{ name: 'bloodline.json', data: '{"format":1,"samples":[{"id":4294967296,"file":"audio/1.wav"}]}' }, ...base().slice(1)])]), /sample id/i],
    ['null sample in manifest', new Blob([buildZip([{ name: 'bloodline.json', data: '{"format":1,"samples":[null]}' }, ...base().slice(1)])]), /sample id/i],
    ['null manifest', new Blob([buildZip([{ name: 'bloodline.json', data: 'null' }, ...base().slice(1)])]), /bloodline\.json/i],
    ['bloodline.json over 16 MB', new Blob([buildZip([{ name: 'bloodline.json', data: new Uint8Array(16 * 1024 * 1024 + 1).fill(0x20) }, ...base().slice(1)])]), /bloodline\.json is too large/i],
    ['duplicate sample ids in manifest', new Blob([buildZip([
      { name: 'bloodline.json', data: JSON.stringify({ format: 1, samples: [{ id: 1, file: 'audio/1.wav' }, { id: 1, file: 'audio/2.wav' }] }) },
      { name: 'project.json', data: '{}' },
      { name: 'audio/1.wav', data: wav },
      { name: 'audio/2.wav', data: wav },
    ])]), /share the same id/i],
    ['duplicate audio file reference in manifest', new Blob([buildZip([
      { name: 'bloodline.json', data: JSON.stringify({ format: 1, samples: [{ id: 1, file: 'audio/1.wav' }, { id: 2, file: 'audio/1.wav' }] }) },
      { name: 'project.json', data: '{}' },
      { name: 'audio/1.wav', data: wav },
    ])]), /same audio file/i],
    ['duplicate ZIP entries', new Blob([buildZip([...base(), { name: 'project.json', data: '{}' }])]), /duplicate/i],

    // Unsupported ZIP features: compression, encryption, multi-disk, ZIP64
    ['compressed entry (DEFLATE method 8)', new Blob([buildZip(base().map((e, i) => (i === 1 ? { ...e, method: 8 } : e)))]), /compressed/i],
    ['compressed unknown extra entry', new Blob([buildZip([...base(), { name: 'extra.txt', data: 'abc', method: 8 }])]), /compressed/i],
    ['encrypted entry (bit 0)', new Blob([buildZip(base().map((e, i) => (i === 1 ? { ...e, flags: 0x0801 } : e)))]), /encrypted/i],
    ['strong encrypted entry (bit 6)', new Blob([buildZip(base().map((e, i) => (i === 1 ? { ...e, flags: 0x0840 } : e)))]), /encrypted/i],
    ['masked local header (bit 13)', new Blob([buildZip(base().map((e, i) => (i === 1 ? { ...e, flags: 0x2800 } : e)))]), /encrypted/i],
    ['patched data flag (bit 5)', new Blob([buildZip(base().map((e, i) => (i === 1 ? { ...e, flags: 0x0820 } : e)))]), /unsupported ZIP/i],
    ['multi-disk EOCD diskNumber=1', new Blob([buildZip(base(), { eocd: { diskNumber: 1 } })]), /multi-disk/i],
    ['multi-disk EOCD cdDisk=1', new Blob([buildZip(base(), { eocd: { cdDisk: 1 } })]), /multi-disk/i],
    ['multi-disk EOCD entriesOnDisk mismatch', new Blob([buildZip(base(), { eocd: { entriesOnDisk: 1 } })]), /multi-disk/i],
    ['multi-disk CD diskStart=1', new Blob([buildZip(base().map((e, i) => (i === 0 ? { ...e, diskStart: 1 } : e)))]), /multi-disk/i],
    ['oversized >4 GB blob refused before reading', { size: 0x100000000, slice() { throw Error('should not read') } }, /ZIP64|too large/i],
    ['ZIP64 EOCD totalEntries=0xFFFF', new Blob([buildZip(base(), { eocd: { entriesOnDisk: 0xffff, totalEntries: 0xffff } })]), /ZIP64/i],
    ['ZIP64 EOCD cdSize=0xFFFFFFFF', new Blob([buildZip(base(), { eocd: { cdSize: 0xffffffff } })]), /ZIP64/i],
    ['ZIP64 EOCD cdOffset=0xFFFFFFFF', new Blob([buildZip(base(), { eocd: { cdOffset: 0xffffffff } })]), /ZIP64/i],
    ['ZIP64 EOCD locator before EOCD', new Blob([buildZip(base(), { beforeEocd: zip64Locator })]), /ZIP64/i],
    ['ZIP64 CD entry size=0xFFFFFFFF', new Blob([buildZip(base().map((e, i) => (i === 1 ? { ...e, compSize: 0xffffffff, uncompSize: 0xffffffff } : e)))]), /ZIP64/i],
    ['ZIP64 CD entry offset=0xFFFFFFFF', new Blob([buildZip(base().map((e, i) => (i === 1 ? { ...e, localOffsetOverride: 0xffffffff } : e)))]), /ZIP64/i],
    ['ZIP64 extra field in CD', new Blob([buildZip(base().map((e, i) => (i === 1 ? { ...e, cdExtra: zip64Extra } : e)))]), /ZIP64/i],
    ['ZIP64 extra field in LFH', new Blob([buildZip(base().map((e, i) => (i === 1 ? { ...e, lExtra: zip64Extra } : e)))]), /ZIP64/i],

    // Invalid and hostile WAV files
    ['WAV is plain text', new Blob([buildZip(validEntries(enc.encode('not a wav file!!')))]), /not a valid WAV/i],
    ['WAV is RF64', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeFmt()), makeChunk('data', new Uint8Array(8))], { riffId: 'RF64' })))]), /not a valid WAV/i],
    ['WAV truncated RIFF size', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeFmt()), makeChunk('data', new Uint8Array(8))], { riffSizeOverride: 999 })))]), /project is truncated/i],
    ['WAV truncated chunk payload', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeFmt()), concat(ascii('data'), Uint8Array.of(100, 0, 0, 0), new Uint8Array(4))])))]), /truncated WAV chunk/i],
    ['WAV 16-bit integer PCM (not float)', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeFmt({ format: 1, bits: 16, blockAlign: 2 })), makeChunk('data', new Uint8Array(8))])))]), /32-bit float WAV/i],
    ['WAV 32-bit integer PCM (not float)', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeFmt({ format: 1, bits: 32 })), makeChunk('data', new Uint8Array(8))])))]), /32-bit float WAV/i],
    ['WAV 64-bit float (not 32-bit)', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeFmt({ format: 3, bits: 64, blockAlign: 8 })), makeChunk('data', new Uint8Array(16))])))]), /32-bit float WAV/i],
    ['WAV 18-byte fmt with nonzero cbSize', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeFmt({ cbSize: 2 })), makeChunk('data', new Uint8Array(8))])))]), /32-bit float WAV/i],
    ['WAV 40-byte WAVE_FORMAT_EXTENSIBLE holding integers', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeExtensibleFmt(1)), makeChunk('data', new Uint8Array(8))])))]), /32-bit float WAV/i],
    ['WAV 0 channels', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeFmt({ channels: 0, blockAlign: 0, byteRate: 0 })), makeChunk('data', new Uint8Array(0))])))]), /mono or stereo/i],
    ['WAV 3 channels', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeFmt({ channels: 3 })), makeChunk('data', new Uint8Array(12))])))]), /mono or stereo/i],
    ['WAV 6 channels', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeFmt({ channels: 6 })), makeChunk('data', new Uint8Array(24))])))]), /mono or stereo/i],
    ['WAV rate too low (7999 Hz)', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeFmt({ rate: 7999 })), makeChunk('data', new Uint8Array(8))])))]), /sample rate/i],
    ['WAV rate too high (192001 Hz)', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeFmt({ rate: 192001 })), makeChunk('data', new Uint8Array(8))])))]), /sample rate/i],
    ['WAV rate 0 Hz', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeFmt({ rate: 0 })), makeChunk('data', new Uint8Array(8))])))]), /sample rate/i],
    ['WAV wrong blockAlign', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeFmt({ blockAlign: 8, byteRate: 48000 * 8 })), makeChunk('data', new Uint8Array(8))])))]), /damaged WAV/i],
    ['WAV wrong byteRate', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeFmt({ byteRate: 12345 })), makeChunk('data', new Uint8Array(8))])))]), /damaged WAV/i],
    ['WAV missing fmt chunk', new Blob([buildZip(validEntries(makeWav([makeChunk('data', new Uint8Array(8))])))]), /missing WAV format/i],
    ['WAV missing data chunk', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeFmt())])))]), /missing WAV audio/i],
    ['WAV duplicate fmt chunk', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeFmt()), makeChunk('fmt ', makeFmt()), makeChunk('data', new Uint8Array(8))])))]), /duplicate WAV format/i],
    ['WAV duplicate data chunk', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeFmt()), makeChunk('data', new Uint8Array(4)), makeChunk('data', new Uint8Array(4))])))]), /duplicate WAV data/i],
    ['WAV incomplete frame (5 bytes mono)', new Blob([buildZip(validEntries(makeWav([makeChunk('fmt ', makeFmt()), makeChunk('data', new Uint8Array(5))])))]), /incomplete audio frame/i],
    ['WAV excessive chunk count (>1024)', new Blob([buildZip(validEntries(makeWav([
      ...Array.from({ length: 1025 }, () => makeChunk('JUNK', new Uint8Array(0))),
      makeChunk('fmt ', makeFmt()),
      makeChunk('data', new Uint8Array(4)),
    ])))]), /too many WAV chunks/i],
  ]

  for (const [label, input, pattern] of cases) {
    await assert.rejects(() => unpackProject(input), (err) => {
      assert.ok(err instanceof Error, `${label}: expected Error`)
      assert.match(err.message, pattern, `${label}: unexpected message "${err.message}"`)
      return true
    }, label)
  }
})

// --- Exhaustive byte-by-byte truncation tests ---

test('truncation of a valid archive at every single byte rejects cleanly', async () => {
  const json = enc.encode('{"name":"trunc"}')
  const samples = new Map([
    [1, { rate: 48000, channels: [Float32Array.of(0.5, -0.5)] }],
    [2, { rate: 44100, channels: [Float32Array.of(0.25), Float32Array.of(-0.25)] }],
  ])
  const blob = await packProject(json, samples)
  assert.ok(blob.size > 200)
  for (let len = 0; len < blob.size; len++) {
    await assert.rejects(
      () => unpackProject(blob.slice(0, len)),
      (err) => err instanceof Error && err.message.length > 0,
      `truncated at ${len} / ${blob.size} bytes must fail`,
    )
  }

  // Also test every truncation of the external Info-ZIP archive (which has extra fields and a comment).
  const extBlob = new Blob([Uint8Array.from(Buffer.from(INFO_ZIP_WITH_COMMENT_B64, 'base64'))])
  for (let len = 0; len < extBlob.size; len++) {
    await assert.rejects(
      () => unpackProject(extBlob.slice(0, len)),
      (err) => err instanceof Error && err.message.length > 0,
      `external archive truncated at ${len} / ${extBlob.size} bytes must fail`,
    )
  }
})

// --- packProject input validation & classic ZIP limit refusals ---

test('packProject refuses invalid inputs and projects past classic ZIP limits', async () => {
  const json = enc.encode('{}')
  const one = Float32Array.of(0.1)

  await assert.rejects(() => packProject('not bytes', new Map()), /Uint8Array/)
  await assert.rejects(() => packProject(json, {}), /Map/)
  await assert.rejects(() => packProject(json, new Map([[-1, { rate: 48000, channels: [one] }]])), /id/)
  await assert.rejects(() => packProject(json, new Map([[1.5, { rate: 48000, channels: [one] }]])), /id/)
  await assert.rejects(() => packProject(json, new Map([[2 ** 32, { rate: 48000, channels: [one] }]])), /id/)
  await assert.rejects(() => packProject(json, new Map([['1', { rate: 48000, channels: [one] }]])), /id/)
  await assert.rejects(() => packProject(json, new Map([[1, { rate: 4000, channels: [one] }]])), /sample rate/)
  await assert.rejects(() => packProject(json, new Map([[1, { rate: 44100.5, channels: [one] }]])), /sample rate/)
  await assert.rejects(() => packProject(json, new Map([[1, { rate: 48000, channels: [] }]])), /mono or stereo/)
  await assert.rejects(() => packProject(json, new Map([[1, { rate: 48000, channels: [one, one, one] }]])), /mono or stereo/)
  await assert.rejects(() => packProject(json, new Map([[1, { rate: 48000, channels: [[0.1]] }]])), /32-bit float/)
  await assert.rejects(
    () => packProject(json, new Map([[1, { rate: 48000, channels: [one, Float32Array.of(0.1, 0.2)] }]])),
    /same length/,
  )

  // Over 65,534 entries (65,534 samples + bloodline.json + project.json = 65,536 entries) without huge allocation.
  const tooMany = new Map()
  const shared = { rate: 48000, channels: [one] }
  for (let i = 1; i <= 65534; i++) tooMany.set(i, shared)
  await assert.rejects(() => packProject(json, tooMany), /too many audio files/i)

  // Over 4 GB total archive size using a single shared 48 MB channel buffer (45 * 96 MB = 4.32 GB).
  const bigChannel = new Float32Array(12_000_000)
  const bigSample = { rate: 48000, channels: [bigChannel, bigChannel] }
  const tooBig = new Map()
  for (let i = 1; i <= 45; i++) tooBig.set(i, bigSample)
  await assert.rejects(() => packProject(json, tooBig), /over 4 GB/i)
})

test('a Blob the browser cannot read gives a plain error, when packing and when opening', async (t) => {
  // Chrome hands out such a Blob when it is too large, and fails only when it is read.
  class UnreadableBlob extends Blob {
    slice() {
      return { arrayBuffer: () => Promise.reject(new DOMException('raw browser text', 'NotReadableError')) }
    }
  }
  await assert.rejects(() => unpackProject(new UnreadableBlob([new Uint8Array(100)])), /could not read this project file/)
  const RealBlob = globalThis.Blob
  t.after(() => { globalThis.Blob = RealBlob })
  globalThis.Blob = UnreadableBlob
  await assert.rejects(() => packProject(enc.encode('{}'), new Map()), /too large for this browser/)
})

// --- Large projects: the file is built in the browser's private storage ---

/** Replaces a global for one test. */
function setGlobal(t, name, value) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name)
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
  t.after(() => (before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name]))
}

/** A stand-in for the private storage. Returns its files by name; more than `quota` bytes in one file is refused. */
function fakePrivateStorage(t, { quota = Infinity } = {}) {
  const files = new Map()
  class FakeFileHandle {
    constructor(name) {
      this.name = name
    }
    async getFile() {
      const { bytes, lastModified } = files.get(this.name)
      return new File([bytes], this.name, { type: 'application/zip', lastModified })
    }
    async createWritable() {
      const entry = files.get(this.name)
      let written = new Uint8Array(0)
      entry.locked = true
      return {
        async write({ type, position, data }) {
          assert.equal(type, 'write')
          const bytes = new Uint8Array(await new Blob([data]).arrayBuffer())
          const end = position + bytes.length
          if (end > quota) throw new DOMException('raw browser text', 'QuotaExceededError')
          if (end > written.length) written = concat(written, new Uint8Array(end - written.length))
          written.set(bytes, position)
        },
        async close() {
          Object.assign(entry, { bytes: written, locked: false, lastModified: Date.now() })
        },
        async abort() {
          entry.locked = false
        },
      }
    }
  }
  const folder = {
    async *entries() {
      for (const name of [...files.keys()]) yield [name, new FakeFileHandle(name)]
    },
    async getFileHandle(name) {
      files.set(name, { bytes: new Uint8Array(0), lastModified: Date.now(), locked: false })
      return new FakeFileHandle(name)
    },
    async removeEntry(name) {
      if (files.get(name).locked) throw new DOMException('in use', 'NoModificationAllowedError')
      files.delete(name)
    },
  }
  setGlobal(t, 'FileSystemFileHandle', FakeFileHandle)
  setGlobal(t, 'navigator', { storage: { getDirectory: async () => ({ getDirectoryHandle: async () => folder }) } })
  return files
}

const stereoProject = (gain) =>
  new Map([[1, { rate: 48000, channels: [Float32Array.of(gain, -gain, 0), Float32Array.of(0, gain, -gain)] }]])

test('with private storage the archive is built in a file, and packs do not disturb each other', async (t) => {
  const files = fakePrivateStorage(t)
  const json = enc.encode('{"name":"Big"}')
  const packs = await Promise.all([packProject(json, stereoProject(0.25)), packProject(json, stereoProject(0.5))])
  packs.push(await packProject(json, stereoProject(1)))
  assert.equal(files.size, 3, 'an earlier file may still be downloading and must stay')
  for (const [i, gain] of [0.25, 0.5, 1].entries()) {
    assert.ok(packs[i] instanceof File)
    assert.equal(packs[i].type, 'application/zip')
    const out = await unpackProject(packs[i])
    assert.deepEqual(out.json, json)
    assert.deepEqual(out.samples, stereoProject(gain))
  }
  const names = packs.map((pack) => pack.name)
  // The same bytes as the Blob path.
  setGlobal(t, 'navigator', undefined)
  const blob = await packProject(json, stereoProject(1))
  assert.deepEqual(new Uint8Array(await packs[2].arrayBuffer()), new Uint8Array(await blob.arrayBuffer()))
  assert.deepEqual([...files.keys()].sort(), names.sort())
})

test('a pack deletes old files left in private storage, except one that is in use', async (t) => {
  const files = fakePrivateStorage(t)
  const warn = t.mock.method(console, 'warn', () => {})
  const now = Date.now()
  const old = now - 2 * 60 * 60 * 1000
  files.set('left behind', { bytes: new Uint8Array(0), lastModified: old, locked: false })
  files.set('being written', { bytes: new Uint8Array(0), lastModified: old, locked: true })
  files.set('recent', { bytes: new Uint8Array(0), lastModified: now, locked: false })
  const pack = await packProject(enc.encode('{}'), new Map())
  assert.deepEqual([...files.keys()], ['being written', 'recent', pack.name])
  assert.equal(warn.mock.callCount(), 1)
})

test('without room in private storage the half-written file is deleted and a Blob is tried', async (t) => {
  const files = fakePrivateStorage(t, { quota: 200 })
  t.mock.method(console, 'warn', () => {})
  const json = enc.encode('{}')
  const blob = await packProject(json, stereoProject(0.5))
  assert.equal(blob instanceof File, false)
  assert.deepEqual((await unpackProject(blob)).samples, stereoProject(0.5))
  assert.equal(files.size, 0)

  setGlobal(t, 'Blob', class extends Blob {
    slice() {
      return { arrayBuffer: () => Promise.reject(new DOMException('raw browser text', 'NotReadableError')) }
    }
  })
  await assert.rejects(() => packProject(json, stereoProject(0.5)), /not enough storage space/)
  assert.equal(files.size, 0)
})

test('a private window that refuses private storage still packs into a Blob', async (t) => {
  fakePrivateStorage(t)
  const warn = t.mock.method(console, 'warn', () => {})
  const getDirectory = () => Promise.reject(new DOMException('raw browser text', 'SecurityError'))
  setGlobal(t, 'navigator', { storage: { getDirectory } })
  const blob = await packProject(enc.encode('{}'), stereoProject(0.5))
  assert.deepEqual((await unpackProject(blob)).samples, stereoProject(0.5))
  assert.equal(warn.mock.callCount(), 1)
})
