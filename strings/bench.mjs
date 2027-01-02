// Run node strings/bench.mjs with Blood 0.0.30 and LLVM on PATH.
// Build the two measurement exports in an isolated copy of the instrument.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const driver = `
namespace strings

@export("start")
pub fn start(index: u32) -> u64 {
    let .Some(i) = move Instrument.new(48000.0) else { return 0 }
    let .Some(p) = preset(index) else { return 0 }
    for k in 0..p.values.len() { if !i.set(k.to_u32(), p.values[k]) { return 0 } }
    for key in 45u32..61 { if !i.note_on(key, 0.8) { return 0 } }
    std.hot.box_new<Instrument>(move i)
}

@export("block")
pub fn block(h: u64, mut left: [f32], mut right: [f32]) -> bool {
    let .Some(i) = std.hot.try_box_take<Instrument>(h) else { return false }
    defer { std.hot.box_put<Instrument>(h, move i) }
    i.render(mut left, mut right) && i.active()
}
`

function build() {
  const cwd = mkdtempSync(join(tmpdir(), 'strings-'))
  try {
    const dir = join(cwd, 'strings')
    cpSync(fileURLToPath(new URL('.', import.meta.url)), dir, {
      recursive: true, filter: (path) => !path.endsWith('_tests.blood'),
    })
    writeFileSync(join(cwd, 'workspace.blood'), 'Workspace { members: ["strings"], toolchain: "0.0.30" }\n')
    const path = join(dir, 'package.blood')
    writeFileSync(path, readFileSync(path, 'utf8').replace(/}\s*$/, '    ffi: Ffi { symbols: ["start", "block"] }\n}\n'))
    writeFileSync(join(dir, 'bench.blood'), driver)
    const blood = (...args) => execFileSync('blood', args, { cwd, stdio: 'inherit' })
    blood('pkg', 'lock', '--offline')
    blood('build', 'strings', '--cdylib', '--release', '--target', 'wasm32-unknown-unknown', '-o', 'strings.wasm')
    return new WebAssembly.Module(readFileSync(join(cwd, 'strings.wasm')))
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

const module = build()
console.log('Preset | Median µs | p99 µs (16 voices, 48 kHz, 128 frames)')
for (let index = 0; index < 10; index++) {
  const times = []
  // Fresh starts keep even the shortest presets ringing throughout each run.
  for (let trial = 0; trial < 12; trial++) {
    const x = new WebAssembly.Instance(module, {}).exports
    x.__wasm_call_ctors()
    const h = x.start(index)
    assert.notEqual(h, 0n)
    const ptr = x.blood_alloc(1024, 16) >>> 0
    const data = new Float32Array(x.memory.buffer, ptr, 256)
    for (let i = 0; i < 128; i++) {
      data.fill(0)
      const start = performance.now()
      const ok = x.block(h, ptr, 128, ptr + 512, 128)
      const elapsed = (performance.now() - start) * 1000
      assert.ok(ok && data.every(Number.isFinite))
      if (trial >= 4) times.push(elapsed)
    }
  }
  times.sort((a, b) => a - b)
  console.log(index, times[512].toFixed(2), times[Math.floor(times.length * 0.99)].toFixed(2))
}
