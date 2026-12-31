// Change the length and pitch of just the selected range in a clip-job worker.
import { DRUMS, VOICE, TAPE, openStretch, join } from './stretch-loop.js'
import { loadEngine } from './audio.js'
import { instantiate, warp } from './wasm.js'
import { fetchPart } from './late.js'

/** Render just the selected range, keeping the recording's sample rate and channel count. */
export function stretchClip(engine, { settings: { ratio, semitones, mode = 0 }, rate, channels, offset, dur }, module) {
  if (!Number.isFinite(semitones) || Math.abs(semitones) > 48) throw Error('Pitch must be within four octaves')
  if (!Number.isFinite(ratio) || ratio <= 0) throw Error('The new length must be positive')

  if (mode === TAPE) semitones = -12 * Math.log2(ratio)
  const special = mode === DRUMS || mode === VOICE
  // The vocoder stretches first, then the engine resamples to change pitch.
  const target = dur * ratio
  const stretch = target / dur * 2 ** (semitones / 12)
  if (special ? ratio < 0.25 || ratio > 4 || Math.abs(semitones) > 24 : !(stretch >= 0.25 && stretch <= 4)) throw Error('This combination of length and pitch is out of range')
  if (Math.max(target, dur) * rate > 200_000_000) throw Error('The clip or its result is too long to stretch')
  if (Math.round(target * rate) / rate < 0.001) throw Error('The result must last at least one millisecond')

  const start = Math.round(offset * rate)
  const end = start + Math.round(dur * rate)
  if (!(start >= 0 && end >= start && end <= channels[0].length)) throw Error('The selected range is outside the recording')
  const input = channels.map((channel) => channel.slice(start, end))
  if (special) {
    const change = { mode, speed: 1 / ratio, semitones }
    const frames = input[0].length
    const step = openStretch({ module, change, rate, sides: input.length, frames })
    const pieces = []
    for (let at = 0; at < frames; at += 65536) pieces.push(step(input.map((side) => side.subarray(at, at + 65536))))
    const output = join(pieces, input.length)
    return { channels: output, offset: 0, dur: output[0].length / rate }
  }
  // Keep both endpoints in seconds until bl_warp rounds the final frame.
  const output = warp(engine, { map: [0, 0, dur, target], semitones }, { rate, channels: input })
  if (channels.length === 1) output.pop()
  return { channels: output, offset: 0, dur: output[0].length / rate }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  onmessage = async ({ data }) => {
    try {
      const { mode } = data.settings
      const special = mode === DRUMS || mode === VOICE
      const module = special ? await WebAssembly.compile(await (await fetchPart(new URL('./stretch.wasm', import.meta.url))).arrayBuffer()) : null
      const engine = special ? null : instantiate(await WebAssembly.compile(await loadEngine()))
      postMessage({ progress: 0.1 })
      const result = stretchClip(engine, data, module)
      postMessage(result, result.channels.map((c) => c.buffer))
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
}
