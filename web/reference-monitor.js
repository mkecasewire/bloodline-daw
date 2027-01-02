import { kWeighting } from './k-weighting.js'

// Energy of a tenth of a second at -60 LUFS. Quieter ones say nothing about how loud a song is.
const AUDIBLE = 10 ** ((-60 + 0.691) / 10)

/** The loudness of one stereo signal, without its fades and pauses: the energy after the filters of ITU-R BS.1770. */
class Ear {
  constructor({ s1, s2 }) {
    this.stages = [s1, s2]
    this.state = new Float64Array(8)
    this.sum = 0
  }

  hear(left, right) {
    const z = this.state
    for (let side = 0; side < 2; side++) {
      let x = side ? right : left
      for (let stage = 0; stage < 2; stage++) {
        const at = side * 4 + stage * 2
        const f = this.stages[stage]
        const y = f.b0 * x + z[at]
        z[at] = f.b1 * x - f.a1 * y + z[at + 1]
        z[at + 1] = f.b2 * x - f.a2 * y
        x = y
      }
      this.sum += x * x
    }
  }
}

// Speaker output only, after the engine has handed the recorder its separate channels.
// The reference is decoded at the output rate. Only the selected file crosses to the audio thread.
export class ReferenceMonitor {
  /**
   * With `once` it is an export of the same song. It ends where it ends, and both are compared by the loudness of the
   * passage that plays, so that they are equally loud in a quiet verse too.
   */
  constructor(rate, { channels, lufs, once }) {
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
    // A short pre-mix snapshot for the panel. No allocation in the audio loop.
    this.snapshot = new Float32Array(4096)
    this.filled = 0
    this.low = 1 - Math.exp(-2 * Math.PI * 200 / rate)
    this.high = 1 - Math.exp(-2 * Math.PI * 4000 / rate)
    this.bassL = this.bassR = this.topL = this.topR = 0
    if (once) {
      const filters = kWeighting(rate)
      this.ears = [new Ear(filters), new Ear(filters)]
      this.means = [0, 0]
      this.tenth = Math.round(rate / 10)
      this.heard = this.tenths = 0
    }
  }

  // Follows both over about the last ten seconds, by the tenths in which both can be heard.
  weigh() {
    const [mix, ref] = this.ears.map((ear) => ear.sum / this.tenth)
    this.ears[0].sum = this.ears[1].sum = this.heard = 0
    if (mix < AUDIBLE || ref < AUDIBLE) return
    const part = 1 / Math.min(100, ++this.tenths)
    this.means[0] += part * (mix - this.means[0])
    this.means[1] += part * (ref - this.means[1])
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

  comparison() {
    if (this.filled < 1024) return
    this.filled = -Math.floor(this.rate / 4)
    return { samples: this.snapshot, rate: this.rate, mix: this.mix, offset: 20 * Math.log10(this.refGain / this.mixGain) }
  }

  // The reference keeps pace with the transport even while the listener hears the mix.
  apply(left, right, position, playing) {
    const n = left.length
    const place = Math.max(0, Math.round(position * this.rate))
    let at = this.ears ? place : this.start + place % (this.end - this.start)
    if (!playing) this.wait = 0
    const change = !this.ears ? 10 ** ((this.mix - this.lufs) / 20) : this.tenths ? Math.sqrt(this.means[0] / this.means[1]) : 1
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
      const refL = at < this.left.length ? this.left[at] : 0
      const refR = at < this.left.length ? this.right[at] : 0
      if (playing && this.filled < 1024) {
        const j = this.filled++ * 4
        if (j >= 0) {
          this.snapshot[j] = left[i]
          this.snapshot[j + 1] = right[i]
          this.snapshot[j + 2] = refL
          this.snapshot[j + 3] = refR
        }
      }
      if (this.ears && playing) {
        this.ears[0].hear(left[i], right[i])
        this.ears[1].hear(refL, refR)
        if (++this.heard === this.tenth) this.weigh()
      }
      const l = left[i] * dry + refL * wet
      const r = right[i] * dry + refR * wet
      if (++at >= this.end && !this.ears) at = this.start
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
