// Tells the page what the open Hold plays, on the audio thread, each time that changes. See `bl_held_notes`.

/** Looks this often in a second. */
const LOOKS = 30

/** `read(place)` gives the numbers of the Hold at a place, or null; `tell(message)` sends them to the page. */
export function createHeldNotes({ rate, read, tell }) {
  let place = -1
  let told = []
  let wait = 0
  return {
    /** Watches the Hold at this place, or none for −1. */
    watch(next) {
      place = next
      told = []
      wait = 0
    },
    look(frames) {
      if (place < 0 || (wait -= frames) > 0) return
      wait = rate / LOOKS
      const values = read(place)
      if (!values || (told.length && values.every((value, i) => value === told[i]))) return
      told = values.slice()
      tell({ type: 'held', place, values: told.slice() })
    },
  }
}
