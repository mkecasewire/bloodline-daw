import { shownKey } from './note-names.js'

export const SING_WINDOW = 0.04

// Open strings in playing order, from the string closest to the player to the farthest.
export const tunings = {
  Guitar: [40, 45, 50, 55, 59, 64],
  'Bass (4 strings)': [28, 33, 38, 43],
  'Bass (5 strings)': [23, 28, 33, 38, 43],
  Ukulele: [67, 60, 64, 69],
  Violin: [55, 62, 69, 76],
  'Drop D': [38, 45, 50, 55, 59, 64],
}

const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
const validReference = (hz) => Number.isFinite(hz) && hz >= 400 && hz <= 480

/** Closest open string (zero-based index), or nearest chromatic note when tuning is absent. */
export function nearestString(tuning, hz, reference = 440) {
  if (!Number.isFinite(hz) || hz <= 0 || !validReference(reference)) return null
  const key = 69 + 12 * (Math.log2(hz) - Math.log2(reference))
  let index = null
  let midi = Math.round(key)
  if (tuning?.length) {
    index = 0
    for (let i = 1; i < tuning.length; i++) {
      if (Math.abs(key - tuning[i]) < Math.abs(key - tuning[index])) index = i
    }
    midi = tuning[index]
  }
  const note = shownKey(names[((midi % 12) + 12) % 12], midi)
  return { index, midi, note, cents: 100 * (key - midi) }
}

// McLeod & Wyvill, "A smarter way to find pitch" (2005). Normalized square
// difference function: one at an exact repeat, zero for unrelated signals.
function similarity(x, lag) {
  let product = 0
  let power = 0
  for (let i = 0; i < x.length - lag; i++) {
    const a = x[i]
    const b = x[i + lag]
    product += a * b
    power += a * a + b * b
  }
  return power ? 2 * product / power : 0
}

// Average into bins for the coarse search. Ignore the first lobe around zero lag.
function period(x, rate) {
  const step = Math.max(1, Math.floor(rate / 12000))
  const bins = new Float64Array(Math.floor(x.length / step))
  for (let i = 0; i < bins.length; i++) {
    for (let j = 0; j < step; j++) bins[i] += x[i * step + j]
  }
  const end = Math.min(Math.floor(bins.length / 2), Math.ceil(rate / step / 25) + 1)
  let previous = 1
  let pastZero = false
  for (let i = 1; i <= end; i++) {
    const value = similarity(bins, i)
    if (pastZero && previous > 0.8 && previous > value) return (i - 1) * step
    if (value < 0) pastZero = true
    previous = value
  }
  return 0
}

// Locate a maximum at the input rate. Interpolate the top three samples.
function peak(x, lag, radius) {
  let best = -1
  let at = 0
  for (let i = Math.max(2, lag - radius); i <= lag + radius; i++) {
    const value = similarity(x, i)
    if (value > best) {
      at = i
      best = value
    }
  }
  const a = similarity(x, at - 1)
  const b = similarity(x, at + 1)
  const curvature = 2 * best - a - b
  const offset = curvature > 0 && best >= a && best >= b ? (b - a) / (2 * curvature) : 0
  return { lag: at + offset, clarity: best }
}

// Project onto a sine and cosine through a Hann window. Measure an integer
// number of cycles so adjacent harmonics do not leak into a weak fundamental.
function component(x, lag) {
  const n = Math.floor(Math.floor(x.length / lag) * lag)
  let sin = 0
  let cos = 0
  for (let i = 0; i < n; i++) {
    const v = x[i] * (1 - Math.cos(2 * Math.PI * i / n))
    const angle = 2 * Math.PI * i / lag
    sin += v * Math.sin(angle)
    cos += v * Math.cos(angle)
  }
  return { sin: 2 * sin / n, cos: 2 * cos / n, amplitude: 2 * Math.hypot(sin, cos) / n }
}

