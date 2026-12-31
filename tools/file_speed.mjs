// How fast sound files are read, converted, packed and unpacked, in seconds of stereo sound for one second of work.
// Run after `node tools/build.mjs engine`: node tools/file_speed.mjs [--seconds 10] [--rounds 5] [--compare other/dist]
// With --compare both builds run in turn, and it also checks that they give exactly the same bytes.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { alloc, CHUNK, instantiate, lend } from '../web/wasm.js'

const RATES = [44100, 48000, 96000]
const STEP = 65536

/** Made-up music: a few tones and some noise, the same each time. Whole numbers of 24 bits. */
export function music(rate, seconds) {
  const frames = Math.round(rate * seconds)
  const channels = [new Int32Array(frames), new Int32Array(frames)]
  let seed = 1
  for (let i = 0; i < frames; i++) {
    const t = i / rate
    const swell = 0.5 + 0.5 * Math.sin(t * 2)
    const both = 0.3 * Math.sin(691 * t) * swell + 0.15 * Math.sin(2764 * t) + 0.05 * Math.sin(20000 * t)
    for (let ch = 0; ch < 2; ch++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0
      channels[ch][i] = Math.round(8388607 * (both + 0.1 * Math.sin((900 + 70 * ch) * t) + (seed / 2 ** 31) * 0.004))
    }
  }
  return channels
}

/** A WAV (`wav16`, `wav24`, `wav32`: float) or AIFF (`aiff24`) file. */
export function file(kind, rate, channels) {
  const aiff = kind.startsWith('aiff')
  const width = Number(kind.slice(-2)) / 8
  const size = channels[0].length * 2 * width
  const head = aiff ? 54 : 44
  const bytes = new Uint8Array(head + size)
  const view = new DataView(bytes.buffer)
  const text = (at, s) => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i) }
  if (aiff) {
    text(0, 'FORM'); view.setUint32(4, head - 8 + size); text(8, 'AIFFCOMM'); view.setUint32(16, 18)
    view.setUint16(20, 2); view.setUint32(22, channels[0].length); view.setUint16(26, width * 8)
    const shift = 31 - Math.floor(Math.log2(rate))
    view.setUint16(28, 16383 + 31 - shift); view.setUint32(30, rate * 2 ** shift)
    text(38, 'SSND'); view.setUint32(42, 8 + size)
  } else {
    text(0, 'RIFF'); view.setUint32(4, 36 + size, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true)
    view.setUint16(20, width === 4 ? 3 : 1, true); view.setUint16(22, 2, true); view.setUint32(24, rate, true)
    view.setUint32(28, rate * 2 * width, true); view.setUint16(32, 2 * width, true); view.setUint16(34, width * 8, true)
    text(36, 'data'); view.setUint32(40, size, true)
  }
  let at = head
  for (let i = 0; i < channels[0].length; i++) {
    for (const data of channels) {
      const x = data[i]
      if (width === 4) view.setFloat32(at, x / 8388608, true)
      else if (width === 2) view.setInt16(at, x >> 8, true)
      else if (aiff) { bytes[at] = x >> 16; bytes[at + 1] = x >> 8; bytes[at + 2] = x }
      else { bytes[at] = x; bytes[at + 1] = x >> 8; bytes[at + 2] = x >> 16 }
      at += width
    }
  }
  return bytes
}

/** Collects the bytes that come out, without counting that time. */
function meter() {
  const sum = createHash('sha256')
  let spent = 0
  return {
    run(work) {
      const start = performance.now()
      const result = work()
      spent += performance.now() - start
      return result
    },
    keep: (x, ptr, bytes) => sum.update(new Uint8Array(x.memory.buffer, ptr, bytes)),
    done: () => ({ ms: spent, sum: sum.digest('hex') }),
  }
}

function read(x, bytes) {
  const m = meter()
  const handle = lend(x, [bytes.subarray(0, 4096)], (p, n) => m.run(() => x.bl_wave_open(p, n, BigInt(bytes.length))))
  assert(handle, 'The file was refused')
  const info = alloc(x, 64)
  assert.equal(x.bl_wave_info(handle, info, 8), 8)
  const [, , count, bits, offset] = new Float64Array(x.memory.buffer, info, 8)
  const stride = count * bits / 8
  const out = alloc(x, CHUNK * 4)
  const raw = alloc(x, CHUNK * stride)
  for (let at = offset; at < bytes.length; at += CHUNK * stride) {
    const part = bytes.subarray(at, at + CHUNK * stride)
    new Uint8Array(x.memory.buffer, raw, part.length).set(part)
    for (let ch = 0; ch < count; ch++) {
      const got = m.run(() => x.bl_wave_decode(handle, raw, part.length, ch, out, CHUNK))
      assert.equal(got, part.length / stride)
      m.keep(x, out, got * 4)
    }
  }
  x.blood_free(raw, CHUNK * stride)
  x.blood_free(out, CHUNK * 4)
  x.blood_free(info, 64)
  x.bl_wave_close(handle)
  return m.done()
}

