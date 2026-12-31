// Rendering, resampling, measuring and encoding audio exports (WAV 16/24/32f, AIFF, FLAC, MP3, Opus, AAC), and taking WAV files
// with many channels apart.
import { levelSpeech } from './chapters.js'
import { encode } from './encode.js'
import { Engine } from './engine.js'
import { aiffTags, flacTags, join, wavTags } from './file-tags.js'
import { kWeighting } from './k-weighting.js'
import { createRenderPieces } from './render-pieces.js'
import { TABLE_RATE } from './own-table.js'
import { alloc, breathe, chunks, lend, mixPlan, placeLanes, planLanesEnd, planSamples, planSeconds, pull } from './wasm.js'
import { aiffPlace, broadcast, toAiff, toFrame, wavHead, wavPlace } from './wav-place.js'

const BLOCK = 4096
// About 12 ms of work between pauses on a typical machine.
const BLOCKS_PER_SLICE = 16
// As much for copying a file.
const FRAMES_PER_SLICE = 1 << 20
const HEADER_PCM_BYTES = 44
// -100 dB. What rings on below this is cut from the end of a whole-song export.
export const SILENCE = 1e-5
const MAX_WAV_BYTES = 0xffffffff
const MAX_WAV24_FRAMES = Math.floor((MAX_WAV_BYTES - HEADER_PCM_BYTES) / 6)
// Safety cap for WAV files, which may be larger than 4 GB: the mix alone then takes 8 GB.
const MAX_WAV_FRAMES = 2 ** 30
// What an AIFF file may hold beside its audio and its picture.
const AIFF_ROOM = 1 << 20
// Safety cap for non-WAV in-memory exports (about 4 hours at 48 kHz) and loop tail wraparound (5 minutes).
export const MAX_EXPORT_FRAMES = 48000 * 3600 * 4
const MAX_TAIL_SECONDS = 300
// How long automation goes on after the last clip. The engine lets nothing ring for longer after a stop.
const LANES_TAIL_S = 30
// What a lane moves when that is the level of a clip.
const CLIP_LINE = 5
const HEADER_WORDS = 20
const TRACK_WORDS = 6
const DEVICE_WORDS = 6
const SEND_WORDS = 4
const CLIP_WORDS = 9
const SINC_HALF = 32
const SINC_TAPS = SINC_HALF * 2
const SINC_PHASES = 1024
const DITHER_SEED = 0x9e3779b9n
// For Opus and AAC. 320 kbit/s are for an MP3 beside them.
const MOST_BITRATE = 256000
const PREFS_KEY = 'bloodline.export'

function clipsAt(plan) {
  return HEADER_WORDS + plan[8] * TRACK_WORDS + plan[9] * DEVICE_WORDS + plan[10] + plan[11] + plan[12] * SEND_WORDS
}

function clean(value) {
  return Number.isFinite(value) ? value : 0
}

/** Deterministic triangular (TPDF) dither fallback in (-1, 1) LSB when `convert.Dither` is not passed. */
function makeDither(seed = 0x9e3779b9) {
  let state = seed >>> 0
  const uniform = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return () => uniform() - uniform()
}

/** Streaming `convert.Dither` session backed by `engine.wasm`'s `bl_dither_*` exports. */
function openDither(x, rate, bits, maxBlock, mode = 1, seed = DITHER_SEED) {
  const handle = x.bl_dither_open(rate, bits, mode, seed)
  if (!handle) throw Error(`The ditherer refused ${rate} Hz at ${bits} bits`)
  const bytes = maxBlock * 4
  const inLPtr = alloc(x, bytes)
  const inRPtr = alloc(x, bytes)
  const outLPtr = alloc(x, bytes)
  const outRPtr = alloc(x, bytes)
  return {
    process(left, right, gain) {
      const n = left.length
      const inL = new Float32Array(x.memory.buffer, inLPtr, n)
      const inR = new Float32Array(x.memory.buffer, inRPtr, n)
      for (let i = 0; i < n; i++) {
        inL[i] = clean(left[i]) * gain
        inR[i] = clean(right[i]) * gain
      }
      const res = x.bl_dither_process(handle, inLPtr, n, inRPtr, n, outLPtr, n, outRPtr, n)
      if (res < 0) throw Error('The ditherer refused an audio block')
      return [new Int32Array(x.memory.buffer, outLPtr, n), new Int32Array(x.memory.buffer, outRPtr, n)]
    },
    close() {
      x.blood_free(inLPtr, bytes)
      x.blood_free(inRPtr, bytes)
      x.blood_free(outLPtr, bytes)
      x.blood_free(outRPtr, bytes)
      x.bl_dither_close(handle)
    },
  }
}

/** Copies a plan with metronome and loop off, removing clips that start at or after the range end. */
function rangePlan(plan, endSec, endFrame, rate) {
  const words = mixPlan(plan)
  const clipCount = words[15]
  const clipStart = clipsAt(words)
  const afterClips = words.subarray(clipStart + clipCount * CLIP_WORDS)
  const cutoffFrame = Math.min(endFrame, toFrame(endSec, rate))
  const kept = []
  // Where each clip lies afterwards. A clip that is left out takes its level line along.
  const places = new Map()
  let tailEndFrame = endFrame
  for (let i = 0; i < clipCount; i++) {
    const at = clipStart + i * CLIP_WORDS
    const startSec = words[at + 2]
    const durSec = words[at + 4]
    if (startSec >= endSec - 1e-9 || toFrame(startSec, rate) >= cutoffFrame) continue
    places.set(i, kept.length)
    kept.push(words.subarray(at, at + CLIP_WORDS))
    tailEndFrame = Math.max(tailEndFrame, toFrame(startSec + durSec, rate))
  }
  if (kept.length === clipCount) return { plan: words, tailFrames: Math.max(0, tailEndFrame - endFrame) }
  const out = new Float64Array(clipStart + kept.length * CLIP_WORDS + afterClips.length)
  out.set(words.subarray(0, clipStart), 0)
  out[15] = kept.length
  for (let i = 0; i < kept.length; i++) out.set(kept[i], clipStart + i * CLIP_WORDS)
  out.set(afterClips, clipStart + kept.length * CLIP_WORDS)
  return { plan: placeLanes(out, (what, index) => (what === CLIP_LINE ? places.get(index) : index)), tailFrames: Math.max(0, tailEndFrame - endFrame) }
}

/** The options of `renderMix` for a whole song that has to end as its export does. `settings` are those of `app_export_settings`. */
export const songSpan = ({ clips_end_s: clips, silent_s: silent }) =>
  silent > 0 ? { endSec: silent, ringOut: false } : clips > 0 ? { leastSec: clips } : {}

/** How much a file is turned down so that a mix with this peak does not clip, in dB, at most 0. */
export const turnedDown = (peak = 0) => -20 * Math.log10(Math.max(1, peak))

/**
 * Renders a whole arrangement (letting effects ring out) or a chosen range. The engine must already hold its samples.
 * What rings out goes on to the last sound over `silence`, but at least to second `leastSec`.
 * `pieces`, from `createRenderPieces`, brings what the engine needs of long recordings before each block.
 * Calling `renderMix(engine, plan, rate)` with no options matches whole-song export bit for bit.
 */
