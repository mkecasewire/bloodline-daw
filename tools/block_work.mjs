// Counts the work of every block of 128 frames in WebAssembly instructions, which is the same on every computer.
// After building: node tools/block_work.mjs [--song demo|tracks] [--seconds 60] [--engine other.wasm]
// It plays a song, with an edit, a jump, a stop and a recording that is loaded meanwhile, and lists the ten dearest blocks and the
// functions that did most more in them than usual. dist/engine.wasm has no names for them. This makes one that has:
// blood build engine --cdylib --target wasm32-unknown-unknown --release --opt 2 --symbols -o out/named.wasm
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { Engine } from '../web/engine.js'
import { CHUNK, chunks, demoLoop, instantiate, lend, pull } from '../web/wasm.js'
import { largeSong } from './large_song.mjs'

const WORK = 'work'
// The id of a recording that no song here has.
const NEW = 999

/** The module with a counter for each function: `work0`, `work1` and so on. `names` says which is which. */
export function meter(bytes) {
  let at = 8
  const u32 = () => {
    let value = 0, shift = 0, byte
    do {
      byte = bytes[at++]
      value += (byte & 127) * 2 ** shift
      shift += 7
    } while (byte & 128)
    return value
  }
  const leb = (value) => {
    const out = []
    do {
      const byte = value % 128
      value = Math.floor(value / 128)
      out.push(value ? byte | 128 : byte)
    } while (value)
    return out
  }
  // A signed one needs a bit for its sign.
  const signed = (value) => {
    const out = []
    while (value >= 64) {
      out.push((value & 127) | 128)
      value >>= 7
    }
    return [...out, value]
  }
  const text = (value) => {
    const data = new TextEncoder().encode(value)
    return [...leb(data.length), ...data]
  }
  const words = () => {
    const length = u32()
    return new TextDecoder().decode(bytes.subarray(at, at += length))
  }

  const sections = []
  while (at < bytes.length) {
    const id = bytes[at++]
    const size = u32()
    sections.push({ id, from: at, to: at += size })
  }
  const section = (id) => sections.find((s) => s.id === id)
  const count = (id) => {
    const s = section(id)
    if (!s) return 0
    at = s.from
    return u32()
  }

  let imported = 0
  for (let left = count(2); left > 0; left--) {
    words()
    words()
    assert.equal(bytes[at++], 0, 'Only functions may be imported')
    u32()
    imported++
  }
  const types = count(1), functions = count(3), globals = count(6)
  const copy = imported + functions, fill = copy + 1

  const NOTHING = new Set([0x00, 0x01, 0x05, 0x0b, 0x0f, 0x1a, 0x1b])
  const LINE_ENDS = new Set([0x00, 0x02, 0x03, 0x04, 0x05, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f])
  function skip(op) {
    if (NOTHING.has(op) || (op >= 0x45 && op <= 0xc4) || op === 0xd1) return
    if ((op >= 0x02 && op <= 0x04) || op === 0x0c || op === 0x0d || op === 0x10 || (op >= 0x20 && op <= 0x26) || op === 0x3f || op === 0x40 ||
      op === 0x41 || op === 0x42 || op === 0xd0 || op === 0xd2) u32()
    else if (op === 0x0e) for (let left = u32() + 1; left > 0; left--) u32()
    else if (op === 0x11 || (op >= 0x28 && op <= 0x3e)) u32(), u32()
    else if (op === 0x1c) for (let left = u32(); left > 0; left--) u32()
    else if (op === 0x43) at += 4
    else if (op === 0x44) at += 8
    else if (op === 0xfd) {
      const sub = u32()
      if (sub <= 11 || sub === 92 || sub === 93) u32(), u32()
      else if (sub === 12 || sub === 13) at += 16
      else if (sub >= 21 && sub <= 34) at++
      else if (sub >= 84 && sub <= 91) u32(), u32(), at++
    } else throw Error(`Instruction ${op.toString(16)} is not known here`)
  }

  const add = (counter, value) => [0x23, ...leb(counter), 0x42, ...signed(value), 0x7c, 0x24, ...leb(counter)]
  function body(counter) {
    const size = u32()
    const end = at + size
    const parts = []
    const start = at
    for (let left = u32(); left > 0; left--) u32(), at++
    parts.push(bytes.subarray(start, at))
    let from = at, done = 0, line = []
    const flush = () => {
      line.push(bytes.subarray(from, at))
      if (done) parts.push(add(counter, done))
      parts.push(...line)
      from = at
      done = 0
      line = []
    }
    while (at < end) {
      const before = at
      const op = bytes[at++]
      done++
      if (op === 0xfc) {
        const sub = u32()
        if (sub === 8) {
          // memory.init copies one 513-byte measured Room block.
          u32()
          u32()
          done += 513 >> 4
        } else if (sub === 10 || sub === 11) {
          line.push(bytes.subarray(from, before), [0x10, ...leb(sub === 10 ? copy : fill)])
          at += sub === 10 ? 2 : 1
          from = at
        } else assert(sub < 8, 'Not known here')
        continue
      }
      skip(op)
      if (LINE_ENDS.has(op)) flush()
    }
    assert.equal(at, end)
    return parts
  }
  // Copying and filling count one for each 16 bytes.
  const bulk = (counter, ...how) => [[0, 0x23, ...leb(counter), 0x20, 2, 0x41, 4, 0x76, 0xad, 0x7c, 0x24, ...leb(counter),
    0x20, 0, 0x20, 1, 0x20, 2, 0xfc, ...how, 0x0b]]

  const joined = (parts) => Buffer.concat(parts.map((part) => Buffer.from(part)))
  const code = []
  count(10)
  for (let i = 0; i < functions; i++) code.push(body(globals + i))
  code.push(bulk(globals + functions, 10, 0, 0), bulk(globals + functions + 1, 11, 0))

  const more = (id, extra, rows) => {
    const s = section(id)
    const before = count(id)
    return [Buffer.from(leb(before + rows)), bytes.subarray(at, s.to), Buffer.from(extra)]
  }
  const all = Array.from({ length: functions + 2 }, (_, i) => i)
  const made = {
    1: more(1, [0x60, 3, 0x7f, 0x7f, 0x7f, 0], 1),
    3: more(3, [...leb(types), ...leb(types)], 2),
    6: more(6, all.flatMap(() => [0x7e, 1, 0x42, 0, 0x0b]), functions + 2),
    7: more(7, all.flatMap((i) => [...text(WORK + i), 3, ...leb(globals + i)]), functions + 2),
    10: [Buffer.from(leb(functions + 2)), ...code.map((parts) => {
      const whole = joined(parts)
      return Buffer.concat([Buffer.from(leb(whole.length)), whole])
    })],
  }
  const out = [bytes.subarray(0, 8)]
  for (const { id, from, to } of sections) {
    const data = made[id] ? joined(made[id]) : bytes.subarray(from, to)
    out.push([id, ...leb(data.length)], data)
  }

  const names = all.map((i) => 'function ' + i)
  names.push(...names.splice(functions).map((_, i) => ['copy', 'fill'][i]))
  for (const s of sections.filter(({ id }) => id === 0)) {
    at = s.from
    if (words() !== 'name') continue
    while (at < s.to) {
      const id = bytes[at++]
      const size = u32()
      const end = at + size
      if (id === 1) for (let left = u32(); left > 0; left--) {
        const index = u32()
        const name = words()
        if (index >= imported) names[index - imported] = name
      }
      at = end
    }
  }
  return { bytes: joined(out), names }
}

