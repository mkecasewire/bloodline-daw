// The instruments of blood-sound. They are in `families.wasm`, a module of their own beside engine.wasm, which can also be kept
// for offline use. See "Loaded when a song uses them" in docs/architecture.md.

// The kinds from `BS_PIANOS` to `BS_DRUMS` in catalog/bloodsound.blood.
const FIRST = 142
const LAST = 149
const TRACK_WORDS = 6
const DEVICE_WORDS = 6
// The numbers of bloodsound/ask.blood that are used here.
const PRESS = 1, CLOSE = 101, RENDER = 102, TABLES = 104, DROP_TABLES = 105, WAIT = 106, CANCEL = 107, STEP = 108, FINISH = 109

/** Whether an instrument of a whole plan is one of them. */
export function usesFamilies(plan) {
  return findFamilies(plan)
}

function findFamilies(plan, tracks) {
  const first = 20 + plan[8] * TRACK_WORDS
  for (let i = 0; i < plan[9]; i++) {
    const at = first + i * DEVICE_WORDS
    const kind = plan[at + 3]
    if (!(kind >= FIRST && kind <= LAST)) continue
    if (!tracks) return true
    tracks.add(plan[20 + plan[at + 1] * TRACK_WORDS])
  }
  return !!tracks?.size
}

/** The ids in the song, before the audio thread takes ownership of the plan. */
export function familyTracks(plan) {
  const tracks = new Set()
  findFamilies(plan, tracks)
  return [...tracks]
}

/**
 * The bytes of engine.wasm with those of families.wasm in a section that browsers skip. So everything that gets the bytes of the
 * engine, like the workers for exports, has both, and `familiesIn` finds the second.
 */
export function withFamilies(engine, families) {
  return section(engine, 'families', families)
}

// The choice travels only with this export, including its stem workers. Never put these bytes in the shared cache.
export function withoutFamilies(engine) {
  return section(engine, 'omit-families', new ArrayBuffer(0))
}

function section(engine, key, data) {
  const name = new TextEncoder().encode(key)
  let rest = 1 + name.length + data.byteLength
  const size = []
  do {
    size.push((rest & 127) | (rest > 127 ? 128 : 0))
    rest >>>= 7
  } while (rest)
  const head = [0, ...size, name.length, ...name]
  const all = new Uint8Array(engine.byteLength + head.length + data.byteLength)
  all.set(new Uint8Array(engine))
  all.set(head, engine.byteLength)
  all.set(new Uint8Array(data), engine.byteLength + head.length)
  return all.buffer
}

// What was compiled for an engine, for the next instance of it.
const compiled = new WeakMap()

/** The compiled families.wasm that the bytes of an engine brought along, if any. */
export function familiesIn(engine) {
  if (!compiled.has(engine)) {
    const [bytes] = WebAssembly.Module.customSections(engine, 'families')
    compiled.set(engine, bytes && new WebAssembly.Module(bytes))
  }
  return compiled.get(engine)
}

/** Lets the engine with the exports `x` play the instruments of the compiled families.wasm, from the next whole plan on. */
export function joinFamilies(x, families) {
  const other = new WebAssembly.Instance(families, {}).exports
  other.__wasm_call_ctors()
  // The last place is the one that `synth/family.blood` calls; see `openDoor` in tools/build.mjs.
  x.families.set(x.families.length - 1, other.family_ask)
}

// Handles cross the border as the bits of a double.
const box = new DataView(new ArrayBuffer(8))
const bits = (x) => (box.setFloat64(0, x), box.getBigUint64(0))
const double = (x) => (box.setBigUint64(0, x), box.getFloat64(0))

/** A player of families.wasm, apart from any engine. `each(step)` is called for every step that prepares it and does it. 0n if there is no such instrument. */
export function preparePlayer(ask, kind, index, rate, each = (step) => step()) {
  const tables = bits(ask(0n, TABLES, kind, index, rate)), waiting = bits(ask(0n, WAIT, 0, 0, 0))
  let more = true
  while (more) each(() => (more = ask(waiting, STEP, double(tables), 0, 0) === 1))
  const player = bits(ask(waiting, FINISH, 0, 0, 0))
  if (!player) ask(waiting, CANCEL, 0, 0, 0)
  ask(tables, DROP_TABLES, 0, 0, 0)
  return player
}

/** Lets go of a player. */
export const closePlayer = (ask, player) => ask(player, CLOSE, 0, 0, 0)

/** Runs what every instrument runs while it is prepared and when it plays. Answers how many there are. */
export function heatFamilies(module, rate) {
  const { exports } = new WebAssembly.Instance(module, {})
  exports.__wasm_call_ctors()
  const ask = exports.family_ask
  let count = 0
  for (let kind = FIRST; kind < LAST; kind++) {
    for (let index = 0, player; (player = preparePlayer(ask, kind, index, rate)); index++) {
      ask(player, PRESS, 60, 60, 0.8)
      for (let block = 0; block < 8; block++) ask(player, RENDER, 128, 0, 0)
      closePlayer(ask, player)
      count++
    }
  }
  return count
}
