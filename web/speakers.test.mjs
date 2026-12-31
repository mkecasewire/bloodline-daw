import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEars } from './ears.js'
import { SPEAKERS, createSpeaker, filterOf, levelAt } from './speakers.js'

/** Three seconds that fall by 3 dB an octave as music does, mostly in the middle. */
export function mix(rate) {
  let seed = 7
  const noise = () => {
    const kept = [0, 0, 0]
    return Float32Array.from({ length: 3 * rate }, () => {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
      const white = seed / 0x40000000 - 1
      // Each part has its own corner, whatever the rate.
      ;[25, 500, 10000].forEach((hz, i) => { kept[i] += (1 - Math.exp((-2 * Math.PI * hz) / rate)) * (white - kept[i]) })
      return (3 * kept[0] + 0.7 * kept[1] + 0.16 * kept[2]) * Math.sqrt(rate / 48000)
    })
  }
  const [middle, apart] = [noise(), noise()]
  return [middle.map((x, i) => 0.2 * (x + 0.45 * apart[i])), middle.map((x, i) => 0.2 * (x - 0.45 * apart[i]))]
}

/** As ITU-R BS.1770 weighs it, without its gate: a shelf for the head and a cut of the lowest bass. */
export function loudness(left, right, rate) {
  let power = 0
  for (const side of [left, right]) {
    const filters = [['high shelf', 1500, 4, 0.71], ['low cut', 38, 0, 0.5]].map((f) => [...filterOf(f, rate), 0, 0])
    for (let x of side) {
      for (const f of filters) {
        const y = f[0] * x + f[5]
        f[5] = f[1] * x - f[3] * y + f[6]
        f[6] = f[2] * x - f[4] * y
        x = y
      }
      power += x * x
    }
  }
  return 10 * Math.log10(power / left.length)
}

const through = (way, left, right, rate, change = []) => {
  const ears = createEars(rate)
  ears.set(way)
  const [l, r] = [left.slice(), right.slice()]
  for (let at = 0; at + 128 <= l.length; at += 128) {
    for (const [when, next] of change) if (at === when) ears.set(next)
    ears.apply(l.subarray(at, at + 128), r.subarray(at, at + 128))
  }
  return [l, r]
}

test('each place has the curve that its values say', () => {
  // At 60 Hz, 250 Hz, 1 kHz, 4 kHz and 10 kHz, in dB: 24 dB an octave below a double cut, 12 dB beyond a single one.
  const want = {
    phone: [-61, -13, 4, 4, -1],
    laptop: [-38, -1, 0, 3, 0],
    'kitchen radio': [-14, 3, 0, 0, -8],
    car: [6, -2, 0, -1, -4],
    'large room': [3, 0, 0, -3, -5],
    'one ear': [0, 0, 0, 0, 0],
    earphones: [-4, 0, 0, 4, 4],
    club: [8, 0, 0, 0, -2],
  }
  for (const rate of [44100, 48000, 96000]) {
    for (const place of SPEAKERS) {
      [60, 250, 1000, 4000, 10000].forEach((hz, i) => {
        const db = levelAt(place, hz, rate)
        assert.ok(Math.abs(db - want[place.name][i]) < 2.5, `${place.name} at ${hz} Hz and ${rate}: ${db.toFixed(1)}`)
      })
    }
  }
})

test('car curve lies within 6 dB of published third-octave references', () => {
  // Midpoint of miniDSP/Villnow (-1 dB/oct from 150 Hz, up to +6 dB bass lift below 150 Hz)
  // and Audiofrog (+10 dB at 60 Hz tapering to flat at 160 Hz), normalised at 1 kHz = 0 dB.
  const bands = [
    [63, 9.1], [80, 7.1], [100, 5.1], [125, 3.2], [160, 1.3], [200, 1.2],
    [250, 1.0], [315, 0.8], [400, 0.7], [500, 0.5], [630, 0.3], [800, 0.2],
    [1000, 0.0], [1250, -0.2], [1600, -0.3], [2000, -0.5], [2500, -0.7], [3150, -0.8],
    [4000, -1.0], [5000, -1.2], [6300, -1.3], [8000, -1.5], [10000, -1.7], [12500, -1.8],
  ]
  const car = SPEAKERS.find((place) => place.name === 'car')
  for (const rate of [44100, 48000, 96000]) {
    for (const [hz, ref] of bands) {
      const diff = levelAt(car, hz, rate) - ref
      assert.ok(Math.abs(diff) <= 6, `car at ${hz} Hz and ${rate}: ${diff.toFixed(1)} dB from reference`)
    }
  }
})