export async function renderMix(engine, plan, rate, options = {}) {
  const songEnd = planSeconds(plan)
  const {
    startSec = 0,
    endSec = songEnd,
    leastSec = endSec,
    ringOut = options.endSec === undefined && !options.foldTail,
    silence = SILENCE,
    foldTail = false,
    maxFrames = MAX_WAV24_FRAMES,
    onProgress,
    signal,
    pieces,
  } = options
  signal?.throwIfAborted()
  if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || startSec < 0 || endSec <= startSec) {
    throw Error('There is nothing to export yet')
  }
  const frames = Math.round((endSec - startSec) * rate)
  if (!frames) throw Error('There is nothing to export yet')
  if (frames > maxFrames) throw Error('The arrangement is too long for a WAV file')

  const startFrame = startSec === 0 ? 0 : toFrame(startSec, rate)
  const endFrame = startFrame + frames
  let renderPlan = mixPlan(plan)
  let tailFrames = 0
  if (foldTail || endSec < songEnd) {
    const filtered = rangePlan(plan, endSec, endFrame, rate)
    renderPlan = filtered.plan
    if (foldTail) tailFrames = Math.min(filtered.tailFrames, Math.round(MAX_TAIL_SECONDS * rate))
  }

  const code = engine.plan(renderPlan)
  if (code) throw Error(`The engine refused the arrangement (code ${code})`)
  if (!engine.x.bl_play(engine.handle, startSec)) throw Error('The export range is outside what the engine accepts')

  const blocks = []
  // Frames still to leave out, before the first frame of the arrangement arrives.
  let early = engine.x.bl_latency(engine.handle)
  let peak = 0
  let length = 0
  // The end of the clips, or of the last sound after them when letting effects ring out.
  let end = ringOut && !foldTail ? Math.max(1, Math.min(frames, Math.round((leastSec - startSec) * rate))) : frames
  const expectedTotal = frames + tailFrames

  let made = 0
  async function render(size) {
    if (pieces) await pieces.ready(startSec + made / rate, size / rate)
    engine.render(size)
    made += size
  }

  async function add(size) {
    signal?.throwIfAborted()
    await render(size)
    const from = Math.min(early, size)
    early -= from
    const block = [engine.left.slice(from), engine.right.slice(from)]
    const kept = size - from
    for (const data of block) {
      for (let i = 0; i < kept; i++) {
        const level = Math.abs(data[i])
        peak = Math.max(peak, level)
        if (ringOut && level > silence) end = Math.max(end, length + i + 1)
      }
    }
    blocks.push(block)
    length += kept
    if (blocks.length % BLOCKS_PER_SLICE === 0) {
      onProgress?.(Math.min(0.99, length / Math.max(1, expectedTotal)))
      await breathe()
      signal?.throwIfAborted()
    }
  }

  if (ringOut && !foldTail) {
    // Automation stands still once the song stops, so it plays on while there is some left for what still rings. A part
    // of the song stops where the next one begins.
    const played = endSec < songEnd ? frames : Math.max(frames, Math.min(maxFrames, Math.round(Math.min(planLanesEnd(plan), planSeconds(plan) + LANES_TAIL_S) * rate) - startFrame))
    for (let left = played; left > 0; left -= BLOCK) await add(Math.min(BLOCK, left))
    engine.x.bl_stop(engine.handle)
    while ((engine.x.bl_ringing(engine.handle) || length < frames) && length < maxFrames) await add(Math.min(BLOCK, maxFrames - length))
    while (length > end) {
      const last = blocks.pop()
      length -= last[0].length
      if (length < end) {
        blocks.push(last.map((data) => data.slice(0, end - length)))
        break
      }
    }
    pieces?.check()
    onProgress?.(1)
    return { blocks, frames: end, peak }
  }

  // Whole blocks from here on, because folding counts on their size.
  for (; early > 0; early -= Math.min(BLOCK, early)) await render(Math.min(BLOCK, early))
  while (length < frames) await add(Math.min(BLOCK, frames - length))

  if (foldTail) {
    const maxTail = Math.round(MAX_TAIL_SECONDS * rate)
    let k = 0
    let sliceCount = 0
    const foldBlock = async (n) => {
      signal?.throwIfAborted()
      await render(n)
      const left = engine.left
      const right = engine.right
      for (let i = 0; i < n; i++) {
        const dest = (k + i) % frames
        const bi = dest >>> 12
        const fi = dest & 4095
        blocks[bi][0][fi] += left[i]
        blocks[bi][1][fi] += right[i]
      }
      k += n
      if (++sliceCount % BLOCKS_PER_SLICE === 0) {
        onProgress?.(Math.min(0.99, (frames + k) / Math.max(1, expectedTotal)))
        await breathe()
        signal?.throwIfAborted()
      }
    }
    while (k < tailFrames) await foldBlock(Math.min(BLOCK, tailFrames - k))
    engine.x.bl_stop(engine.handle)
    while (engine.x.bl_ringing(engine.handle) && k < maxTail) await foldBlock(Math.min(BLOCK, maxTail - k))
    if (k > 0) {
      peak = 0
      for (const [left, right] of blocks) {
        for (let i = 0; i < left.length; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]))
      }
    }
  }

  pieces?.check()
  onProgress?.(1)
  return { blocks, frames, peak }
}

/** Builds one fractional phase of a 64-tap Blackman-Harris windowed sinc kernel. */
function sincKernel(phase, cutoff) {
  const taps = new Float64Array(SINC_TAPS)
  const frac = phase / SINC_PHASES
  let sum = 0
  for (let j = 0; j < SINC_TAPS; j++) {
    const distance = j - (SINC_HALF - 1) - frac
    const u = (distance + SINC_HALF) / SINC_TAPS
    if (u <= 0 || u >= 1) continue
    const w =
      0.35875 -
      0.48829 * Math.cos(2 * Math.PI * u) +
      0.14128 * Math.cos(4 * Math.PI * u) -
      0.01168 * Math.cos(6 * Math.PI * u)
    const x = Math.PI * distance * cutoff
    const v = (x ? Math.sin(x) / x : 1) * w
    taps[j] = v
    sum += v
  }
  if (sum) for (let j = 0; j < SINC_TAPS; j++) taps[j] /= sum
  return taps
}