/** Measure one voice in mono samples. Returns { hz, clarity } or null, with clarity in [0, 1]. */
export function findPitch(samples, rate, { minHz = 27, maxHz = 1500 } = {}) {
  if (!(rate >= 8000 && rate <= 192000 && minHz > 0 && maxHz > minHz)) return null
  const n = Math.min(samples.length, Math.round(rate * 0.12))
  if (n < rate * 0.02) return null
  const x = new Float64Array(n)
  let mean = 0
  for (let i = 0; i < n; i++) {
    x[i] = samples[samples.length - n + i]
    mean += x[i]
  }
  mean /= n
  let sum = 0
  for (let i = 0; i < n; i++) {
    x[i] -= mean
    sum += x[i] * x[i]
  }
  const rms = Math.sqrt(sum / n)
  if (!Number.isFinite(rms) || rms < 0.0001) return null

  const coarse = period(x, rate)
  if (!coarse) return null
  if (rate / coarse > 75 && n >= 0.1 * rate) {
    // A steady 50 Hz mains component can displace the correlation peak.
    const hum = component(x, rate / 50)
    if (hum.amplitude > rms * 0.08) {
      for (let i = 0; i < n; i++) {
        const angle = 2 * Math.PI * 50 * i / rate
        x[i] -= hum.sin * Math.sin(angle) + hum.cos * Math.cos(angle)
      }
    }
  }
  let { lag, clarity } = peak(x, coarse, Math.max(1, Math.ceil(rate / 12000)))
  // Fit many periods for sub-cent precision even on sharp sawtooth edges.
  let cycles = 1
  while (2 * lag < 0.65 * n) {
    const next = peak(x, Math.round(lag * 2), 2)
    if (next.clarity < 0.8 || next.lag <= lag) break
    lag = next.lag
    cycles *= 2
  }
  lag /= cycles
  // The second harmonic may overwhelm the fundamental. Verify the lower
  // octave explicitly, and reject chord coincidences with no fundamental.
  if (4 * lag <= n && component(x, 2 * lag).amplitude > 0.035 * rms) lag *= 2
  if (component(x, lag).amplitude < 0.02 * rms) return null
  const hz = rate / lag
  if (hz < minHz || hz > maxHz || clarity < 0.85) return null
  return { hz, clarity: Math.min(1, clarity) }
}

/**
 * Observe a source without connecting it to the speakers or requesting capture.
 * onReading receives { hz, clarity, levelDb, midi, note, cents, index } or null.
 * The caller owns the source and audio context.
 */
export function createTuner({ context, source, onReading, reference = 440, singing = false }) {
  if (!validReference(reference)) throw new RangeError('A4 must be between 400 and 480 Hz')
  const analyser = context.createAnalyser()
  const rate = context.sampleRate
  // For singing, use a short window and timestamp its centre on the audio clock.
  const size = Math.round(rate * (singing ? SING_WINDOW : 0.12))
  analyser.fftSize = 2 ** Math.ceil(Math.log2(size))
  const samples = new Float32Array(analyser.fftSize)
  const recent = samples.subarray(samples.length - size)
  const page = globalThis.document
  let previous = 0
  let timer = null
  let closed = false

  function measure() {
    if (closed || page?.hidden) return
    const at = context.currentTime - size / (2 * rate)
    analyser.getFloatTimeDomainData(samples)
    // A note that stopped can still dominate the longer pitch window.
    let energy = 0
    for (let i = recent.length - Math.round(rate * 0.02); i < recent.length; i++) energy += recent[i] ** 2
    const pitch = energy > 1e-8 * rate * 0.02 ? findPitch(recent, rate) : null
    if (!pitch) {
      previous = 0
      onReading(null, at)
      return
    }
    // Smooth small movements in log frequency, but follow a new note immediately.
    let { hz, clarity } = pitch
    if (!singing && previous && Math.abs(Math.log2(hz / previous)) < 1 / 24) hz *= (previous / hz) ** 0.35
    previous = hz
    const levelDb = 10 * Math.log10(energy / (rate * 0.02))
    onReading({ hz, clarity, levelDb, ...nearestString(null, hz, reference) }, at)
  }

  function update() {
    if (closed || page?.hidden) {
      if (timer === null) return
      clearInterval(timer)
      timer = null
      previous = 0
      source.disconnect(analyser)
    } else if (timer === null) {
      source.connect(analyser)
      timer = setInterval(measure, singing ? 16 : 50)
    }
  }

  update()
  page?.addEventListener('visibilitychange', update)
  return {
    setReference(hz) {
      if (closed || !validReference(hz)) return false
      reference = hz
      return true
    },
    close() {
      closed = true
      page?.removeEventListener('visibilitychange', update)
      update()
    },
  }
}
