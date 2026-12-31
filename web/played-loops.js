import { alloc, lend } from './wasm.js'
import { measureAudio } from './wav.js'

/** Play exactly two bars in the built-in worker. No recordings are needed by these instruments. */
export function renderPlayedLoop(x, { plan, beats, bpm }, rate) {
  const frames = Math.round(beats * 60 / bpm * rate)
  if (!(frames > 0 && frames <= 192 * rate)) throw Error('invalid loop length')
  const handle = x.bl_open(rate)
  if (!handle) throw Error('the engine refused the sample rate')
  const block = 4096
  let ptr
  try {
    if (lend(x, [Float64Array.from(plan)], (...words) => x.bl_plan(handle, ...words)) || !x.bl_play(handle, 0)) {
      throw Error('the engine refused the loop')
    }
    const channels = [new Float32Array(frames), new Float32Array(frames)]
    ptr = alloc(x, block * 8)
    for (let at = 0; at < frames; at += block) {
      const n = Math.min(block, frames - at)
      if (x.bl_render(handle, ptr, n, ptr + block * 4, n) !== n) throw Error('the loop ended early')
      channels[0].set(new Float32Array(x.memory.buffer, ptr, n), at)
      channels[1].set(new Float32Array(x.memory.buffer, ptr + block * 4, n), at)
    }
    // Cut just the preview's seam. In the song the real instrument rings on.
    const edge = Math.min(Math.round(rate * 0.003), Math.floor(frames / 2))
    for (const data of channels) {
      for (let i = 0; i < edge; i++) {
        data[i] *= i / edge
        data[frames - 1 - i] *= i / edge
      }
    }
    // A different tempo or key can bring out very different resonances in the same preset.
    const { lufs, peak } = measureAudio({ blocks: [channels] }, rate)
    if (!Number.isFinite(lufs) || !(peak > 0)) throw Error('the instrument made no sound')
    const gain = Math.min(0.88 / peak, 10 ** ((-24 - lufs) / 20))
    for (const data of channels) {
      for (let i = 0; i < data.length; i++) data[i] *= gain
    }
    return { rate, channels }
  } finally {
    if (ptr) x.blood_free(ptr, block * 8)
    x.bl_close(handle)
  }
}
