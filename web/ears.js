// What the ears get instead of the mix: mono, one side, the difference, or the places of web/speakers.js. It changes only what the speakers play, so an
// export or a recording of the song never has it. The places are those of `EARS` in app/meter_view.blood.
import { SPEAKERS, createSpeaker } from './speakers.js'

// For each way: how much of left and right goes to the left ear, then to the right ear.
const WAYS = [
  [1, 0, 0, 1],
  [0.5, 0.5, 0.5, 0.5],
  [1, 0, 1, 0],
  [0, 1, 0, 1],
  [0.5, -0.5, 0.5, -0.5],
]

// How long a change to or from one of the places takes, in seconds. Before that, the sound flows into the new
// one for half as long, unheard: starting it at once would click in its filters and echoes.
const FADE = 0.02

export function createEars(rate) {
  const places = SPEAKERS.map((place) => createSpeaker(place, rate))
  let from = 0
  let to = 0
  let wanted = 0
  // How much of the new way is heard, below 0 nothing yet, and how much that grows with each frame.
  let part = 1
  let step = 0

  return {
    /** Stereo for a way that there is not. */
    set(way) {
      wanted = way >= 0 && way < WAYS.length + places.length ? Math.trunc(way) : 0
    },

    /** Changes a block in place. A new way fades in over one block, a place over `FADE`, so that nothing clicks. */
    apply(left, right) {
      const n = left.length
      if (part >= 1 && wanted !== to) {
        from = to
        to = wanted
        part = to < WAYS.length ? 0 : -0.5
        step = from < WAYS.length && to < WAYS.length ? 1 / n : 1 / Math.ceil(FADE * rate)
        if (to >= WAYS.length) places[to - WAYS.length].clear()
      }
      if (part >= 1 && !to) return
      const old = places[from - WAYS.length]
      const now = places[to - WAYS.length]
      for (let i = 0; i < n; i++) {
        const l = left[i]
        const r = right[i]
        if (now) {
          const fill = part < 0 ? 1 + 2 * part : 1
          now.play(l * fill, r * fill)
          left[i] = now.left
          right[i] = now.right
        } else {
          const way = WAYS[to]
          left[i] = way[0] * l + way[1] * r
          right[i] = way[2] * l + way[3] * r
        }
        if (part >= 1) continue
        part = Math.min(1, part + step)
        let a, b
        if (old) {
          old.play(l, r)
          a = old.left
          b = old.right
        } else {
          const way = WAYS[from]
          a = way[0] * l + way[1] * r
          b = way[2] * l + way[3] * r
        }
        const heard = Math.max(0, part)
        left[i] = a + (left[i] - a) * heard
        right[i] = b + (right[i] - b) * heard
      }
    },
  }
}
