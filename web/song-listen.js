// Hears a song of the list without opening it: its last export that is kept, or else its first seconds, made here.
import { convert, prepareEngine } from './audio.js'
import { Engine } from './engine.js'
import { createPreview } from './preview.js'
import { pieces } from './template-sound.js'
import { breathe, chunks, mixPlan, planNotes, planPlaces, planSeconds, pull } from './wasm.js'

/** How much is made of a song without an export, in seconds. */
export const FIRST_SECONDS = 20

/** Where the first clip or note of a plan begins, so that an empty bar before it is not what is heard. */
function firstSound(plan, places) {
  let first = Infinity
  for (const [start] of planNotes(plan)) first = Math.min(first, start)
  for (const clips of places.values()) for (const { start } of clips ?? []) first = Math.min(first, start)
  return first < Infinity ? Math.max(0, first) : 0
}

/**
 * The beginning of a saved `song` as `{ rate, channels }`, for `store.wholeSong`. Plugins and recordings that are missing are silent.
 * `x` are the exports of the app and `hidden` gives a fresh one, `load` puts a song into it.
 */
export async function beginning(song, { x, hidden, load, engine, rate, signal }) {
  const plan = hidden((app) => {
    if (!load(app, song.json)) throw Error('it cannot be read')
    const read = (name, Type, ...args) => pull(x, Type, (ptr, length) => x[name](app, ...args, ptr, length))
    for (const id of read('app_stretches', Uint32Array)) if (!song.samples.has(id)) x.app_stretch_drop(app, id)
    return mixPlan(read('app_plan', Float64Array, 0))
  })
  const end = planSeconds(plan)
  if (!(end > 0)) throw Error('it has no clips yet')
  const places = planPlaces(plan)
  const from = Math.min(firstSound(plan, places), end)
  const seconds = Math.min(FIRST_SECONDS, Math.max(1, end - from))
  for (const [id, clips] of places) {
    const sample = song.samples.get(id)
    if (!sample || (clips && !clips.some(({ start, dur }) => start < from + seconds && start + dur > from))) continue
    const { channels } = await convert(sample, rate)
    signal.throwIfAborted()
    if (!engine.begin(id, channels.length, channels[0].length)) throw Error('it has too much audio')
    for (const { at, parts } of chunks(channels)) engine.write(id, at, parts)
    await breathe()
    signal.throwIfAborted()
  }
  await prepareEngine(engine, plan)
  signal.throwIfAborted()
  const out = [0, 1].map(() => new Float32Array(Math.round(seconds * rate)))
  let at = 0
  for (const piece of pieces(engine, { plan, from, seconds }, rate)) {
    piece.forEach((data, side) => out[side].set(data, at))
    at += piece[0].length
    await breathe()
    signal.throwIfAborted()
  }
  return { rate, channels: out }
}

/**
 * `exports(id)` lists the kept exports of a song, the newest first, and `decode` reads a file. `read(id)` gives a saved song.
 * `heard(id, on)` tells the app, which answers false when it wants silence. `engine()` gives the compiled engine. The rest is for `beginning`.
 */
export function createSongListen({ context, exports, decode, read, x, hidden, load, engine, heard, report, preview = createPreview }) {
  let now = 0
  let job = null

  async function sound(id) {
    const { signal } = job
    const [last] = await exports(id).catch(() => [])
    signal.throwIfAborted()
    // One that cannot be read any more is as good as none.
    const file = last && await decode(last.file).catch(() => null)
    signal.throwIfAborted()
    if (file) return file
    const song = await read(id)
    signal.throwIfAborted()
    if (!song) throw Error('it is no longer there')
    const rate = context().sampleRate
    const module = await engine()
    signal.throwIfAborted()
    return beginning(song, { x: x(), hidden, load, engine: new Engine(module, rate), rate, signal })
  }

  const player = preview({
    context,
    store: { sample: sound },
    report: (text) => report(text.replace('Could not preview this file', 'The song cannot be heard')),
    onState(id, _, on) {
      if (id !== now) return
      if (!on) now = 0
      if (!heard(id, on) && on) stop()
    },
  })

  function stop() {
    now = 0
    job?.abort()
    player.select(0)
  }

  return {
    stop,
    /** Plays the song with this number, or nothing for 0. */
    hear(id) {
      stop()
      if (!id) return
      job = new AbortController()
      now = id
      player.select(id)
      return player.play()
    },
  }
}
