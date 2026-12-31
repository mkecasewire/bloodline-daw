// Evens out what the room does to the sound below 500 Hz, for the ears only: `web/worklet.js` uses this on the audio thread
// after `web/ears.js`, so `apply` allocates nothing. `web/room-check.js` measures the room and chooses the bands.
import { filterOf } from './speakers.js'

/** The most bands for each speaker. A band is [Hz, dB, Q] and only ever turns down. */
export const MOST_BANDS = 6
export const LOWEST_DB = -15

// How long switching on or off takes, in seconds.
const FADE = 0.02
// Less than this is silence. Left alone, it would become numbers so small that they are slow to work with.
const NOTHING = 1e-15

/** The bands that can be used of a list from outside. Empty for anything else. */
export function safeBands(list) {
  if (!Array.isArray(list)) return []
  const good = (x, low, high) => Number.isFinite(x) && x >= low && x <= high
  return list
    .filter((band) => Array.isArray(band) && good(band[0], 20, 500) && good(band[1], LOWEST_DB, 0) && good(band[2], 0.3, 10))
    .slice(0, MOST_BANDS)
    .map(([hz, db, q]) => [hz, db, q])
}

/** What the setting `room` says: 0 never measured, 1 measured but off, 2 on. */
export const roomState = (room) => (!Array.isArray(room?.left) || !Array.isArray(room?.right) ? 0 : room.on === true ? 2 : 1)

/** The bands of left and right to listen with now, or null to leave the sound alone. */
export const roomBands = (room) => (roomState(room) === 2 ? [safeBands(room.left), safeBands(room.right)] : null)

export function createEvener(rate) {
  let wanted = null
  let used = null
  // How much of the evened sound is heard.
  let part = 0
  const step = 1 / Math.ceil(FADE * rate)

  function run({ filters, kept }, x) {
    for (let f = 0, k = 0; f < filters.length; f += 5, k += 2) {
      const y = filters[f] * x + kept[k]
      kept[k] = filters[f + 1] * x - filters[f + 3] * y + kept[k + 1]
      kept[k + 1] = filters[f + 2] * x - filters[f + 4] * y
      x = y
    }
    return x
  }

  function settle({ kept }) {
    for (let k = 0; k < kept.length; k++) if (!(Math.abs(kept[k]) > NOTHING && Math.abs(kept[k]) < Infinity)) kept[k] = 0
  }

  return {
    /** `sides` has the bands of left and of right, or is null to play the sound as it is. */
    set(sides) {
      wanted = sides && sides.map((side) => {
        const filters = new Float64Array(safeBands(side).flatMap((band) => filterOf(['bell', ...band], rate)))
        return { filters, kept: new Float64Array((filters.length / 5) * 2) }
      })
    },

    /** Changes a block in place. Any change fades, others than on and off through the sound as it is. */
    apply(left, right) {
      if (!part && used !== wanted) used = wanted
      if (!used) return
      const [a, b] = used
      for (let i = 0; i < left.length; i++) {
        part = used === wanted ? Math.min(1, part + step) : Math.max(0, part - step)
        const l = left[i]
        const r = right[i]
        left[i] = l + (run(a, l) - l) * part
        right[i] = r + (run(b, r) - r) * part
      }
      settle(a)
      settle(b)
    },
  }
}
