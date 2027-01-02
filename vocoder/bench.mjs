// Run after blood pkg fetch: node vocoder/bench.mjs
// Keep benchmark-only exports out of the device and the application's Wasm.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const harness = `
namespace vocoder

/// Prepare the maximum band count with a fractional formant shift.
@export("bench_open")
pub fn bench_open() -> u64 {
    let .Some(d) = move Device.new(48000.0) else { return 0 }
    if !d.set(0, 32.0) || !d.set(3, 2.0) { return 0 }
    std.hot.box_new<Device>(move d)
}

/// Process one stereo render quantum.
@export("bench_block")
pub fn bench_block(h: u64, mut l: [f32], mut r: [f32], a: [f32], b: [f32]) -> bool {
    let .Some(d) = std.hot.try_box_take<Device>(h) else { return false }
    defer { std.hot.box_put<Device>(h, move d) }
    d.process(mut l, mut r, a, b)
    true
}
`

function build() {
  const cwd = mkdtempSync(join(tmpdir(), 'bloodline-vocoder-'))
  try {
    const dir = join(cwd, 'vocoder')
    cpSync(fileURLToPath(new URL('.', import.meta.url)), dir, { recursive: true, filter: (file) => !file.endsWith('_tests.blood') })
    cpSync(fileURLToPath(new URL('../catalog/', import.meta.url)), join(cwd, 'catalog'), { recursive: true, filter: (file) => !file.endsWith('_tests.blood') })
    writeFileSync(join(cwd, 'workspace.blood'), 'Workspace { members: ["catalog", "vocoder"], toolchain: "0.0.30" }\n')
    const manifest = join(dir, 'package.blood')
    writeFileSync(manifest, readFileSync(manifest, 'utf8').replace(/}\s*$/, '    ffi: Ffi { symbols: ["bench_*"] }\n}\n'))
    writeFileSync(join(dir, 'bench.blood'), harness)
    const blood = (...args) => execFileSync('blood', args, { cwd, stdio: 'inherit' })
    blood('pkg', 'lock', '--offline')
    blood('build', 'vocoder', '--release', '--cdylib', '--target', 'wasm32-unknown-unknown', '-o', 'bench.wasm')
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
const ptrs = Array.from({ length: 4 }, () => x.blood_alloc(block * 4, 16) >>> 0)
const [left, right, a, b] = ptrs.map((p) => new Float32Array(x.memory.buffer, p, block))
let seed = 210
function noise() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
  return seed / 4294967296 - 0.5
}
const times = new Float64Array(4096)
let total = 0
for (let i = -1024; i < times.length; i++) {
  for (let j = 0; j < block; j++) {
    left[j] = noise()
    right[j] = noise()
    a[j] = noise()
    b[j] = noise()
  }
  const start = performance.now()
  const ok = x.bench_block(h, ptrs[0], block, ptrs[1], block, ptrs[2], block, ptrs[3], block)
  const us = (performance.now() - start) * 1000
  assert.equal(ok, 1)
  assert.ok(Number.isFinite(left[0]) && Number.isFinite(right[0]))
  if (i >= 0) {
    times[i] = us
    total += us
  }
}
times.sort()
const us = (q) => times[Math.floor(times.length * q)].toFixed(2)
console.log(`32 bands, 128 stereo frames at 48 kHz: mean ${(total / times.length).toFixed(2)} µs, median ${us(0.5)} µs, p99 ${us(0.99)} µs`)