/** Resamples a stereo mix to `targetRate`. With `periodic: true`, wraps endpoints seamlessly for loops. */
export async function resampleMix(mix, sourceRate, targetRate, options = {}) {
  const { periodic = false, targetFrames, onProgress, signal } = options
  signal?.throwIfAborted()
  const outFrames = targetFrames ?? Math.max(1, Math.round((mix.frames * targetRate) / sourceRate))
  if (sourceRate === targetRate && outFrames === mix.frames) {
    onProgress?.(1)
    return mix
  }
  const srcFrames = mix.frames
  const srcBlocks = mix.blocks
  const uniform = srcBlocks.every(([l], i) => l.length === BLOCK || (i === srcBlocks.length - 1 && l.length <= BLOCK))
  let curBlock = 0
  let curStart = 0
  const cutoff = targetRate < sourceRate ? 0.96 * (targetRate / sourceRate) : 0.96
  const phases = new Array(SINC_PHASES)
  const blocks = []
  let peak = 0

  for (let at = 0; at < outFrames; at += BLOCK) {
    signal?.throwIfAborted()
    const n = Math.min(BLOCK, outFrames - at)
    const outL = new Float32Array(n)
    const outR = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const pos = periodic ? ((at + i) * srcFrames) / outFrames : ((at + i) * sourceRate) / targetRate
      let base = Math.floor(pos)
      let phase = Math.round((pos - base) * SINC_PHASES)
      if (phase >= SINC_PHASES) {
        base++
        phase = 0
      }
      const taps = (phases[phase] ??= sincKernel(phase, cutoff))
      let l = 0
      let r = 0
      const start = base - (SINC_HALF - 1)
      for (let j = 0; j < SINC_TAPS; j++) {
        let idx = start + j
        if (periodic) {
          idx %= srcFrames
          if (idx < 0) idx += srcFrames
        } else if (idx < 0 || idx >= srcFrames) {
          continue
        }
        let bi, fi
        if (uniform) {
          bi = idx >>> 12
          fi = idx & 4095
        } else {
          while (idx < curStart) curStart -= srcBlocks[--curBlock][0].length
          while (idx >= curStart + srcBlocks[curBlock][0].length) curStart += srcBlocks[curBlock++][0].length
          bi = curBlock
          fi = idx - curStart
        }
        const w = taps[j]
        l += srcBlocks[bi][0][fi] * w
        r += srcBlocks[bi][1][fi] * w
      }
      outL[i] = l
      outR[i] = r
      peak = Math.max(peak, Math.abs(l), Math.abs(r))
    }
    blocks.push([outL, outR])
    if (blocks.length % 4 === 0) {
      onProgress?.(Math.min(1, (at + n) / outFrames))
      await breathe()
      signal?.throwIfAborted()
    }
  }
  onProgress?.(1)
  return { blocks, frames: outFrames, peak }
}

/**
 * Brings a mix to `targetRate` with `convert/`. Overtones above half of that are gone. With `loop` its ends stay neighbours. Resolves to
 * nothing if `convert/` does not take these rates or lengths.
 */
export async function bringDown(x, mix, sourceRate, targetRate, targetFrames, { loop = false, onProgress, signal } = {}) {
  const handle = loop ? x.bl_resample_loop_open(sourceRate, targetRate, BigInt(mix.frames), BigInt(targetFrames))
    : x.bl_resample_open(sourceRate, targetRate, BigInt(mix.frames), 2, 0)
  if (!handle) return
  const bytes = BLOCK * 4
  const memory = Array.from({ length: 4 }, () => alloc(x, bytes))
  const view = (i, length) => new Float32Array(x.memory.buffer, memory[i], length)
  const blocks = Array.from({ length: Math.ceil(targetFrames / BLOCK) }, (_, i) => {
    const length = Math.min(BLOCK, targetFrames - i * BLOCK)
    return [new Float32Array(length), new Float32Array(length)]
  })
  let peak = 0
  let written = 0
  // The block that is fed, and its first frame.
  let source = 0
  let start = 0
  let slices = 0
  try {
    while (written < targetFrames) {
      const next = Number(x.bl_resample_next_frame(handle))
      let fed = 0
      if (next >= 0) {
        while (next < start) start -= mix.blocks[--source][0].length
        while (next >= start + mix.blocks[source][0].length) start += mix.blocks[source++][0].length
        const [left, right] = mix.blocks[source]
        const from = next - start
        const length = Math.min(BLOCK, left.length - from)
        view(0, length).set(left.subarray(from, from + length))
        view(1, length).set(right.subarray(from, from + length))
        fed = Number(x.bl_resample_feed(handle, memory[0], length, memory[1], length))
      }
      const block = blocks[Math.floor(written / BLOCK)]
      const at = written % BLOCK
      const got = Number(x.bl_resample_read(handle, memory[2], block[0].length - at, memory[3], block[0].length - at))
      for (const [side, data] of block.entries()) {
        const out = view(2 + side, got)
        data.set(out, at)
        for (let i = 0; i < got; i++) peak = Math.max(peak, Math.abs(out[i]))
      }
      written += got
      if (!got && !fed) break // Rounding can leave the last frame silent.
      if (++slices % 64 === 0) {
        onProgress?.(written / targetFrames)
        await breathe()
        signal?.throwIfAborted()
      }
    }
  } finally {
    for (const at of memory) x.blood_free(at, bytes)
    x.bl_resample_close(handle)
  }
  onProgress?.(1)
  return { blocks, frames: targetFrames, peak }
}

/** `bringDown`, or `resampleMix` for what `convert/` does not take. With `loop` the ends of the mix stay neighbours. */
export async function mixAtRate(x, mix, sourceRate, targetRate, { loop = false, targetFrames = Math.max(1, Math.round((mix.frames * targetRate) / sourceRate)) } = {}) {
  const better = sourceRate !== targetRate && await bringDown(x, mix, sourceRate, targetRate, targetFrames, { loop })
  return better || resampleMix(mix, sourceRate, targetRate, { periodic: loop, targetFrames })
}

/** A sample of one or two channels at another rate, made with `convert/`. */
export async function sampleAtRate(x, { rate, channels }, targetRate, signal) {
  const { length } = channels[0]
  const frames = Math.max(1, Math.round((length * targetRate) / rate))
  const made = await bringDown(x, { frames: length, blocks: [[channels[0], channels[1] ?? channels[0]]] }, rate, targetRate, frames, { signal })
  if (!made) throw Error(`Sound cannot go from ${rate} to ${targetRate} Hz`)
  return {
    rate: targetRate,
    channels: channels.map((_, side) => {
      const whole = new Float32Array(frames)
      made.blocks.forEach((block, i) => whole.set(block[side], i * BLOCK))
      return whole
    }),
  }
}

// More than half of the longest filter of `convert/`, in frames of the lower rate.
const REACH = 114

/**
 * Which frames of a sample are needed for `count` frames from `from` on at another rate: `{ at, length, skip }`, where `skip` is how many
 * converted frames come before them. `at` is a place where a frame of one rate falls on one of the other, so that the result of
 * `partAtRate` is the same, to the bit, as that part of the whole sample converted.
 */
export function partNeeded({ rate, frames }, targetRate, from, count) {
  let [a, b] = [rate, targetRate]
  while (b) [a, b] = [b, a % b]
  const [step, made] = [rate / a, targetRate / a]
  const reach = Math.ceil(REACH * Math.max(1, rate / targetRate))
  const turn = Math.max(0, Math.floor(((from * rate) / targetRate - reach) / step))
  const at = turn * step
  const end = Math.min(frames, Math.ceil(((from + count) * rate) / targetRate) + reach)
  return { at, length: Math.max(1, end - at), skip: from - turn * made }
}

/** `count` frames at another rate, from the frames that `partNeeded` named. */
export async function partAtRate(x, { rate, channels }, targetRate, skip, count, signal) {
  const mix = { frames: channels[0].length, blocks: [[channels[0], channels[1] ?? channels[0]]] }
  const made = await bringDown(x, mix, rate, targetRate, skip + count, { signal })
  if (!made) throw Error(`Sound cannot go from ${rate} to ${targetRate} Hz`)
  return {
    rate: targetRate,
    channels: channels.map((_, side) => {
      const part = new Float32Array(count)
      made.blocks.forEach((block, i) => {
        const at = i * BLOCK - skip
        if (at + block[side].length > 0 && at < count) part.set(block[side].subarray(Math.max(0, -at), count - at), Math.max(0, at))
      })
      return part
    }),
  }
}

/** Whether a sample of one or two channels can be brought to another rate in parts. */
export const partsAtRate = (rate, targetRate) => rate !== TABLE_RATE && [rate, targetRate].every((one) => Number.isInteger(one) && one >= 8000 && one <= 192000)

