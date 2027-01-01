// The instruments of blood-sound. They are in `families.wasm`, a module of their own beside engine.wasm, which only songs that use
// them load. See "Loaded when a song uses them" in docs/architecture.md.

// The kinds from `BS_PIANOS` to `BS_DRUMS` in catalog/bloodsound.blood.
const FIRST = 142
const LAST = 149
const TRACK_WORDS = 6
const DEVICE_WORDS = 6

/** Whether an instrument of a whole plan is one of them. */
export function usesFamilies(plan) {
  const first = 20 + plan[8] * TRACK_WORDS
  for (let i = 0; i < plan[9]; i++) {
    const kind = plan[first + i * DEVICE_WORDS + 3]
    if (kind >= FIRST && kind <= LAST) return true
  }
  return false
}

/**
 * The bytes of engine.wasm with those of families.wasm in a section that browsers skip. So everything that gets the bytes of the
 * engine, like the workers for exports, has both, and `familiesIn` finds the second.
 */
export function withFamilies(engine, families) {
  const name = new TextEncoder().encode('families')
  let rest = 1 + name.length + families.byteLength
  const size = []
  do {
    size.push((rest & 127) | (rest > 127 ? 128 : 0))
    rest >>>= 7
  } while (rest)
  const head = [0, ...size, name.length, ...name]
  const all = new Uint8Array(engine.byteLength + head.length + families.byteLength)
  all.set(new Uint8Array(engine))
  all.set(head, engine.byteLength)
  all.set(new Uint8Array(families), engine.byteLength + head.length)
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