/** Reads the counters of an instance of a metered module, by function. */
export function counters(x, names) {
  const globals = names.map((_, i) => x[WORK + i])
  return () => Float64Array.from(globals, (g) => Number(g.value))
}

const RATE = 48000, BLOCK = 128
const encode = (value) => new TextEncoder().encode(JSON.stringify(value))
const decode = (bytes) => JSON.parse(new TextDecoder().decode(bytes))

/**
 * What a song needs to play: its samples by id and its plan. `edited` is the plan after a clip has moved, as after an edit.
 * `tracks` has 40 tracks with instruments, effects, sends and automation.
 */
export async function song(dist, name) {
  const app = readFileSync(join(dist, 'app.wasm'))
  const x = instantiate(new WebAssembly.Module(app))
  const h = x.open_surface(1440, 900, 0)
  assert(h)
  const samples = new Map()
  const add = (title, rate, channels) => {
    const id = lend(x, [new TextEncoder().encode(title)], (p, n) => x.app_import_begin(h, p, n, rate, channels.length, channels[0].length))
    assert(id)
    for (const { parts: [l, r = l] } of chunks(channels)) assert(lend(x, [l, r], (...at) => x.app_import_feed(h, id, ...at)))
    samples.set(id, channels)
    return id
  }
  const load = (saved) => assert(lend(x, [encode(saved)], (p, n) => x.app_load(h, p, n)), 'The app refused the song')
  const plan = () => pull(x, Float64Array, (p, n) => x.app_plan(h, 0, p, n))

  if (name === 'demo') {
    const source = instantiate(new WebAssembly.Module(readFileSync(join(dist, 'engine.wasm'))))
    const ids = ['Drums', 'Bass', 'Chords', 'Lead'].map((title, i) => add(title, RATE, demoLoop(source, i, 112, RATE)))
    assert(lend(x, [Uint32Array.from(ids)], (p, n) => x.app_demo(h, p, n)))
  } else {
    const large = await largeSong(app)
    for (const [id, { channels }] of large.samples) samples.set(id, channels)
    const saved = decode(large.json)
    const { project } = saved
    const kept = new Set(project.tracks.filter((t) => t.kind === 0).slice(0, 40).map((t) => t.id))
    project.tracks = project.tracks.filter((t) => t.kind !== 0 || kept.has(t.id))
    project.clips = project.clips.filter((c) => kept.has(c.track))
    load(saved)
  }
  const first = plan()
  const saved = decode(pull(x, Uint8Array, (p, n) => x.app_save(h, p, n)))
  saved.project.clips.at(-1).start += 1
  load(saved)
  return { samples, plan: first, edited: plan() }
}

