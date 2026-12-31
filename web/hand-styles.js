// The playing style of notes that are played by hand. See "Playing styles" in docs/architecture.md.

// How long a key switch is down, and after how long without a key the style is sent again: something else may have played the instrument.
const SWITCH_MS = 20, REST_MS = 1000

/**
 * `read(track)` gives the text of `app_hand_style`, `playing()` says whether the song plays, `key(track, pitch, velocity, on)` presses a
 * key switch, and `moves(track, list)` moves controllers and the program, each a number and a value by turns.
 */
export function createHandStyles({ read, playing, key, moves, now = () => performance.now(), later = setTimeout }) {
  // Track to what it was sent last, when a key was pressed there, and the switches that are held.
  const last = new Map()
  // Track and pitch to the key that was pressed for them on a channel of its own.
  const placed = new Map()

  return {
    /** Sends the style in front of a key, if the instrument may have another one. */
    before(track) {
      const text = read(track)
      const old = last.get(track)
      if (!text && !old) return
      const same = old?.text === text && !playing() && now() - old.at < REST_MS
      if (same) {
        old.at = now()
        return
      }
      for (const pitch of old?.held ?? []) key(track, pitch, 0, false)
      if (!text) return last.delete(track)
      const style = JSON.parse(text)
      const channel = 1024 * style.channel
      const pressed = style.keys.map((pitch) => pitch + channel)
      last.set(track, { text, at: now(), channel, held: style.held ? pressed : [] })
      if (style.moves.length) moves(track, style.moves.map((x, i) => (i % 2 ? x : x + channel / 2)))
      for (const pitch of pressed) key(track, pitch, 1, true)
      if (!style.held && pressed.length) later(() => pressed.forEach((pitch) => key(track, pitch, 0, false)), SWITCH_MS)
    },

    /** The key for a synth outside, with the channel of the style. It ends where it began. */
    place(track, pitch, on) {
      const name = `${track} ${pitch}`
      if (on) placed.set(name, pitch + (last.get(track)?.channel ?? 0))
      const found = placed.get(name) ?? pitch
      if (!on) placed.delete(name)
      return found
    },
  }
}
