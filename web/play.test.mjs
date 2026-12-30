// Run after building play.wasm with node --test web/play.test.mjs.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { alloc, instantiate } from './wasm.js'

const module = new WebAssembly.Module(await readFile(new URL('../dist/play.wasm', import.meta.url)))
const kinds = [101, 103, 104, 105] // Synth, drum machine, FM and wavetable.
const defaults = 0xffffffff

function open(t) {
  const x = instantiate(module)
  const h = x.play_open(48000)
  assert(h)
  // Reserve an extra frame on each side so even a refused oversized call has valid buffers.
  const bytes = 4097 * 4
  const left = alloc(x, bytes)
  const right = alloc(x, bytes)
  t.after(() => {
    x.blood_free(left, bytes)
    x.blood_free(right, bytes)
    assert(x.play_close(h))
  })

  function render(frames, block = 128) {
    const channels = [left, right].map((ptr) => new Float32Array(x.memory.buffer, ptr, frames).fill(NaN))
    for (let at = 0; at < frames; at += block) {
      const n = Math.min(block, frames - at)
      assert(x.play_render(h, left + 4 * at, n, right + 4 * at, n))
    }
    for (const samples of channels) assert(samples.every(Number.isFinite))
    return channels
  }

  function quiet() {
    render(1024) // Allow the 5 ms emergency fade and the filter tail.
    // Listen through two more arpeggiator steps in case a lost key-up retriggers a voice.
    for (let i = 0; i < 3; i++) {
      for (const samples of render(4096)) assert(samples.every((v) => v === 0))
    }
  }
  return { x, h, left, right, render, quiet }
}

test('changing a preset or instrument clears sustained notes and held keys', (t) => {
  const { x, h, render, quiet } = open(t)
  for (const kind of kinds) {
    for (const preset of [defaults, 0]) {
      assert(x.play_choose(h, kind, preset))
      quiet()
      assert(x.play_note(h, 36, 0.8))
      for (const samples of render(4096)) assert(samples.some((v) => Math.abs(v) > 0.0001))
      assert(x.play_sustain(h, true))
      assert(x.play_release(h, 36))
      assert(x.play_note(h, 38, 1))
      render(256)
    }
  }
  assert(x.play_silence(h))
  quiet()
})

test('panic after losing focus cancels the pedal and any future arpeggiator steps', (t) => {
  const { x, h, render, quiet } = open(t)
  assert(x.play_set(h, 16, 0.005)) // Synth release.
  assert(x.play_arp(h, true))
  assert(x.play_sustain(h, true))
  assert(x.play_note(h, 60, 1))
  render(512)
  assert(x.play_release(h, 60))
  render(4096)
  assert(render(4096)[0].some((v) => v !== 0))
  assert(x.play_note(h, 60, 1)) // Pending at focus loss, with no matching key-up.
  assert(x.play_silence(h))
  quiet()
  assert(x.play_arp(h, false))
  assert(x.play_note(h, 60, 1))
  assert(render(512)[0].some((v) => v !== 0))
  assert(x.play_release(h, 60))
  quiet()
})

test('10,000 random live events sound identical in 64 and 128 frame blocks', (t) => {
  const a = open(t)
  const b = open(t)
  let seed = 146
  function pick(n) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 2 ** 32) * n)
  }
  function send(name, ...args) {
    for (const { x, h } of [a, b]) assert(x[name](h, ...args))
  }
  for (const kind of kinds) {
    send('play_choose', kind, defaults)
    let sounded = false
    for (let i = 0; i < 2500; i++) {
      const op = pick(256)
      const pitch = kind === 103 ? 36 + pick(16) : pick(128)
      if (op < 104) send('play_note', pitch, (1 + pick(127)) / 127)
      else if (op < 216) send('play_release', pitch)
      else if (op < 228 && kind === 101) send('play_set', 6, 20 + pick(19981)) // Cutoff.
      else if (op < 240) send('play_sustain', pick(2))
      else if (op < 254) send('play_arp', pick(2))
      else send('play_choose', kind, pick(2) ? defaults : 0)
      // Bursts arrive between audio callbacks, sometimes cutting a block short.
      if (i % 4 !== 3) continue
      const frames = 65 + pick(127)
      const actual = a.render(frames, 64)
      assert.deepEqual(actual, b.render(frames, 128), `Instrument ${kind} after event ${i}`)
      sounded ||= actual[0].some((v) => v !== 0)
    }
    assert(sounded, `Instrument ${kind} never sounded`)
    // Lift every key and the pedal naturally. A panic here could hide a stuck note.
    for (let pitch = 0; pitch < 128; pitch++) send('play_release', pitch)
    send('play_sustain', false)
    for (let i = 0; i < 24; i++) assert.deepEqual(a.render(4096, 64), b.render(4096, 128))
    a.quiet()
    b.quiet()
  }
})

test('bad live controls, sizes and expired handles fail without trapping or silencing the current note', (t) => {
  const { x, h, left, right, render } = open(t)
  for (const rate of [NaN, Infinity, -1, 7999, 192001]) assert.equal(x.play_open(rate), 0n)
  assert(x.play_note(h, 60, 0.8))
  for (const value of [NaN, Infinity, -Infinity, -1, Number.MAX_VALUE]) {
    assert.equal(x.play_note(h, 60, value), 0)
    assert.equal(x.play_set(h, 22, value), 0)
  }
  for (const pitch of [128, 0xffffffff]) {
    assert.equal(x.play_note(h, pitch, 1), 0)
    assert.equal(x.play_release(h, pitch), 0)
  }
  assert.equal(x.play_set(h, 0xffffffff, 0), 0)
  assert.equal(x.play_choose(h, 102, defaults), 0)
  assert.equal(x.play_choose(h, 101, 0xfffffffe), 0)
  assert.equal(x.play_render(h, left, 0, right, 0), 0)
  assert.equal(x.play_render(h, left, 64, right, 128), 0)
  assert.equal(x.play_render(h, left, 4097, right, 4097), 0)
  assert(render(1024)[0].some((v) => v !== 0))
  const closed = x.play_open(44100)
  assert(x.play_close(closed))
  for (const bad of [0n, closed]) {
    assert.equal(x.play_note(bad, 60, 1), 0)
    assert.equal(x.play_render(bad, left, 128, right, 128), 0)
    assert.equal(x.play_close(bad), 0)
  }
})
