// Run after blood pkg fetch: node multiband/bench.mjs
// Keep benchmark-only exports out of the device and the application's Wasm.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const harness = `
namespace multiband

/// Four independent detectors on stereo noise, including upwards compression.
@export("bench_open")
pub fn bench_open() -> u64 {
    let .Some(d) = move Device.new(48000.0) else { return 0 }
    if !d.set(0, 4.0) { return 0 }
    for i in 0..4u32 {
        if !d.set(5 + 10*i, -36.0) || !d.set(6 + 10*i, 3.0) { return 0 }
    }
    if !d.set(23, 1.0) || !d.set(15, -12.0) { return 0 }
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
  const cwd = mkdtempSync(join(tmpdir(), 'bloodline-multiband-'))
  try {
    const dir = join(cwd, 'multiband')
    cpSync(fileURLToPath(new URL('.', import.meta.url)), dir, { recursive: true, filter: (file) => !file.endsWith('_tests.blood') })
    cpSync(fileURLToPath(new URL('../catalog/', import.meta.url)), join(cwd, 'catalog'), { recursive: true, filter: (file) => !file.endsWith('_tests.blood') })
    writeFileSync(join(cwd, 'workspace.blood'), 'Workspace { members: ["catalog", "multiband"], toolchain: "0.0.30" }\n')
    const manifest = join(dir, 'package.blood')
    writeFileSync(manifest, readFileSync(manifest, 'utf8').replace(/.*test_deps.*\n/, '').replace(/}\s*$/, '    ffi: Ffi { symbols: ["bench_*"] }\n}\n'))
    writeFileSync(join(dir, 'bench.blood'), harness)
    const blood = (...args) => execFileSync('blood', args, { cwd, stdio: 'inherit' })
    blood('pkg', 'lock', '--offline')
    blood('build', 'multiband', '--release', '--cdylib', '--target', 'wasm32-unknown-unknown', '-o', 'bench.wasm')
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
const left = x.blood_alloc(block * 4, 16) >>> 0
const right = x.blood_alloc(block * 4, 16) >>> 0
const l = new Float32Array(x.memory.buffer, left, block)
const r = new Float32Array(x.memory.buffer, right, block)
let seed = 42
function noise() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
  return seed / 4294967296 - 0.5
}
const times = new Float64Array(8192)
let total = 0
for (let i = -2048; i < times.length; i++) {
  for (let j = 0; j < block; j++) {
    l[j] = noise()
    r[j] = noise()
  }
  const start = performance.now()
  const ok = x.bench_block(h, left, block, right, block)
  const us = (performance.now() - start) * 1000
  assert.equal(ok, 1)
  assert.ok(Number.isFinite(l[0]) && Number.isFinite(r[0]))
  if (i >= 0) {
    times[i] = us
    total += us
  }
}
times.sort()
const us = (q) => times[Math.floor(times.length * q)].toFixed(2)
console.log(`4 bands, 128 stereo frames at 48 kHz: mean ${(total / times.length).toFixed(2)} µs, median ${us(0.5)} µs, p99 ${us(0.99)} µs`)
