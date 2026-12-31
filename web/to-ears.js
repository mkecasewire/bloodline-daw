// The way to the speakers of all that is heard without the engine: previews of files and sounds, the album and the set list.
// It evens out the room as `web/room.js` does for the song, and ends in the guard of `web/guard.js`. Only the page's own output has it: a file is made without one.
const FADE_S = 0.02

// The bands of left and right as in `roomBands`, or null.
let sides = null
// Of the output in use: its context, where the sounds go in, and the part that is heard.
let ears = null
// Whether a sound that is far too loud fades out, and what hears that it did.
let guarded = true
let onTooLoud = () => {}
let onMissing = () => {}

function way({ context, input, last }) {
  const gain = context.createGain()
  gain.connect(last)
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

/** Joins the last part to the speakers: through the guard, or directly if nobody wants one. A sound that should pass a guard and has none stays silent. */
function join(ears) {
  const { context, last, node } = ears
  last.disconnect()
  if (node) last.connect(node)
  else if (!guarded) last.connect(context.destination)
  if (ears.failed && guarded && !ears.told) {
    ears.told = true
    onMissing()
  }
}

/** Gets the guard from the browser. */
async function guard(mine) {
  const { context } = mine
  try {
    await context.audioWorklet.addModule(new URL('./guard-worklet.js', import.meta.url))
    const node = new AudioWorkletNode(context, 'bloodline-preview-guard', { channelCount: 2, channelCountMode: 'explicit', outputChannelCount: [2] })
    node.port.onmessage = () => guarded && onTooLoud()
    node.port.postMessage(guarded)
    node.connect(context.destination)
    mine.node = node
  } catch (error) {
    // Another output took its place meanwhile and gets a guard of its own.
    if (ears !== mine) return
    console.warn('Previews have no guard against loud noise:', error)
    mine.failed = true
  }
  mine.ready = null
  join(mine)
}

/** Whether a preview that is far too loud fades out. `heard` is called when one did, and `missing` when previews stay silent because the browser
 * could not load the guard. */
export function guardPreviews(on, heard = onTooLoud, missing = onMissing) {
  guarded = on
  onTooLoud = heard
  onMissing = missing
  if (!ears) return
  ears.node?.port.postMessage(on)
  join(ears)
}

/** Gets an output ready for `toEars`, so that its guard is there before the first sound. */
export function prepareEars(context) {
  if (typeof AudioContext !== 'function' || !(context instanceof AudioContext) || ears?.context === context) return
  const input = context.createGain()
  input.channelCount = 2
  input.channelCountMode = 'explicit'
  const current = (ears = { context, input, last: context.createGain() })
  current.way = way(current)
  join(current)
  const pending = guard(current).finally(() => {
    if (current.ready === pending) current.ready = null
  })
  current.ready = current.failed || current.node ? null : pending
}

/** What to wait for before a sound begins, or it would lose its beginning; null once the guard is there or cannot be had. */
export function earsReady(context) {
  prepareEars(context)
  return ears?.context === context ? ears.ready : null
}

/** Where to connect a sound that only the person at this computer hears, instead of to `context.destination`. To be asked for each
 * new sound, because that ends the silence after one that was far too loud. */
export function toEars(context) {
  prepareEars(context)
  if (ears?.context !== context) return context.destination
  ears.node?.port.postMessage('goOn')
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
