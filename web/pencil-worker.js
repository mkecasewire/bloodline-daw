// "Draw the wave…" of a clip: puts the samples that were drawn or smoothed into a copy of the part that the clip plays.
const PIECE = 65536

/** Writes `steps`, each `{ side, first, samples }` counted from the start of the clip, over a piece that begins at frame `at`. */
export function drawSteps(parts, at, count, steps) {
  for (const { side, first, samples } of steps) {
    if (!parts[side]) continue
    for (let i = Math.max(at, first); i < Math.min(at + count, first + samples.length); i++) parts[side][i - at] = samples[i - first]
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  let deliver
  onmessage = async ({ data }) => {
    if (data.parts) return deliver(data.parts)
    try {
      const { settings, rate, offset, dur } = data
      const start = Math.round(offset * rate)
      // A frame more rather than less, without one for a rounding error.
      const frames = Math.min(data.frames - start, Math.ceil(dur * rate - 1e-6))
      // The same memory goes back and forth.
      let parts = Array.from({ length: data.count }, () => new Float32Array(Math.min(PIECE, frames)))
      const exchange = async (message) => {
        const back = new Promise((resolve) => { deliver = resolve })
        postMessage({ ...message, parts }, parts.map((c) => c.buffer))
        parts = await back
      }
      for (let at = 0; at < frames; at += PIECE) {
        const count = Math.min(PIECE, frames - at)
        await exchange({ need: [start + at, start + at + count] })
        drawSteps(parts, at, count, settings.steps)
        await exchange({ made: { at, count, frames } })
        postMessage({ progress: at / frames })
      }
      postMessage({ offset: 0, dur: Math.min(dur, frames / rate) })
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
}