/** How many frames a sample has at another rate. */
export const framesAtRate = ({ rate, frames }, targetRate) => (rate === targetRate ? frames : Math.max(1, Math.round((frames * targetRate) / rate)))

/** `resampleChannels` with the filter of `convert/`, which is longer and quicker, where it takes these rates. `x` is an engine. */
export async function convertChannels(x, channels, sourceRate, targetRate, signal) {
  const taken = (rate) => rate >= 8000 && rate <= 192000
  if (sourceRate === targetRate || sourceRate === TABLE_RATE || !taken(sourceRate) || !taken(targetRate)) return resampleChannels(channels, sourceRate, targetRate)
  return (await sampleAtRate(x, { rate: sourceRate, channels: channels.slice(0, 2) }, targetRate, signal)).channels
}

/** Resamples raw sample channels (`Float32Array[]`) to `targetRate` with at most two channels. A table of waves stays as it is. */
export function resampleChannels(channels, sourceRate, targetRate) {
  const limited = channels.length > 2 ? channels.slice(0, 2) : channels
  if (sourceRate === targetRate || sourceRate === TABLE_RATE) return limited
  const srcFrames = limited[0].length
  const outFrames = Math.max(1, Math.round((srcFrames * targetRate) / sourceRate))
  const cutoff = targetRate < sourceRate ? 0.96 * (targetRate / sourceRate) : 0.96
  const phases = new Array(SINC_PHASES)
  return limited.map((src) => {
    const out = new Float32Array(outFrames)
    for (let i = 0; i < outFrames; i++) {
      const pos = (i * sourceRate) / targetRate
      let base = Math.floor(pos)
      let phase = Math.round((pos - base) * SINC_PHASES)
      if (phase >= SINC_PHASES) {
        base++
        phase = 0
      }
      const taps = (phases[phase] ??= sincKernel(phase, cutoff))
      let sum = 0
      const start = base - (SINC_HALF - 1)
      for (let j = 0; j < SINC_TAPS; j++) {
        const idx = start + j
        if (idx >= 0 && idx < srcFrames) sum += src[idx] * taps[j]
      }
      out[i] = sum
    }
    return out
  })
}

// Whether a file can hold what is louder than full scale.
export const holdsFloats = (format, bits) => (format === 'wav' || format === 'aiff') && bits === 32

/** Linear gain applied to the mix for the chosen format and peak normalisation setting. */
export function exportGain(peak, { format = 'wav', bits = 24, normalize = false, targetDb = -1 } = {}) {
  if (normalize) {
    if (!(peak > 0) || !Number.isFinite(peak) || !Number.isFinite(targetDb)) return 1
    return 10 ** (targetDb / 20) / peak
  }
  if (holdsFloats(format, bits)) return 1
  return 1 / Math.max(1, peak)
}

/** Measures output peak (linear and dBFS) and ITU-R BS.1770-4 integrated loudness (LUFS). */
export function measureAudio(mix, rate, gain = 1) {
  const { s1, s2 } = kWeighting(rate)
  const hopLen = Math.max(1, Math.round(rate * 0.1))
  let s1lz1 = 0, s1lz2 = 0, s2lz1 = 0, s2lz2 = 0
  let s1rz1 = 0, s1rz2 = 0, s2rz1 = 0, s2rz2 = 0
  let peak = 0
  let totalEnergy = 0
  let totalFrames = 0
  let hopEnergy = 0
  let hopCount = 0
  const hops = []

  for (const [left, right] of mix.blocks) {
    for (let i = 0; i < left.length; i++) {
      const xl = clean(left[i]) * gain
      const xr = clean(right[i]) * gain
      const a = Math.max(Math.abs(xl), Math.abs(xr))
      if (a > peak) peak = a

      const y1l = s1.b0 * xl + s1lz1
      s1lz1 = s1.b1 * xl - s1.a1 * y1l + s1lz2
      s1lz2 = s1.b2 * xl - s1.a2 * y1l
      const y2l = s2.b0 * y1l + s2lz1
      s2lz1 = s2.b1 * y1l - s2.a1 * y2l + s2lz2
      s2lz2 = s2.b2 * y1l - s2.a2 * y2l

      const y1r = s1.b0 * xr + s1rz1
      s1rz1 = s1.b1 * xr - s1.a1 * y1r + s1rz2
      s1rz2 = s1.b2 * xr - s1.a2 * y1r
      const y2r = s2.b0 * y1r + s2rz1
      s2rz1 = s2.b1 * y1r - s2.a1 * y2r + s2rz2
      s2rz2 = s2.b2 * y1r - s2.a2 * y2r

      const e = y2l * y2l + y2r * y2r
      totalEnergy += e
      totalFrames++
      hopEnergy += e
      if (++hopCount === hopLen) {
        hops.push(hopEnergy)
        hopEnergy = 0
        hopCount = 0
      }
    }
  }

  const peakDb = peak > 1e-12 ? 20 * Math.log10(peak) : -Infinity
  let lufs = -Infinity
  if (hops.length >= 4) {
    const windowFrames = hopLen * 4
    const blockEnergies = []
    let absSum = 0
    let absCount = 0
    for (let i = 0; i <= hops.length - 4; i++) {
      const z = (hops[i] + hops[i + 1] + hops[i + 2] + hops[i + 3]) / windowFrames
      if (z > 0 && -0.691 + 10 * Math.log10(z) > -70) {
        blockEnergies.push(z)
        absSum += z
        absCount++
      }
    }
    if (absCount > 0) {
      const relGate = -0.691 + 10 * Math.log10(absSum / absCount) - 10
      let relSum = 0
      let relCount = 0
      for (const z of blockEnergies) {
        if (-0.691 + 10 * Math.log10(z) > relGate) {
          relSum += z
          relCount++
        }
      }
      if (relCount > 0) lufs = -0.691 + 10 * Math.log10(relSum / relCount)
    }
  } else if (totalFrames > 0) {
    const mean = totalEnergy / totalFrames
    if (mean > 1e-12) lufs = -0.691 + 10 * Math.log10(mean)
  }

  return { peak, peakDb, lufs }
}

/**
 * The parts of a WAV file (16-bit PCM with TPDF dither, 24-bit PCM, or 32-bit IEEE float).
 * With default options (24-bit, normalize off), output matches the original `encodeWav` bit for bit.
 * `before` and `after` hold chunks to put on either side of the audio.
 */
