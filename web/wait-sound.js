// Recording that waits for sound: each piece that is loud enough becomes a recording of its own, and the next one is listened
// for before the last is stored. `web/recorder-worklet.js` finds where they begin and end; the app is app/wait_sound.blood.

/**
 * `recorder()` is that of the page. `heard(on)` tells the app that a piece begins or ends. `keep` stores what there is in case
 * the page is lost, as `rescue` of the store. `place(recording, last)` hands `{ rate, channels }` over to the app and stores it
 * with the song. It resolves to whether the song was saved with it, and rejects if it has no place there. The `last` one ends the
 * waiting, and has no frames if nothing was heard, or an `error`.
 */
export function createSoundWait({ recorder, heard, keep, place }) {
  let mine = null

  function listen() {
    const { use, quiet, mark } = mine
    const wait = mine
    mine.take = recorder().start(undefined, keep.piece, use, {
      wait: { mark, quiet },
      onBegin: () => heard(true),
      onEnd() {
        const { take } = wait
        heard(false)
        wait.stored = wait.stored.then(() => store(wait, take, false))
        try {
          listen()
        } catch (error) {
          wait.take = { stop: async () => ({ channels: [new Float32Array(0)], error }) }
          stop()
        }
      },
    })
  }

  /** Stores a piece. What a crash would bring back is let go only when all before it is safe. */
  async function store(wait, take, last) {
    const recording = await take.stop().catch((error) => ({ channels: [new Float32Array(0)], error }))
    const { channels, rate, startTime } = recording
    try {
      const saved = await place(recording, last)
      if (saved && !wait.failed) await keep.end(last ? undefined : Math.round(startTime * rate) + channels[0].length)
    } catch {
      wait.failed = true
      if (!last) stop()
    }
  }

  /** Ends the piece under way and the waiting. */
  function stop() {
    if (!mine) return
    const wait = mine
    mine = null
    // At once, so that it ends where it was asked to.
    wait.take.stop().catch(() => {})
    wait.stored = wait.stored.then(() => store(wait, wait.take, true))
    return wait.stored
  }

  return {
    /** Begins to listen to the channels in `use` for what is louder than `mark`. `info` is what the store keeps with it. */
    begin({ use, mark, quiet, rate, info }) {
      mine = { use, mark, quiet, take: null, stored: Promise.resolve(), failed: false }
      try {
        listen()
      } catch (error) {
        mine = null
        throw error
      }
      // Its pieces are apart by their frames. `waits` says so.
      keep.begin({ ...info, rate, played: 0, loop: null, waits: true })
    },
    active: () => !!mine,
    stop,
    mark(level) {
      if (!mine) return
      mine.mark = level
      recorder().mark(level)
    },
  }
}

/**
 * Puts pieces one after the other into one recording, each filled up with silence to the length of the longest, so that they
 * are takes of the same place. Each is a list of channels. Returns `{ channels, frames }`, the frames being those of one take.
 */
export function stackTakes(pieces) {
  const frames = Math.max(...pieces.map(([first]) => first.length))
  const count = Math.max(...pieces.map((piece) => piece.length))
  const channels = Array.from({ length: count }, (_, i) => {
    const whole = new Float32Array(frames * pieces.length)
    pieces.forEach((piece, k) => whole.set(piece[i] ?? piece[0], k * frames))
    return whole
  })
  return { channels, frames }
}
