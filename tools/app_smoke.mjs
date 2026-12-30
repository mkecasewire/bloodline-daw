// Runs dist/app.wasm without a browser: imports, demo, drawing and the plan. Prints the time per frame while playing.
// Usage: node tools/app_smoke.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const WIDTH = 1440, HEIGHT = 900, HEADER_WORDS = 32
const module = await WebAssembly.compile(await readFile(new URL('../dist/app.wasm', import.meta.url)))
assert.equal(WebAssembly.Module.imports(module).length, 0, 'app.wasm has imports')
const x = new WebAssembly.Instance(module, {}).exports
x.__wasm_call_ctors()

// Calls `use` with a pointer to a copy of `data`, and returns what is in that memory afterwards.
function lend(data, use) {
  if (!data.length) return { result: use(0, 0), after: data }
  const ptr = x.blood_alloc(data.byteLength, 16) >>> 0
  assert(ptr, 'out of memory')
  new data.constructor(x.memory.buffer, ptr, data.length).set(data)
  const result = use(ptr, data.length)
  const after = new data.constructor(x.memory.buffer, ptr, data.length).slice()
  x.blood_free(ptr, data.byteLength)
  return { result, after }
}

function pull(Type, read) {
  const need = read(0, 0) >>> 0
  const { result, after } = lend(new Type(need), read)
  assert.equal(result >>> 0, need)
  return after
}

const app = x.open_surface(WIDTH, HEIGHT, 0)
assert(app, 'open_surface failed')
const header = x.blood_alloc(HEADER_WORDS * 4, 16) >>> 0
let now = 0n
function step(kind = 0, mods = 0, a = 0, b = 0) {
  now += 16_666_667n
  assert(x.step_surface(app, now, kind, mods, a, b, header, HEADER_WORDS), 'step_surface failed')
}

function sample(name, seconds, rate = 48000) {
  const wave = Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => Math.sin(i * 0.05) * Math.exp(-(i % 12000) / 3000))
  const id = lend(new TextEncoder().encode(name), (p, n) => x.app_import_begin(app, p, n, rate, 2, wave.length)).result
  assert(id, 'app_import_begin failed')
  for (let at = 0; at < wave.length; at += 16384) {
    lend(wave.slice(at, at + 16384), (p, n) => assert(x.app_import_feed(app, id, p, n, p, n)))
  }
  return id
}

function plan() {
  const words = pull(Float64Array, (p, n) => x.app_plan(app, 0, p, n))
  const [version, bpm, beats, , , from, to, , tracks] = words
  const clips = words[15]
  assert.equal(version, 2)
  assert.ok(words[13] > 0)
  assert.equal(words[14], 1)
  const small = pull(Float64Array, (p, n) => x.app_plan(app, words[13], p, n))
  assert.equal(small.length, 20 + tracks * 6)
  assert.equal(small[14], 0)
  assert.equal(small[15], 0)
  assert.equal(words.length, 20 + tracks * 7 + clips * 9)
  assert(words.every(Number.isFinite) && bpm > 0 && beats > 0 && from < to)
  for (let i = 20 + tracks * 6; i < words.length - tracks; i += 9) {
    const [track, id, start, offset, length, , fadeIn, fadeOut] = words.subarray(i, i + 9)
    assert(track < tracks && id > 0 && start >= 0 && offset >= 0 && length > 0 && fadeIn + fadeOut <= length + 1e-6)
  }
  return { bpm, tracks, clips }
}

step()
assert.deepEqual(plan(), { bpm: 120, tracks: 0, clips: 0 })
const before = x.app_revision(app)
assert(x.app_import_end(app, sample('Imported', 3), 400, 200))
assert.notEqual(x.app_revision(app), before)
assert.deepEqual(plan(), { bpm: 120, tracks: 1, clips: 1 })

const bar = (60 / 112) * 4
const loops = [sample('Drums', 2 * bar), sample('Bass', 4 * bar), sample('Chords', 4 * bar), sample('Lead', 4 * bar)]
lend(Uint32Array.from(loops), (p, n) => assert(x.app_demo(app, p, n)))
const demo = plan()
assert.equal(demo.bpm, 112)
assert.equal(demo.tracks, 4)

// Eight tracks, drawn while the playhead and the meters move.
const saved = JSON.parse(new TextDecoder().decode(pull(Uint8Array, (p, n) => x.app_save(app, p, n))))
const { project } = saved
for (const track of project.tracks.slice()) {
  const id = project.next_id++
  project.tracks.push({ ...track, id, name: `${track.name} 2` })
  for (const clip of project.clips.filter((c) => c.track === track.id)) project.clips.push({ ...clip, id: project.next_id++, track: id })
}
lend(new TextEncoder().encode(JSON.stringify(saved)), (p, n) => assert(x.app_load(app, p, n)))
assert.equal(plan().tracks, 8)
step()
step(7, 0, 32)
assert.equal(x.app_effect(app), 1)
assert.equal(x.app_effect_arg(app), 0)
assert.equal(x.app_effect(app), 0)

const peaks = new Float32Array(18)
function frames(count, change) {
  const times = []
  for (let i = 0; i < count; i++) {
    lend(peaks.map(() => Math.random()), (p, n) => x.app_meters(app, p, n))
    change?.(i)
    const start = performance.now()
    step()
    times.push(performance.now() - start)
  }
  times.sort((a, b) => a - b)
  return `median ${times[count >> 1].toFixed(2)} ms, 95th percentile ${times[Math.floor(count * 0.95)].toFixed(2)} ms`
}
// Selects the first drum loop, so the clip detail is drawn too. Pointer positions are in sixteenths of a pixel.
for (const kind of [3, 4, 5]) step(kind, 0, 376 * 16, 105 * 16)
frames(60)
console.log(`playing, 8 tracks, ${plan().clips} clips: ${frames(300)}`)
console.log(`playing and scrolling:          ${frames(300, (i) => x.app_wheel(app, 600, 300, i % 2 ? 40 : -39, 0, 0))}`)
assert(x.close_surface(app))
console.log('app.wasm works')