export async function encodeWav({ blocks, frames, peak, mono = false }, rate, options = {}) {
  const { bits = 24, normalize = false, targetDb = -1, dither = true, wasm = null, before, after, onProgress, signal } = options
  signal?.throwIfAborted()
  if (bits !== 16 && bits !== 24 && bits !== 32) throw Error(`Unsupported WAV bit depth: ${bits}`)
  const channels = mono ? 1 : 2
  const frameBytes = channels * (bits / 8)
  const size = frames * frameBytes
  // RIFF chunks start on even bytes, even after an odd number of mono 24-bit samples.
  const odd = size % 2
  const parts = [wavHead({ rate, channels, bits, size, frames, before, after: odd + (after?.length ?? 0) })]
  const end = () => {
    if (odd) parts.push(Uint8Array.of(0))
    if (after?.length) parts.push(after)
    onProgress?.(1)
    return parts
  }
  const totalBlocks = blocks.length || 1

  if (bits === 24 && !normalize) {
    // Exact original formula so default export matches previous encodeWav bit for bit.
    const scale = 0x7fffff / Math.max(1, peak)
    for (let bi = 0; bi < blocks.length; bi++) {
      signal?.throwIfAborted()
      const [left, right] = blocks[bi]
      const bytes = new Uint8Array(left.length * frameBytes)
      let to = 0
      for (let i = 0; i < left.length; i++) {
        for (const value of mono ? [left[i]] : [left[i], right[i]]) {
          const word = Math.round(value * scale)
          bytes[to++] = word
          bytes[to++] = word >> 8
          bytes[to++] = word >> 16
        }
      }
      parts.push(bytes)
      if (parts.length % BLOCKS_PER_SLICE === 0) {
        onProgress?.((bi + 1) / totalBlocks)
        await breathe()
        signal?.throwIfAborted()
      }
    }
    return end()
  }

  const gain = exportGain(peak, { format: 'wav', bits, normalize, targetDb })

  if (bits === 24) {
    const scale = 0x7fffff * gain
    for (let bi = 0; bi < blocks.length; bi++) {
      signal?.throwIfAborted()
      const [left, right] = blocks[bi]
      const bytes = new Uint8Array(left.length * frameBytes)
      let to = 0
      for (let i = 0; i < left.length; i++) {
        for (const value of mono ? [left[i]] : [left[i], right[i]]) {
          const raw = Math.round(clean(value) * scale)
          const word = raw < -0x800000 ? -0x800000 : raw > 0x7fffff ? 0x7fffff : raw
          bytes[to++] = word
          bytes[to++] = word >> 8
          bytes[to++] = word >> 16
        }
      }
      parts.push(bytes)
      if (parts.length % BLOCKS_PER_SLICE === 0) {
        onProgress?.((bi + 1) / totalBlocks)
        await breathe()
        signal?.throwIfAborted()
      }
    }
  } else if (bits === 16) {
    const maxBlock = blocks.reduce((m, [l]) => Math.max(m, l.length), 1)
    const ditherer = wasm?.bl_dither_open ? openDither(wasm, rate, 16, maxBlock, dither ? 1 : 0) : null
    const scale = 32767 * gain
    const nextDither = dither ? makeDither() : () => 0
    try {
      for (let bi = 0; bi < blocks.length; bi++) {
        signal?.throwIfAborted()
        const [left, right] = blocks[bi]
        const bytes = new Uint8Array(left.length * frameBytes)
        let to = 0
        if (ditherer) {
          const [qL, qR] = ditherer.process(left, right, gain)
          for (let i = 0; i < left.length; i++) {
            const l = qL[i]
            const r = qR[i]
            bytes[to++] = l
            bytes[to++] = l >> 8
            if (mono) continue
            bytes[to++] = r
            bytes[to++] = r >> 8
          }
        } else {
          for (let i = 0; i < left.length; i++) {
            for (const value of mono ? [left[i]] : [left[i], right[i]]) {
              const raw = Math.round(clean(value) * scale + nextDither())
              const word = raw < -32768 ? -32768 : raw > 32767 ? 32767 : raw
              bytes[to++] = word
              bytes[to++] = word >> 8
            }
          }
        }
        parts.push(bytes)
        if (parts.length % BLOCKS_PER_SLICE === 0) {
          onProgress?.((bi + 1) / totalBlocks)
          await breathe()
          signal?.throwIfAborted()
        }
      }
    } finally {
      ditherer?.close()
    }
  } else {
    // 32-bit IEEE float stereo WAV.
    for (let bi = 0; bi < blocks.length; bi++) {
      signal?.throwIfAborted()
      const [left, right] = blocks[bi]
      const bytes = new Uint8Array(left.length * frameBytes)
      const view = new DataView(bytes.buffer)
      let to = 0
      for (let i = 0; i < left.length; i++) {
        view.setFloat32(to, clean(left[i]) * gain, true)
        to += 4
        if (mono) continue
        view.setFloat32(to, clean(right[i]) * gain, true)
        to += 4
      }
      parts.push(bytes)
      if (parts.length % BLOCKS_PER_SLICE === 0) {
        onProgress?.((bi + 1) / totalBlocks)
        await breathe()
        signal?.throwIfAborted()
      }
    }
  }

  return end()
}

/** Encodes a mix to FLAC (16-bit with `convert.Dither`, or 24-bit) using `engine.wasm`'s `bl_flac_*` exports. */
export async function encodeFlac(x, { blocks, peak, mono = false }, rate, options = {}) {
  const { bits = 24, normalize = false, targetDb = -1, dither = true, onProgress, signal } = options
  signal?.throwIfAborted()
  if (bits !== 16 && bits !== 24) throw Error(`Unsupported FLAC bit depth: ${bits}`)
  const channels = mono ? 1 : 2
  const handle = x.bl_flac_open(rate, channels, bits)
  if (!handle) throw Error(`The FLAC encoder refused ${rate} Hz at ${bits} bits`)
  const maxBlock = blocks.reduce((m, [l]) => Math.max(m, l.length), 1)
  const ditherer = bits === 16 && x.bl_dither_open ? openDither(x, rate, 16, maxBlock, dither ? 1 : 0) : null
  try {
    const gain = exportGain(peak, { format: 'flac', bits, normalize, targetDb })
    const top = bits === 16 ? 32767 : 0x7fffff
    const min = bits === 16 ? -32768 : -0x800000
    const scale = top * gain
    const nextDither = bits === 16 && dither ? makeDither() : () => 0
    const parts = [null] // Slot 0 receives the final 42-byte STREAMINFO header.
    const totalBlocks = blocks.length || 1

    for (let bi = 0; bi < blocks.length; bi++) {
      signal?.throwIfAborted()
      const [left, right] = blocks[bi]
      const interleaved = new Int32Array(left.length * channels)
      let to = 0
      if (ditherer) {
        const [qL, qR] = ditherer.process(left, right, gain)
        for (let i = 0; i < left.length; i++) {
          interleaved[to++] = qL[i]
          if (!mono) interleaved[to++] = qR[i]
        }
      } else {
        for (let i = 0; i < left.length; i++) {
          const lRaw = Math.round(clean(left[i]) * scale + nextDither())
          interleaved[to++] = lRaw < min ? min : lRaw > top ? top : lRaw
          if (mono) continue
          const rRaw = Math.round(clean(right[i]) * scale + nextDither())
          interleaved[to++] = rRaw < min ? min : rRaw > top ? top : rRaw
        }
      }
      const ok = lend(x, [interleaved], (ptr, length) => x.bl_flac_write(handle, ptr, length))
      if (!ok) throw Error('The FLAC encoder refused an audio block')
      const chunk = pull(x, Uint8Array, (ptr, length) => x.bl_flac_take(handle, ptr, length))
      if (chunk.length) parts.push(chunk)
      if ((bi + 1) % 4 === 0) {
        onProgress?.(((bi + 1) / totalBlocks) * 0.95)
        await breathe()
        signal?.throwIfAborted()
      }
    }

    if (!x.bl_flac_finish(handle)) throw Error('The FLAC encoder could not finish the file')
    const tail = pull(x, Uint8Array, (ptr, length) => x.bl_flac_take(handle, ptr, length))
    if (tail.length) parts.push(tail)
    const header = pull(x, Uint8Array, (ptr, length) => x.bl_flac_header(handle, ptr, length))
    if (header.length !== 42) throw Error('The FLAC encoder did not write a header')
    parts[0] = header
    onProgress?.(1)
    return parts
  } finally {
    ditherer?.close()
    x.bl_flac_close(handle)
  }
}

