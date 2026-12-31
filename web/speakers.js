// Eight places to hear a mix, for the ears only: `web/ears.js` uses them on the audio thread, so `play` allocates nothing.
// Every value was chosen here by reasoning about size and place, not measured on a product. A filter is [shape, Hz, dB, Q].
//
// side  how much of the difference between left and right is left, 1 for all
// room  how long the sound takes to fade by 60 dB, the size of the room in milliseconds, and how much of it is heard
// warp  how much a small speaker bends loud sound: a full tone comes out 1 / (1 + warp) as high, with overtones that quiet sound does not get
// gain  in dB, so that a mix is as loud as without it; web/speakers.test.mjs measures that

export const SPEAKERS = [
  // A speaker the size of a fingernail moves no air below 350 Hz and rings around 1 kHz. Left and right are a hand apart.
  { name: 'phone', side: 0.15, gain: 0.7, warp: 0.5, filters: [['low cut', 350, 0, 0.54], ['low cut', 350, 0, 1.31], ['bell', 1000, 4, 1.2], ['bell', 3500, 4, 1], ['high cut', 12000, 0, 0.71]] },
  // Two flat speakers under the keys: a little lower, thin in the low middle, sharp on top.
  { name: 'laptop', side: 0.5, gain: 1.4, warp: 0.3, filters: [['low cut', 180, 0, 0.54], ['low cut', 180, 0, 1.31], ['bell', 420, -3, 1], ['bell', 5000, 3, 1], ['high cut', 15000, 0, 0.71]] },
  // One speaker in a wooden or plastic box that booms, between tiles and cupboards.
  { name: 'kitchen radio', side: 0, gain: 2.35, warp: 0.4, room: [0.35, 11, 0.25], filters: [['low cut', 130, 0, 0.71], ['bell', 220, 4, 1.2], ['high cut', 7000, 0, 0.71]] },
  // The closed cabin lifts the bass. Speakers by the feet lose treble on the seats, and glass answers at once.
  { name: 'car', side: 0.8, gain: 0.6, room: [0.09, 5, 0.3], filters: [['low shelf', 90, 7, 0.71], ['bell', 300, -3, 1], ['high shelf', 6000, -4, 0.71]] },
  // Far from the speakers most of what arrives comes from the walls: more bass, less treble, less left and right.
  { name: 'large room', side: 0.6, gain: -0.2, room: [1.3, 37, 0.45], filters: [['low shelf', 120, 3, 0.71], ['high shelf', 4000, -5, 0.71]] },
  // The whole mix in one earbud, as when two people share a pair.
  { name: 'one ear', side: 0, gain: 3.8, one: true, filters: [] },
  // Small ones that do not seal the ear: the lowest bass leaks out, and the ear canal lifts what lies above 2 kHz.
  { name: 'earphones', side: 1, gain: -1.8, filters: [['low cut', 35, 0, 0.71], ['low shelf', 110, -3, 0.71], ['bell', 3000, 4, 1], ['bell', 8000, 4, 1.5]] },
  // Large speakers for the bass, turned up, under a hard ceiling. What is low comes out nearly mono.
  { name: 'club', side: 0.4, gain: -0.2, room: [0.8, 23, 0.3], filters: [['low shelf', 80, 9, 0.8], ['bell', 350, -2, 1], ['high shelf', 8000, -3, 0.71]] },
]

/** The five numbers of a second-order filter, from the formulas of the Audio EQ Cookbook. */
export function filterOf([shape, hz, db, q], rate) {
  const w = (2 * Math.PI * Math.min(hz, rate * 0.45)) / rate
  const [c, s] = [Math.cos(w), Math.sin(w) / (2 * q)]
  const a = 10 ** (db / 40)
  const r = 2 * Math.sqrt(a) * s
  const k = shape === 'low shelf' ? -c : c
  const all = {
    'low cut': [(1 + c) / 2, -1 - c, (1 + c) / 2, 1 + s, -2 * c, 1 - s],
    'high cut': [(1 - c) / 2, 1 - c, (1 - c) / 2, 1 + s, -2 * c, 1 - s],
    bell: [1 + s * a, -2 * c, 1 - s * a, 1 + s / a, -2 * c, 1 - s / a],
  }[shape]
  // Both shelves are one formula with the frequency turned around.
  const turn = shape === 'low shelf' ? -1 : 1
  const [b0, b1, b2, a0, a1, a2] = all ?? [
    a * (a + 1 + (a - 1) * k + r), turn * -2 * a * (a - 1 + (a + 1) * k), a * (a + 1 + (a - 1) * k - r),
    a + 1 - (a - 1) * k + r, turn * 2 * (a - 1 - (a + 1) * k), a + 1 - (a - 1) * k - r,
  ]
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0]
}

