// Speaker output only, after the engine has handed the recorder its separate channels.
// The reference is decoded at the output rate. Only the selected file crosses to the audio thread.
export class ReferenceMonitor {
  constructor(rate, { channels, lufs }) {
    this.rate = rate
    this.left = channels[0]
    this.right = channels[1] ?? this.left
    this.lufs = lufs
    this.mix = -18 // Until the first 400 ms of the mix have been measured.
    this.step = 1 / (0.01 * rate)
    this.amount = this.wait = 0
    this.mixGain = 1
    this.refGain = 0
    this.band = 0
    this.low = 1 - Math.exp(-2 * Math.PI * 200 / rate)
    this.high = 1 - Math.exp(-2 * Math.PI * 4000 / rate)
    this.bassL = this.bassR = this.topL = this.topR = 0
  }

  select({ hearing, delay, band, looped, start, end }) {
    if (this.hearing !== hearing) this.wait = Math.round(delay * this.rate)
    this.hearing = hearing
    this.wanted = band
    const first = Math.round(start * this.rate)
    const last = Math.round(end * this.rate)
    const marked = looped && first >= 0 && last > first && last <= this.left.length
    this.start = marked ? first : 0
    this.end = marked ? last : this.left.length
  }

  // The reference keeps pace with the transport even while the listener hears the mix.
  apply(left, right, position, playing) {
    const n = left.length
    let at = this.start + Math.max(0, Math.round(position * this.rate)) % (this.end - this.start)
    if (!playing) this.wait = 0
    const change = 10 ** ((this.mix - this.lufs) / 20)
    const mix = Math.min(1, 1 / change)
    const ref = Math.min(1, change)
    const mixStep = (mix - this.mixGain) / n
    const refStep = (ref - this.refGain) / n
    for (let i = 0; i < n; i++) {
      if (this.wait) this.wait--
      else this.amount = Math.max(0, Math.min(1, this.amount + (this.hearing && playing ? this.step : -this.step)))
      this.mixGain += mixStep
      this.refGain += refStep
      const dry = this.mixGain * (1 - this.amount)
      const wet = this.refGain * this.amount
      const l = left[i] * dry + this.left[at] * wet
      const r = right[i] * dry + this.right[at] * wet
      if (++at >= this.end) at = this.start
      this.bassL += this.low * (l - this.bassL)
      this.bassR += this.low * (r - this.bassR)
      this.topL += this.high * (l - this.topL)
      this.topR += this.high * (r - this.topR)
      // Leave an unfiltered mix at unity exactly as it came from the engine.
      if (!wet && dry === 1 && !this.band && !this.wanted) continue
      const t = (i + 1) / n
      left[i] = band(this.band, l, this.bassL, this.topL) * (1 - t) + band(this.wanted, l, this.bassL, this.topL) * t
      right[i] = band(this.band, r, this.bassR, this.topR) * (1 - t) + band(this.wanted, r, this.bassR, this.topR) * t
    }
    this.band = this.wanted
  }
}

function band(which, value, bass, top) {
  if (which === 1) return bass
  if (which === 2) return top - bass
  if (which === 3) return value - top
  return value
}