/** Applies linear gain to a copy of the mix blocks (used when normalising before Opus/AAC encoding). */
export function scaleMix(mix, gain) {
  if (gain === 1) return mix
  let peak = 0
  const blocks = mix.blocks.map(([left, right]) => {
    const outL = new Float32Array(left.length)
    const outR = new Float32Array(right.length)
    for (let i = 0; i < left.length; i++) {
      const l = clean(left[i]) * gain
      const r = clean(right[i]) * gain
      outL[i] = l
      outR[i] = r
      peak = Math.max(peak, Math.abs(l), Math.abs(r))
    }
    return [outL, outR]
  })
  return { blocks, frames: mix.frames, peak }
}

/** Safe download filename for a project name and export format. */
export function exportFilename(projectName, format) {
  const ext = format === 'flac' ? 'flac' : format === 'opus' ? 'ogg' : format === 'aac' ? 'm4a' : format === 'aiff' ? 'aiff' : format === 'mp3' ? 'mp3' : 'wav'
  const raw = (projectName || '').trim()
  const base = !raw || raw === 'Untitled' ? 'Bloodline mix' : raw.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'Bloodline mix'
  return `${base}.${ext}`
}

/** Loads remembered export dialog settings JSON from browser storage, or null if absent or inaccessible. */
export function loadExportPrefs(storage = globalThis.localStorage) {
  try {
    return storage?.getItem?.(PREFS_KEY) ?? null
  } catch {
    return null
  }
}

/**
 * Saves export dialog settings JSON to browser storage, ignoring quota or privacy-mode errors. The words of the song may be
 * long, and like the sheet of its details they are not a choice to remember.
 */
export function saveExportPrefs(json, storage = globalThis.localStorage) {
  try {
    const settings = JSON.parse(typeof json === 'string' ? json : new TextDecoder().decode(json))
    storage?.setItem?.(PREFS_KEY, JSON.stringify({ ...settings, lyrics: undefined, sheet: undefined, omissions: undefined, include_marked: undefined, finish_marked: undefined }))
    return true
  } catch {
    return false
  }
}

/** Whether the engine can also calculate at twice this rate. */
export const canBeFiner = (rate) => 2 * rate <= 192000

/** The rate a format is written at if `wanted` is asked for. */
export function rateOf(format, wanted) {
  if (format === 'opus') return 48000
  if (format === 'aac' || format === 'mp3') return wanted === 44100 ? 44100 : 48000
  return wanted
}

/** Frames `from` to `to` of a mix, without a copy. Its peak stays that of the whole, so that all pieces are as loud. */
function pieceOf({ blocks, peak }, from, to) {
  const found = []
  let start = 0
  for (const [left, right] of blocks) {
    const a = Math.max(0, from - start)
    const b = Math.min(left.length, to - start)
    if (a < b) found.push([left.subarray(a, b), right.subarray(a, b)])
    start += left.length
  }
  return { blocks: found, frames: to - from, peak }
}

/** The details of one file: those of the song, and for a part its name, its place in the row and its own tempo. */
export function tagsOf(settings, picture, piece, track, tracks) {
  const song = settings.title?.trim() || (settings.name === 'Untitled' ? '' : settings.name)
  const whole = !piece && (settings.range ?? 'song') === 'song'
  return {
    ...(!piece && (settings.episode ? { episode: settings.episode } : settings.number && { track: settings.number })),
    // An ISRC stands for one recording of the whole song.
    ...(whole && !settings.film && { isrc: settings.isrc, lyrics: settings.lyrics }),
    composer: settings.composer, lyricist: settings.lyricist, genre: settings.genre, language: settings.language,
    copyright: settings.copyright, explicit: settings.explicit,
    ...(whole && settings.parts?.length && { chapters: settings.parts }),
    title: piece ? (song ? `${song} - ${piece.name}` : piece.name) : song,
    artist: settings.artist, album: settings.album || (piece && song), year: settings.year, key: settings.key,
    bpm: piece ? piece.bpm : settings.bpm, picture, ...(piece && { track, tracks }),
  }
}

/**
 * Makes one file of a mix, in any format. `x` is what an engine exports, `tags` the details as in `file-tags.js`, and `place` says where
 * in the song a WAV or AIFF file begins, as in `wavPlace`. The peak of the mix sets the gain. Resolves to { mime, parts }.
 */
export async function encodeFile(x, mix, rate, { format, bits = 24, bitrate = 128000, normalize = false, targetDb = -1, tags = {}, place }, onProgress, signal) {
  const options = { normalize, targetDb, onProgress, signal }
  if (format === 'wav') {
    const before = place ? broadcast(tags.title, place.start) : undefined
    const after = join(place ? wavPlace(place) : new Uint8Array(0), wavTags(tags))
    return { mime: 'audio/wav', parts: await encodeWav(mix, rate, { ...options, bits, wasm: x, before, after }) }
  }
  if (format === 'aiff') {
    const extra = join(place ? aiffPlace(place) : new Uint8Array(0), aiffTags(tags))
    const wav = await encodeWav(mix, rate, { ...options, bits, wasm: x })
    return { mime: 'audio/aiff', parts: toAiff(wav, { rate, bits, channels: mix.mono ? 1 : 2, frames: mix.frames, extra }) }
  }
  if (format === 'flac') {
    const parts = await encodeFlac(x, mix, rate, { ...options, bits: Math.min(24, bits) })
    parts[0][4] &= 0x7f // no longer the last block of metadata
    parts.splice(1, 0, flacTags(tags))
    return { mime: 'audio/flac', parts }
  }
  if (!['mp3', 'opus', 'aac'].includes(format)) throw Error(`Unsupported export format: ${format}`)
  const scaled = normalize ? scaleMix(mix, exportGain(mix.peak, { format, normalize, targetDb })) : mix
  const blob = await encode(scaled, rate, { format, bitrate: format === 'mp3' ? bitrate : Math.min(bitrate, MOST_BITRATE), tags }, onProgress, signal)
  return { mime: blob.type, parts: [new Uint8Array(await blob.arrayBuffer())] }
}

/**
 * Full export pipeline: instantiates `engine.wasm`, loads samples, renders the requested range (with optional loop
 * tail fold-back), resamples if needed, measures final peak and LUFS, and encodes WAV, AIFF, FLAC, MP3, Opus or AAC.
 *
 * `settings.also` names more formats, made from the same mix. For the range `parts` every one of `settings.parts`,
 * { name, start_s, end_s, bpm }, becomes a file of its own: cut from the mix of the whole song where they meet, or with
 * `settings.rings` played on its own until its effects have died away.
 *
 * With `settings.finer` the song is calculated at twice the rate and then brought down, so that the overtones of distortion and
 * synths do not fold back.
 * `settings.least_frames` (at the rate of the project) and `settings.least_peak` make a mix longer and quieter, so that it fits
 * others. `longest` and `loudest` of the result are what it has.
 *
 * `settings.clips_end_s` is where the last clip ends, which a plan does not say of frozen tracks.
 *
 * With `settings.place` WAV and AIFF files say where they belong, with `settings.markers` { name, s } among it.
 *
 * A long recording can come as { rate, sides, frames, read } instead of { rate, channels }: `read(from, count)` resolves to that part of it.
 *
 * Resolves to the `files`, each { format, mime, rate, frames, parts, bytes }, with `part` and `track` for a part of the
 * song. With `deferCompressed` a format that only the page can encode comes as { deferred, mix, bitrate, tags } instead.
 */
