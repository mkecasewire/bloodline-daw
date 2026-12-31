// The way to the speakers of all that is heard without the engine: previews of files and sounds, the album and the set list.
// It evens out the room as `web/room.js` does for the song. Only the page's own output has it: a file is made without one.
const FADE_S = 0.02

// The bands of left and right as in `roomBands`, or null.
let sides = null
// Of the output in use: its context, where the sounds go in, and the part that is heard.
let ears = null

function way({ context, input }) {
  const gain = context.createGain()
  gain.connect(context.destination)
  if (!sides) {
    input.connect(gain)
    return { gain, first: gain }
  }
  const split = context.createChannelSplitter(2)
  const merge = context.createChannelMerger(2)
  input.connect(split)
  sides.forEach((bands, side) => {
    const filters = bands.map(([hz, db, q]) => {
      const filter = context.createBiquadFilter()
      filter.type = 'peaking'
      filter.frequency.value = hz
      filter.gain.value = db
      filter.Q.value = q
      return filter
    })
    if (!filters.length) return split.connect(merge, side, side)
    split.connect(filters[0], side)
    filters.forEach((filter, i) => (filters[i + 1] ? filter.connect(filters[i + 1]) : filter.connect(merge, 0, side)))
  })
  merge.connect(gain)
  return { gain, first: split }
}

/** Where to connect a sound that only the person at this computer hears, instead of to `context.destination`. */
export function toEars(context) {
  if (typeof AudioContext !== 'function' || !(context instanceof AudioContext)) return context.destination
  if (ears?.context !== context) {
    const input = context.createGain()
    input.channelCount = 2
    input.channelCountMode = 'explicit'
    ears = { context, input }
    ears.way = way(ears)
  }
  return ears.input
}

/** Evens out the room with the bands of `roomBands`, or not at all for null. What sounds now changes softly. */
export function evenPreviews(bands) {
  sides = bands
  if (!ears) return
  const { context, input, way: old } = ears
  const now = context.currentTime
  const next = (ears.way = way(ears))
  next.gain.gain.setValueAtTime(0, now)
  next.gain.gain.setTargetAtTime(1, now, FADE_S / 4)
  old.gain.gain.setTargetAtTime(0, now, FADE_S / 4)
  setTimeout(() => {
    input.disconnect(old.first)
    old.gain.disconnect()
  }, 20 * 1000 * FADE_S)
}
