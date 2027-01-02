// Run after blood pkg fetch: node convolve/bench.mjs
// Keep benchmark-only exports out of the device and the application's Wasm.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const harness = `
namespace convolve

/// Prepare four independent dense responses outside the timed section.
@export("bench_open")
pub fn bench_open(frames: u32) -> u64 {
    if frames == 0 || frames > 480000 { return 0 }
    let .Some(d) = move Device.new(48000.0) else { return 0 }
    let paths: Vec<Vec<f32>> = []
    let seed: u64 = 123
    for _ in 0..4 {
        let taps: Vec<f32> = Vec.with_capacity(frames.to_u64())
        for _ in 0..frames { taps.push(audio.rng_bipolar(mut seed)) }
        paths.push(move taps)
    }
    let .Some(p) = move prepare(48000.0, paths, Settings { match_level: true }) else { return 0 }
    if !d.install(mut p) { return 0 }
    std.hot.box_new<Device>(move d)
}

/// Process one stereo render quantum.
@export("bench_block")
pub fn bench_block(h: u64, mut l: [f32], mut r: [f32]) -> bool {
    let .Some(d) = std.hot.try_box_take<Device>(h) else { return false }
    defer { std.hot.box_put<Device>(h, move d) }
    d.process(mut l, mut r)
    true
}
`

function build() {
  const cwd = mkdtempSync(join(tmpdir(), 'bloodline-convolve-'))
  try {
    const dir = join(cwd, 'convolve')
    cpSync(fileURLToPath(new URL('.', import.meta.url)), dir, { recursive: true })
    cpSync(fileURLToPath(new URL('../catalog', import.meta.url)), join(cwd, 'catalog'), { recursive: true })
    writeFileSync(join(cwd, 'workspace.blood'), 'Workspace { members: ["convolve", "catalog"], toolchain: "0.0.30" }\n')
    const manifest = join(dir, 'package.blood')
    writeFileSync(manifest, readFileSync(manifest, 'utf8').replace(/}\s*$/, '    ffi: Ffi { symbols: ["bench_*"] }\n}\n'))
    writeFileSync(join(dir, 'bench.blood'), harness)
    const blood = (...args) => execFileSync('blood', args, { cwd, stdio: 'inherit' })
    blood('pkg', 'lock', '--offline')
    blood('build', 'convolve', '--release', '--cdylib', '--target', 'wasm32-unknown-unknown', '-o', 'bench.wasm')
    return new WebAssembly.Module(readFileSync(join(cwd, 'bench.wasm')))
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

const module = build()
const block = 128
const input = Float32Array.from({ length: block }, (_, i) => Math.sin(i * 0.1) * 0.2)
for (const seconds of [0.1, 2, 10]) {
  const x = new WebAssembly.Instance(module, {}).exports
  x.__wasm_call_ctors?.()
  const h = x.bench_open(seconds * 48000)
  assert.notEqual(h, 0n)
  const left = x.blood_alloc(block * 4, 16) >>> 0
  const right = x.blood_alloc(block * 4, 16) >>> 0
  const l = new Float32Array(x.memory.buffer, left, block)
  const r = new Float32Array(x.memory.buffer, right, block)
  const times = new Float64Array(4096)
  const budget = (block / 48000) * 1e6
  let missed = 0
  let total = 0
  let peak = 0
  for (let i = -512; i < times.length; i++) {
    l.set(input)
    r.set(input)
    const start = performance.now()
    const ok = x.bench_block(h, left, block, right, block)
    const us = (performance.now() - start) * 1000
    assert.equal(ok, 1)
    peak = Math.max(peak, Math.abs(l[0]), Math.abs(r[0]))
    if (i >= 0) {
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
  console.log(`${seconds}s true stereo, 128 frames at 48 kHz: mean ${mean} µs, p99 ${p99} µs, max ${worst} µs, ` +
    `${missed}/${times.length} over ${budget.toFixed(1)} µs`)
}