export async function exportFiles({
  module,
  plan,
  samples,
  projectRate,
  settings = {},
  picture,
  onProgress = () => {},
  signal,
  deferCompressed = false,
  onMix,
}) {
  signal?.throwIfAborted()
  const formats = [...new Set([settings.format ?? 'wav', ...(settings.also ?? [])])]
  const bits = settings.bits ?? 24
  const bitrate = settings.bitrate ?? 128000
  const range = settings.range ?? 'song'
  const goal = range === 'song' && ['podcast', 'mono', 'book'].includes(settings.goal) && settings.goal
  const normalize = !goal && !!settings.normalize
  const targetDb = Number.isFinite(settings.target_db) ? settings.target_db : -1
  const foldTail = range === 'loop' && !!settings.fold_tail
  // A song whose main track fades out for good ends there, and nothing rings on.
  const ends = range === 'song' && !!settings.ends && settings.end_s > 0
  const songEnd = ends ? settings.end_s : planSeconds(plan)
  // A frozen track plays on until its render has rung out, which is not part of the song when nobody hears it.
  const clipsEnd = settings.clips_end_s > 0 ? Math.min(settings.clips_end_s, songEnd) : songEnd
  const pieces = range === 'parts' ? (settings.parts ?? []).filter((piece) => piece.start_s < Math.min(piece.end_s, clipsEnd)) : [null]
  if (!pieces.length) throw Error('The song has no named part to export')
  const whole = range === 'song' || range === 'parts'
  const startSec = whole ? 0 : (settings.start_s ?? (range === 'loop' ? plan[5] : 0))
  const endSec = whole ? songEnd : (settings.end_s ?? (range === 'loop' ? plan[6] : songEnd))
  const requestedRate = settings.rate >= 8000 && settings.rate <= 192000 ? Math.round(settings.rate) : projectRate
  // What is played: the range at once, or every part by itself. The last part ends as the song does.
  const rings = range === 'parts' && !!settings.rings
  const spans = rings
    ? pieces.map(({ start_s, end_s }, i) => [start_s, i === pieces.length - 1 ? songEnd : Math.min(end_s, songEnd)])
    : [[startSec, endSec]]
  const seconds = spans.reduce((sum, [from, to]) => sum + to - from, 0)
  const tags = pieces.map((piece, i) => tagsOf(settings, picture, piece, i + 1, pieces.length))

  const finer = canBeFiner(projectRate) && !!settings.finer
  const finerBy = finer ? 2 : 1
  const workRate = finerBy * projectRate
  const engine = new Engine(module, workRate)
  try {
    let missing = 0
    const needed = planSamples(plan)
    const long = new Map()
    for (const id of needed) {
      signal?.throwIfAborted()
      const sample = samples instanceof Map ? samples.get(id) : samples?.[id]
      if (!sample) {
        missing++
        continue
      }
      if (sample.read) {
        long.set(id, sample)
        continue
      }
      const channels = await convertChannels(engine.x, sample.channels, sample.rate, workRate, signal)
      if (!engine.begin(id, channels.length, channels[0].length)) {
        throw Error(finer ? 'The project holds too much audio for a finer export. Turn Finer off.' : 'The project holds too much audio to export')
      }
      for (const { at, parts } of chunks(channels)) {
        signal?.throwIfAborted()
        engine.write(id, at, parts)
        await breathe()
      }
    }

    const bring = long.size ? createRenderPieces({ engine, plan, rate: workRate, long, signal }) : undefined

    onProgress(0.05, 'Rendering…')
    let maxSeconds = Infinity
    for (const format of formats) {
      const rate = rateOf(format, requestedRate)
      const aiff = format === 'aiff'
      const most = format === 'wav' ? MAX_WAV_FRAMES
        : aiff ? Math.floor((MAX_WAV_BYTES - AIFF_ROOM - (picture?.data.length ?? 0) - (goal === 'mono' ? 1 : 0)) / ((goal === 'mono' ? 1 : 2) * (bits / 8))) : MAX_EXPORT_FRAMES
      if (spans.some(([from, to]) => Math.max(1, Math.round((to - from) * rate)) > most)) {
        throw Error(aiff ? 'The arrangement is too long for an AIFF file. Choose WAV.' : format === 'wav' ? 'The arrangement is too long for a WAV file' : 'The arrangement is too long to export')
      }
      maxSeconds = Math.min(maxSeconds, most / rate)
    }
    const rendered = []
    let played = 0
    for (const [from, to] of spans) {
      rendered.push(await renderMix(engine, plan, workRate, {
        startSec: from,
        endSec: to,
        leastSec: Math.min(to, clipsEnd),
        ringOut: whole && !ends,
        foldTail,
        pieces: bring,
        maxFrames: Math.ceil(maxSeconds * workRate) + 1,
        onProgress: (p) => onProgress(0.05 + ((played + p * (to - from)) / seconds) * 0.45, 'Rendering…'),
        signal,
      }))
      played += to - from
    }
    // Versions of a song get the length of the longest and the gain of the loudest.
    const longest = rendered.reduce((most, { frames }) => Math.max(most, frames), 0)
    for (const mix of rendered) {
      // Whole frames of the project, so that a finer mix is as long as the others.
      const least = settings.least_frames === undefined ? 0 : Math.max(settings.least_frames, Math.ceil(mix.frames / finerBy)) * finerBy
      for (let left = least - mix.frames; left > 0; left -= BLOCK) {
        const size = Math.min(BLOCK, left)
        mix.blocks.push([new Float32Array(size), new Float32Array(size)])
        mix.frames += size
      }
    }

    // The files at one rate. Formats that share it share the audio.
    const rates = [...new Set(formats.map((format) => rateOf(format, requestedRate)))]
    const mixes = new Map()
    for (const [r, rate] of rates.entries()) {
      const made = []
      for (const [i, mix] of rendered.entries()) {
        const [from, to] = spans[i]
        // Without a tail a finer song is as long as any other, to the frame.
        const exact = !whole || (finer && mix.frames === Math.round((to - from) * workRate))
        const targetFrames = Math.max(1, Math.round(exact && !ends ? (to - from) * rate : (mix.frames * rate) / workRate))
        if (workRate === rate && !(foldTail && mix.frames !== targetFrames)) {
          made.push(mix)
          continue
        }
        const report = (p) => onProgress(0.5 + ((r + (i + p) / rendered.length) / rates.length) * 0.15, 'Resampling…')
        report(0)
        made.push(await bringDown(engine.x, mix, workRate, rate, targetFrames, { loop: foldTail, onProgress: report, signal })
          ?? await resampleMix(mix, workRate, rate, { periodic: foldTail, targetFrames, onProgress: report, signal }))
      }
      // One gain for all, or the parts of a song would not be as loud as in it.
      const peak = made.reduce((high, mix) => Math.max(high, mix.peak), settings.least_peak ?? 0)
      mixes.set(rate, { peak, made: made.map((mix) => ({ ...mix, peak })) })
    }

    const mainRate = rateOf(formats[0], requestedRate)
    const main = mixes.get(mainRate)
    // Each sample rate has one private whole-song mix. Measure the first format for the report.
    let speech
    if (goal) {
      for (const [rate, batch] of mixes) {
        const report = levelSpeech(batch.made[0], rate, goal, measureAudio)
        batch.peak = report.peak
        if (rate === mainRate) speech = report
      }
    }
    const loudest = Math.max(...[...mixes.values()].map(({ peak }) => peak))
    const clips = formats.some((format) => !holdsFloats(format, bits))
    const all = { blocks: main.made.flatMap(({ blocks }) => blocks), frames: main.made.reduce((sum, { frames }) => sum + frames, 0), peak: main.peak }
    const measured = speech ?? measureAudio(all, mainRate, exportGain(main.peak, { format: formats[0], bits, normalize, targetDb }))
    const clippedDb = !normalize && clips && loudest > 1 ? 20 * Math.log10(loudest) : 0

    const files = []
    const count = formats.length * pieces.length
    for (const format of formats) {
      const rate = rateOf(format, requestedRate)
      const { made, peak } = mixes.get(rate)
      for (const [i, piece] of pieces.entries()) {
        let mix = made[rings ? i : 0]
        if (piece && !rings) {
          // Each ends on the very frame where the next begins.
          const to = i === pieces.length - 1 ? mix.frames : Math.min(mix.frames, toFrame(pieces[i + 1].start_s, rate))
          mix = pieceOf(mix, Math.min(to, toFrame(piece.start_s, rate)), to)
          if (!mix.frames) continue
        }
        const label = { wav: 'Encoding WAV…', aiff: 'Encoding AIFF…', flac: 'Encoding FLAC…', mp3: 'Encoding MP3…', opus: 'Encoding Opus…', aac: 'Encoding AAC…' }[format]
        const report = (p) => onProgress(0.65 + (Math.min(count, files.length + p) / count) * 0.35, label)
        report(0)
        const file = { format, rate, frames: mix.frames, ...(piece && { part: piece.name, track: i + 1 }) }
        if (format === 'opus' || format === 'aac') {
          onMix?.(mix, rate)
          if (deferCompressed && typeof AudioEncoder === 'undefined') {
            const scaled = normalize ? scaleMix(mix, exportGain(peak, { format, normalize, targetDb })) : mix
            files.push({ ...file, deferred: true, mix: scaled, bitrate: Math.min(bitrate, MOST_BITRATE), tags: tags[i] })
            continue
          }
        }
        // Where in the song the file begins, and what it says about its place.
        const start = toFrame(rings ? spans[i][0] : piece ? piece.start_s : startSec, rate)
        const place = settings.place && {
          rate, start, frames: mix.frames, markers: settings.markers, bpm: tags[i].bpm, signature: plan[2], key: settings.key, loop: range === 'loop',
        }
        files.push({ ...file, ...await encodeFile(engine.x, mix, rate, { format, bits, bitrate, normalize, targetDb, tags: tags[i], place }, report, signal) })
      }
    }
    for (const file of files) if (file.parts) file.bytes = file.parts.reduce((sum, part) => sum + part.byteLength, 0)
    onProgress(1, 'Done')
    return { files, ...measured, clippedDb, missing, loudest, longest: Math.max(Math.ceil(longest / finerBy), settings.least_frames ?? 0) }
  } finally {
    engine.x.bl_close(engine.handle)
  }
}

