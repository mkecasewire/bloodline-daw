// Run with node captures/bench.mjs. Only the temporary package exposes the timing entry points.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const harness = `
namespace captures

@export("bench_open")
pub fn bench_open(words: [f32]) -> u64 {
    let .Some(net) = move Net.new(words) else { return 0 }
    net.settle()
    std.hot.box_new<Net>(move net)
}

@export("bench_block")
pub fn bench_block(h: u64, mut x: [f32]) -> bool {
    let .Some(net) = std.hot.try_box_take<Net>(h) else { return false }
    defer { std.hot.box_put<Net>(h, move net) }
    for at in [0u64, 64] { net.process(mut x[at..at + 64]) }
    true
}
`

function build() {
  const cwd = mkdtempSync(join(tmpdir(), 'bloodline-captures-'))
  try {
    const dir = join(cwd, 'captures')
    cpSync(fileURLToPath(new URL('.', import.meta.url)), dir, { recursive: true, filter: (path) => !path.endsWith('_tests.blood') })
    const workspace = readFileSync(new URL('../workspace.blood', import.meta.url), 'utf8')
    writeFileSync(join(cwd, 'workspace.blood'), workspace.replace(/members: \[[^\]]*\]/, 'members: ["captures"]'))
    const manifest = join(dir, 'package.blood')
    writeFileSync(manifest, readFileSync(manifest, 'utf8').replace(/}\s*$/, '\n    ffi: Ffi { symbols: ["bench_*"] }\n}\n'))
    writeFileSync(join(dir, 'bench.blood'), harness)
    const blood = (...args) => execFileSync('blood', args, { cwd, stdio: 'inherit' })
    blood('pkg', 'lock', '--offline')
    blood('build', 'captures', '--release', '--opt', '2', '--cdylib', '--target', 'wasm32-unknown-unknown', '-o', 'bench.wasm')
    return new WebAssembly.Module(readFileSync(join(cwd, 'bench.wasm')))
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

// Two stacks of ten ungated Tanh layers, with a three-tap kernel and a residual projection.
function waveNet(width) {
  const words = [5128013, 1, 1, 48000, 1000, 2, 0, 0]
  let weights = 1 // final scale
  function stack(inputs, channels, outputs, bias) {
    words.push(inputs, channels, outputs, 1, bias, 10)
    weights += inputs * channels + outputs * (channels + bias)
    for (let i = 0; i < 10; i++) {
      words.push(3, 2 ** i, 0, 0, 0)
      weights += channels * (3 * channels + 2) + channels * (channels + 1)
    }
  }
  stack(1, width, width / 2, 0)
  stack(width, width / 2, 1, 1)
  words[6] = weights
  words[7] = words.length
  let seed = 827
  for (let i = 1; i < weights; i++) {
    seed = seed * 16807 % 2147483647
    words.push((seed / 2147483647 - 0.5) * 0.2)
  }
  words.push(0.02)
  return Float32Array.from(words)
}

const module = build()
const frames = 128
const budget = frames * 1e6 / 48000
const input = Float32Array.from({ length: frames }, (_, i) => 0.5 * Math.sin(i * Math.PI / 16))
for (const width of [4, 16, 32]) {
  const x = new WebAssembly.Instance(module, {}).exports
  x.__wasm_call_ctors?.()
  const words = waveNet(width)
  const ptr = x.blood_alloc(words.byteLength, 16) >>> 0
  new Float32Array(x.memory.buffer, ptr, words.length).set(words)
  const handle = x.bench_open(ptr, words.length)
  assert.notEqual(handle, 0n)
  const block = new Float32Array(x.memory.buffer, ptr, frames)
  const times = new Float64Array(1001)
  for (let i = -256; i < times.length; i++) {
    block.set(input)
    const start = performance.now()
    const ok = x.bench_block(handle, ptr, frames)
    const elapsed = (performance.now() - start) * 1000
    assert.equal(ok, 1)
    assert.ok(block.every(Number.isFinite) && block.some((v, j) => v !== input[j] && v !== 0))
    if (i >= 0) times[i] = elapsed
  }
  times.sort()
  const show = (us) => `${us.toFixed(1)} µs (${(us * 100 / budget).toFixed(1)}%)`
  console.log(`${width}/${width / 2} channels, ${words[6]} weights, median ${show(times[500])}, worst ${show(times.at(-1))}`)
}
