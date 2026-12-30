// Change the length and pitch of just the selected range in a clip-job worker.
import { loadEngine } from './audio.js'
import { instantiate, warp } from './wasm.js'

onmessage = async ({ data }) => {
  try {
    const { settings: { ratio, semitones }, rate, channels, offset, dur } = data
    if (!Number.isFinite(semitones) || Math.abs(semitones) > 48) throw Error('Pitch must be within four octaves')
    if (!Number.isFinite(ratio) || ratio <= 0) throw Error('The new length must be positive')

    // The vocoder stretches first, then the engine resamples to change pitch.
    const target = dur * ratio
    const stretch = target / dur * 2 ** (semitones / 12)
    if (!(stretch >= 0.25 && stretch <= 4)) throw Error('This combination of length and pitch is out of range')
    if (Math.max(target, dur) * rate > 200_000_000) throw Error('The clip or its result is too long to stretch')
    if (Math.round(target * rate) / rate < 0.001) throw Error('The result must last at least one millisecond')

    const start = Math.round(offset * rate)
    const end = start + Math.round(dur * rate)
    const input = channels.map((channel) => channel.subarray(start, end))
    const engine = instantiate(await WebAssembly.compile(await loadEngine()))
    postMessage({ progress: 0.1 })
    // Keep both endpoints in seconds until bl_warp rounds the final frame.
    const output = warp(engine, { map: [0, 0, dur, target], semitones }, { rate, channels: input })
    if (channels.length === 1) output.pop()
    postMessage({ channels: output, offset: 0, dur: output[0].length / rate }, output.map((c) => c.buffer))
  } catch (error) {
    postMessage({ error: error.message })
  }
}