/** The level of a place's filters at a frequency in dB, without its gain and room. */
export function levelAt(place, hz, rate) {
  const w = (2 * Math.PI * hz) / rate
  return place.filters.reduce((sum, filter) => {
    const [b0, b1, b2, a1, a2] = filterOf(filter, rate)
    const size = (x, y, z) => Math.hypot(x + y * Math.cos(w) + z * Math.cos(2 * w), y * Math.sin(w) + z * Math.sin(2 * w))
    return sum + 20 * Math.log10(size(b0, b1, b2) / size(1, a1, a2))
  }, 0)
}

// The lengths of the four echoes of a room, as parts of its size. No two have a common beat.
const ECHOES = [1, 1.27, 1.61, 1.93]
// What a clipped output would add is not the speaker, so peaks are turned down to this. The sound waits for `AHEAD` seconds so
// that this happens smoothly before a peak, and the level comes back in about a fifth of a second.
const MOST = 0.98
const AHEAD = 0.003

/** Plays through one of `SPEAKERS`. `play(l, r)` takes a frame and leaves the result in `left` and `right`. */
export function createSpeaker(place, rate) {
  const filters = new Float64Array(place.filters.flatMap((filter) => filterOf(filter, rate)))
  const count = place.filters.length
  // Two numbers for each filter and side.
  const kept = new Float64Array(4 * count)
  const [fade, size, wet] = place.room ?? [0, 0, 0]
  const lines = ECHOES.map((part) => new Float64Array(Math.max(1, Math.round((size * part * rate) / 1000))))
  const back = lines.map((line) => (fade ? 0.5 * 10 ** ((-3 * line.length) / (fade * rate)) : 0))
  const at = new Int32Array(4)
  const soft = new Float64Array(4)
  // Walls take the treble first.
  const dull = 1 - Math.exp((-2 * Math.PI * 4000) / rate)
  const gain = 10 ** (place.gain / 20)
  const warp = place.warp ?? 0
  const recover = 1 - Math.exp(-1 / (0.2 * rate))
  const ahead = Math.round(AHEAD * rate)
  const waiting = [new Float64Array(ahead), new Float64Array(ahead)]
  const levels = new Float64Array(ahead).fill(1)
  let [next, sum, down, hold] = [0, ahead, 1, 0]

  const filtered = (x, side) => {
    for (let i = 0; i < count; i++) {
      const [f, k] = [5 * i, 2 * (i + side * count)]
      const y = filters[f] * x + kept[k]
      kept[k] = filters[f + 1] * x - filters[f + 3] * y + kept[k + 1]
      kept[k + 1] = filters[f + 2] * x - filters[f + 4] * y
      x = y
    }
    return x
  }

  return {
    left: 0,
    right: 0,
    clear() {
      kept.fill(0)
      soft.fill(0)
      for (const line of lines) line.fill(0)
      for (const side of waiting) side.fill(0)
      levels.fill(1)
      next = hold = 0
      sum = ahead
      down = 1
    },
    play(l, r) {
      const middle = (l + r) / 2
      const apart = ((l - r) / 2) * place.side
      l = filtered(middle + apart, 0)
      r = place.side ? filtered(middle - apart, 1) : l
      if (warp) {
        l /= 1 + warp * Math.abs(l)
        r /= 1 + warp * Math.abs(r)
      }
      if (wet) {
        let all = 0
        for (let i = 0; i < 4; i++) {
          soft[i] += dull * (lines[i][at[i]] - soft[i])
          all += soft[i]
        }
        // Each echo goes into the others, and the left and right walls hear different ones.
        for (let i = 0; i < 4; i++) {
          lines[i][at[i]] = (i % 2 ? r : l) + (all - 2 * soft[i]) * back[i] * -1
          if (++at[i] === lines[i].length) at[i] = 0
        }
        const [a, b] = [soft[0] + soft[2], soft[1] + soft[3]]
        l += wet * (place.side ? a : (a + b) / 2)
        r += wet * (place.side ? b : (a + b) / 2)
      }
      l *= gain
      r = place.one ? 0 : r * gain
      const peak = Math.max(Math.abs(l), Math.abs(r))
      if (peak > MOST) {
        down = Math.min(down, MOST / peak)
        hold = ahead
      } else if (hold) hold--
      else down += recover * (1 - down)
      // The mean of the levels since a peak came in is never above what that peak needs.
      sum += down - levels[next]
      levels[next] = down
      const level = sum / ahead
      this.left = waiting[0][next] * level
      this.right = waiting[1][next] * level
      waiting[0][next] = l
      waiting[1][next] = r
      if (++next === ahead) next = 0
    },
  }
}
