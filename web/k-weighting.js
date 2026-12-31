// The filters of loudness meters. In a file of its own, because the audio thread takes them too.

/** ITU-R BS.1770-4 K-weighting biquad coefficients at any sample rate in 8000..=192000 Hz. */
export function kWeighting(rate) {
  let s1
  if (rate === 48000) {
    s1 = { b0: 1.53512485958697, b1: -2.69169618940638, b2: 1.19839281085285, a1: -1.69065929318241, a2: 0.73248077421585 }
  } else {
    const f0 = 1681.974450955533
    const q = 0.7071752369554196
    const k = Math.tan((Math.PI * f0) / rate)
    const vh = 10 ** (3.999843853973347 / 20)
    const vb = vh ** 0.4996667741545416
    const a0 = 1 + k / q + k * k
    s1 = {
      b0: (vh + (vb * k) / q + k * k) / a0,
      b1: (2 * (k * k - vh)) / a0,
      b2: (vh - (vb * k) / q + k * k) / a0,
      a1: (2 * (k * k - 1)) / a0,
      a2: (1 - k / q + k * k) / a0,
    }
  }
  let s2
  if (rate === 48000) {
    s2 = { b0: 1.0, b1: -2.0, b2: 1.0, a1: -1.99004745483398, a2: 0.99007225036621 }
  } else {
    const f0 = 38.13547087602444
    const q = 0.5003270373238773
    const kRef = Math.tan((Math.PI * f0) / 48000)
    const a0Ref = 1 + kRef / q + kRef * kRef
    const k = Math.tan((Math.PI * f0) / rate)
    const a0 = 1 + k / q + k * k
    const b0 = a0Ref / a0
    s2 = {
      b0,
      b1: -2 * b0,
      b2: b0,
      a1: (2 * (k * k - 1)) / a0,
      a2: (1 - k / q + k * k) / a0,
    }
  }
  return { s1, s2 }
}
