// Run after blood pkg fetch: node granular/bench.mjs
// Keep benchmark-only exports out of the device and the application's Wasm.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const harness = `
namespace granular

/// Eight held keys, each with eight overlapping grains. Staggered windows,
/// independent source positions and non-integer playback speeds.
@export("bench_open")
pub fn bench_open() -> u64 {
    let .Some(d) = move Instrument.new(48000.0) else { return 0 }
    if !d.set(LENGTH, 128.0) || !d.set(DENSITY, 8.0) || !d.set(POSITION_SPREAD, 0.4)
        || !d.set(PAN_SPREAD, 0.9) || !d.set(PITCH_SPREAD, 80.0) { return 0 }
    for key in 60u32..68 { if !d.note_on(key, 0.5) { return 0 } }
    std.hot.box_new<Instrument>(move d)
}

/// Return the number of live grains after this block.
@export("bench_block")
pub fn bench_block(h: u64, mut l: [f32], mut r: [f32], a: [f32], b: [f32]) -> u32 {
    let .Some(d) = std.hot.try_box_take<Instrument>(h) else { return 0 }
    defer { std.hot.box_put<Instrument>(h, move d) }
    if !d.render(mut l, mut r, a, b) { return 0 }
    let count: u64 = 0
    for v in d.voices { count += v.grains.len() }
    count.to_u32()
}
`

function build() {
  const cwd = mkdtempSync(join(tmpdir(), 'bloodline-granular-'))
  try {
    const dir = join(cwd, 'granular')
    cpSync(fileURLToPath(new URL('.', import.meta.url)), dir, { recursive: true })
    writeFileSync(join(cwd, 'workspace.blood'), 'Workspace { members: ["granular"], toolchain: "0.0.30" }\n')
    const manifest = join(dir, 'package.blood')
    writeFileSync(manifest, readFileSync(manifest, 'utf8').replace(/}\s*$/, '    ffi: Ffi { symbols: ["bench_*"] }\n}\n'))
    writeFileSync(join(dir, 'bench.blood'), harness)
    const blood = (...args) => execFileSync('blood', args, { cwd, stdio: 'inherit' })
    blood('pkg', 'lock', '--offline')
    blood('build', 'granular', '--release', '--cdylib', '--target', 'wasm32-unknown-unknown', '-o', 'bench.wasm')
    return new WebAssembly.Module(readFileSync(join(cwd, 'bench.wasm')))
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

const module = build()
const block = 128
const x = new WebAssembly.Instance(module, {}).exports
x.__wasm_call_ctors?.()
const h = x.bench_open()
assert.notEqual(h, 0n)
const frames = 48000
const left = x.blood_alloc(block * 4, 16) >>> 0
const right = x.blood_alloc(block * 4, 16) >>> 0
const a = x.blood_alloc(frames * 4, 16) >>> 0
const b = x.blood_alloc(frames * 4, 16) >>> 0
const l = new Float32Array(x.memory.buffer, left, block)
const r = new Float32Array(x.memory.buffer, right, block)
new Float32Array(x.memory.buffer, a, frames).set(Float32Array.from({ length: frames }, (_, i) => Math.sin(0.1 * i)))
new Float32Array(x.memory.buffer, b, frames).set(Float32Array.from({ length: frames }, (_, i) => Math.sin(0.13 * i)))

const times = new Float64Array(2048)
const budget = (block / frames) * 1e6
let missed = 0
let total = 0
let peak = 0
// Offset the block boundary from the exact frame on which grains retire.
// The replacements launch on the next frame, every 768 frames per key.
x.bench_block(h, left, 1, right, 1, a, frames, b, frames)
for (let i = -256; i < times.length; i++) {
  l.fill(0)
  r.fill(0)
  const start = performance.now()
  const grains = x.bench_block(h, left, block, right, block, a, frames, b, frames)
  const us = (performance.now() - start) * 1000
  peak = Math.max(peak, Math.abs(l[0]), Math.abs(r[0]))
  assert.ok(grains <= 64)
  if (i >= 0) {
    assert.equal(grains, 64)
    times[i] = us
    total += us
    if (us > budget) missed++
  }
}
assert.ok(peak > 0 && Number.isFinite(peak))
times.sort()
const mean = (total / times.length).toFixed(1)
const p99 = times[Math.floor(times.length * 0.99)].toFixed(1)
const worst = times.at(-1).toFixed(1)
console.log(`8 keys, 64 grains, 128 stereo frames at 48 kHz: mean ${mean} µs, p99 ${p99} µs, max ${worst} µs, ` +
  `${missed}/${times.length} over ${budget.toFixed(1)} µs`)