/** An engine of this module, which has just started a song. `before` gets it when it still rests. */
export function start(module, { samples, plan }, before = () => {}) {
  const engine = new Engine(module, RATE)
  for (const [id, channels] of samples) {
    assert(engine.begin(id, channels.length, channels[0].length))
    for (const { at, parts } of chunks(channels)) assert(engine.write(id, at, parts))
  }
  assert.equal(engine.plan(plan), 0)
  before(engine)
  assert(engine.x.bl_play(engine.handle, 0))
  return engine
}

const sum = (values) => values.reduce((a, b) => a + b, 0)
const byWork = (rows) => [...rows].sort((a, b) => a.work - b.work)

/**
 * Plays `seconds` of a song. Each block of the result has its place, what was asked before it, as the audio thread does, and its
 * work: all of it and by function.
 */
export function play({ bytes, names }, music, seconds) {
  const engine = start(new WebAssembly.Module(bytes), music)
  const { x, handle } = engine
  const read = counters(x, names)
  const blocks = Math.floor(seconds * RATE / BLOCK)
  const asked = new Map()
  const ask = (part, what, act) => asked.set(Math.floor(blocks * part), [what, act])
  ask(0.3, 'edit', () => assert.equal(engine.plan(music.edited), 0))
  ask(0.5, 'jump', () => assert(x.bl_seek(handle, seconds / 4)))
  ask(0.8, 'stop', () => assert(x.bl_stop(handle)))
  ask(0.85, 'play', () => assert(x.bl_play(handle, seconds / 2)))
  // A recording arrives in pieces, one in each block, as when a file is dropped on a song that plays.
  const wave = Float32Array.from({ length: 10 * CHUNK }, (_, i) => Math.sin(i / 20))
  const from = Math.floor(blocks * 0.6)
  asked.set(from, ['new recording', () => assert(engine.begin(NEW, 2, wave.length))])
  for (let k = 0; k < 10; k++) {
    const part = wave.subarray(k * CHUNK, (k + 1) * CHUNK)
    asked.set(from + 1 + k, ['piece of a recording', () => assert(engine.write(NEW, k * CHUNK, [part, part]))])
  }
  const rows = []
  let before = read()
  for (let i = 0; i < blocks; i++) {
    const place = x.bl_position(handle)
    const [what, act] = asked.get(i) ?? ['']
    act?.()
    x.bl_room_step(handle)
    engine.render(BLOCK, true)
    const after = read()
    const parts = after.map((value, k) => value - before[k])
    before = after
    rows.push({ block: i, place, what, work: sum(parts), parts })
  }
  x.bl_close(handle)
  return rows
}

/** The work of the block in the middle, and the dearest blocks. */
export function dearest(rows, count = 10) {
  const sorted = byWork(rows)
  return { middle: sorted[sorted.length >> 1], blocks: sorted.slice(-count).reverse() }
}

async function main() {
  const dist = fileURLToPath(new URL('../dist/', import.meta.url))
  const { values } = parseArgs({ options: { song: { type: 'string' }, seconds: { type: 'string', default: '60' }, engine: { type: 'string', default: join(dist, 'engine.wasm') } } })
  const metered = meter(readFileSync(values.engine))
  const short = (name) => name.replace(/^blood\$.*?_(?=[a-z_]+\.)/, '').replace(/\$[0-9a-f]+$/, '')
  for (const name of values.song ? [values.song] : ['demo', 'tracks']) {
    const { middle, blocks } = dearest(play(metered, await song(dist, name), Number(values.seconds)))
    console.log(`${name}: ${middle.work.toLocaleString('en')} instructions in the block in the middle`)
    for (const { place, what, work, parts } of blocks) {
      const most = [...parts].map((value, k) => [value - middle.parts[k], k]).sort((a, b) => b[0] - a[0]).slice(0, 4)
      console.log(`  ${(work / middle.work).toFixed(2)}x at ${place.toFixed(2)} s ${what && `(${what})`} ${most.map(([value, k]) => `${short(metered.names[k])} +${value}`).join(', ')}`)
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