/** `exportFiles` for a single file. */
export async function exportMix(options) {
  const { files: [file], ...result } = await exportFiles(options)
  return { ...file, ...result }
}

/** Where the audio of an uncompressed WAV file is and what it looks like, or null for any other file. */
function wavFormat(bytes) {
  const view = new DataView(bytes)
  const text = (at) => (at + 4 <= bytes.byteLength ? view.getUint32(at) : 0)
  if (text(0) !== 0x52494646 || text(8) !== 0x57415645) return null // 'RIFF', 'WAVE'
  let format = null
  for (let at = 12; at + 8 <= bytes.byteLength; ) {
    const from = at + 8
    const size = Math.min(view.getUint32(at + 4, true), bytes.byteLength - from)
    if (text(at) === 0x666d7420 && size >= 16) { // 'fmt '
      const channels = view.getUint16(from + 2, true)
      const code = view.getUint16(from, true)
      format = {
        channels,
        rate: view.getUint32(from + 4, true),
        width: view.getUint16(from + 12, true) / channels,
        // The long header keeps the real code further on.
        code: code === 0xfffe && size >= 26 ? view.getUint16(from + 24, true) : code,
      }
    }
    if (text(at) === 0x64617461) return format && { ...format, from, size } // 'data'
    at = from + size + (size % 2)
  }
  return null
}

const AIFF_CODES = { NONE: 1, twos: 1, in24: 1, in32: 1, sowt: 1, fl32: 3, FL32: 3, fl64: 3, FL64: 3 }

/** The same of an AIFF file. `swapped` tells that the first byte of a number is its highest. */
function aiffFormat(bytes) {
  const view = new DataView(bytes)
  const word = (at) => (at + 4 <= bytes.byteLength ? String.fromCharCode(...new Uint8Array(bytes, at, 4)) : '')
  const packed = word(8) === 'AIFC'
  if (word(0) !== 'FORM' || (word(8) !== 'AIFF' && !packed)) return null
  let [format, sound] = [null, null]
  for (let at = 12; at + 8 <= bytes.byteLength; ) {
    const from = at + 8
    const size = Math.min(view.getUint32(at + 4), bytes.byteLength - from)
    if (word(at) === 'COMM' && size >= (packed ? 22 : 18)) {
      const kind = packed ? word(from + 18) : 'NONE'
      // The rate is a number of 80 bits: the power of two and its 64 digits.
      const rate = Math.round(view.getUint32(from + 10) * 2 ** ((view.getUint16(from + 8) & 0x7fff) - 16383 - 31))
      format = { channels: view.getUint16(from), rate, width: Math.ceil(view.getUint16(from + 6) / 8), code: AIFF_CODES[kind], swapped: kind !== 'sowt' }
    }
    if (word(at) === 'SSND' && size >= 8) {
      const skip = 8 + view.getUint32(from)
      if (skip <= size) sound = { from: from + skip, size: size - skip }
    }
    at = from + size + (size % 2)
  }
  return format && sound && { ...format, ...sound }
}

/**
 * Takes a WAV or AIFF file with more than two channels apart into mono files, and passes any other file on as it is. Browsers
 * cannot be trusted with the former: Firefox makes noise of 24-bit 5.1, and WebKit can crash.
 */
export async function* monoFiles(bytes) {
  const { channels, rate, width, code, from, size, swapped } = wavFormat(bytes) ?? aiffFormat(bytes) ?? {}
  if (!(channels > 2) || ![1, 2, 3, 4, 8].includes(width) || (code !== 1 && code !== 3)) return yield bytes
  const source = new Uint8Array(bytes)
  const frames = Math.floor(size / (channels * width))
  for (let channel = 0; channel < channels; channel++) {
    const file = new Uint8Array(HEADER_PCM_BYTES + frames * width)
    file.set(wavHead({ rate, size: frames * width, channels: 1, bits: width * 8, code }))
    let to = HEADER_PCM_BYTES
    for (let frame = 0; frame < frames; frame++) {
      const at = from + (frame * channels + channel) * width
      for (let i = 0; i < width; i++) file[to++] = source[swapped ? at + width - 1 - i : at + i]
      // One byte goes from -128 to 127 in AIFF, and from 0 to 255 in WAV.
      if (swapped !== undefined && width === 1) file[to - 1] ^= 0x80
      if (frame % FRAMES_PER_SLICE === FRAMES_PER_SLICE - 1) await breathe()
    }
    yield file.buffer
  }
}
