// Build a small, self-contained project with two test tones through the real editor and writer.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { packProject } from '../web/bundle.js'
import { chunks, instantiate, lend, pull } from '../web/wasm.js'

export const title = '<img src="https://example.invalid/probe">'

export async function fixture(name = title) {
  const x = instantiate(new WebAssembly.Module(readFileSync(new URL('../dist/app.wasm', import.meta.url))))
  const handle = x.open_surface(800, 600, 0)
  const samples = new Map()
  for (const [track, hz] of [['Left', 220], ['Right', 330]]) {
    const rate = 32000
    const wave = Float32Array.from({ length: rate * 4 }, (_, i) =>
      0.16 * Math.sin(2 * Math.PI * hz * i / rate) * Math.sin(Math.PI * i / rate) ** 2)
    const id = lend(x, [new TextEncoder().encode(track)], (p, n) => x.app_import_begin(handle, p, n, rate, 1, wave.length))
    assert(id)
    for (const { parts } of chunks([wave])) {
      assert(lend(x, parts, (p, n) => x.app_import_feed(handle, id, p, n, p, n)))
    }
    assert(x.app_import_end(handle, id, -1, -1))
    samples.set(id, { rate, channels: [wave] })
  }
  const saved = pull(x, Uint8Array, (p, n) => x.app_save(handle, p, n))
  x.close_surface(handle)
  const file = JSON.parse(new TextDecoder().decode(saved))
  file.project.name = name
  file.project.tracks[0].name = '<script>alert(1)</script>'
  return packProject(new TextEncoder().encode(JSON.stringify(file)), samples)
}