function convert(x, from, to, channels, quality) {
  const m = meter()
  const frames = channels[0].length
  const handle = m.run(() => x.bl_resample_open(from, to, BigInt(frames), 2, quality))
  assert(handle, 'The rates were refused')
  const ptr = [0, 1, 2, 3].map(() => alloc(x, CHUNK * 4))
  const total = Number(x.bl_resample_out_frames(handle))
  let written = 0
  while (written < total) {
    const next = Number(x.bl_resample_next_frame(handle))
    if (next >= 0) {
      const n = Math.min(CHUNK, frames - next)
      for (let ch = 0; ch < 2; ch++) new Float32Array(x.memory.buffer, ptr[ch], n).set(channels[ch].subarray(next, next + n))
      m.run(() => x.bl_resample_feed(handle, ptr[0], n, ptr[1], n))
    }
    const got = Number(m.run(() => x.bl_resample_read(handle, ptr[2], CHUNK, ptr[3], CHUNK)))
    m.keep(x, ptr[2], got * 4)
    m.keep(x, ptr[3], got * 4)
    written += got
  }
  for (const p of ptr) x.blood_free(p, CHUNK * 4)
  x.bl_resample_close(handle)
  return m.done()
}

function pack(x, rate, channels, bits) {
  const m = meter()
  const handle = x.bl_flac_open(rate, 2, bits)
  assert(handle)
  const input = alloc(x, STEP * 8)
  const cap = STEP * 16
  const output = alloc(x, cap)
  const parts = []
  const sizes = []
  const take = () => {
    const n = m.run(() => x.bl_flac_take(handle, output, cap))
    assert(n <= cap)
    m.keep(x, output, n)
    parts.push(new Uint8Array(x.memory.buffer, output, n).slice())
    const count = x.bl_flac_take_sizes(handle, output, cap / 4)
    sizes.push(...new Uint32Array(x.memory.buffer, output, count))
  }
  for (let at = 0; at < channels[0].length; at += STEP) {
    const n = Math.min(STEP, channels[0].length - at)
    const to = new Int32Array(x.memory.buffer, input, n * 2)
    for (let i = 0; i < n; i++) for (let ch = 0; ch < 2; ch++) to[2 * i + ch] = channels[ch][at + i] >> (24 - bits)
    assert(m.run(() => x.bl_flac_write(handle, input, n * 2)))
    take()
  }
  assert(m.run(() => x.bl_flac_finish(handle)))
  take()
  assert.equal(x.bl_flac_header(handle, output, 42), 42)
  m.keep(x, output, 42)
  parts.unshift(new Uint8Array(x.memory.buffer, output, 42).slice())
  x.blood_free(output, cap)
  x.blood_free(input, STEP * 8)
  x.bl_flac_close(handle)
  return { ...m.done(), flac: new Uint8Array(Buffer.concat(parts)), sizes }
}

/** As a file from outside: where a block ends is not known, and all checksums are checked. */
function unpack(x, flac) {
  const m = meter()
  const handle = x.bl_flac_dec_open()
  const input = alloc(x, 262144)
  const output = alloc(x, 65536)
  let at = 0
  for (;;) {
    const step = m.run(() => x.bl_flac_dec_step(handle))
    assert(step < 3, 'The file was refused')
    if (step === 2) break
    if (step === 1) {
      const n = m.run(() => x.bl_flac_dec_take(handle, output, 16384))
      m.keep(x, output, n * 4)
    } else if (at < flac.length) {
      const part = flac.subarray(at, at + 262144)
      new Uint8Array(x.memory.buffer, input, part.length).set(part)
      m.run(() => x.bl_flac_dec_push(handle, input, part.length))
      at += part.length
    } else x.bl_flac_dec_finish(handle)
  }
  x.blood_free(output, 65536)
  x.blood_free(input, 262144)
  x.bl_flac_dec_close(handle)
  return m.done()
}