test('each place is as loud as the mix, and a loud mix never clips', () => {
  for (const rate of [44100, 48000, 96000]) {
    const [left, right] = mix(rate)
    const before = loudness(left, right, rate)
    SPEAKERS.forEach((place, i) => {
      const off = loudness(...through(5 + i, left, right, rate), rate) - before
      assert.ok(Math.abs(off) < 0.5, `${place.name} at ${rate}: ${off.toFixed(2)} LU`)
    })
  }
  const square = Float32Array.from({ length: 25600 }, (_, i) => (i % 480 < 240 ? 1 : -1))
  SPEAKERS.forEach((_, i) => {
    // The first 30 ms still have some of the mix.
    for (const side of through(5 + i, square, square, 48000)) assert.ok(side.every((x, at) => at < 1536 || Math.abs(x) <= 0.9801))
  })
})

test('a small speaker bends loud sound a little and quiet sound hardly, and a car not at all', () => {
  // The third overtone of 1 kHz against the tone itself, in parts of a hundred.
  const bent = (way, size) => {
    const tone = Float32Array.from({ length: 48000 }, (_, i) => size * Math.sin((2 * Math.PI * i) / 48))
    const [l] = through(way, tone, tone, 48000)
    const part = (n) => {
      let [c, s] = [0, 0]
      for (let i = 24000; i < 48000; i++) {
        c += l[i] * Math.cos((2 * Math.PI * n * i) / 48)
        s += l[i] * Math.sin((2 * Math.PI * n * i) / 48)
      }
      return Math.hypot(c, s)
    }
    return (100 * part(3)) / part(1)
  }
  for (const way of [5, 6, 7]) {
    assert.ok(bent(way, 0.5) > 0.5 && bent(way, 0.5) < 6, `way ${way}: ${bent(way, 0.5)}`)
    assert.ok(bent(way, 0.02) < 0.4, `way ${way}, quiet: ${bent(way, 0.02)}`)
  }
  assert.ok(bent(8, 0.5) < 0.01)
})

test('one ear has the whole mix on the left, and a kitchen radio is one speaker', () => {
  const [left, right] = mix(48000)
  const [a, b] = through(10, left, right, 48000)
  assert.ok(a.some((x) => Math.abs(x) > 0.05) && b.slice(1536).every((x) => x === 0))
  const [c, d] = through(7, left, right, 48000)
  assert.deepEqual(c.slice(1536), d.slice(1536))
})

test('switching while a low tone plays does not click, and stereo is the mix again', () => {
  const tone = Float32Array.from({ length: 48000 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 110 * i) / 48000))
  // How sharply the line bends, which a click does and a low tone does not.
  const bend = (x) => x.reduce((most, _, i) => (i < 2 ? 0 : Math.max(most, Math.abs(x[i] - 2 * x[i - 1] + x[i - 2]))), 0)
  for (let way = 5; way < 5 + SPEAKERS.length; way++) {
    const next = way === 4 + SPEAKERS.length ? 5 : way + 1
    // The second change comes while the first still fades, and has to wait for it.
    const [l] = through(0, tone, tone, 48000, [[4992, way], [14976, next], [15104, way], [30080, 0]])
    assert.ok(bend(l) < 0.002, `way ${way}: ${bend(l)}`)
    assert.deepEqual(l.slice(32000), tone.slice(32000))
  }
})

test('a place takes a small part of the time of a block', () => {
  const [left, right] = mix(48000)
  for (let way = 5; way < 5 + SPEAKERS.length; way++) {
    through(way, left, right, 48000)
    const start = performance.now()
    through(way, left, right, 48000)
    const part = (performance.now() - start) / 3000
    assert.ok(part < 0.05, `way ${way}: ${(100 * part).toFixed(2)}% of the time`)
  }
})
