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
 * engine, like the workers for exports, has both, and `createFamilies` finds the second.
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

// What `synth/family.blood` asks; see `bloodsound/ask.blood`.
const OPEN = 100
const CLOSE = 101
const RENDER = 102
const LEFT = 103
const RIGHT = 104
const ROOM = 4096

/** What an instance of engine.wasm calls. Until the other module is there, its instruments cannot be opened and stay silent. */
export function createFamilies(module) {
  let x, left, right, leftAt, rightAt
  // The engine knows an instrument by its place here. The first is none.
  const handles = [0n]

  function use(other) {
    if (x) return
    x = new WebAssembly.Instance(other, {}).exports
    x.__wasm_call_ctors()
    leftAt = x.blood_alloc(ROOM * 4, 16) >>> 0
    rightAt = x.blood_alloc(ROOM * 4, 16) >>> 0
  }

  function inside() {
    if (!compiled.has(module)) {
      const [bytes] = WebAssembly.Module.customSections(module, 'families')
      compiled.set(module, bytes && new WebAssembly.Module(bytes))
    }
    return compiled.get(module)
  }

  function open(kind, rate) {
    if (!x && inside()) use(inside())
    const handle = x ? x.family_open(kind, rate) : 0n
    if (!handle) return 0
    const free = handles.indexOf(0n, 1)
    if (free < 0) return handles.push(handle) - 1
    handles[free] = handle
    return free
  }

  function render(handle, frames) {
    if (frames > ROOM || !x.family_render(handle, leftAt, frames, rightAt, frames)) return 0
    // A memory that grows gets another buffer.
    if (left?.buffer !== x.memory.buffer) {
      left = new Float32Array(x.memory.buffer, leftAt, ROOM)
      right = new Float32Array(x.memory.buffer, rightAt, ROOM)
    }
    return 1
  }

  return {
    /** The imports of engine.wasm. Each module has a memory of its own, so the sound goes over sample by sample. */
    env: {
      family_ask(far, what, a, b, c) {
        if (what === LEFT) return left[a]
        if (what === RIGHT) return right[a]
        if (what === OPEN) return open(a, b)
        const handle = handles[far]
        if (!handle) return 0
        if (what === RENDER) return render(handle, a)
        if (what !== CLOSE) return x.family_ask(handle, what, a, b, c)
        handles[far] = 0n
        return x.family_close(handle)
      },
    },
    /** Gives it the compiled families.wasm. The next whole plan gets its instruments. */
    use,
    /** Whether the instruments can play. */
    ready: () => !!(x || inside()),
  }
}
