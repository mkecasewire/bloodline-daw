import { measureAudio } from './wav.js'
import { tones } from './listen.js'
import { lend, pull } from './wasm.js'

// The longest part that is taken apart. The same as in resynth/tones.blood.
const SECONDS = 8

/** Takes the note of a clip apart for the app. A recording that cannot be read gives no numbers. */
export function createNoteTones({ ui, store, context }) {
  let preview, source, request = 0
  async function listen(clip) {
    const { exports: x, handle } = ui()
    const [sample, offset, dur] = pull(x, Float64Array, (p, n) => x.app_note_source(handle, clip, p, n))
    const audio = sample && await store.sample(sample)
    if (!audio) return []
    const { channels, rate } = audio
    const from = Math.round(offset * rate)
    const part = channels.map(c => c.subarray(from, from + Math.round(Math.min(SECONDS, dur) * rate)))
    const rows = await tones({ rate, channels: part })
    return { rows, rate, original: part[0] }
  }

  return async function take(clip) {
    const { handle } = ui()
    const ticket = ++request
    source?.stop()
    source = null
    if (clip <= 0) {
      if (!clip) { preview = null; return true }
      if (!preview || preview.handle !== handle) return false
      const ctx = context()
      await ctx.resume()
      if (ticket !== request || handle !== ui().handle) return false
      const { rows, original, rate } = preview
      const signal = tonePreview(rows, original, rate, -clip)
      const buffer = ctx.createBuffer(1, signal.length, rate)
      buffer.copyToChannel(signal, 0)
      source = ctx.createBufferSource()
      source.buffer = buffer
      source.connect(ctx.destination)
      source.start()
      return true
    }
    preview = null
    const result = await listen(clip).catch(() => null)
    if (ticket !== request) return false
    const words = result?.rows ?? []
    const { exports: x, handle: now, wake } = ui()
    if (now !== handle) return false
    const taken = lend(x, [Float64Array.from(words)], (p, n) => x.app_note_tones(handle, clip, p, n))
    if (taken && words.length > 9) preview = { ...result, handle }
    wake()
    return !!taken
  }
}

// Negative requests audition 1..128 harmonics, or 129 for the source.
// Interpolate each measured amplitude in time, with a short fade at both ends.
export function tonePreview(rows, original, rate, keep) {
  const [hz, seconds] = rows
  const count = rows[8]
  const steps = (rows.length - 9) / count
  const n = Math.min(original.length, Math.round(rate * Math.min(2, seconds)))
  const out = keep === 129 ? original.slice(0, n) : new Float32Array(n)
  const step = (steps - 1) / Math.max(1, seconds * rate)
  if (keep !== 129) {
    for (let h = 1; h <= Math.min(count, keep) && h * hz < rate / 2; h++) {
      const angle = 2 * Math.PI * hz * h / rate
      const c = 2 * Math.cos(angle)
      let a = 0, b = -Math.sin(angle)
      for (let i = 0; i < n; i++) {
        const time = i * step
        const row = Math.min(steps - 2, Math.floor(time))
        const k = 8 + h + row * count
        out[i] += a * (rows[k] + (time - row) * (rows[k + count] - rows[k]))
        const next = c * a - b
        b = a
        a = next
      }
    }
  }
  const { lufs, peak } = measureAudio({ blocks: [[out, out]] }, rate)
  const gain = Number.isFinite(lufs) ? Math.min(0.9 / peak, 10 ** ((-22 - lufs) / 20)) : 0
  for (let i = 0; i < n; i++) out[i] *= gain * Math.min(1, i / (0.005 * rate), (n - 1 - i) / (0.005 * rate))
  return out
}
