// Makes the materials of the cases: pictures of 256 by 256 that repeat without a seam, in web/art/.
// Usage: node art/tiles.mjs            They are calculated, so they need ffmpeg but not Bloodshot.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const N = 256
const wrap = (i, n) => ((i % n) + n) % n

/** Smooth noise with `across` by `down` cells on the tile, which begins again at the edge. */
function noise(across, down, seed) {
  const at = (x, y) => {
    let h = Math.imul(wrap(x, across) + 1, 374761393) ^ Math.imul(wrap(y, down) + 1, 668265263) ^ Math.imul(seed, 2147483647)
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295
  }
  const ease = (t) => t * t * (3 - 2 * t)
  return (px, py) => {
    const x = (px / N) * across, y = (py / N) * down
    const ix = Math.floor(x), iy = Math.floor(y), fx = ease(x - ix), fy = ease(y - iy)
    const top = at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx
    const low = at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx
    return top * (1 - fy) + low * fy
  }
}
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * Math.min(1, Math.max(0, t)))
/** How much light from the upper left a surface of height `h` catches, 0 where it is flat. */
const slope = (h, x, y) => h(x + 1, y) + h(x, y + 1) - h(x - 1, y) - h(x, y - 1)

const MATERIALS = {
  'case-steel': () => {
    const fine = noise(3, 256, 1), middle = noise(2, 64, 2)
    return (x, y) => { const g = 150 + 26 * (fine(x, y) - 0.5) + 14 * (middle(x, y) - 0.5); return [g, g, g + 3] }
  },
  'case-walnut': () => {
    const warp = noise(2, 3, 3), pore = noise(12, 128, 4), broad = noise(1, 6, 5)
    return (x, y) => {
      const rings = 0.5 + 0.5 * Math.sin(2 * Math.PI * ((y / N) * 7 + 1.6 * warp(x, y)))
      return mix(mix([58, 32, 19], [108, 66, 40], 0.7 * rings + 0.3 * broad(x, y)), [30, 16, 10], (pore(x, y) - 0.62) * 1.6)
    }
  },
  'case-hammered': () => {
    const a = noise(14, 14, 6), b = noise(23, 23, 7), h = (x, y) => Math.abs(a(x, y) - 0.5) + 0.5 * Math.abs(b(x, y) - 0.5)
    return (x, y) => mix([44, 47, 52], [150, 155, 163], 0.16 - 0.9 * slope(h, x, y))
  },
  'case-felt': () => {
    const a = noise(128, 128, 8), b = noise(64, 90, 9), c = noise(6, 6, 10)
    return (x, y) => mix([26, 30, 34], [58, 64, 70], 0.45 * a(x, y) + 0.35 * b(x, y) + 0.2 * c(x, y))
  },
}

for (const [name, make] of Object.entries(MATERIALS)) {
  const colour = make()
  const bytes = Buffer.alloc(N * N * 3)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) colour(x, y).forEach((c, i) => { bytes[(y * N + x) * 3 + i] = Math.max(0, Math.min(255, Math.round(c))) })
  const out = fileURLToPath(new URL(`../web/art/${name}-1.webp`, import.meta.url))
  const { status } = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${N}x${N}`, '-i', '-', '-c:v', 'libwebp', '-quality', '86', out], { input: bytes, stdio: ['pipe', 'inherit', 'inherit'] })
  if (status !== 0) process.exit(status || 1)
}
