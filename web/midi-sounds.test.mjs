// Imports a MIDI file with each of the 128 standard instruments into the real app and plays every part in the real engine.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Engine } from './engine.js'
import { instantiate, lend, pull } from './wasm.js'

const RATE = 24000
const wasm = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const engineModule = await wasm('engine')
const x = instantiate(await wasm('app'))
const h = x.open_surface(1440, 900, 0)
const read = (name, Type) => pull(x, Type, (ptr, length) => x[name](h, ptr, length))
const empty = read('app_save', Uint8Array)

const chunk = (name, bytes) => [...Buffer.from(name), 0, 0, bytes.length >> 8, bytes.length & 255, ...bytes]

/** A file with a track for each list of events, at 96 ticks to a beat. */
const midi = (tracks) => Uint8Array.from([...chunk('MThd', [0, 1, tracks.length >> 8, tracks.length & 255, 0, 96]), ...tracks.flatMap((bytes) => chunk('MTrk', [...bytes, 0, 0xff, 0x2f, 0]))])

/** One note of two beats. */
const one = (program, pitch, channel = 0) => [0, 0xc0 + channel, program, 0, 0x90 + channel, pitch, 100, 0x81, 0x40, 0x80 + channel, pitch, 0]

/** The left side of the first 1.5 seconds. */
function heard(plan) {
  const engine = new Engine(engineModule, RATE)
  assert.equal(lend(engine.x, [plan], (ptr, length) => engine.x.bl_plan(engine.handle, ptr, length)), 0)
  engine.x.bl_play(engine.handle, 0)
  const size = 512
  const out = new Float32Array(1.5 * RATE)
  const ptr = engine.x.blood_alloc(size * 8, 16) >>> 0
  for (let at = 0; at + size <= out.length; at += size) {
    engine.x.bl_render(engine.handle, ptr, size, ptr + size * 4, size)
    out.set(new Float32Array(engine.x.memory.buffer, ptr, size), at)
  }
  return out
}

/** Imports one part alone. */
function play(program, pitch, channel) {
  assert.ok(lend(x, [empty], (...s) => x.app_load(h, ...s)))
  assert.ok(lend(x, [new TextEncoder().encode('One'), midi([one(program, pitch, channel)])], (...s) => x.app_midi_import(h, ...s, -1, -1)))
  const { tracks } = JSON.parse(new TextDecoder().decode(read('app_save', Uint8Array))).project
  const out = heard(pull(x, Float64Array, (ptr, length) => x.app_plan(h, 0, ptr, length)))
  return { track: tracks[0], out }
}

const peak = (data) => data.reduce((most, value) => Math.max(most, Math.abs(value)), 0)

test('each of the 128 standard instruments sounds, and none is much louder than another', () => {
  const levels = Array.from({ length: 128 }, (_, program) => {
    const { track, out } = play(program, 57, 0)
    assert.ok(track.instrument.on && track.name.length > 2, `instrument ${program}`)
    return peak(out)
  })
  levels.forEach((level, program) => assert.ok(level > 0.04 && level < 0.2, `instrument ${program} peaks at ${level}`))
})

test('drums sound with every kit', () => {
  const kicks = [0, 8, 16, 24, 25, 32, 40, 48, 127].map((kit) => play(kit, 36, 9).out)
  for (const kick of kicks) assert.ok(peak(kick) > 0.05)
  assert.notDeepEqual(kicks[0], kicks[4])
  assert.deepEqual(kicks[0], kicks[8])
})
