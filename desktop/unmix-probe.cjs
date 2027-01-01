// The same eight seconds for every provider, independent of the song and of the model.
const { readFile } = require('node:fs/promises')
const { join } = require('node:path')
const reference = require('./unmix-expected.cjs')

const RATE = 44100
const FRAMES = RATE * 8
const MEL = 800 * 128
const PLANE = 801 * 1025
const SPECTRUM = 4 * PLANE

// A falling kick, alternating with bursts of noise. Add a low note and a chord in stages.
function fill(left, right) {
  let seed = 1170
  const wave = cycles => Math.sin(2 * Math.PI * cycles)
  for (let i = 0; i < FRAMES; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const noise = seed / 0x80000000 - 1
    const t = i / RATE
    const beat = t % 0.5
    const hit = t % 1 < 0.5
      ? 0.55 * wave(52 * beat + 3 * (1 - Math.exp(-35 * beat))) * Math.exp(-15 * beat)
      : 0.42 * noise * Math.exp(-20 * beat)
    const bass = t < 2 ? 0 : 0.22 * wave(55 * t) * Math.exp(-2 * beat)
    const chord = t < 4 ? 0 : 0.08 * (wave(220 * t) + wave(275 * t) + wave(330 * t)) * Math.exp(-2 * (t % 1))
    left[i] = hit + bass + chord
    right[i] = 0.8 * hit + bass + 0.6 * chord
  }
}

// Use the same analysis as the page. This one-use instance and its memory become collectible together.
async function probe() {
  const site = process.resourcesPath && !process.defaultApp ? join(process.resourcesPath, 'site') : join(__dirname, '../dist')
  const { instance } = await WebAssembly.instantiate(await readFile(join(site, 'unmix.wasm')))
  const x = instance.exports
  x.__wasm_call_ctors()
  const job = x.unmix_open(RATE, 2, FRAMES)
  const ptr = x.blood_alloc(4 * (MEL + SPECTRUM), 16) >>> 0
  if (!job || !ptr) throw Error('Cannot prepare the test piece')
  const view = (offset, length) => new Float32Array(x.memory.buffer, ptr + 4 * offset, length)
  fill(view(0, FRAMES), view(FRAMES, FRAMES))
  if (!x.unmix_feed(job, ptr, FRAMES, ptr + 4 * FRAMES, FRAMES) ||
      !x.unmix_model(job, ptr, MEL, ptr + 4 * MEL, SPECTRUM)) throw Error('Cannot analyse the test piece')
  return { mel: view(0, MEL).slice(), spectrum: view(MEL, SPECTRUM).slice() }
}

// Sample 64 times, including attacks, in four bands in each of the 16 real and imaginary stereo planes.
function sample(masks) {
  if (!(masks instanceof Float32Array) || masks.length !== 16 * PLANE) throw Error('Wrong mask shape')
  const values = []
  for (let p = 0; p < 16; p++) {
    for (let i = 0; i < 64; i++) {
      const at = p * PLANE + (1 + Math.floor(i * 800 / 64)) * 1025
      for (const bin of [2 + i % 3, 10 + i % 8, 20 + i * 17 % 180, 200 + i * 53 % 825]) values.push(masks[at + bin])
    }
  }
  return values
}

// Compare each plane separately so a bad part is not diluted by the others. Allow small half-precision differences.
function matches(masks, expected = reference) {
  if (!expected || expected.length !== 4096 || !(masks instanceof Float32Array) || masks.length !== 16 * PLANE) return false
  const values = sample(masks)
  for (let start = 0; start < values.length; start += 256) {
    let error = 0
    for (let i = start; i < start + 256; i++) error += Math.abs(values[i] - expected[i])
    if (!(error / 256 <= 0.025)) return false
  }
  return true
}

module.exports = { probe, sample, matches, reference }