/** As the songs in the browser's storage: the length of every block is known. */
function unpackStored(x, flac, sizes) {
  const m = meter()
  const handle = lend(x, [flac.subarray(0, 42)], (p, n) => x.bl_flac_fdec_open(p, n))
  assert(handle)
  const input = alloc(x, 65536)
  const output = alloc(x, 65536)
  let at = 42
  for (const size of sizes) {
    new Uint8Array(x.memory.buffer, input, size).set(flac.subarray(at, at + size))
    const n = m.run(() => x.bl_flac_fdec_frame_f32(handle, input, size, 0, output, 16384))
    assert(n > 0)
    m.keep(x, output, n * 4)
    at += size
  }
  x.blood_free(output, 65536)
  x.blood_free(input, 65536)
  x.bl_flac_fdec_close(handle)
  return m.done()
}

/** Every measured thing, as [name, seconds of sound, work(exports)]. `work` returns its time and a sum of its bytes. */
export function cases(x, seconds) {
  const list = []
  for (const rate of RATES) {
    const whole = music(rate, seconds)
    const at = `${rate / 1000} kHz`
    for (const kind of ['wav16', 'wav24', 'wav32', 'aiff24']) {
      const bytes = file(kind, rate, whole)
      list.push([`read ${kind} ${at}`, seconds, (x) => read(x, bytes)])
    }
    for (const bits of [16, 24]) {
      const { flac, sizes } = pack(x, rate, whole, bits)
      list.push([`pack flac${bits} ${at}`, seconds, (x) => pack(x, rate, whole, bits)])
      list.push([`unpack flac${bits} ${at}`, seconds, (x) => unpack(x, flac)])
      list.push([`unpack stored flac${bits} ${at}`, seconds, (x) => unpackStored(x, flac, sizes)])
    }
    const floats = whole.map((data) => Float32Array.from(data, (v) => v / 8388608))
    for (const to of RATES) {
      if (to !== rate) list.push([`rate ${at} to ${to / 1000}`, seconds, (x) => convert(x, rate, to, floats, 0)])
    }
    if (rate === 44100) {
      list.push([`rate ${at} to 48, preview`, seconds, (x) => convert(x, rate, 48000, floats, 1)])
      // A short hit: preparing the filter is most of the work.
      const hit = floats.map((data) => data.subarray(0, rate / 5))
      list.push([`rate ${at} to 48, 0.2 s`, 0.2, (x) => convert(x, rate, 48000, hit, 0)])
    }
  }
  return list
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]

/** Runs all cases in turn on each build. Returns rows of { name, speeds, same }. */
export function measure(modules, seconds, rounds) {
  const builds = modules.map(instantiate)
  return cases(builds[0], seconds).map(([name, length, work]) => {
    const times = builds.map(() => [])
    const sums = new Set()
    // The first round only warms up.
    for (let round = 0; round <= rounds; round++) {
      builds.forEach((x, i) => {
        const { ms, sum } = work(x)
        sums.add(sum)
        if (round) times[i].push(ms)
      })
    }
    return { name, speeds: times.map((ms) => length * 1000 / median(ms)), same: sums.size === 1 }
  })
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2)
  const option = (name, usual) => (args.includes(name) ? args[args.indexOf(name) + 1] : usual)
  const seconds = Number(option('--seconds', 10))
  const rounds = Number(option('--rounds', 5))
  assert(seconds > 0 && seconds <= 3600 && Number.isInteger(rounds) && rounds > 0, 'Usage: node tools/file_speed.mjs [--seconds 10] [--rounds 5] [--compare other/dist]')
  const other = option('--compare', '')
  const own = fileURLToPath(new URL('../dist', import.meta.url))
  const load = (folder) => new WebAssembly.Module(readFileSync(join(folder, 'engine.wasm')))
  const rows = measure((other ? [other, own] : [own]).map(load), seconds, rounds)
  console.log(`Seconds of stereo sound for a second of work${other ? ': other, this, change' : ''}`)
  for (const { name, speeds, same } of rows) {
    const cells = speeds.map((v) => v.toFixed(0).padStart(8)).join('')
    const change = other ? `${(speeds[1] / speeds[0]).toFixed(2).padStart(8)}x${same ? '' : '  OTHER BYTES'}` : ''
    console.log(name.padEnd(36) + cells + change)
  }
  if (rows.some((row) => !row.same)) {
    console.error('Some results are not the same bytes.')
    process.exitCode = 1
  }
}
