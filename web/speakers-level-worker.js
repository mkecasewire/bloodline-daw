// Measures each clip for "Even out the speakers…": 20 ms K-weighted loudness and a speech score per block.

export const BLOCK_S = 0.02
export const SILENCE = -120

function biquad(b0, b1, b2, a0, a1, a2) {
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0, l1: 0, l2: 0, r1: 0, r2: 0 }
}

function step(f, x, right = false) {
  const s1 = right ? f.r1 : f.l1
  const s2 = right ? f.r2 : f.l2
  const y = f.b0 * x + s1
  const n1 = f.b1 * x - f.a1 * y + s2
  const n2 = f.b2 * x - f.a2 * y
  if (right) {
    f.r1 = n1
    f.r2 = n2
  } else {
    f.l1 = n1
    f.l2 = n2
  }
  return y
}

function shelf(rate) {
  const k = Math.tan((Math.PI * 1681.974450955533) / rate)
  const q = 0.7071752369554196
  const high = 10 ** (3.999843853973347 / 20)
  const mid = high ** 0.4996667741545416
  const a0 = 1 + k / q + k * k
  return biquad(high + (mid * k) / q + k * k, 2 * (k * k - high), high - (mid * k) / q + k * k, a0, 2 * (k * k - 1), 1 - k / q + k * k)
}

function lowCut(rate, hz = 38.13547087602444, q = 0.5003270373238773) {
  const k = Math.tan((Math.PI * Math.min(hz, rate * 0.45)) / rate)
  const a0 = 1 + k / q + k * k
  return biquad(1, -2, 1, a0, 2 * (k * k - 1), 1 - k / q + k * k)
}

function highCut(rate, hz, q = 0.7071067811865475) {
  const k = Math.tan((Math.PI * Math.min(hz, rate * 0.45)) / rate)
  const a0 = 1 + k / q + k * k
  return biquad(k * k, 2 * k * k, k * k, a0, 2 * (k * k - 1), 1 - k / q + k * k)
}

function clean(x) {
  return Number.isFinite(x) ? Math.max(-64, Math.min(64, x)) : 0
}

function levelOf(power) {
  return power > 1e-12 ? Math.max(SILENCE, 10 * Math.log10(power) - 0.691) : SILENCE
}

function clamp01(x) {
  return x <= 0 ? 0 : x >= 1 ? 1 : x
}

/** Measures the part of a recording from `offset` lasting `dur` seconds. Returns 20 ms `levels` (dB) and `speech` (0..1). */
export function measureSpeakerClip({ rate, channels, offset = 0, dur }) {
  if (!(rate >= 8000 && rate <= 192000)) throw Error('Unsupported sample rate')
  const left = channels?.[0]
  if (!left) return { levels: new Float32Array(0), speech: new Float32Array(0) }
  const right = channels[1] && channels[1].length === left.length ? channels[1] : null
  const from = Math.min(left.length, Math.max(0, Math.round(offset * rate)))
  const length = dur === undefined ? left.length - from : Math.max(0, Math.round(dur * rate))
  const to = Math.min(left.length, from + length)

  const k1 = shelf(rate)
  const k2 = lowCut(rate)
  // Speech band (300..3400 Hz), bass (< 160 Hz), and hiss (> 4500 Hz) filters on the mono sum.
  const midLo = lowCut(rate, 300, 0.7071)
  const midHi = highCut(rate, 3400, 0.7071)
  const bass = highCut(rate, 160, 0.7071)
  const hiss = lowCut(rate, 4500, 0.7071)

  const levels = []
  const bandScores = []
  let kSum = 0
  let mSum = 0
  let bSum = 0
  let hSum = 0
  let rawSum = 0
  let count = 0
  let frames = 0

  const endBlock = () => {
    const kMean = kSum / count
    const level = levelOf(kMean)
    levels.push(level)
    if (level <= -75 || rawSum <= 1e-12) {
      bandScores.push(0)
    } else {
      const mRatio = mSum / rawSum
      const bRatio = bSum / rawSum
      const hRatio = hSum / rawSum
      // Speech carries most of its energy in 300..3400 Hz without heavy sub-bass or broadband hiss.
      const midScore = clamp01((mRatio - 0.18) / 0.45)
      const bassPenalty = clamp01(1 - Math.max(0, bRatio - 0.25) / 0.45)
      const hissPenalty = clamp01(1 - Math.max(0, hRatio - 0.18) / 0.35)
      bandScores.push(midScore * bassPenalty * hissPenalty)
    }
    kSum = mSum = bSum = hSum = rawSum = 0
    count = 0
  }

  for (let i = from; i < to; i++) {
    const lRaw = clean(left[i])
    const rRaw = right ? clean(right[i]) : lRaw
    const l = step(k2, step(k1, lRaw))
    let power = l * l
    if (!right) power *= 2
    else {
      const r = step(k2, step(k1, rRaw, true), true)
      power += r * r
    }
    kSum += power

    const mono = 0.5 * (lRaw + rRaw)
    const m = step(midHi, step(midLo, mono))
    const b = step(bass, mono)
    const h = step(hiss, mono)
    rawSum += mono * mono
    mSum += m * m
    bSum += b * b
    hSum += h * h

    count++
    frames++
    if (frames >= (levels.length + 1) * BLOCK_S * rate) endBlock()
  }
  if (count > 0) endBlock()

  // Combine spectral band score with local envelope modulation (1.2 s window).
  const n = levels.length
  const speech = new Float32Array(n)
  const half = 30
  for (let i = 0; i < n; i++) {
    if (levels[i] <= -75 || bandScores[i] <= 0.01) continue
    const lo = Math.max(0, i - half)
    const hi = Math.min(n, i + half + 1)
    let min = Infinity
    let max = -Infinity
    let sum = 0
    let active = 0
    for (let j = lo; j < hi; j++) {
      const lv = levels[j]
      if (lv > -75) {
        if (lv < min) min = lv
        if (lv > max) max = lv
        sum += lv
        active++
      }
    }
    const quietShare = 1 - active / (hi - lo)
    const spread = active > 1 ? max - min : 0
    // Speech fluctuates between syllables and pauses; steady noise and dense jingles have small spread and no gaps.
    const modScore = clamp01((spread - 4) / 14 + quietShare * 0.45)
    speech[i] = clamp01(bandScores[i] * (0.25 + 0.75 * modScore))
  }

  return { levels: Float32Array.from(levels), speech }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  let deliver
  self.onmessage = async ({ data }) => {
    if ('sample' in data) return deliver(data.sample)
    const sample = (request) => new Promise((resolve) => {
      deliver = resolve
      self.postMessage(request)
    })
    try {
      for (const clip of data.clips) {
        const result = measureSpeakerClip(await sample({ clip }))
        self.postMessage(
          { clip, levels: result.levels, speech: result.speech },
          [result.levels.buffer, result.speech.buffer],
        )
      }
    } catch (error) {
      self.postMessage({ error: error.message })
    }
  }
}
