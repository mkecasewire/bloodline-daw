// What the ears get instead of the mix: mono, one side, or the difference. It changes only what the speakers play, so an
// export or a recording of the song never has it. The places are those of `EARS` in app/meter_view.blood.

// For each way: how much of left and right goes to the left ear, then to the right ear.
const WAYS = [
  [1, 0, 0, 1],
  [0.5, 0.5, 0.5, 0.5],
  [1, 0, 1, 0],
  [0, 1, 0, 1],
  [0.5, -0.5, 0.5, -0.5],
]

export function createEars() {
  let from = WAYS[0]
  let to = WAYS[0]
  return {
    /** Stereo for a way that there is not. */
    set(way) {
      to = WAYS[way] ?? WAYS[0]
    },

    /** Changes a block in place. A new way fades in over one block, so that nothing clicks. */
    apply(left, right) {
      if (from === WAYS[0] && to === WAYS[0]) return
      const n = left.length
      const [a, b, c, d] = from
      const [a2, b2, c2, d2] = to
      for (let i = 0; i < n; i++) {
        const t = (i + 1) / n
        const l = left[i]
        const r = right[i]
        left[i] = (a + (a2 - a) * t) * l + (b + (b2 - b) * t) * r
        right[i] = (c + (c2 - c) * t) * l + (d + (d2 - d) * t) * r
      }
      from = to
    },
  }
}
