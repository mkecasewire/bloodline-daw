import {
  STRIDE, QUAD, QUAD_KIND, STROKE, STROKE_KIND, TRI, CAP_ROUND, CAP_DASH, RUN, CLIP, BINDING, FACE, ROLE, TRI,
  CTRL_OVERLAY, QUAD_OVERLAY, QUAD_CLIP_INDEX, QUAD_FIELD_MARK, QUAD_OVERLAY_BAND_SHIFT, QUAD_OVERLAY_BAND_MASK, RUN_BANDED, RUN_CLIP_INDEX, RUN_OVERLAY, NO_CLIP,
} from './abi.js'
import { createChanges } from './changes.js' // Bloodline
import { paintIcon } from './icons.js' // Bloodline
import { paintPicture } from './pictures.js' // Bloodline
import { createTrianglePainter, sortTriangles } from './triangles.js' // Bloodline

const decoder = new TextDecoder('utf-8', { ignoreBOM: true })

const FACES = {
  [FACE.regular]: '400 {s}px system-ui,sans-serif',
  [FACE.medium]: '500 {s}px system-ui,sans-serif',
  [FACE.semibold]: '600 {s}px system-ui,sans-serif',
  [FACE.bold]: '700 {s}px system-ui,sans-serif',
  [FACE.mono]: '400 {s}px ui-monospace,SFMono-Regular,Menlo,monospace',
  [FACE.light]: '300 {s}px system-ui,sans-serif',
  // Bloodline: semibold, for the position display.
  [FACE.tabularMono]: '600 {s}px ui-monospace,SFMono-Regular,Menlo,monospace',
}

export const load = async path => {
  const r = await fetch(path)
  if (!r.ok) throw Error(`${path}: HTTP ${r.status}`)
  return r
}

// Decodes an IEEE 754 binary16 word, preserving ±Infinity and NaN.
export function decodeHalf(word) {
  const sign = word & 0x8000 ? -1 : 1
  const exponent = (word >> 10) & 0x1f
  const frac = word & 0x03ff
  if (exponent === 0x1f) return frac ? NaN : sign * Infinity
  if (exponent === 0) return sign * frac * 2 ** -24
  return sign * (1024 + frac) * 2 ** (exponent - 25)
}

function linToSrgbByte(c) {
  if (!(c > 0)) return 0
  if (c >= 1) return 255
  const s = c < 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055
  return Math.min(255, Math.max(0, Math.round(255 * s)))
}

function decodePremulRgba(data, off) {
  const rawA = decodeHalf(data.getUint16(off + 6, true))
  if (!(rawA > 0) || !Number.isFinite(rawA)) return null
  return [
    linToSrgbByte(decodeHalf(data.getUint16(off, true)) / rawA),
    linToSrgbByte(decodeHalf(data.getUint16(off + 2, true)) / rawA),
    linToSrgbByte(decodeHalf(data.getUint16(off + 4, true)) / rawA),
    Math.min(1, rawA),
  ]
}

function formatRgba(c, a = c[3]) {
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`
}

function decodePremulColor(data, off) {
  const c = decodePremulRgba(data, off)
  return c ? formatRgba(c) : 'transparent'
}

// Canvas 2D interpolates gradient stops in non-premultiplied sRGB, so a transparent stop must
// carry the other stop's RGB instead of rgba(0,0,0,0) to avoid fading through grey.
function decodeGradientStops(data, off0, off1) {
  const c0 = decodePremulRgba(data, off0)
  const c1 = decodePremulRgba(data, off1)
  if (!c0 && !c1) return ['transparent', 'transparent']
  return [
    c0 ? formatRgba(c0) : formatRgba(c1, 0),
    c1 ? formatRgba(c1) : formatRgba(c0, 0),
  ]
}

function finiteNonNeg(v) {
  return Number.isFinite(v) && v > 0 ? v : 0
}

function emptyClip() {
  return { rect: [-1, -1, 0, 0], radii: null }
}

function validCount(view, count, stride) {
  if (!ArrayBuffer.isView(view) || typeof count !== 'number' || !Number.isFinite(count) || count <= 0) {
    return 0
  }
  return Math.min(Math.floor(count), Math.floor(view.byteLength / stride))
}

// Matches `inst_clip_ok` in pkg/ui/ui_clips.h: drop indexed clips past the frame's clip table.
function instClipOk(flags, clipCount) {
  return (flags & QUAD_CLIP_INDEX) === 0 || (flags >>> 16) < clipCount
}

const flagBand = flags => (flags & QUAD_OVERLAY_BAND_MASK) >>> QUAD_OVERLAY_BAND_SHIFT
const runBand = r => (r && Number.isInteger(r.band) && r.band >= 0 && r.band <= 255) ? r.band : 0

const TAU = Math.PI * 2
const HALF_PI = Math.PI / 2

// Matches `clip_ok` in pkg/ui/ui_clips.h: drop indexed clips past the frame's clip table.
function strokeClipOk(clipIx, clipCount) {
  return clipIx === NO_CLIP || clipIx < clipCount
}

function bandCount(counts, total, b) {
  return counts ? counts[b] : (b === 0 ? total : 0)
}

function hasRunBand(info, b) {
  return info.count > 0 && (info.present ? info.present[b] !== 0 : b === 0)
}

function buildBandOffsets(counts, maxBand, baseOffset) {
  const first = new Uint32Array(maxBand + 1)
  let acc = baseOffset
  for (let b = 0; b <= maxBand; b++) {
    first[b] = acc
    acc += counts[b]
  }
  return first
}

// Returns -1 for unfiltered (omitted/null/finite negative integer, e.g. -1), 0..255 for an
// exact band, or -2 for invalid values (NaN, +/-Infinity, non-integers, > 255, non-numbers)
// that match none.
function parseBandFilter(band) {
  if (band == null) return -1
  if (typeof band !== 'number' || !Number.isInteger(band)) return -2
  if (band < 0) return -1
  return band <= 255 ? band : -2
}

function reset2dPaintState(ctx) {
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  ctx.shadowColor = 'rgba(0,0,0,0)'
  ctx.shadowBlur = 0
  ctx.shadowOffsetX = 0
  ctx.shadowOffsetY = 0
  ctx.filter = 'none'
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash([])
  ctx.lineDashOffset = 0
}

const FOCUS_OUTSET = 3.5
const FOCUS_BORDER = 1.5
const GEOM_EPS = 0.01
const QUAD_SQUIRCLE = 1
const FOCUS_RING_ALLOWED_FLAGS = QUAD_SQUIRCLE | QUAD_OVERLAY | QUAD_CLIP_INDEX | QUAD_OVERLAY_BAND_MASK

function isHalfZero(data, off) {
  return (data.getUint16(off, true) & 0x7fff) === 0
}

function isHalf4Zero(data, off) {
  return isHalfZero(data, off) && isHalfZero(data, off + 2) && isHalfZero(data, off + 4) && isHalfZero(data, off + 6)
}

function approxEq(a, b) {
  return Math.abs(a - b) <= GEOM_EPS
}

function suppressionTargets(frame) {
  if (!frame || !frame.focus || !frame.controls) return [null, null]
  for (let i = 0; i < frame.controls.length; i++) {
    const c = frame.controls[i]
    if (c.id === frame.focus) {
      const target = { rect: c.rect, overlay: !!(c.overlay || (c.flags & CTRL_OVERLAY)) }
      return [c.role === ROLE.textField ? target : null, frame.pointerFocus ? target : null]
    }
  }
  return [null, null]
}

// Suppress Blood's internal caret/selection/preedit marks for the focused single-line textField
// (tagged `QUAD_FIELD_MARK` by `emit_paint_rect(..., own_clip = true)` in paint_rect.blood, on
// the matching overlay layer) and the focus-ring quad when focus came from a pointer
// (`gpu_encode.blood:449-461`: same overlay bit, clear fill, 1.5 pt border, outset 3.5 pt on all
// four sides, radii >= 3.5 pt, zero shadow, no frost).
export function isSuppressedQuad(data, p, field, pointerFocus = null) {
  const kind = data.getUint32(p + QUAD.kind, true)
  if (kind !== QUAD_KIND.rect) return false
  const flags = data.getUint32(p + QUAD.flags, true)
  const lowFlags = flags & 0xffff
  const quadOverlay = (flags & QUAD_OVERLAY) !== 0
  if (field && (flags & QUAD_FIELD_MARK) !== 0 && quadOverlay === !!field.overlay) {
    return true
  }
  if (pointerFocus && quadOverlay === !!pointerFocus.overlay && (lowFlags & ~FOCUS_RING_ALLOWED_FLAGS) === 0
      && isHalfZero(data, p + QUAD.fill + 6) && isHalf4Zero(data, p + QUAD.shadow)
      && isHalfZero(data, p + QUAD.border + 2) && isHalfZero(data, p + QUAD.border + 4) && isHalfZero(data, p + QUAD.border + 6)) {
    const x = data.getFloat32(p + QUAD.rect, true)
    const y = data.getFloat32(p + QUAD.rect + 4, true)
    const w = data.getFloat32(p + QUAD.rect + 8, true)
    const h = data.getFloat32(p + QUAD.rect + 12, true)
    const [fx, fy, fw, fh] = pointerFocus.rect
    const border = decodeHalf(data.getUint16(p + QUAD.border, true))
    if (Number.isFinite(fx) && Number.isFinite(fy) && Number.isFinite(fw) && Number.isFinite(fh)
        && approxEq(border, FOCUS_BORDER)
        && approxEq(x, fx - FOCUS_OUTSET) && approxEq(y, fy - FOCUS_OUTSET)
        && approxEq(x + w, fx + fw + FOCUS_OUTSET) && approxEq(y + h, fy + fh + FOCUS_OUTSET)) {
      const minR = FOCUS_OUTSET - GEOM_EPS
      if (decodeHalf(data.getUint16(p + QUAD.radii, true)) >= minR
          && decodeHalf(data.getUint16(p + QUAD.radii + 2, true)) >= minR
          && decodeHalf(data.getUint16(p + QUAD.radii + 4, true)) >= minR
          && decodeHalf(data.getUint16(p + QUAD.radii + 6, true)) >= minR) {
        return true
      }
    }
  }
  return false
}

function sanitizeRadii(radii) {
  if (!radii) return null
  const r0 = finiteNonNeg(radii[0])
  const r1 = finiteNonNeg(radii[1])
  const r2 = finiteNonNeg(radii[2])
  const r3 = finiteNonNeg(radii[3])
  return (r0 || r1 || r2 || r3) ? [r0, r1, r2, r3] : null
}

function readClipSlot(clips, clipCount, slot) {
  if (
    !ArrayBuffer.isView(clips) ||
    !Number.isInteger(slot) ||
    slot < 0 ||
    !(slot < clipCount) ||
    (slot + 1) * STRIDE.clip > clips.byteLength
  ) {
    return emptyClip()
  }
  const data = new DataView(clips.buffer, clips.byteOffset + slot * STRIDE.clip, STRIDE.clip)
  const x = data.getFloat32(CLIP.rect, true)
  const y = data.getFloat32(CLIP.rect + 4, true)
  const w = data.getFloat32(CLIP.rect + 8, true)
  const h = data.getFloat32(CLIP.rect + 12, true)
  if (x === 0 && y === 0 && w === 0 && h === 0) return { rect: [0, 0, 0, 0], radii: null }
  const cw = finiteNonNeg(w)
  const ch = finiteNonNeg(h)
  if (!Number.isFinite(x) || !Number.isFinite(y) || cw === 0 || ch === 0) return emptyClip()
  const r0 = finiteNonNeg(data.getFloat32(CLIP.radii, true))
  const r1 = finiteNonNeg(data.getFloat32(CLIP.radii + 4, true))
  const r2 = finiteNonNeg(data.getFloat32(CLIP.radii + 8, true))
  const r3 = finiteNonNeg(data.getFloat32(CLIP.radii + 12, true))
  const radii = (r0 || r1 || r2 || r3) ? [r0, r1, r2, r3] : null
  return { rect: [x, y, cw, ch], radii }
}

function clip(ctx, [x, y, w, h], radii = null) {
  if (x === 0 && y === 0 && w === 0 && h === 0) return 'none'
  const cw = finiteNonNeg(w)
  const ch = finiteNonNeg(h)
  const safeRadii = sanitizeRadii(radii)
  const empty = !Number.isFinite(x) || !Number.isFinite(y) || cw === 0 || ch === 0
  ctx.beginPath()
  if (empty) {
    ctx.rect(-1, -1, 0, 0)
  } else if (safeRadii) {
    ctx.roundRect(x, y, cw, ch, safeRadii)
  } else {
    ctx.rect(x, y, cw, ch)
  }
  ctx.clip()
  return empty ? 'empty' : 'box'
}

function readQuadFlags(data, off, clipCount, field, pointerFocus) {
  const flags = data.getUint32(off + QUAD.flags, true)
  if (!instClipOk(flags, clipCount)) return -1
  if ((field || pointerFocus) && isSuppressedQuad(data, off, field, pointerFocus)) return -1
  return flags
}

function readStrokeCaps(data, off, clipCount) {
  if (!strokeClipOk(data.getUint32(off + STROKE.meta, true), clipCount)) return -1
  return data.getUint32(off + STROKE.meta + 8, true)
}

// Partitions a plane whose per-instance u32 flags carry QUAD_OVERLAY and QUAD_OVERLAY_BAND_MASK
// (abi_check.js pins STROKE_OVERLAY and STROKE_BAND_* to match). readFlags returns -1 to skip.
function scanBanded(view, count, stride, readFlags) {
  if (!count) {
    return { baseCount: 0, overlayCount: 0, direct: true, baseMaxBand: 0, ovMaxBand: 0, baseCounts: null, ovCounts: null }
  }
  const data = new DataView(view.buffer, view.byteOffset, count * stride)
  let baseCount = 0
  let overlayCount = 0
  let seenOverlay = false
  let direct = true
  let baseMaxBand = 0, ovMaxBand = 0
  let baseCounts = null, ovCounts = null
  for (let i = 0; i < count; i++) {
    const flags = readFlags(data, i * stride)
    if (flags < 0) {
      direct = false
      continue
    }
    const b = flagBand(flags)
    if (flags & QUAD_OVERLAY) {
      seenOverlay = true
      if (b < ovMaxBand) direct = false
      else if (b > ovMaxBand) ovMaxBand = b
      if (b > 0 && !ovCounts) {
        ovCounts = new Uint32Array(256)
        ovCounts[0] = overlayCount
      }
      if (ovCounts) ovCounts[b]++
      overlayCount++
    } else {
      if (b < baseMaxBand) direct = false
      else if (b > baseMaxBand) baseMaxBand = b
      if (b > 0 && !baseCounts) {
        baseCounts = new Uint32Array(256)
        baseCounts[0] = baseCount
      }
      if (baseCounts) baseCounts[b]++
      baseCount++
      if (seenOverlay) direct = false
    }
  }
  return { baseCount, overlayCount, direct, baseMaxBand, ovMaxBand, baseCounts, ovCounts }
}

function scanQuads(quads, count, clipCount, field = null, pointerFocus = null) {
  return scanBanded(quads, count, STRIDE.quad, (data, off) => readQuadFlags(data, off, clipCount, field, pointerFocus))
}

function scanStrokes(strokes, count, clipCount) {
  return scanBanded(strokes, count, STRIDE.stroke, (data, off) => readStrokeCaps(data, off, clipCount))
}

function readTriFlags(data, off, clipCount) {
  if (!strokeClipOk(data.getUint32(off + TRI.clip, true), clipCount)) return -1
  return data.getUint32(off + TRI.flags, true)
}

function scanTris(tris, count, clipCount) {
  if (!tris) return scanBanded(null, 0, STRIDE.tri, () => -1)
  return scanBanded(tris, count, STRIDE.tri, (data, off) => readTriFlags(data, off, clipCount))
}

function triFill(data, p) {
  let r = 0, g = 0, b = 0, a = 0
  for (const off of [TRI.inkA, TRI.inkB, TRI.inkC]) {
    const c = decodePremulRgba(data, p + off)
    if (!c) continue
    r += c[0]; g += c[1]; b += c[2]; a += c[3]
  }
  if (!(a > 0)) return null
  return `rgba(${Math.round(r / 3)},${Math.round(g / 3)},${Math.round(b / 3)},${a / 3})`
}

// Chart washes fade with height. A flat average would hide that, so Canvas 2D uses a vertical gradient.
function triStyle(ctx, data, p, ay, by, cy) {
  const verts = [
    [ay, decodePremulRgba(data, p + TRI.inkA)],
    [by, decodePremulRgba(data, p + TRI.inkB)],
    [cy, decodePremulRgba(data, p + TRI.inkC)],
  ].filter(([, c]) => c)
  if (!verts.length) return null
  const minY = Math.min(ay, by, cy), maxY = Math.max(ay, by, cy)
  const same = verts.every(([, c]) => c[0] === verts[0][1][0] && c[1] === verts[0][1][1] && c[2] === verts[0][1][2] && Math.abs(c[3] - verts[0][1][3]) < 0.002)
  if (same || maxY - minY < 0.5 || typeof ctx.createLinearGradient !== 'function') return triFill(data, p)
  const gradient = ctx.createLinearGradient(0, minY, 0, maxY)
  if (!gradient?.addColorStop) return triFill(data, p)
  const stops = verts.map(([y, c]) => [(y - minY) / (maxY - minY), formatRgba(c)]).sort((a, b) => a[0] - b[0])
  let last = -1
  for (const [at, css] of stops) {
    if (at === last) continue
    gradient.addColorStop(at, css)
    last = at
  }
  return gradient
}

function createTriPainter(ctx, frame, data, fbClipCount) {
  return function drawOne(p) {
    const ax = data.getFloat32(p + TRI.a, true), ay = data.getFloat32(p + TRI.a + 4, true)
    const bx = data.getFloat32(p + TRI.b, true), by = data.getFloat32(p + TRI.b + 4, true)
    const cx = data.getFloat32(p + TRI.c, true), cy = data.getFloat32(p + TRI.c + 4, true)
    if (![ax, ay, bx, by, cx, cy].every(Number.isFinite)) return
    const fill = triStyle(ctx, data, p, ay, by, cy)
    if (!fill) return
    const clipIx = data.getUint32(p + TRI.clip, true)
    ctx.save()
    try {
      if (clipIx !== NO_CLIP) {
        const c = readClipSlot(frame.clips, fbClipCount, clipIx)
        clip(ctx, c.rect, c.radii)
      }
      ctx.fillStyle = fill
      ctx.beginPath()
      ctx.moveTo(ax, ay)
      ctx.lineTo(bx, by)
      ctx.lineTo(cx, cy)
      ctx.closePath()
      ctx.fill()
    } finally {
      ctx.restore()
    }
  }
}

// Bloodline
function trianglesOf(frame, clipCount) {
  const count = validCount(frame.tris, frame.triCount, STRIDE.tri)
  const data = count ? new DataView(frame.tris.buffer, frame.tris.byteOffset, count * STRIDE.tri) : null
  return [data, sortTriangles(data, count, clipCount)]
}

// Bloodline
function trianglesOf(frame, clipCount) {
  const count = validCount(frame.tris, frame.triCount, STRIDE.tri)
  const data = count ? new DataView(frame.tris.buffer, frame.tris.byteOffset, count * STRIDE.tri) : null
  return [data, sortTriangles(data, count, clipCount)]
}

function readTriFlags(data, off, clipCount) {
  if (!strokeClipOk(data.getUint32(off + TRI.meta, true), clipCount)) return -1
  return data.getUint32(off + TRI.meta + 4, true)
}

function scanTris(tris, count, clipCount) {
  return scanBanded(tris, count, STRIDE.tri, (data, off) => readTriFlags(data, off, clipCount))
}

function drawTri(ctx, frame, data, off, fbClipCount) {
  const clipIx = data.getUint32(off + TRI.meta, true)
  ctx.save()
  try {
    if (clipIx !== NO_CLIP) {
      const c = readClipSlot(frame.clips, fbClipCount, clipIx)
      clip(ctx, c.rect, c.radii)
    }
    const ink = decodePremulColor(data, off + TRI.ink)
    if (ink === 'transparent') return
    ctx.fillStyle = ink
    ctx.beginPath()
    ctx.moveTo(data.getFloat32(off + TRI.a, true), data.getFloat32(off + TRI.a + 4, true))
    ctx.lineTo(data.getFloat32(off + TRI.b, true), data.getFloat32(off + TRI.b + 4, true))
    ctx.lineTo(data.getFloat32(off + TRI.c, true), data.getFloat32(off + TRI.c + 4, true))
    ctx.closePath()
    ctx.fill()
  } finally {
    ctx.restore()
  }
}

// Bloodline
function trianglesOf(frame, clipCount) {
  const count = validCount(frame.tris, frame.triCount, STRIDE.tri)
  const data = count ? new DataView(frame.tris.buffer, frame.tris.byteOffset, count * STRIDE.tri) : null
  return [data, sortTriangles(data, count, clipCount)]
}

// Bloodline
function trianglesOf(frame, clipCount) {
  const count = validCount(frame.tris, frame.triCount, STRIDE.tri)
  const data = count ? new DataView(frame.tris.buffer, frame.tris.byteOffset, count * STRIDE.tri) : null
  return [data, sortTriangles(data, count, clipCount)]
}

// Bloodline
function trianglesOf(frame, clipCount) {
  const count = validCount(frame.tris, frame.triCount, STRIDE.tri)
  const data = count ? new DataView(frame.tris.buffer, frame.tris.byteOffset, count * STRIDE.tri) : null
  return [data, sortTriangles(data, count, clipCount)]
}

// Bloodline
function trianglesOf(frame, clipCount) {
  const count = validCount(frame.tris, frame.triCount, STRIDE.tri)
  const data = count ? new DataView(frame.tris.buffer, frame.tris.byteOffset, count * STRIDE.tri) : null
  return [data, sortTriangles(data, count, clipCount)]
}

function hasRunBox(r) {
  return Number.isFinite(r.x) && Number.isFinite(r.y) &&
    Number.isFinite(r.w) && Number.isFinite(r.h) && r.w > 0 && r.h > 0
}

// Knuth TwoSum rounding residual for s = fl(a + b).
function sumError(a, b, s) {
  const v = s - a
  return (a - (s - v)) + (b - v)
}

// Returns true when a + aw > b + bw in exact arithmetic, or conservatively on f64 overflow,
// so cancellation or rounding never hides a parent clip that extends past the run box.
function endExceeds(a, aw, b, bw) {
  const ae = a + aw
  const be = b + bw
  if (!Number.isFinite(ae) || !Number.isFinite(be)) return true
  if (ae !== be) return ae > be
  const aErr = sumError(a, aw, ae)
  const bErr = sumError(b, bw, be)
  return !Number.isFinite(aErr) || !Number.isFinite(bErr) || aErr > bErr
}

function scanRuns(runs, wantOverlay) {
  const info = { count: 0, minBand: 256, maxBand: 0, ordered: true, present: null }
  if (!runs || !runs.length) return info
  for (const r of runs) {
    if (!!r.overlay !== wantOverlay || !hasRunBox(r)) continue
    const b = runBand(r)
    if (b < info.maxBand) info.ordered = false
    else if (b > info.maxBand) info.maxBand = b
    if (b < info.minBand) info.minBand = b
    if (b > 0 && !info.present) {
      info.present = new Uint8Array(256)
      if (info.count > 0) info.present[0] = 1
    }
    if (info.present) info.present[b] = 1
    info.count++
  }
  return info
}

function needsInterleave(shapeCount, maxShapeBand, runsInfo) {
  return !!(runsInfo && shapeCount > 0 && runsInfo.count > 0 && maxShapeBand > runsInfo.minBand)
}

function crossesLayer(baseRuns, shapeCount) {
  return !!(baseRuns && shapeCount > 0 && baseRuns.count > 0)
}

function bucketRunsByBand(runs, wantOverlay, info) {
  const buckets = new Array(Math.max(info.maxBand, 0) + 1)
  if (!runs || !runs.length || !info.count) return buckets
  for (const r of runs) {
    if (!!r.overlay !== wantOverlay || !hasRunBox(r)) continue
    const b = runBand(r)
    if (b > info.maxBand) continue
    ;(buckets[b] ??= []).push(r)
  }
  return buckets
}

export function partitionQuads(quads, count) {
  const { baseCount, overlayCount, direct } = scanQuads(quads, count, 0x10000)
  return { baseCount, overlayCount, ordered: direct }
}

export function hasOverlayQuads(frame) {
  const count = validCount(frame.quads, frame.count, STRIDE.quad)
  if (!count) return false
  const fbClipCount = validCount(frame.clips, frame.clipCount, STRIDE.clip)
  const [field, pointerFocus] = suppressionTargets(frame)
  const data = new DataView(frame.quads.buffer, frame.quads.byteOffset, count * STRIDE.quad)
  for (let i = 0; i < count; i++) {
    const off = i * STRIDE.quad
    const flags = data.getUint32(off + QUAD.flags, true)
    if ((flags & QUAD_OVERLAY) !== 0 && instClipOk(flags, fbClipCount) &&
        !((field || pointerFocus) && isSuppressedQuad(data, off, field, pointerFocus))) {
      return true
    }
  }
  return false
}

// Rounded rectangles, rounded clips, and linear gradients for browsers without WebGPU, sharing
// the quad-rendering body with the pre-bucketed interleaved Canvas 2D pass.
function createQuadPainter(ctx, frame, data, fbClipCount, field, pointerFocus, scale) {
  const half = p => decodeHalf(data.getUint16(p, true))
  // Canvas expects straight sRGB; the GPU records contain premultiplied linear color.
  const color = p => decodePremulColor(data, p)
  // Bloodline: waveforms are thousands of plain rectangles, so square, unshadowed quads skip save, clip and roundRect.
  let lastInk = null
  const inks = new Map()
  const clipCache = new Array(fbClipCount)
  const getClip = slot => {
    let c = clipCache[slot]
    if (!c) {
      const raw = readClipSlot(frame.clips, fbClipCount, slot)
      const [cx, cy, cw, ch] = raw.rect
      const plain = (!raw.radii || !raw.radii.some(r => r > 0))
        && Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(cw) && Number.isFinite(ch)
      const none = cx === 0 && cy === 0 && cw === 0 && ch === 0
      c = clipCache[slot] = {
        rect: raw.rect, radii: raw.radii, plain,
        l: none ? -5e8 : cx, t: none ? -5e8 : cy, r: none ? 5e8 : cx + cw, b: none ? 5e8 : cy + ch,
      }
    }
    return c
  }
  const ink = p => {
    const key = data.getBigUint64(p, true)
    let css = inks.get(key)
    if (css === undefined) inks.set(key, css = color(p))
    return css
  }
  const drawPlain = (p, flags, x, y, w, h) => {
    if (data.getUint32(p + QUAD.kind, true) !== QUAD_KIND.rect || data.getBigUint64(p + QUAD.radii, true) !== 0n) return false
    if (half(p + QUAD.shadow) !== 0) return false
    let cl, ct, cr, cb
    if (flags & QUAD_CLIP_INDEX) {
      const c = getClip(flags >>> 16)
      if (!c.plain) return false
      cl = c.l; ct = c.t; cr = c.r; cb = c.b
    } else {
      const cx = data.getFloat32(p + QUAD.clip, true)
      const cy = data.getFloat32(p + QUAD.clip + 4, true)
      const cw = data.getFloat32(p + QUAD.clip + 8, true)
      const ch = data.getFloat32(p + QUAD.clip + 12, true)
      if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(cw) || !Number.isFinite(ch)) return false
      if (cx === 0 && cy === 0 && cw === 0 && ch === 0) { cl = ct = -5e8; cr = cb = 5e8 }
      else { cl = cx; ct = cy; cr = cx + cw; cb = cy + ch }
    }
    // Bloodline: skip plain quads clipped entirely out before decoding colours or changing fillStyle.
    if (x >= cr || x + w <= cl || y >= cb || y + h <= ct) return true
    const fill = (l, t, r, b) => {
      l = l > cl ? l : cl; t = t > ct ? t : ct; r = r < cr ? r : cr; b = b < cb ? b : cb
      if (r > l && b > t) ctx.fillRect(l, t, r - l, b - t)
    }
    const css = ink(p + QUAD.fill)
    // Firefox reads the text of a colour again each time it is set.
    if (css !== lastInk) ctx.fillStyle = lastInk = css
    fill(x, y, x + w, y + h)
    const edge = Math.min(finiteNonNeg(half(p + QUAD.border)), w / 2, h / 2)
    if (edge > 0) {
      const edgeCss = ink(p + QUAD.secondInk)
      if (edgeCss !== 'transparent') {
        if (edgeCss !== lastInk) ctx.fillStyle = lastInk = edgeCss
        fill(x, y, x + w, y + edge)
        fill(x, y + h - edge, x + w, y + h)
        fill(x, y + edge, x + edge, y + h - edge)
        fill(x + w - edge, y + edge, x + w, y + h - edge)
      }
    }
    return true
  }
  // `goesOn` says that nothing else was painted since the last one.
  return function drawOne(p, flags, goesOn = false) {
    if (!goesOn) lastInk = null
    if ((field || pointerFocus) && isSuppressedQuad(data, p, field, pointerFocus)) return
    const x = data.getFloat32(p + QUAD.rect, true)
    const y = data.getFloat32(p + QUAD.rect + 4, true)
    const w = data.getFloat32(p + QUAD.rect + 8, true)
    const h = data.getFloat32(p + QUAD.rect + 12, true)
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h) || !(w > 0 && h > 0)) return
    if (drawPlain(p, flags, x, y, w, h)) return // Bloodline
    lastInk = null
    const kind = data.getUint32(p + QUAD.kind, true)
    const radii = [
      finiteNonNeg(half(p + QUAD.radii)),
      finiteNonNeg(half(p + QUAD.radii + 2)),
      finiteNonNeg(half(p + QUAD.radii + 4)),
      finiteNonNeg(half(p + QUAD.radii + 6)),
    ]
    const border = finiteNonNeg(half(p + QUAD.border))
    ctx.save()
    try {
      reset2dPaintState(ctx)
      if (flags & QUAD_CLIP_INDEX) {
        const c = getClip(flags >>> 16)
        clip(ctx, c.rect, c.radii)
      } else {
        clip(ctx, [
          data.getFloat32(p + QUAD.clip, true),
          data.getFloat32(p + QUAD.clip + 4, true),
          data.getFloat32(p + QUAD.clip + 8, true),
          data.getFloat32(p + QUAD.clip + 12, true),
        ])
      }
      let hasShadow = false
      let blur = 0, dy = 0, sa = 0
      let strokeStyle = null
      if (kind === QUAD_KIND.gradient) {
        const vertical = half(p + QUAD.shadow) > 0.5
        const g = vertical
          ? ctx.createLinearGradient(x, y, x, y + h)
          : ctx.createLinearGradient(x, y, x + w, y)
        const [stop0, stop1] = decodeGradientStops(data, p + QUAD.fill, p + QUAD.secondInk)
        g.addColorStop(0, stop0)
        g.addColorStop(1, stop1)
        ctx.fillStyle = g
        const rimAlpha = Math.min(1, finiteNonNeg(half(p + QUAD.shadow + 2)))
        if (border > 0 && rimAlpha > 0.001) strokeStyle = `rgba(255,255,255,${rimAlpha})`
      } else {
        ctx.fillStyle = color(p + QUAD.fill)
        if (kind === QUAD_KIND.rect) {
          blur = finiteNonNeg(half(p + QUAD.shadow))
          const rawDy = half(p + QUAD.shadow + 2)
          dy = Number.isFinite(rawDy) ? rawDy : 0
          sa = Math.min(1, finiteNonNeg(half(p + QUAD.shadow + 6)))
          hasShadow = blur > 0.01 && sa > 0.001
        }
        if (border > 0 && kind !== QUAD_KIND.glow && kind !== QUAD_KIND.vibrancy) {
          strokeStyle = color(p + QUAD.secondInk)
        }
      }
      // Canvas multiplies shadow alpha by fill alpha, so cast clear-fill shadows from an offscreen opaque path.
      const clearShadow = hasShadow && finiteNonNeg(half(p + QUAD.fill + 6)) === 0
      const shadowShift = clearShadow ? Math.ceil(Math.max(0, x) + w + blur * 4 + 64) + 4096 : 0
      const skipShadowFill = clearShadow && (x - shadowShift + w >= 0 || !Number.isFinite(shadowShift * scale))
      ctx.beginPath()
      ctx.roundRect(skipShadowFill ? x : x - shadowShift, y, w, h, radii)
      if (hasShadow && !skipShadowFill) {
        ctx.save()
        try {
          if (clearShadow) ctx.fillStyle = '#000'
          ctx.shadowColor = `rgba(0,0,0,${sa})`
          ctx.shadowBlur = blur * scale
          ctx.shadowOffsetX = shadowShift * scale
          ctx.shadowOffsetY = dy * scale
          ctx.fill()
        } finally {
          ctx.restore()
        }
        reset2dPaintState(ctx)
        if (clearShadow && strokeStyle) {
          ctx.beginPath()
          ctx.roundRect(x, y, w, h, radii)
        }
      } else if (!hasShadow) {
        ctx.fill()
      }
      if (strokeStyle) {
        ctx.clip()
        ctx.lineWidth = 2 * border
        ctx.strokeStyle = strokeStyle
        ctx.stroke()
      }
    } finally {
      ctx.restore()
    }
  }
}

// Rounded rectangles, rounded clips, and linear gradients for browsers without WebGPU.
// `layer` selects `'all'` (base then overlay), `'base'`, or `'overlay'`. `band` defaults to `-1`:
// `null`/`undefined` or any finite negative integer draws all bands in stable ascending 8-bit band
// order per layer pass; integer `0..255` filters to that exact band; all other values (including
// `NaN`, `±Infinity`, non-integers, and values `> 255`) match none (still honoring `clear`).
export function drawQuads2d(ctx, frame, width, height, scale, layer = 'all', clear = true, band = -1) {
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  if (clear) ctx.clearRect(0, 0, width, height)
  const wantBand = parseBandFilter(band)
  if (wantBand === -2) return
  const count = validCount(frame.quads, frame.count, STRIDE.quad)
  if (!count) return
  const fbClipCount = validCount(frame.clips, frame.clipCount, STRIDE.clip)
  const data = new DataView(frame.quads.buffer, frame.quads.byteOffset, count * STRIDE.quad)
  const [field, pointerFocus] = suppressionTargets(frame)
  const drawOne = createQuadPainter(ctx, frame, data, fbClipCount, field, pointerFocus, scale)
  const passes = layer === 'base' ? [false] : layer === 'overlay' ? [true] : [false, true]
  if (wantBand >= 0) {
    for (const wantOverlay of passes) {
      let drew = false
      for (let i = 0; i < count; i++) {
        const p = STRIDE.quad * i
        const flags = data.getUint32(p + QUAD.flags, true)
        if (((flags & QUAD_OVERLAY) !== 0) !== wantOverlay) continue
        if (flagBand(flags) !== wantBand || !instClipOk(flags, fbClipCount)) continue
        drawOne(p, flags, drew)
        drew = true
      }
    }
    return
  }
  const part = scanQuads(frame.quads, count, fbClipCount, field, pointerFocus)
  if (!part.baseCount && !part.overlayCount) return
  const order = part.direct ? null : buildQuadBuckets(data, count, fbClipCount, field, pointerFocus, part).order
  for (const wantOverlay of passes) {
    const layerCount = wantOverlay ? part.overlayCount : part.baseCount
    if (!layerCount) continue
    if (order) {
      const start = wantOverlay ? part.baseCount : 0
      for (let i = 0; i < layerCount; i++) {
        const p = order[start + i]
        drawOne(p, data.getUint32(p + QUAD.flags, true), i > 0)
      }
    } else {
      let drew = false
      for (let i = 0; i < count; i++) {
        const p = STRIDE.quad * i
        const flags = data.getUint32(p + QUAD.flags, true)
        if (((flags & QUAD_OVERLAY) !== 0) !== wantOverlay) continue
        if (!instClipOk(flags, fbClipCount) || ((field || pointerFocus) && isSuppressedQuad(data, p, field, pointerFocus))) continue
        drawOne(p, flags, drew)
        drew = true
      }
    }
  }
}

// Canvas 2D quadratic Bezier arc-length helpers matching stroke_fs on the GPU.
function bezierSpeedInt(x, d2, eps) {
  const r = Math.sqrt(x * x + d2)
  let lt = 0
  if (d2 > eps) {
    lt = d2 * Math.sign(x) * Math.log(Math.max((Math.abs(x) + r) / Math.sqrt(d2), 1))
  }
  return 0.5 * (x * r + lt)
}

function bezierArcLen(ax, ay, bx, by, t) {
  const c2 = ax * ax + ay * ay
  const a2 = bx * bx + by * by
  if (a2 <= 1e-4 * c2) return t * Math.hypot(ax + 0.5 * t * bx, ay + 0.5 * t * by)
  const sa = Math.sqrt(a2)
  const u0 = (ax * bx + ay * by) / sa
  const u1 = u0 + sa * t
  const d2 = Math.max(c2 - u0 * u0, 0)
  const eps = 1e-10 * Math.max(c2, a2)
  return Math.max((bezierSpeedInt(u1, d2, eps) - bezierSpeedInt(u0, d2, eps)) / sa, 0)
}

function bezierTForS(ax, ay, bx, by, total, sNorm) {
  if (sNorm <= 0 || sNorm >= 1 || total <= 1e-6) return sNorm
  const goal = sNorm * total
  let lo = 0
  let hi = 1
  let t = sNorm
  for (let i = 0; i < 6; i++) {
    const err = bezierArcLen(ax, ay, bx, by, t) - goal
    if (Math.abs(err) <= 1e-5 * total) return t
    if (err < 0) lo = t
    else hi = t
    const spd = Math.hypot(ax + t * bx, ay + t * by)
    const mid = 0.5 * (lo + hi)
    const cand = spd > 1e-5 ? t - err / spd : mid
    t = cand > lo && cand < hi ? cand : mid
  }
  return t
}

function subdivideQuadBezier(x0, y0, cx, cy, x1, y1, t0, t1) {
  const lerp = (a, b, t) => a + (b - a) * t
  const ax = lerp(x0, cx, t0), ay = lerp(y0, cy, t0)
  const bx = lerp(cx, x1, t0), by = lerp(cy, y1, t0)
  const px = lerp(ax, bx, t0), py = lerp(ay, by, t0)
  const t = t0 >= 1 ? 0 : (t1 - t0) / (1 - t0)
  const c1x = lerp(px, bx, t), c1y = lerp(py, by, t)
  const r2x = lerp(bx, x1, t), r2y = lerp(by, y1, t)
  return [px, py, c1x, c1y, lerp(c1x, r2x, t), lerp(c1y, r2y, t)]
}

function trimBezier2d(x0, y0, cx, cy, x1, y1, lo, hi) {
  if (lo === 0 && hi === 1) return [x0, y0, cx, cy, x1, y1]
  const ax = cx - x0, ay = cy - y0
  const bx = x0 - 2 * cx + x1, by = y0 - 2 * cy + y1
  let curved = false
  let total = 0
  if (bx * bx + by * by > 1e-4 * (ax * ax + ay * ay)) {
    total = bezierArcLen(ax, ay, bx, by, 1)
    curved = Number.isFinite(total) && total > 1e-6
  }
  const t0 = curved ? bezierTForS(ax, ay, bx, by, total, lo) : lo
  const t1 = curved ? Math.max(t0, bezierTForS(ax, ay, bx, by, total, hi)) : hi
  return subdivideQuadBezier(x0, y0, cx, cy, x1, y1, t0, t1)
}

function bezierEndTangent(tx, ty, dx, dy) {
  const t2 = tx * tx + ty * ty
  return t2 < 1e-8 && dx * dx + dy * dy > t2 ? [dx, dy] : [tx, ty]
}

function fillDisc(ctx, x, y, r) {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, TAU)
  ctx.fill()
}

function fillRoundCap(ctx, x, y, r, outAngle) {
  ctx.beginPath()
  ctx.arc(x, y, r, outAngle - HALF_PI, outAngle + HALF_PI)
  ctx.fill()
}

function fillSector(ctx, x, y, r, a0, a1, ccw) {
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.arc(x, y, r, a0, a1, ccw)
  ctx.fill()
}

// Canvas 2D stroke fallback approximating WebGPU's stroke_fs. Remaining approximations:
// - Per-pixel tail feather alpha (arc.z) and IGN dither are WebGPU-only.
// - [s0, s1] is clamped to [0, 1] (no extrapolated caps for s0 < 0 or s1 > 1), and s1 <= s0 is
//   skipped (including s0 === s1 with CAP_ROUND).
// - STROKE_KIND.line draws p0 -> p2 directly (Ctx.line sets ctrl to the midpoint).
// - STROKE_KIND.bezier with coincident endpoints and a distinct control point (p0 === p2 !== ctrl)
//   traces the folded curve via quadraticCurveTo, whereas WGSL bezier_t starts Newton iteration at
//   t = 0.5 where the derivative is zero and stays at t = 0.5.
// - STROKE_KIND.arc skips sweep === 0 (also rejected by Ctx.arc; raw stroke_fs uses t = 0) and
//   draws the trimmed [start, end] span clamped to one full turn, whereas stroke_fs wraps angles
//   into the first turn when |sweep| > 2*pi.
// - setLineDash advances along geometric path length rather than |end_w.w| when a caller supplies
//   a mismatched lenPt (including r === 0 arcs with lenPt !== 0, which gate on dash phase at lo);
//   non-finite lenPt is normalized to 0 (solid), whereas WGSL stroke_fs reads raw end_w.w.
// - CAP_ROUND | CAP_DASH strokes the dashed body with butt caps and fills outward endpoint
//   semicircles separately, which can leave a sub-pixel AA seam on translucent ink or overlap on
//   degenerate, tight-curvature (e.g. hw > r), or self-overlapping curves.
// Canvas 2D fills a triangle from its three corners. A stroke of the same ink covers the hairline that two fills leave on a shared edge.
function drawTris2d(ctx, frame, wantOverlay, scale) {
  const count = validCount(frame.tris, frame.triCount, STRIDE.tri)
  if (!count) return
  const data = new DataView(frame.tris.buffer, frame.tris.byteOffset, count * STRIDE.tri)
  const clipCount = validCount(frame.clips, frame.clipCount, STRIDE.clip)
  for (let i = 0; i < count; i++) {
    const p = i * STRIDE.tri
    const flags = data.getUint32(p + TRI.meta + 4, true)
    if (((flags & QUAD_OVERLAY) !== 0) !== wantOverlay) continue
    const ax = data.getFloat32(p + TRI.a, true), ay = data.getFloat32(p + TRI.a + 4, true)
    const bx = data.getFloat32(p + TRI.b, true), by = data.getFloat32(p + TRI.b + 4, true)
    const cx = data.getFloat32(p + TRI.c, true), cy = data.getFloat32(p + TRI.c + 4, true)
    if (![ax, ay, bx, by, cx, cy].every(Number.isFinite)) continue
    const inks = [TRI.inkA, TRI.inkB, TRI.inkC].map((at) => decodePremulColor(data, p + at))
    if (inks.every((one) => one === 'transparent')) continue
    const clipIx = data.getUint32(p + TRI.meta, true)
    if (!strokeClipOk(clipIx, clipCount)) continue
    ctx.save()
    try {
      reset2dPaintState(ctx)
      if (clipIx !== NO_CLIP) {
        const c = readClipSlot(frame.clips, clipCount, clipIx)
        clip(ctx, c.rect, c.radii)
      }
      ctx.beginPath()
      ctx.moveTo(ax, ay)
      ctx.lineTo(bx, by)
      ctx.lineTo(cx, cy)
      ctx.closePath()
      let col = inks[0]
      // Canvas 2D has no blend between three corners: it goes from the first to the middle of the side across.
      if (inks[1] !== col || inks[2] !== col) {
        const [from, to] = decodeGradientStops(data, p + TRI.inkA, p + TRI.inkB)
        const across = ctx.createLinearGradient?.(ax, ay, (bx + cx) / 2, (by + cy) / 2)
        if (across) {
          across.addColorStop(0, from)
          across.addColorStop(1, to)
          col = across
        }
      }
      ctx.fillStyle = col
      ctx.fill()
      ctx.strokeStyle = col
      ctx.lineWidth = 1 / Math.max(scale, 1e-4)
      ctx.lineJoin = 'miter'
      ctx.stroke()
    } finally {
      ctx.restore()
    }
  }
}

// Bloodline: whether the solid, opaque line with round ends at `b` begins where the one at `a` ends and looks the same. Then both
// together are the same picture as one line with a round corner.
function followsOn(data, a, b) {
  const same = (at) => data.getUint32(a + at, true) === data.getUint32(b + at, true)
  return data.getUint32(a + STROKE.meta + 12, true) === STROKE_KIND.line && same(STROKE.meta + 12)
    && data.getFloat32(a + STROKE.endW, true) === data.getFloat32(b + STROKE.ctrl, true)
    && data.getFloat32(a + STROKE.endW + 4, true) === data.getFloat32(b + STROKE.ctrl + 4, true)
    && (data.getUint32(a + STROKE.meta + 8, true) & (CAP_ROUND | CAP_DASH)) === CAP_ROUND && same(STROKE.meta + 8)
    && data.getFloat32(a + STROKE.endW + 8, true) > 0 && same(STROKE.endW + 8) && same(STROKE.meta)
    && same(STROKE.ink) && same(STROKE.ink + 4) && data.getUint16(a + STROKE.ink + 6, true) === HALF_ONE
    && wholeLine(data, a) && wholeLine(data, b)
}
const HALF_ONE = 0x3c00
const wholeLine = (data, p) => data.getUint16(p + STROKE.arc, true) === 0 && data.getUint16(p + STROKE.arc + 2, true) === HALF_ONE
  && [0, 4].every((at) => Number.isFinite(data.getFloat32(p + STROKE.ctrl + at, true)) && Number.isFinite(data.getFloat32(p + STROKE.endW + at, true)))

function drawChain(ctx, frame, data, clipCount, places) {
  const [first] = places, slot = data.getUint32(first + STROKE.meta, true)
  if (!strokeClipOk(slot, clipCount)) return
  ctx.save()
  reset2dPaintState(ctx)
  if (slot !== NO_CLIP) {
    const c = readClipSlot(frame.clips, clipCount, slot)
    clip(ctx, c.rect, c.radii)
  }
  ctx.strokeStyle = decodePremulColor(data, first + STROKE.ink)
  ctx.lineWidth = data.getFloat32(first + STROKE.endW + 8, true) * 2
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(data.getFloat32(first + STROKE.ctrl, true), data.getFloat32(first + STROKE.ctrl + 4, true))
  for (const p of places) ctx.lineTo(data.getFloat32(p + STROKE.endW, true), data.getFloat32(p + STROKE.endW + 4, true))
  ctx.stroke()
  ctx.restore()
}

// Bloodline: whether the solid, opaque line with round ends at `b` begins where the one at `a` ends and looks the same. Then both
// together are the same picture as one line with a round corner.
function followsOn(data, a, b) {
  const same = (at) => data.getUint32(a + at, true) === data.getUint32(b + at, true)
  return data.getUint32(a + STROKE.meta + 12, true) === STROKE_KIND.line && same(STROKE.meta + 12)
    && data.getFloat32(a + STROKE.endW, true) === data.getFloat32(b + STROKE.ctrl, true)
    && data.getFloat32(a + STROKE.endW + 4, true) === data.getFloat32(b + STROKE.ctrl + 4, true)
    && (data.getUint32(a + STROKE.meta + 8, true) & (CAP_ROUND | CAP_DASH)) === CAP_ROUND && same(STROKE.meta + 8)
    && data.getFloat32(a + STROKE.endW + 8, true) > 0 && same(STROKE.endW + 8) && same(STROKE.meta)
    && same(STROKE.ink) && same(STROKE.ink + 4) && data.getUint16(a + STROKE.ink + 6, true) === HALF_ONE
    && wholeLine(data, a) && wholeLine(data, b)
}
const HALF_ONE = 0x3c00
const wholeLine = (data, p) => data.getUint16(p + STROKE.arc, true) === 0 && data.getUint16(p + STROKE.arc + 2, true) === HALF_ONE
  && [0, 4].every((at) => Number.isFinite(data.getFloat32(p + STROKE.ctrl + at, true)) && Number.isFinite(data.getFloat32(p + STROKE.endW + at, true)))

function drawChain(ctx, frame, data, clipCount, places) {
  const [first] = places, slot = data.getUint32(first + STROKE.meta, true)
  if (!strokeClipOk(slot, clipCount)) return
  ctx.save()
  reset2dPaintState(ctx)
  if (slot !== NO_CLIP) {
    const c = readClipSlot(frame.clips, clipCount, slot)
    clip(ctx, c.rect, c.radii)
  }
  ctx.strokeStyle = decodePremulColor(data, first + STROKE.ink)
  ctx.lineWidth = data.getFloat32(first + STROKE.endW + 8, true) * 2
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(data.getFloat32(first + STROKE.ctrl, true), data.getFloat32(first + STROKE.ctrl + 4, true))
  for (const p of places) ctx.lineTo(data.getFloat32(p + STROKE.endW, true), data.getFloat32(p + STROKE.endW + 4, true))
  ctx.stroke()
  ctx.restore()
}

// Bloodline: whether the solid, opaque line with round ends at `b` begins where the one at `a` ends and looks the same. Then both
// together are the same picture as one line with a round corner.
function followsOn(data, a, b) {
  const same = (at) => data.getUint32(a + at, true) === data.getUint32(b + at, true)
  return data.getUint32(a + STROKE.meta + 12, true) === STROKE_KIND.line && same(STROKE.meta + 12)
    && data.getFloat32(a + STROKE.endW, true) === data.getFloat32(b + STROKE.ctrl, true)
    && data.getFloat32(a + STROKE.endW + 4, true) === data.getFloat32(b + STROKE.ctrl + 4, true)
    && (data.getUint32(a + STROKE.meta + 8, true) & (CAP_ROUND | CAP_DASH)) === CAP_ROUND && same(STROKE.meta + 8)
    && data.getFloat32(a + STROKE.endW + 8, true) > 0 && same(STROKE.endW + 8) && same(STROKE.meta)
    && same(STROKE.ink) && same(STROKE.ink + 4) && data.getUint16(a + STROKE.ink + 6, true) === HALF_ONE
    && wholeLine(data, a) && wholeLine(data, b)
}
const HALF_ONE = 0x3c00
const wholeLine = (data, p) => data.getUint16(p + STROKE.arc, true) === 0 && data.getUint16(p + STROKE.arc + 2, true) === HALF_ONE
  && [0, 4].every((at) => Number.isFinite(data.getFloat32(p + STROKE.ctrl + at, true)) && Number.isFinite(data.getFloat32(p + STROKE.endW + at, true)))

function drawChain(ctx, frame, data, clipCount, places) {
  const [first] = places, slot = data.getUint32(first + STROKE.meta, true)
  if (!strokeClipOk(slot, clipCount)) return
  ctx.save()
  reset2dPaintState(ctx)
  if (slot !== NO_CLIP) {
    const c = readClipSlot(frame.clips, clipCount, slot)
    clip(ctx, c.rect, c.radii)
  }
  ctx.strokeStyle = decodePremulColor(data, first + STROKE.ink)
  ctx.lineWidth = data.getFloat32(first + STROKE.endW + 8, true) * 2
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(data.getFloat32(first + STROKE.ctrl, true), data.getFloat32(first + STROKE.ctrl + 4, true))
  for (const p of places) ctx.lineTo(data.getFloat32(p + STROKE.endW, true), data.getFloat32(p + STROKE.endW + 4, true))
  ctx.stroke()
  ctx.restore()
}

// Bloodline: whether the solid, opaque line with round ends at `b` begins where the one at `a` ends and looks the same. Then both
// together are the same picture as one line with a round corner.
function followsOn(data, a, b) {
  const same = (at) => data.getUint32(a + at, true) === data.getUint32(b + at, true)
  return data.getUint32(a + STROKE.meta + 12, true) === STROKE_KIND.line && same(STROKE.meta + 12)
    && data.getFloat32(a + STROKE.endW, true) === data.getFloat32(b + STROKE.ctrl, true)
    && data.getFloat32(a + STROKE.endW + 4, true) === data.getFloat32(b + STROKE.ctrl + 4, true)
    && (data.getUint32(a + STROKE.meta + 8, true) & (CAP_ROUND | CAP_DASH)) === CAP_ROUND && same(STROKE.meta + 8)
    && data.getFloat32(a + STROKE.endW + 8, true) > 0 && same(STROKE.endW + 8) && same(STROKE.meta)
    && same(STROKE.ink) && same(STROKE.ink + 4) && data.getUint16(a + STROKE.ink + 6, true) === HALF_ONE
    && wholeLine(data, a) && wholeLine(data, b)
}
const HALF_ONE = 0x3c00
const wholeLine = (data, p) => data.getUint16(p + STROKE.arc, true) === 0 && data.getUint16(p + STROKE.arc + 2, true) === HALF_ONE
  && [0, 4].every((at) => Number.isFinite(data.getFloat32(p + STROKE.ctrl + at, true)) && Number.isFinite(data.getFloat32(p + STROKE.endW + at, true)))

function drawChain(ctx, frame, data, clipCount, places) {
  const [first] = places, slot = data.getUint32(first + STROKE.meta, true)
  if (!strokeClipOk(slot, clipCount)) return
  ctx.save()
  reset2dPaintState(ctx)
  if (slot !== NO_CLIP) {
    const c = readClipSlot(frame.clips, clipCount, slot)
    clip(ctx, c.rect, c.radii)
  }
  ctx.strokeStyle = decodePremulColor(data, first + STROKE.ink)
  ctx.lineWidth = data.getFloat32(first + STROKE.endW + 8, true) * 2
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(data.getFloat32(first + STROKE.ctrl, true), data.getFloat32(first + STROKE.ctrl + 4, true))
  for (const p of places) ctx.lineTo(data.getFloat32(p + STROKE.endW, true), data.getFloat32(p + STROKE.endW + 4, true))
  ctx.stroke()
  ctx.restore()
}

// Bloodline: whether the solid, opaque line with round ends at `b` begins where the one at `a` ends and looks the same. Then both
// together are the same picture as one line with a round corner.
function followsOn(data, a, b) {
  const same = (at) => data.getUint32(a + at, true) === data.getUint32(b + at, true)
  return data.getUint32(a + STROKE.meta + 12, true) === STROKE_KIND.line && same(STROKE.meta + 12)
    && data.getFloat32(a + STROKE.endW, true) === data.getFloat32(b + STROKE.ctrl, true)
    && data.getFloat32(a + STROKE.endW + 4, true) === data.getFloat32(b + STROKE.ctrl + 4, true)
    && (data.getUint32(a + STROKE.meta + 8, true) & (CAP_ROUND | CAP_DASH)) === CAP_ROUND && same(STROKE.meta + 8)
    && data.getFloat32(a + STROKE.endW + 8, true) > 0 && same(STROKE.endW + 8) && same(STROKE.meta)
    && same(STROKE.ink) && same(STROKE.ink + 4) && data.getUint16(a + STROKE.ink + 6, true) === HALF_ONE
    && wholeLine(data, a) && wholeLine(data, b)
}
const HALF_ONE = 0x3c00
const wholeLine = (data, p) => data.getUint16(p + STROKE.arc, true) === 0 && data.getUint16(p + STROKE.arc + 2, true) === HALF_ONE
  && [0, 4].every((at) => Number.isFinite(data.getFloat32(p + STROKE.ctrl + at, true)) && Number.isFinite(data.getFloat32(p + STROKE.endW + at, true)))

function drawChain(ctx, frame, data, clipCount, places) {
  const [first] = places, slot = data.getUint32(first + STROKE.meta, true)
  if (!strokeClipOk(slot, clipCount)) return
  ctx.save()
  reset2dPaintState(ctx)
  if (slot !== NO_CLIP) {
    const c = readClipSlot(frame.clips, clipCount, slot)
    clip(ctx, c.rect, c.radii)
  }
  ctx.strokeStyle = decodePremulColor(data, first + STROKE.ink)
  ctx.lineWidth = data.getFloat32(first + STROKE.endW + 8, true) * 2
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(data.getFloat32(first + STROKE.ctrl, true), data.getFloat32(first + STROKE.ctrl + 4, true))
  for (const p of places) ctx.lineTo(data.getFloat32(p + STROKE.endW, true), data.getFloat32(p + STROKE.endW + 4, true))
  ctx.stroke()
  ctx.restore()
}

// Bloodline: whether the solid, opaque line with round ends at `b` begins where the one at `a` ends and looks the same. Then both
// together are the same picture as one line with a round corner.
function followsOn(data, a, b) {
  const same = (at) => data.getUint32(a + at, true) === data.getUint32(b + at, true)
  return data.getUint32(a + STROKE.meta + 12, true) === STROKE_KIND.line && same(STROKE.meta + 12)
    && data.getFloat32(a + STROKE.endW, true) === data.getFloat32(b + STROKE.ctrl, true)
    && data.getFloat32(a + STROKE.endW + 4, true) === data.getFloat32(b + STROKE.ctrl + 4, true)
    && (data.getUint32(a + STROKE.meta + 8, true) & (CAP_ROUND | CAP_DASH)) === CAP_ROUND && same(STROKE.meta + 8)
    && data.getFloat32(a + STROKE.endW + 8, true) > 0 && same(STROKE.endW + 8) && same(STROKE.meta)
    && same(STROKE.ink) && same(STROKE.ink + 4) && data.getUint16(a + STROKE.ink + 6, true) === HALF_ONE
    && wholeLine(data, a) && wholeLine(data, b)
}
const HALF_ONE = 0x3c00
const wholeLine = (data, p) => data.getUint16(p + STROKE.arc, true) === 0 && data.getUint16(p + STROKE.arc + 2, true) === HALF_ONE
  && [0, 4].every((at) => Number.isFinite(data.getFloat32(p + STROKE.ctrl + at, true)) && Number.isFinite(data.getFloat32(p + STROKE.endW + at, true)))

function drawChain(ctx, frame, data, clipCount, places) {
  const [first] = places, slot = data.getUint32(first + STROKE.meta, true)
  if (!strokeClipOk(slot, clipCount)) return
  ctx.save()
  reset2dPaintState(ctx)
  if (slot !== NO_CLIP) {
    const c = readClipSlot(frame.clips, clipCount, slot)
    clip(ctx, c.rect, c.radii)
  }
  ctx.strokeStyle = decodePremulColor(data, first + STROKE.ink)
  ctx.lineWidth = data.getFloat32(first + STROKE.endW + 8, true) * 2
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(data.getFloat32(first + STROKE.ctrl, true), data.getFloat32(first + STROKE.ctrl + 4, true))
  for (const p of places) ctx.lineTo(data.getFloat32(p + STROKE.endW, true), data.getFloat32(p + STROKE.endW + 4, true))
  ctx.stroke()
  ctx.restore()
}

function createStrokePainter(ctx, frame, data, fbClipCount, scale) {
  // Bloodline: reuse stroke state across consecutive plain lines.
  let lastStroke = null, lastWidth = -1, lastCap = null, lastDisc = null, lastInk = null, lastCss = null
  return function drawOne(p, goesOn = false) {
    if (!goesOn) {
      lastStroke = null
      lastWidth = -1
      lastCap = null
      lastDisc = null
    }
    const clipIx = data.getUint32(p + STROKE.meta, true)
    if (!strokeClipOk(clipIx, fbClipCount)) return
    const kind = data.getUint32(p + STROKE.meta + 12, true)
    if (kind !== STROKE_KIND.line && kind !== STROKE_KIND.bezier && kind !== STROKE_KIND.arc) return
    const x0 = data.getFloat32(p + STROKE.ctrl, true)
    const y0 = data.getFloat32(p + STROKE.ctrl + 4, true)
    const cx = data.getFloat32(p + STROKE.ctrl + 8, true)
    const cy = data.getFloat32(p + STROKE.ctrl + 12, true)
    const x1 = data.getFloat32(p + STROKE.endW, true)
    const y1 = data.getFloat32(p + STROKE.endW + 4, true)
    const hw = data.getFloat32(p + STROKE.endW + 8, true)
    const lenPt = data.getFloat32(p + STROKE.endW + 12, true)
    if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(hw) || !(hw > 0)) return
    const isArc = kind === STROKE_KIND.arc
    const sweep = isArc ? cy - cx : 0
    if (isArc) {
      if (!Number.isFinite(x1) || x1 < 0 || !Number.isFinite(sweep) || sweep === 0) return
    } else if (!Number.isFinite(x1) || !Number.isFinite(y1)) return
    const s0 = decodeHalf(data.getUint16(p + STROKE.arc, true))
    const s1 = decodeHalf(data.getUint16(p + STROKE.arc + 2, true))
    const period = decodeHalf(data.getUint16(p + STROKE.arc + 6, true))
    if (!Number.isFinite(s0) || !Number.isFinite(s1) || !(s1 > s0)) return
    const lo = Math.max(0, s0)
    const hi = Math.min(1, s1)
    if (!(hi > lo)) return
    // Bloodline: reading a colour and writing it as a text takes longer than a dot.
    const inkWord = data.getBigUint64(p + STROKE.ink, true)
    if (inkWord !== lastInk) { lastInk = inkWord; lastCss = decodePremulColor(data, p + STROKE.ink) }
    const col = lastCss
    if (col === 'transparent') return
    const dutyQ8 = data.getUint32(p + STROKE.meta + 4, true)
    const caps = data.getUint32(p + STROKE.meta + 8, true)
    const roundCap = (caps & CAP_ROUND) !== 0
    const dashed = (caps & CAP_DASH) !== 0 && Number.isFinite(period) && period > 0.01
    const duty = dashed ? Math.min(255, dutyQ8) / 255 : 1
    // lenPt === 0 gives fract(0) = 0 <= duty in stroke_fs (solid); substituting 0 for non-finite
    // lenPt is defensive normalization matching pkg/ui/inspect/layout_lint.blood (WGSL stroke_fs
    // uses raw end_w.w).
    const useLen = Number.isFinite(lenPt) ? lenPt : 0
    const activeDash = dashed && useLen !== 0 && duty < 1
    const dashOn = s => {
      const raw = s * useLen / period
      return Number.isFinite(raw) && raw - Math.floor(raw) <= duty
    }

    // Resolve geometry and drop empty strokes before ctx.save().
    let disc = null
    let sector = null
    let bez = null
    let arcStart = 0, arcEnd = 0, fullCircle = false
    if (isArc) {
      arcStart = cx + sweep * lo
      arcEnd = cx + sweep * hi
      fullCircle = Math.abs(arcEnd - arcStart) >= TAU - 1e-6
      if (fullCircle) arcEnd = arcStart + (sweep > 0 ? TAU : -TAU)
      if (x1 === 0) {
        const onLo = !activeDash || dashOn(lo)
        const drawIn = !activeDash || (duty > 0 && onLo)
        const drawOut = roundCap && !fullCircle && onLo
        if (drawIn && (fullCircle || drawOut)) disc = [x0, y0]
        else if (drawIn) sector = [arcStart, arcEnd, sweep < 0]
        else if (drawOut) sector = [arcEnd, arcStart, sweep < 0]
        else return
      }
    } else {
      const zeroLen = kind === STROKE_KIND.line
        ? (x0 === x1 && y0 === y1)
        : (x0 === cx && y0 === cy && cx === x1 && cy === y1)
      if (zeroLen) {
        // stroke_fs leaves bezier_t at 0.5, covering a disc of radius hw when 0.5 lies in [lo, hi]
        // (even for butt caps); round caps outside that window fall back to t = lo (d0 <= d1).
        const hasMid = lo <= 0.5 && 0.5 <= hi
        if (!roundCap && !hasMid) return
        if (activeDash && !dashOn(hasMid ? 0.5 : lo)) return
        disc = [x0, y0]
      } else if (kind === STROKE_KIND.bezier) {
        bez = trimBezier2d(x0, y0, cx, cy, x1, y1, lo, hi)
        if (bez[0] === bez[2] && bez[1] === bez[3] && bez[2] === bez[4] && bez[3] === bez[5]) {
          if (!roundCap || (activeDash && !dashOn(lo))) return
          disc = [bez[0], bez[1]]
        }
      }
    }

    const drawBody = !disc && !sector && (!activeDash || duty > 0)
    const wantEndCaps = !disc && !sector && activeDash && roundCap && !(isArc && fullCircle)
    const cap0 = wantEndCaps && dashOn(lo)
    const cap1 = wantEndCaps && dashOn(hi)
    if (!disc && !sector && !drawBody && !cap0 && !cap1) return

    // Bloodline: fades are hundreds of plain lines, and most lie wholly in their clip.
    if (kind === STROKE_KIND.line && drawBody && !activeDash && !roundCap && lo === 0 && hi === 1) {
      const c = clipIx === NO_CLIP ? null : readClipSlot(frame.clips, fbClipCount, clipIx)
      const [x, y, w, h] = c ? c.rect : [0, 0, 0, 0], room = hw + 1 / scale
      const within = Math.min(x0, x1) - room >= x && Math.max(x0, x1) + room <= x + w && Math.min(y0, y1) - room >= y && Math.max(y0, y1) + room <= y + h
      if (within && !c?.radii || w === 0 && h === 0 && x === 0 && y === 0) {
        // Bloodline: reuse stroke state across consecutive plain lines.
        if (col !== lastStroke) ctx.strokeStyle = lastStroke = col
        const lw = hw * 2
        if (lw !== lastWidth) ctx.lineWidth = lastWidth = lw
        if (lastCap !== 'butt') ctx.lineCap = lastCap = 'butt'
        ctx.beginPath()
        ctx.moveTo(x0, y0)
        ctx.lineTo(x1, y1)
        ctx.stroke()
        return
      }
    }
    // Bloodline: a cloud of dots is hundreds of discs, and most lie wholly in their clip.
    if (disc) {
      const c = clipIx === NO_CLIP ? null : readClipSlot(frame.clips, fbClipCount, clipIx)
      const [x, y, w, h] = c ? c.rect : [0, 0, 0, 0], room = hw + 1 / scale
      const within = disc[0] - room >= x && disc[0] + room <= x + w && disc[1] - room >= y && disc[1] + room <= y + h
      if (within && !c?.radii || w === 0 && h === 0 && x === 0 && y === 0) {
        if (col !== lastDisc) ctx.fillStyle = lastDisc = col
        fillDisc(ctx, disc[0], disc[1], hw)
        return
      }
    }
    lastStroke = null
    lastWidth = -1
    lastCap = null
    lastDisc = null
    ctx.save()
    try {
      reset2dPaintState(ctx)
      if (clipIx !== NO_CLIP) {
        const c = readClipSlot(frame.clips, fbClipCount, clipIx)
        clip(ctx, c.rect, c.radii)
      }
      if (disc) {
        ctx.fillStyle = col
        fillDisc(ctx, disc[0], disc[1], hw)
        return
      }
      if (sector) {
        ctx.fillStyle = col
        fillSector(ctx, x0, y0, hw, sector[0], sector[1], sector[2])
        return
      }
      if (drawBody) {
        ctx.strokeStyle = col
        ctx.lineWidth = hw * 2
        ctx.lineCap = roundCap && !activeDash ? 'round' : 'butt'
        ctx.lineJoin = 'round'
        if (activeDash) {
          ctx.setLineDash?.([period * duty, period * (1 - duty)])
          // Negative lenPt runs fract(t * lenPt / period) backwards, shifting the on-interval by duty.
          ctx.lineDashOffset = useLen > 0
            ? (lo * useLen) % period
            : (lo * -useLen + period * duty) % period
        }
        ctx.beginPath()
        if (kind === STROKE_KIND.line) {
          ctx.moveTo(x0 + (x1 - x0) * lo, y0 + (y1 - y0) * lo)
          ctx.lineTo(x0 + (x1 - x0) * hi, y0 + (y1 - y0) * hi)
        } else if (kind === STROKE_KIND.bezier) {
          ctx.moveTo(bez[0], bez[1])
          ctx.quadraticCurveTo(bez[2], bez[3], bez[4], bez[5])
        } else {
          ctx.arc(x0, y0, x1, arcStart, arcEnd, sweep < 0)
        }
        ctx.stroke()
      }
      if (cap0 || cap1) {
        ctx.fillStyle = col
        if (kind === STROKE_KIND.line) {
          const dx = x1 - x0, dy = y1 - y0
          if (cap0) fillRoundCap(ctx, x0 + dx * lo, y0 + dy * lo, hw, Math.atan2(-dy, -dx))
          if (cap1) fillRoundCap(ctx, x0 + dx * hi, y0 + dy * hi, hw, Math.atan2(dy, dx))
        } else if (kind === STROKE_KIND.bezier) {
          const [sx0, sy0, scx, scy, sx1, sy1] = bez
          const dx = sx1 - sx0, dy = sy1 - sy0
          if (cap0) {
            const [tx, ty] = bezierEndTangent(scx - sx0, scy - sy0, dx, dy)
            fillRoundCap(ctx, sx0, sy0, hw, Math.atan2(-ty, -tx))
          }
          if (cap1) {
            const [tx, ty] = bezierEndTangent(sx1 - scx, sy1 - scy, dx, dy)
            fillRoundCap(ctx, sx1, sy1, hw, Math.atan2(ty, tx))
          }
        } else {
          const dir = sweep > 0 ? 1 : -1
          if (cap0) fillRoundCap(ctx, x0 + x1 * Math.cos(arcStart), y0 + x1 * Math.sin(arcStart), hw, arcStart - dir * HALF_PI)
          if (cap1) fillRoundCap(ctx, x0 + x1 * Math.cos(arcEnd), y0 + x1 * Math.sin(arcEnd), hw, arcEnd + dir * HALF_PI)
        }
      }
    } finally {
      ctx.restore()
    }
  }
}

function buildLayerOffsets(part) {
  const baseFirst = part.baseCounts && part.baseMaxBand > 0
    ? buildBandOffsets(part.baseCounts, part.baseMaxBand, 0)
    : null
  const ovFirst = part.ovCounts && part.ovMaxBand > 0
    ? buildBandOffsets(part.ovCounts, part.ovMaxBand, part.baseCount)
    : null
  return { baseFirst, ovFirst }
}

function scatterByBand(data, count, stride, readFlags, part, baseFirst, ovFirst, emit) {
  const baseCur = baseFirst ? baseFirst.slice() : null
  const ovCur = ovFirst ? ovFirst.slice() : null
  let baseSlot = 0
  let ovSlot = part.baseCount
  for (let i = 0; i < count; i++) {
    const off = i * stride
    const flags = readFlags(data, off)
    if (flags < 0) continue
    const b = flagBand(flags)
    const slot = (flags & QUAD_OVERLAY)
      ? (ovCur ? ovCur[b]++ : ovSlot++)
      : (baseCur ? baseCur[b]++ : baseSlot++)
    emit(slot, off)
  }
}

function scatterQuadsByBand(data, count, clipCount, field, pointerFocus, part, baseFirst, ovFirst, emit) {
  scatterByBand(data, count, STRIDE.quad, (d, off) => readQuadFlags(d, off, clipCount, field, pointerFocus), part, baseFirst, ovFirst, emit)
}

function buildQuadBuckets(data, count, clipCount, field, pointerFocus, part) {
  const { baseFirst, ovFirst } = buildLayerOffsets(part)
  const order = new Uint32Array(part.baseCount + part.overlayCount)
  scatterQuadsByBand(data, count, clipCount, field, pointerFocus, part, baseFirst, ovFirst, (slot, off) => {
    order[slot] = off
  })
  return { order, baseFirst, ovFirst }
}

function scatterStrokesByBand(data, count, clipCount, part, baseFirst, ovFirst, emit) {
  scatterByBand(data, count, STRIDE.stroke, (d, off) => readStrokeCaps(d, off, clipCount), part, baseFirst, ovFirst, emit)
}

function buildStrokeBuckets(data, count, clipCount, part) {
  const { baseFirst, ovFirst } = buildLayerOffsets(part)
  const order = new Uint32Array(part.baseCount + part.overlayCount)
  scatterStrokesByBand(data, count, clipCount, part, baseFirst, ovFirst, (slot, off) => {
    order[slot] = off
  })
  return { order, baseFirst, ovFirst }
}

function scatterTrisByBand(data, count, clipCount, part, baseFirst, ovFirst, emit) {
  scatterByBand(data, count, STRIDE.tri, (d, off) => readTriFlags(d, off, clipCount), part, baseFirst, ovFirst, emit)
}

function buildTriBuckets(data, count, clipCount, part) {
  const { baseFirst, ovFirst } = buildLayerOffsets(part)
  const order = new Uint32Array(part.baseCount + part.overlayCount)
  scatterTrisByBand(data, count, clipCount, part, baseFirst, ovFirst, (slot, off) => {
    order[slot] = off
  })
  return { order, baseFirst, ovFirst }
}

// Bloodline: text lies between the shapes on this page. With WebGPU that means uploading every shape and copying the
// whole page to the text canvas for each layer of text, up to eight times a frame, even when only the playhead moved.
// `?gpu=1` in the address turns it on, to compare the two on a real graphics card.
const wantsWebGpu = () => new URLSearchParams(globalThis.location?.search).get('gpu') === '1'

export async function renderer(back, fail, overlay = null, problems, close) { // Bloodline
  if (wantsWebGpu() && typeof navigator !== 'undefined' && navigator.gpu) {
    let device = null
    let destroyed = false
    try {
      const adapter = await navigator.gpu.requestAdapter()
      if (!adapter) throw Error('No WebGPU adapter')
      device = await adapter.requestDevice()
      if (!device) throw Error('No WebGPU device')
      const format = navigator.gpu.getPreferredCanvasFormat()
      const wgsl = await (await load(new URL('ui.wgsl', import.meta.url))).text()
      const passApi = await shapePass(device, wgsl, format)
      const gpu = back.getContext('webgpu')
      if (!gpu) throw Error('No WebGPU context')
      gpu.configure({ device, format, alphaMode: 'premultiplied' })
      let overlayGpu = null
      if (overlay) {
        overlayGpu = overlay.getContext('webgpu')
        if (!overlayGpu) throw Error('No WebGPU overlay context')
        overlayGpu.configure({ device, format, alphaMode: 'premultiplied' })
      }
      const acquireTarget = (ctx, canvas) => {
        const cw = canvas.width, ch = canvas.height
        if (!(Number.isFinite(cw) && cw >= 1 && Number.isFinite(ch) && ch >= 1)) return null
        const tex = ctx.getCurrentTexture()
        const tw = tex.width ?? cw, th = tex.height ?? ch
        if (!(Number.isFinite(tw) && tw >= 1 && Number.isFinite(th) && th >= 1)) return null
        return { view: tex.createView(), width: Math.floor(tw), height: Math.floor(th) }
      }
      // Bloodline: register recovery first so it can read the project before host teardown.
      const unwatch = problems?.graphics(device)
      device.lost?.then?.(info => {
        if (!destroyed && info?.reason !== 'destroyed') fail(Error('Graphics device lost. Reload to reconnect.'))
      })
      let overlayDirty = false
      const draw = (frame, w, h, scale, targets = null) => {
        if (destroyed) return false
        const baseInk = targets?.baseInk ?? null
        const overlayInk = targets?.overlayInk ?? null
        const showShapes = targets?.showShapes !== false
        const showLabels = targets?.showLabels !== false
        const prep = passApi.prepare(frame, w, h, scale, back.width, back.height)
        const { part, baseFirst, ovFirst, strokePart, strokeBaseFirst, strokeOvFirst, triPart, triBaseFirst, triOvFirst } = prep
        const baseShapes = part.baseCount + strokePart.baseCount + triPart.baseCount
        const ovShapes = part.overlayCount + strokePart.overlayCount + triPart.overlayCount
        const baseBandMax = Math.max(part.baseMaxBand, strokePart.baseMaxBand, triPart.baseMaxBand)
        const ovBandMax = Math.max(part.ovMaxBand, strokePart.ovMaxBand, triPart.ovMaxBand)
        const makeLayer = wantOverlay => ({
          qBase: wantOverlay ? part.baseCount : 0,
          qFirst: wantOverlay ? ovFirst : baseFirst,
          qCounts: wantOverlay ? part.ovCounts : part.baseCounts,
          qTotal: wantOverlay ? part.overlayCount : part.baseCount,
          qMax: wantOverlay ? part.ovMaxBand : part.baseMaxBand,
          sBase: wantOverlay ? strokePart.baseCount : 0,
          sFirst: wantOverlay ? strokeOvFirst : strokeBaseFirst,
          sCounts: wantOverlay ? strokePart.ovCounts : strokePart.baseCounts,
          sTotal: wantOverlay ? strokePart.overlayCount : strokePart.baseCount,
          sMax: wantOverlay ? strokePart.ovMaxBand : strokePart.baseMaxBand,
          tBase: wantOverlay ? triPart.baseCount : 0,
          tFirst: wantOverlay ? triOvFirst : triBaseFirst,
          tCounts: wantOverlay ? triPart.ovCounts : triPart.baseCounts,
          tTotal: wantOverlay ? triPart.overlayCount : triPart.baseCount,
          tMax: wantOverlay ? triPart.ovMaxBand : triPart.baseMaxBand,
        })
        const baseLayer = makeLayer(false)
        const ovLayer = makeLayer(true)
        // When a shape in a higher band sits above an earlier text run in the same layer, each
        // active band is rendered to the layer's WebGPU canvas and composited onto the 2D labels
        // canvas (drawImage) before that band's text runs, then the WebGPU canvas is cleared so it
        // does not double-show behind #labels. This leaves surface.children and the 2-context limit
        // unchanged; WebGPU<->2D compositing occurs in sRGB matching the 2D text canvas.
        const compositeBands = (canvas, view, inkCtx, layer, runsInfo, runBuckets) => {
          const top = Math.max(layer.qMax, layer.sMax, layer.tMax, runsInfo.maxBand)
          let pendingLo = -1
          let pendingHi = -1
          const submitRange = (lo, hi) => {
            passApi.submitLayers(view, [{ ...layer, loBand: lo, hiBand: hi }])
            if ((canvas.width ?? 1) > 0 && (canvas.height ?? 1) > 0) {
              inkCtx.save()
              try {
                inkCtx.setTransform(1, 0, 0, 1, 0, 0)
                reset2dPaintState(inkCtx)
                inkCtx.drawImage(canvas, 0, 0)
              } finally {
                inkCtx.restore()
              }
            }
          }
          const flush = () => {
            if (pendingLo < 0) return
            submitRange(pendingLo, pendingHi)
            pendingLo = -1
            pendingHi = -1
          }
          const include = b => {
            if (pendingLo < 0) pendingLo = b
            pendingHi = b
          }
          for (let b = 0; b <= top; b++) {
            const qn = bandCount(layer.qCounts, layer.qTotal, b)
            const sn = bandCount(layer.sCounts, layer.sTotal, b)
            const tn = bandCount(layer.tCounts, layer.tTotal, b)
            const hasShapes = qn > 0 || sn > 0 || tn > 0
            if (hasRunBand(runsInfo, b)) {
              if (hasShapes) include(b)
              flush()
              paintRunBand(inkCtx, runBuckets?.[b], scale)
            } else if (hasShapes) {
              include(b)
            }
          }
          flush()
        }
        const compositeLayer = (canvas, view, inkCtx, layer, runsInfo, runBuckets) => {
          inkCtx.setTransform(scale, 0, 0, scale, 0, 0)
          inkCtx.clearRect(0, 0, w, h)
          compositeBands(canvas, view, inkCtx, layer, runsInfo, runBuckets)
          passApi.submitLayers(view, [])
        }
        const baseRuns = baseInk ? scanRuns(frame.runs, false) : null
        const baseInterleave = needsInterleave(baseShapes, baseBandMax, baseRuns)
        if (overlayGpu) {
          const ovRuns = overlayInk ? scanRuns(frame.runs, true) : null
          const ovInterleave = needsInterleave(ovShapes, ovBandMax, ovRuns)
          const doBase = showShapes && showLabels && baseInterleave
          const doOv = showShapes && showLabels && ovInterleave
          if (!doBase && !doOv) {
            const baseView = acquireTarget(gpu, back)
            const hasOv = ovShapes > 0
            const ovView = (hasOv || overlayDirty) ? acquireTarget(overlayGpu, overlay) : null
            if (baseView || ovView) {
              try {
                const command = device.createCommandEncoder()
                if (baseView) passApi.encodeLayers(command, baseView, [baseLayer])
                if (ovView) passApi.encodeLayers(command, ovView, [ovLayer])
                device.queue.submit([command.finish()])
              } finally {
                passApi.flushRetired()
              }
            }
            overlayDirty = hasOv && !!ovView
            if (baseInk) labels(baseInk, frame.runs, w, h, scale, 'base', true)
            if (overlayInk) labels(overlayInk, frame.runs, w, h, scale, 'overlay', true)
          } else {
            const baseView = acquireTarget(gpu, back)
            if (doBase) {
              const baseRunBuckets = bucketRunsByBand(frame.runs, false, baseRuns)
              compositeLayer(back, baseView, baseInk, baseLayer, baseRuns, baseRunBuckets)
            } else {
              passApi.submitLayers(baseView, [baseLayer])
              if (baseInk) labels(baseInk, frame.runs, w, h, scale, 'base', true)
            }
            if (doOv) {
              const ovView = acquireTarget(overlayGpu, overlay)
              const ovRunBuckets = bucketRunsByBand(frame.runs, true, ovRuns)
              compositeLayer(overlay, ovView, overlayInk, ovLayer, ovRuns, ovRunBuckets)
              overlayDirty = false
            } else {
              const hasOv = ovShapes > 0
              if (hasOv || overlayDirty) {
                const ovView = acquireTarget(overlayGpu, overlay)
                if (ovView) passApi.submitLayers(ovView, [ovLayer])
                overlayDirty = hasOv && !!ovView
              }
              if (overlayInk) labels(overlayInk, frame.runs, w, h, scale, 'overlay', true)
            }
          }
          return baseInterleave || ovInterleave
        }
        const baseView = acquireTarget(gpu, back)
        const ovRuns = baseInk ? scanRuns(frame.runs, true) : null
        const ovInterleave = needsInterleave(ovShapes, ovBandMax, ovRuns)
        const crossLayer = crossesLayer(baseRuns, ovShapes)
        if (showShapes && showLabels && baseInk && (baseInterleave || ovInterleave || crossLayer)) {
          const baseRunBuckets = bucketRunsByBand(frame.runs, false, baseRuns)
          const ovRunBuckets = bucketRunsByBand(frame.runs, true, ovRuns)
          baseInk.setTransform(scale, 0, 0, scale, 0, 0)
          baseInk.clearRect(0, 0, w, h)
          compositeBands(back, baseView, baseInk, baseLayer, baseRuns, baseRunBuckets)
          compositeBands(back, baseView, baseInk, ovLayer, ovRuns, ovRunBuckets)
          passApi.submitLayers(baseView, [])
        } else {
          passApi.submitLayers(baseView, [baseLayer, ovLayer])
          if (baseInk) labels(baseInk, frame.runs, w, h, scale, 'all', true)
        }
        return baseInterleave || ovInterleave || crossLayer
      }
      const destroy = () => {
        if (destroyed) return
        destroyed = true
        unwatch?.() // Bloodline: deliberate destruction is not a failure.
        try { overlayGpu?.unconfigure?.() } catch {}
        try { gpu.unconfigure?.() } catch {}
        try { passApi.destroy?.() } catch {}
        try { device?.destroy?.() } catch {}
        device = null
      }
      return ['WebGPU', draw, destroy]
    } catch (err) {
      destroyed = true
      try { device?.destroy?.() } catch {}
      console.warn('Using Canvas 2D:', err.message)
    }
  }
  const canvas = back.cloneNode()
  back.replaceWith(canvas)
  const ctx = canvas.getContext('2d')
  let ovCtx = null
  if (overlay) {
    const ovCanvas = overlay.cloneNode()
    overlay.replaceWith(ovCanvas)
    ovCtx = ovCanvas.getContext('2d')
  }
  let overlayDirty = false
  let baseDirty = false
  // Bloodline: Canvas 2D paints the triangles of a canvas, such as the sparks of Endless.
  const drawTris2d = (ctx, frame, fbClipCount, scale, wantOverlay) => {
    const count = validCount(frame.tris, frame.triCount, STRIDE.tri)
    if (!count) return
    const data = new DataView(frame.tris.buffer, frame.tris.byteOffset, count * STRIDE.tri)
    const sameInk = (a, b) => {
      for (let k = 0; k < 8; k += 2) if (data.getUint16(a + k, true) !== data.getUint16(b + k, true)) return false
      return true
    }
    ctx.save()
    try {
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      ctx.lineJoin = 'round'
      ctx.lineWidth = 1 / scale
      for (let i = 0; i < count; i++) {
        const p = i * STRIDE.tri
        const clipIx = data.getUint32(p + TRI.meta, true)
        if (!strokeClipOk(clipIx, fbClipCount)) continue
        const flags = data.getUint32(p + TRI.meta + 4, true)
        if (((flags & QUAD_OVERLAY) !== 0) !== wantOverlay) continue
        const ax = data.getFloat32(p + TRI.a, true), ay = data.getFloat32(p + TRI.a + 4, true)
        const bx = data.getFloat32(p + TRI.b, true), by = data.getFloat32(p + TRI.b + 4, true)
        const cx = data.getFloat32(p + TRI.c, true), cy = data.getFloat32(p + TRI.c + 4, true)
        if (![ax, ay, bx, by, cx, cy].every(Number.isFinite)) continue
        const inkA = decodePremulRgba(data, p + TRI.inkA)
        const inkB = decodePremulRgba(data, p + TRI.inkB)
        const inkC = decodePremulRgba(data, p + TRI.inkC)
        if (!inkA && !inkB && !inkC) continue
        ctx.save()
        try {
          if (clipIx !== NO_CLIP) {
            const c = readClipSlot(frame.clips, fbClipCount, clipIx)
            clip(ctx, c.rect, c.radii)
          }
          ctx.beginPath()
          ctx.moveTo(ax, ay)
          ctx.lineTo(bx, by)
          ctx.lineTo(cx, cy)
          ctx.closePath()
          const solid = sameInk(p + TRI.inkA, p + TRI.inkB) && sameInk(p + TRI.inkA, p + TRI.inkC)
          if (solid) {
            const col = inkA ? formatRgba(inkA) : 'transparent'
            ctx.fillStyle = col
            ctx.strokeStyle = col
          } else {
            const mx = (bx + cx) / 2, my = (by + cy) / 2
            const gradient = ctx.createLinearGradient?.(ax, ay, mx, my)
            if (gradient) {
              const [from, to] = decodeGradientStops(data, p + TRI.inkA, p + TRI.inkB)
              gradient.addColorStop(0, from)
              gradient.addColorStop(1, to)
              ctx.fillStyle = gradient
              ctx.strokeStyle = gradient
            } else {
              const col = inkA ? formatRgba(inkA) : formatRgba(inkB ?? inkC)
              ctx.fillStyle = col
              ctx.strokeStyle = col
            }
          }
          ctx.fill()
          ctx.stroke()
        } finally {
          ctx.restore()
        }
      }
    } finally {
      ctx.restore()
    }
  }
  const scanTris = (frame, fbClipCount) => {
    const count = validCount(frame.tris, frame.triCount, STRIDE.tri)
    let baseCount = 0, overlayCount = 0
    if (!count) return { baseCount, overlayCount }
    const data = new DataView(frame.tris.buffer, frame.tris.byteOffset, count * STRIDE.tri)
    for (let i = 0; i < count; i++) {
      const p = i * STRIDE.tri
      if (!strokeClipOk(data.getUint32(p + TRI.meta, true), fbClipCount)) continue
      if (data.getUint32(p + TRI.meta + 4, true) & QUAD_OVERLAY) overlayCount++
      else baseCount++
    }
    return { baseCount, overlayCount }
  }
  // Bloodline: `whole` says which canvases the page uses, because `frame` may hold only a part of it, and which of the two
  // layers to paint.
  const paintFrame = (frame, w, h, scale, targets, whole) => {
    const baseInk = targets?.baseInk ?? null
    const overlayInk = targets?.overlayInk ?? null
    const showShapes = targets?.showShapes !== false
    const showLabels = targets?.showLabels !== false
    const count = validCount(frame.quads, frame.count, STRIDE.quad)
    const strokeCount = validCount(frame.strokes, frame.strokeCount, STRIDE.stroke)
    const triCount = validCount(frame.tris, frame.triCount, STRIDE.tri)
    const fbClipCount = validCount(frame.clips, frame.clipCount, STRIDE.clip)
    const [field, pointerFocus] = suppressionTargets(frame)
    const part = scanQuads(frame.quads, count, fbClipCount, field, pointerFocus)
    const strokePart = scanStrokes(frame.strokes, strokeCount, fbClipCount)
    const triPart = scanTris(frame, fbClipCount)
    const triPart = scanTris(frame.tris, triCount, fbClipCount)
    const triPart = scanTris(frame.tris, triCount, fbClipCount)
    const data = count > 0 ? new DataView(frame.quads.buffer, frame.quads.byteOffset, count * STRIDE.quad) : null
    const strokeData = strokeCount > 0 ? new DataView(frame.strokes.buffer, frame.strokes.byteOffset, strokeCount * STRIDE.stroke) : null
    let baseTriCount = 0, ovTriCount = 0
    if (triCount) {
      const triData = new DataView(frame.tris.buffer, frame.tris.byteOffset, triCount * STRIDE.tri)
      for (let i = 0; i < triCount; i++) {
        if ((triData.getUint32(i * STRIDE.tri + TRI.meta + 4, true) & QUAD_OVERLAY) !== 0) ovTriCount++
        else baseTriCount++
      }
    }
    const triData = triCount > 0 ? new DataView(frame.tris.buffer, frame.tris.byteOffset, triCount * STRIDE.tri) : null
    // Bloodline: triangles lie between the rectangles and the strokes of their band.
    const [triData, tris] = trianglesOf(frame, fbClipCount)
    // Bloodline: triangles lie between the rectangles and the strokes of their band.
    const [triData, tris] = trianglesOf(frame, fbClipCount)
    const triData = triCount > 0 ? new DataView(frame.tris.buffer, frame.tris.byteOffset, triCount * STRIDE.tri) : null
    // Bloodline: triangles lie between the rectangles and the strokes of their band.
    const [triData, tris] = trianglesOf(frame, fbClipCount)
    // Bloodline: triangles lie between the rectangles and the strokes of their band.
    const [triData, tris] = trianglesOf(frame, fbClipCount)
    // Bloodline: triangles lie between the rectangles and the strokes of their band.
    const [triData, tris] = trianglesOf(frame, fbClipCount)
    // Bloodline: triangles lie between the rectangles and the strokes of their band.
    const [triData, tris] = trianglesOf(frame, fbClipCount)
    const baseShapeCount = part.baseCount + strokePart.baseCount + triPart.baseCount + triPart.baseCount + triPart.baseCount + baseTriCount + tris[0].count + tris[0].count + tris[0].count + tris[0].count + tris[0].count + tris[0].count
    const ovShapeCount = part.overlayCount + strokePart.overlayCount + triPart.overlayCount + ovTriCount + triPart.overlayCount + triPart.overlayCount + tris[1].count + tris[1].count + tris[1].count + tris[1].count + tris[1].count + tris[1].count
    const baseBandMax = Math.max(part.baseMaxBand, strokePart.baseMaxBand, triPart.baseMaxBand, triPart.baseMaxBand, tris[0].maxBand, tris[0].maxBand, tris[0].maxBand, tris[0].maxBand, tris[0].maxBand, tris[0].maxBand)
    const ovBandMax = Math.max(part.ovMaxBand, strokePart.ovMaxBand, triPart.ovMaxBand, tris[1].maxBand, tris[1].maxBand, triPart.ovMaxBand, tris[1].maxBand, tris[1].maxBand, tris[1].maxBand, tris[1].maxBand)
    let quadBuckets = null
    const ensureQuadBuckets = () => {
      if (!quadBuckets && data) {
        quadBuckets = part.direct
          ? { order: null, ...buildLayerOffsets(part) }
          : buildQuadBuckets(data, count, fbClipCount, field, pointerFocus, part)
      }
      return quadBuckets
    }
    let strokeBuckets = null
    const ensureStrokeBuckets = () => {
      if (!strokeBuckets && strokeData) {
        strokeBuckets = strokePart.direct
          ? { order: null, ...buildLayerOffsets(strokePart) }
          : buildStrokeBuckets(strokeData, strokeCount, fbClipCount, strokePart)
      }
      return strokeBuckets
    }
    let triBuckets = null
    const ensureTriBuckets = () => {
      if (!triBuckets && triData) {
        triBuckets = triPart.direct
          ? { order: null, ...buildLayerOffsets(triPart) }
          : buildTriBuckets(triData, triCount, fbClipCount, triPart)
      }
      return triBuckets
    }
    const composite2dLayer = (target, wantOverlay, runsInfo = null, runBuckets = null) => {
      const qTotal = wantOverlay ? part.overlayCount : part.baseCount
      const sTotal = wantOverlay ? strokePart.overlayCount : strokePart.baseCount
      const tTotal = wantOverlay ? ovTriCount : baseTriCount
      const tTotal = wantOverlay ? triPart.overlayCount : triPart.baseCount
      const tTotal = wantOverlay ? triPart.overlayCount : triPart.baseCount
      const hasRuns = !!(runsInfo && runsInfo.count > 0)
      const tri = tris[wantOverlay ? 1 : 0]
      if (!qTotal && !sTotal && !tTotal && !tri.count && !tri.count && !tTotal && !tri.count && !tri.count && !tri.count && !tri.count && !hasRuns) return
      const qBase = wantOverlay ? part.baseCount : 0
      const sBase = wantOverlay ? strokePart.baseCount : 0
      const tBase = wantOverlay ? triPart.baseCount : 0
      const drawQuad = qTotal ? createQuadPainter(target, frame, data, fbClipCount, field, pointerFocus, scale) : null
      const drawStroke = sTotal ? createStrokePainter(target, frame, strokeData, fbClipCount, scale) : null
      const drawTri = tTotal ? createTriPainter(target, frame, triData, fbClipCount) : null
      const emitQuads = (qOrder, start, n) => {
        for (let k = 0; k < n; k++) {
          const p = qOrder ? qOrder[start + k] : (start + k) * STRIDE.quad
          drawQuad(p, data.getUint32(p + QUAD.flags, true), k > 0)
        }
      }
      const emitStrokes = (sOrder, start, n) => {
        const place = k => sOrder ? sOrder[start + k] : (start + k) * STRIDE.stroke
        for (let k = 0, goesOn = false; k < n; k++) {
          // Bloodline: the line of a chart is hundreds of strokes, each from the end of the one before. They are painted as one.
          let last = k
          while (last + 1 < n && followsOn(strokeData, place(last), place(last + 1))) last++
          if (last === k) {
            drawStroke(place(k), goesOn)
            goesOn = true
            continue
          }
          drawChain(target, frame, strokeData, fbClipCount, Array.from({ length: last - k + 1 }, (_, i) => place(k + i)))
          k = last
          goesOn = false
        }
      }
      const emitTris = (tOrder, start, n) => {
        for (let k = 0; k < n; k++) {
          drawTri(tOrder ? tOrder[start + k] : (start + k) * STRIDE.tri)
        }
      }
      const drawTriangles = tri.count ? createTrianglePainter(target, triData, fbClipCount, decodePremulRgba, slot => {
        const c = readClipSlot(frame.clips, fbClipCount, slot)
        return clip(target, c.rect, c.radii)
      }) : null
      const drawTriangles = tri.count ? createTrianglePainter(target, triData, fbClipCount, decodePremulRgba, slot => {
        const c = readClipSlot(frame.clips, fbClipCount, slot)
        return clip(target, c.rect, c.radii)
      }) : null
      const emitTris = (start, n) => {
        for (let k = 0; k < n; k++) drawTri(target, frame, triData, (start + k) * STRIDE.tri, fbClipCount)
      }
      const drawTriangles = tri.count ? createTrianglePainter(target, triData, fbClipCount, decodePremulRgba, slot => {
        const c = readClipSlot(frame.clips, fbClipCount, slot)
        return clip(target, c.rect, c.radii)
      }) : null
      const drawTriangles = tri.count ? createTrianglePainter(target, triData, fbClipCount, decodePremulRgba, slot => {
        const c = readClipSlot(frame.clips, fbClipCount, slot)
        return clip(target, c.rect, c.radii)
      }) : null
      const drawTriangles = tri.count ? createTrianglePainter(target, triData, fbClipCount, decodePremulRgba, slot => {
        const c = readClipSlot(frame.clips, fbClipCount, slot)
        return clip(target, c.rect, c.radii)
      }) : null
      const drawTriangles = tri.count ? createTrianglePainter(target, triData, fbClipCount, decodePremulRgba, slot => {
        const c = readClipSlot(frame.clips, fbClipCount, slot)
        return clip(target, c.rect, c.radii)
      }) : null
      if (!sTotal && !tTotal && !tri.count && !tri.count && !tTotal && !tri.count && !tri.count && !tri.count && !tri.count && !hasRuns) {
        emitQuads(part.direct ? null : ensureQuadBuckets().order, qBase, qTotal)
        if (tTotal) drawTris2d(target, frame, wantOverlay, scale)
        return
      }
      if (!qTotal && !tTotal && !tri.count && !tri.count && !tTotal && !tri.count && !tri.count && !tri.count && !tri.count && !hasRuns) {
        emitStrokes(strokePart.direct ? null : ensureStrokeBuckets().order, sBase, sTotal)
        if (tTotal) drawTris2d(target, frame, wantOverlay, scale)
        return
      }
      if (!qTotal && !sTotal && !hasRuns) {
        emitTris(triPart.direct ? null : ensureTriBuckets().order, tBase, tTotal)
        return
      }
      if (!qTotal && !sTotal && !hasRuns) {
        emitTris(tBase, tTotal)
        return
      }
      const qb = qTotal ? ensureQuadBuckets() : null
      const sb = sTotal ? ensureStrokeBuckets() : null
      const tb = tTotal ? ensureTriBuckets() : null
      const qCounts = wantOverlay ? part.ovCounts : part.baseCounts
      const sCounts = wantOverlay ? strokePart.ovCounts : strokePart.baseCounts
      const tCounts = wantOverlay ? triPart.ovCounts : triPart.baseCounts
      const qFirst = qb ? (wantOverlay ? qb.ovFirst : qb.baseFirst) : null
      const sFirst = sb ? (wantOverlay ? sb.ovFirst : sb.baseFirst) : null
      const tFirst = tb ? (wantOverlay ? tb.ovFirst : tb.baseFirst) : null
      const qOrder = qb?.order ?? null
      const sOrder = sb?.order ?? null
      const tOrder = tb?.order ?? null
      const qMax = qTotal ? (wantOverlay ? part.ovMaxBand : part.baseMaxBand) : 0
      const sMax = sTotal ? (wantOverlay ? strokePart.ovMaxBand : strokePart.baseMaxBand) : 0
      const tMax = tTotal ? (wantOverlay ? triPart.ovMaxBand : triPart.baseMaxBand) : 0
      const top = Math.max(qMax, sMax, tMax, tri.maxBand, tri.maxBand, tMax, tri.maxBand, tri.maxBand, tri.maxBand, tri.maxBand, hasRuns ? runsInfo.maxBand : 0)
      for (let b = 0; b <= top; b++) {
        const qn = bandCount(qCounts, qTotal, b)
        if (qn > 0) emitQuads(qOrder, qFirst ? qFirst[b] : qBase, qn)
        const tn = bandCount(tCounts, tTotal, b)
        if (tn > 0) emitTris(tOrder, tFirst ? tFirst[b] : tBase, tn)
        if (tri.bands[b]) drawTriangles(tri.bands[b])
        if (tri.bands[b]) drawTriangles(tri.bands[b])
        if (tri.bands[b]) drawTriangles(tri.bands[b])
        if (tri.bands[b]) drawTriangles(tri.bands[b])
        if (tri.bands[b]) drawTriangles(tri.bands[b])
        if (tri.bands[b]) drawTriangles(tri.bands[b])
        const sn = bandCount(sCounts, sTotal, b)
        if (sn > 0) emitStrokes(sOrder, sFirst ? sFirst[b] : sBase, sn)
        const tn = bandCount(tCounts, tTotal, b)
        if (tn > 0) {
          let seen = 0
          for (let i = 0; i < triCount; i++) {
            const flags = triData.getUint32(i * STRIDE.tri + TRI.meta + 4, true)
            if (((flags & QUAD_OVERLAY) !== 0) !== wantOverlay) continue
            if (flagBand(flags) !== b) continue
            if (!strokeClipOk(triData.getUint32(i * STRIDE.tri + TRI.meta, true), fbClipCount)) continue
            drawTri(target, frame, triData, i * STRIDE.tri, fbClipCount)
            seen++
            if (seen === tn) break
          }
        }
        if (hasRuns && hasRunBand(runsInfo, b)) paintRunBand(target, runBuckets?.[b], scale)
      }
      if (tTotal) drawTris2d(target, frame, wantOverlay, scale)
    }
    const drawShapes2dLayer = (target, layer, clear) => {
      target.setTransform(scale, 0, 0, scale, 0, 0)
      if (clear) target.clearRect(0, 0, w, h)
      if (layer !== 'overlay' && baseShapeCount > 0) {
        composite2dLayer(target, false)
        if (showShapes && triPart.baseCount > 0) drawTris2d(target, frame, fbClipCount, scale, false)
      }
      if (layer !== 'base' && ovShapeCount > 0) {
        composite2dLayer(target, true)
        if (showShapes && triPart.overlayCount > 0) drawTris2d(target, frame, fbClipCount, scale, true)
      }
    }
    if (ovCtx) {
      const baseRuns = baseInk ? scanRuns(frame.runs, false) : null
      const ovRuns = overlayInk ? scanRuns(frame.runs, true) : null
      const baseInterleave = whole.baseInterleave
      const ovInterleave = whole.ovInterleave
      if (whole.layer === 1) {
        // The page below what floats stays as it is.
      } else if (showShapes && showLabels && baseInterleave) {
        if (baseDirty) {
          ctx.setTransform(scale, 0, 0, scale, 0, 0)
          ctx.clearRect(0, 0, w, h)
          baseDirty = false
        }
        baseInk.setTransform(scale, 0, 0, scale, 0, 0)
        baseInk.clearRect(0, 0, w, h)
        const baseRunBuckets = bucketRunsByBand(frame.runs, false, baseRuns)
        composite2dLayer(baseInk, false, baseRuns, baseRunBuckets)
        if (triPart.baseCount > 0) drawTris2d(baseInk, frame, fbClipCount, scale, false)
      } else {
        drawShapes2dLayer(ctx, 'base', true)
        baseDirty = whole.hasBase
        if (baseInk) labels(baseInk, frame.runs, w, h, scale, 'base', true)
      }
      // What floats above the page has canvases of its own, which cost time even when only cleared.
      if (whole.layer === 0) return baseInterleave || ovInterleave
      if (showShapes && showLabels && ovInterleave) {
        if (overlayDirty) {
          ovCtx.setTransform(scale, 0, 0, scale, 0, 0)
          ovCtx.clearRect(0, 0, w, h)
          overlayDirty = false
        }
        overlayInk.setTransform(scale, 0, 0, scale, 0, 0)
        overlayInk.clearRect(0, 0, w, h)
        const ovRunBuckets = bucketRunsByBand(frame.runs, true, ovRuns)
        composite2dLayer(overlayInk, true, ovRuns, ovRunBuckets)
        if (triPart.overlayCount > 0) drawTris2d(overlayInk, frame, fbClipCount, scale, true)
      } else {
        const hasOv = whole.hasOv
        if (hasOv || overlayDirty) {
          drawShapes2dLayer(ovCtx, 'overlay', true)
          overlayDirty = hasOv
        }
        if (overlayInk) labels(overlayInk, frame.runs, w, h, scale, 'overlay', true)
      }
      return baseInterleave || ovInterleave
    }
    const baseRuns = baseInk ? scanRuns(frame.runs, false) : null
    const ovRuns = baseInk ? scanRuns(frame.runs, true) : null
    const baseInterleave = needsInterleave(baseShapeCount, baseBandMax, baseRuns)
    const ovInterleave = needsInterleave(ovShapeCount, ovBandMax, ovRuns)
    const crossLayer = crossesLayer(baseRuns, ovShapeCount)
    if (!baseInk) {
      drawShapes2dLayer(ctx, 'all', true)
      baseDirty = (baseShapeCount + ovShapeCount) > 0
      return false
    }
    if (showShapes && showLabels && (baseInterleave || ovInterleave || crossLayer)) {
      if (baseDirty) {
        ctx.setTransform(scale, 0, 0, scale, 0, 0)
        ctx.clearRect(0, 0, w, h)
        baseDirty = false
      }
      baseInk.setTransform(scale, 0, 0, scale, 0, 0)
      baseInk.clearRect(0, 0, w, h)
      const baseRunBuckets = bucketRunsByBand(frame.runs, false, baseRuns)
      const ovRunBuckets = bucketRunsByBand(frame.runs, true, ovRuns)
      composite2dLayer(baseInk, false, baseRuns, baseRunBuckets)
      if (triPart.baseCount > 0) drawTris2d(baseInk, frame, fbClipCount, scale, false)
      composite2dLayer(baseInk, true, ovRuns, ovRunBuckets)
      if (triPart.overlayCount > 0) drawTris2d(baseInk, frame, fbClipCount, scale, true)
    } else {
      drawShapes2dLayer(ctx, 'all', true)
      baseDirty = (baseShapeCount + ovShapeCount) > 0
      labels(baseInk, frame.runs, w, h, scale, 'all', true)
    }
    return baseInterleave || ovInterleave || crossLayer
  }
  // Bloodline: paints only the rectangles that changed since the frame before.
  const changes = createChanges(undefined, close)
  const watched = new Set()
  const draw = (frame, w, h, scale, targets = null) => {
    const clips = validCount(frame.clips, frame.clipCount, STRIDE.clip)
    const [field, pointerFocus] = suppressionTargets(frame)
    const quads = scanQuads(frame.quads, validCount(frame.quads, frame.count, STRIDE.quad), clips, field, pointerFocus)
    const strokes = scanStrokes(frame.strokes, validCount(frame.strokes, frame.strokeCount, STRIDE.stroke), clips)
    const tris = validCount(frame.tris, frame.triCount, STRIDE.tri)
    let baseTris = 0, ovTris = 0
    if (tris) {
      const triData = new DataView(frame.tris.buffer, frame.tris.byteOffset, tris * STRIDE.tri)
      for (let i = 0; i < tris; i++) {
        if ((triData.getUint32(i * STRIDE.tri + TRI.meta + 4, true) & QUAD_OVERLAY) !== 0) ovTris++
        else baseTris++
      }
    }
    const tris = scanTris(frame, clips)
    const tris = scanTris(frame.tris, validCount(frame.tris, frame.triCount, STRIDE.tri), clips)
    const [, tris] = trianglesOf(frame, clips)
    const [, tris] = trianglesOf(frame, clips)
    const tris = scanTris(frame.tris, validCount(frame.tris, frame.triCount, STRIDE.tri), clips)
    const [, tris] = trianglesOf(frame, clips)
    const [, tris] = trianglesOf(frame, clips)
    const [, tris] = trianglesOf(frame, clips)
    const [, tris] = trianglesOf(frame, clips)
    const hasBase = quads.baseCount + strokes.baseCount + tris.baseCount + tris.baseCount + tris.baseCount + baseTris + tris[0].count + tris[0].count + tris[0].count + tris[0].count + tris[0].count + tris[0].count > 0
    const hasOv = quads.overlayCount + strokes.overlayCount + ovTris + tris.overlayCount + tris.overlayCount + tris[1].count + tris[1].count + tris.overlayCount + tris[1].count + tris[1].count + tris[1].count + tris[1].count > 0
    const crosses = (ink, shapes, name, overlay) =>
      !!ink && needsInterleave(+shapes, Math.max(quads[name], strokes[name], tris[name], tris[+overlay].maxBand, tris[+overlay].maxBand, tris[+overlay].maxBand, tris[+overlay].maxBand, tris[+overlay].maxBand, tris[+overlay].maxBand), scanRuns(frame.runs, overlay))
    const whole = {
      hasBase, hasOv,
      baseInterleave: crosses(targets?.baseInk, hasBase, 'baseMaxBand', false),
      ovInterleave: crosses(targets?.overlayInk, hasOv, 'ovMaxBand', true),
    }
    const inks = [ctx, ovCtx, targets?.baseInk, targets?.overlayInk].filter(Boolean)
    for (const { canvas } of inks) {
      if (watched.has(canvas)) continue
      watched.add(canvas)
      // A canvas that the browser had to restore is empty.
      canvas.addEventListener?.('contextrestored', changes.forget)
    }
    // The browser copies every canvas for each frame, also an empty one, so those are taken off the page.
    const used = new Map([
      [ctx, !targets?.baseInk || !whole.baseInterleave], [targets?.baseInk, true],
      [ovCtx, hasOv && !whole.ovInterleave], [targets?.overlayInk, whole.ovInterleave || scanRuns(frame.runs, true).count > 0],
    ])
    // Bloodline: avoid restyling unchanged canvas display values every frame.
    if (ovCtx) for (const ink of inks) if (ink.canvas.style) {
      const next = used.get(ink) ? '' : 'none'
      if (ink.canvas.style.display !== next) ink.canvas.style.display = next
    }
    if (!ovCtx) return paintFrame(frame, w, h, scale, targets, whole)
    // The focus belongs to one of the layers, and opening a menu leaves the page as it was.
    const keyOf = (overlay, used, interleave) => JSON.stringify([
      w, h, scale, targets?.showShapes, targets?.showLabels, used, interleave, ...[field, pointerFocus].map((t) => t?.overlay === overlay ? t : null),
    ])
    const keys = [keyOf(false, hasBase, whole.baseInterleave), keyOf(true, hasOv, whole.ovInterleave)]
    const inksOf = [[ctx, targets?.baseInk], [ovCtx, targets?.overlayInk]]
    changes.next(frame, keys, Math.round(w * scale), Math.round(h * scale), scale).forEach((rects, layer) => {
      if (!rects) return paintFrame(frame, w, h, scale, targets, { ...whole, layer })
      const inks = inksOf[layer].filter(Boolean)
      for (const rect of rects) {
        const [left, top, right, bottom] = rect
        const part = changes.inside(frame, layer, rect, scale)
        for (const ink of inks) {
          ink.save()
          ink.setTransform(1, 0, 0, 1, 0, 0)
          ink.beginPath()
          ink.rect(left, top, right - left, bottom - top)
          ink.clip()
        }
        try {
          paintFrame(part, w, h, scale, targets, { ...whole, layer })
        } finally {
          for (const ink of inks) ink.restore()
        }
      }
    })
    return whole.baseInterleave || whole.ovInterleave
  }
  draw.forget = changes.forget
  return ['Canvas 2D', draw, () => {}]
}

// Bloodline: the baseline below the middle of a line as CSS places it. Canvas's own 'middle' sits higher in some fonts.
const baselines = new Map()
function baseline(ink, font) {
  let drop = baselines.get(font)
  if (drop === undefined) {
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = ink.measureText('x')
    baselines.set(font, drop = (Math.round(up) - Math.round(down)) / 2)
  }
  return drop
}

// Bloodline: Blood lays texts out by the widths of a common interface font. Where the system's font is wider, as DejaVu Sans
// on many Linux computers, letters would be cut off. Such a font is drawn narrower, by its width over many letters.
const SAMPLE = 'Space plays from the start marker. Export audio, Tracks 0123456789'
const SAMPLE_WIDTH = { 300: 32, 400: 32.7, 500: 33.1, 600: 33.4, 700: 33.8 } // For a size of 1.
const narrows = new Map()
function narrowing(ink, font, size) {
  let part = narrows.get(font)
  if (part === undefined) {
    const usual = SAMPLE_WIDTH[font.slice(0, 3)] * size
    narrows.set(font, part = font.includes('monospace') ? 1 : Math.min(1, usual / ink.measureText(SAMPLE).width))
  }
  return part
}

// Bloodline: whether all of a text lies in its box and in its clip. Its size is remembered.
const sizes = new Map()
function fitsIn(ink, font, text, tx, ty, room, narrow, { align, x, y, w, h, bounds: [cx, cy, cw, ch] }) {
  const key = `${font}|${align}|${text}`
  let size = sizes.get(key)
  if (!size) {
    const m = ink.measureText(text)
    size = [m.actualBoundingBoxLeft, m.actualBoundingBoxAscent, m.actualBoundingBoxRight, m.actualBoundingBoxDescent]
    if (sizes.size > 4000) sizes.clear()
    sizes.set(key, size)
  }
  const left = tx - size[0] * narrow - room, top = ty - size[1] - room, right = tx + size[2] * narrow + room, bottom = ty + size[3] + room
  if (!(left >= x && top >= y && right <= x + w && bottom <= y + h)) return false
  return (cx === 0 && cy === 0 && cw === 0 && ch === 0) || (left >= cx && top >= cy && right <= cx + cw && bottom <= cy + ch)
}

// Bloodline: reuse text state and alignment lookup across consecutive runs.
const ALIGNS = ['left', 'center', 'right']
function resetTextState(state) {
  state.font = null
  state.align = null
  state.baseline = null
  state.fill = null
}
function isTransparentInk(fill) {
  return fill === 'transparent' || (typeof fill === 'string' && fill.endsWith(',0)'))
}

// Bloodline: of a text with this mark, only what stands before it is drawn, where it stands in the whole text.
const PART = '\u0002'
function paintPart(ink, r, scale, state = null) {
  const text = r.text.replace(PART, '')
  const font = ink.font = (FACES[r.face] ?? FACES[0]).replace('{s}', String(r.size))
  const narrow = narrowing(ink, font, r.size)
  const whole = ink.measureText(text).width * narrow
  const part = ink.measureText(r.text.slice(0, r.text.indexOf(PART)).trimEnd()).width * narrow
  const left = r.x + (r.align & 3) * (r.w - whole) / 2
  ink.save()
  ink.beginPath()
  // Arabic and Hebrew begin at the right.
  ink.rect(/[\u0590-\u08ff]/.test(text) ? left + whole - part : left, r.y, part, r.h)
  ink.clip()
  paintRun(ink, { ...r, text }, scale, null)
  ink.restore()
  if (state) resetTextState(state)
}

// Bloodline: cache formatted CSS font strings by exact face and size so repeated text runs do not allocate them.
const fontCache = new Map()
function fontOf(face, size) {
  const key = `${face}|${size}`
  let font = fontCache.get(key)
  if (font === undefined) {
    if (fontCache.size > 256) fontCache.clear()
    fontCache.set(key, font = (FACES[face] ?? FACES[0]).replace('{s}', String(size)))
  }
  return font
}

// The canvas is in the state of `reset2dPaintState`.
function paintRun(ink, r, scale, state = null) {
  if (!hasRunBox(r)) return
  // Bloodline: skip empty text runs.
  if (r.text.length === 0) return
  if (r.text.charCodeAt(0) === 3) {
    if (state) resetTextState(state)
    return paintPicture(ink, r) // Bloodline
  }
  // Bloodline: an icon, which a list that scrolls may cut.
  if (r.text.charCodeAt(0) === 4) {
    ink.save()
    if (clip(ink, r.bounds, r.radii) !== 'empty') paintIcon(ink, r, scale)
    ink.restore()
    return
  }
  if (r.text.includes(PART)) return paintPart(ink, r, scale, state)
  const { text, face, size, scaleY = 1, align, ink: fill, x, y, w, h, bounds, radii } = r
  // Bloodline: skip zero-alpha text runs and runs clipped wholly out before changing font or measuring.
  if (isTransparentInk(fill)) return
  const [cx, cy0, cw, ch] = bounds
  if (!(cx === 0 && cy0 === 0 && cw === 0 && ch === 0)) {
    if (!Number.isFinite(cx) || !Number.isFinite(cy0) || !(cw > 0 && ch > 0)) return
    if (x >= cx + cw || x + w <= cx || y >= cy0 + ch || y + h <= cy0) return
  }
  const font = fontOf(face, size)
  const alignName = ALIGNS[align] ?? 'left'
  if (!state || state.font !== font) {
    ink.font = font
    if (state) state.font = font
  }
  if (!state || state.align !== alignName) {
    ink.textAlign = alignName
    if (state) state.align = alignName
  }
  if (!state || state.baseline !== 'alphabetic') {
    ink.textBaseline = 'alphabetic'
    if (state) state.baseline = 'alphabetic'
  }
  if (!state || state.fill !== fill) {
    ink.fillStyle = fill
    if (state) state.fill = fill
  }
  const tx = x + (align & 3) * w / 2
  const cy = Math.floor((y + h / 2 + baseline(ink, font)) * scale + 0.01) / scale
  // Bloodline: a clip costs more than the text, so only a text that does not fit gets one.
  const narrow = narrowing(ink, font, size)
  const fits = scaleY === 1 && !sanitizeRadii(radii) && fitsIn(ink, font, text, tx, cy, 1 / scale, narrow, r)
  if (fits) {
    if (narrow === 1) return ink.fillText(text, tx, cy)
    ink.save()
    ink.translate(tx, cy)
    ink.scale(narrow, 1)
    ink.fillText(text, 0, 0)
    ink.restore()
    return
  }
  ink.save()
  try {
    const clipState = clip(ink, bounds, radii)
    if (clipState === 'empty') return
    // Intersect with the shifted screen-space run box (before scaleY) instead of passing `w`
    // as fillText's maxWidth, which horizontally squeezes overflowing text.
    if (
      clipState === 'none' ||
      bounds[0] < x || bounds[1] < y ||
      endExceeds(bounds[0], bounds[2], x, w) || endExceeds(bounds[1], bounds[3], y, h)
    ) {
      ink.beginPath()
      ink.rect(x, y, w, h)
      ink.clip()
    }
    if (scaleY !== 1 || narrow !== 1) {
      ink.translate(tx, cy)
      ink.scale(narrow, scaleY)
      ink.fillText(text, 0, 0)
    } else {
      ink.fillText(text, tx, cy)
    }
  } finally {
    ink.restore()
  }
}

function paintRunBand(ink, list, scale) {
  if (!list || !list.length) return
  ink.setTransform(scale, 0, 0, scale, 0, 0)
  reset2dPaintState(ink)
  const state = { font: null, align: null, baseline: null, fill: null }
  for (const r of list) paintRun(ink, r, scale, state)
}

// Paints decoded text runs. `layer` selects `'all'` (base then overlay), `'base'`, or `'overlay'`.
// `band` defaults to `-1`: `null`/`undefined` or any finite negative integer draws all bands in
// stable ascending 8-bit band order per layer pass; integer `0..255` filters to that exact band;
// all other values (including `NaN`, `±Infinity`, non-integers, and values `> 255`) match none
// (still honoring `clear`).
export function labels(ink, runs, width, height, scale, layer = 'all', clear = true, band = -1) {
  ink.setTransform(scale, 0, 0, scale, 0, 0)
  if (clear) ink.clearRect(0, 0, width, height)
  const wantBand = parseBandFilter(band)
  if (wantBand === -2 || !runs || !runs.length) return
  reset2dPaintState(ink)
  const state = { font: null, align: null, baseline: null, fill: null }
  const passes = layer === 'base' ? [false] : layer === 'overlay' ? [true] : [false, true]
  const paint = r => paintRun(ink, r, scale, state)
  for (const wantOverlay of passes) {
    if (wantBand >= 0) {
      for (const r of runs) {
        if (!!r.overlay !== wantOverlay || runBand(r) !== wantBand) continue
        paint(r)
      }
      continue
    }
    const info = scanRuns(runs, wantOverlay)
    if (!info.count) continue
    if (info.ordered) {
      for (const r of runs) {
        if (!!r.overlay !== wantOverlay) continue
        paint(r)
      }
    } else {
      const buckets = bucketRunsByBand(runs, wantOverlay, info)
      for (let b = info.minBand; b <= info.maxBand; b++) {
        const list = buckets[b]
        if (!list) continue
        for (const r of list) paint(r)
      }
    }
  }
}

export function readRuns(buffer, r, nr, text, nt, clips = null, clipCount = 0) {
  if (!nr || !r) return []
  const validClips = validCount(clips, clipCount, STRIDE.clip)
  const data = new DataView(buffer)
  const clipCache = new Array(validClips) // Bloodline: cache decoded clip slots across runs.
  const inks = new Map()
  const emptyBounds = [0, 0, 0, 0]
  const runs = []
  for (let i = 0; i < nr; i++) {
    const p = r + i * STRIDE.run
    const x = data.getFloat32(p + RUN.rect, true)
    const y = data.getFloat32(p + RUN.rect + 4, true)
    const w = data.getFloat32(p + RUN.rect + 8, true)
    const h = data.getFloat32(p + RUN.rect + 12, true)
    const start = data.getUint32(p + RUN.byteOff, true), length = data.getUint32(p + RUN.byteLen, true)
    if (start + length > nt) throw Error('Invalid text range')
    const sizeMilli = data.getUint16(p + RUN.sizeMilli, true)
    if (sizeMilli === 0) continue
    const rgba = data.getUint32(p + RUN.rgba, true)
    let ink = inks.get(rgba)
    if (ink === undefined) {
      ink = `rgba(${rgba & 255},${(rgba >>> 8) & 255},${(rgba >>> 16) & 255},${(rgba >>> 24) / 255})`
      inks.set(rgba, ink)
    }
    const rawAlign = data.getUint8(p + RUN.align)
    const banded = (rawAlign & (RUN_BANDED | RUN_CLIP_INDEX)) === (RUN_BANDED | RUN_CLIP_INDEX)
    let bounds, radii = null
    if (rawAlign & RUN_CLIP_INDEX) {
      const slot = data.getUint32(p + RUN.clip, true)
      if (banded && slot === NO_CLIP) {
        bounds = emptyBounds
      } else {
        let c = clipCache[slot]
        if (!c) c = clipCache[slot] = readClipSlot(clips, validClips, slot)
        bounds = c.rect
        radii = c.radii
      }
    } else {
      bounds = [
        data.getFloat32(p + RUN.clip, true),
        data.getFloat32(p + RUN.clip + 4, true),
        data.getFloat32(p + RUN.clip + 8, true),
        data.getFloat32(p + RUN.clip + 12, true),
      ]
    }
    const band = banded ? (data.getUint32(p + RUN.clip + 4, true) & 0xff) : 0
    // Matches `ui_run_scale` / `ui_run_scale_y` in pkg/ui/ui_clips.h: lane 2 is X/uniform scale
    // (0 is 1:1), lane 3 is total Y scale (0 inherits lane 2).
    const rawScale = banded ? data.getFloat32(p + RUN.clip + 8, true) : 1
    const runScale = Number.isFinite(rawScale) && rawScale > 0 ? rawScale : 1
    const rawScaleY = banded ? data.getFloat32(p + RUN.clip + 12, true) : 0
    const runScaleY = Number.isFinite(rawScaleY) && rawScaleY > 0 ? rawScaleY : runScale
    const face = data.getUint8(p + RUN.face)
    runs.push({
      x: x + data.getFloat32(p + RUN.shift, true), y: y + data.getFloat32(p + RUN.shift + 4, true), w, h,
      bounds, radii, band,
      size: (sizeMilli / 64) * runScale,
      scaleY: runScaleY / runScale,
      face,
      weight: face === 1 ? 500 : face === 2 ? 600 : face === 3 ? 700 : face === 5 ? 300 : 400,
      align: rawAlign & 3,
      overlay: (rawAlign & RUN_OVERLAY) !== 0,
      ink,
      text: decoder.decode(new Uint8Array(buffer, text + start, length)),
    })
  }
  return runs
}

// Converts linear-premultiplied (C_lin * a, a) loaded from an *-srgb offscreen target
// (hardware sRGB -> linear decode and [0, 1] blend clamping) into sRGB-encoded premultiplied
// (sRGB(C_lin) * a, a) as expected by WebGPU canvas alphaMode: 'premultiplied' and Canvas 2D
// drawImage. Writing directly to an *-srgb swapchain view stores sRGB(C_lin * a).
const PRESENT_WGSL = `
@group(0) @binding(0) var src: texture_2d<f32>;

@vertex
fn present_vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4<f32> {
  let x = f32((i << 1u) & 2u) * 2.0 - 1.0;
  let y = f32(i & 2u) * 2.0 - 1.0;
  return vec4<f32>(x, y, 0.0, 1.0);
}

fn lin_to_srgb(c: vec3<f32>) -> vec3<f32> {
  let lo = c * 12.92;
  let hi = 1.055 * pow(max(c, vec3<f32>(0.0031308)), vec3<f32>(1.0 / 2.4)) - 0.055;
  return select(hi, lo, c <= vec3<f32>(0.0031308));
}

@fragment
fn present_fs(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
  let p = textureLoad(src, vec2<i32>(pos.xy), 0);
  if (!(p.a > 0.0)) {
    return vec4<f32>(0.0);
  }
  let a = min(p.a, 1.0);
  let straight = clamp(p.rgb / p.a, vec3<f32>(0.0), vec3<f32>(1.0));
  return vec4<f32>(min(lin_to_srgb(straight) * a, vec3<f32>(a)), a);
}
`

function hasLayerDraws(layers) {
  for (const layer of layers) {
    if (!layer.qTotal && !layer.sTotal && !layer.tTotal) continue
    const max = Math.max(layer.qMax, layer.sMax, layer.tMax ?? 0)
    const lo = layer.loBand ?? 0
    const hi = Math.min(layer.hiBand ?? max, max)
    for (let b = lo; b <= hi; b++) {
      if (bandCount(layer.qCounts, layer.qTotal, b) > 0) return true
      if (bandCount(layer.sCounts, layer.sTotal, b) > 0) return true
      if (bandCount(layer.tCounts, layer.tTotal, b) > 0) return true
    }
  }
  return false
}

// Identical shader, uniforms, instance stride and blend to pkg/ui/linux/wgpu_linux.c,
// rendered into a fixed-point *-srgb offscreen target (matching native [0, 1] blend clamping)
// and encoded to sRGB-premultiplied on present.
// Storage and clip buffers double on demand and upload directly from Wasm linear memory
// when quads and strokes are base-before-overlay in ascending draw bands and every indexed
// clip fits in the frame's clips (staging interleaved or band-decreasing frames in stable
// (overlay, band) order and dropping out-of-range indexed clips like inst_clip_ok/clip_ok).
async function shapePass(device, code, presentFormat) {
  if (presentFormat !== 'bgra8unorm' && presentFormat !== 'rgba8unorm') {
    throw Error(`Unsupported WebGPU canvas format: ${presentFormat}`)
  }
  const linearFormat = presentFormat + '-srgb'
  const module = device.createShaderModule({ code })
  const presentModule = device.createShaderModule({ code: PRESENT_WGSL })
  const over = { operation: 'add', srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }
  const linearTargets = [{ format: linearFormat, blend: { color: over, alpha: over } }]
  const pipeline = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module, entryPoint: 'quad_vs' },
    fragment: { module, entryPoint: 'quad_fs', targets: linearTargets },
  })
  const strokePipeline = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module, entryPoint: 'stroke_vs' },
    fragment: { module, entryPoint: 'stroke_fs', targets: linearTargets },
  })
  const triPipeline = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module, entryPoint: 'tri_vs' },
    fragment: { module, entryPoint: 'tri_fs', targets: linearTargets },
  })
  const presentPipeline = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module: presentModule, entryPoint: 'present_vs' },
    fragment: {
      module: presentModule,
      entryPoint: 'present_fs',
      targets: [{ format: presentFormat }],
    },
  })
  const allocate = (size, usage) => device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST })
  const uniforms = allocate(STRIDE.uniforms, GPUBufferUsage.UNIFORM)
  const uniformBuf = new ArrayBuffer(STRIDE.uniforms)
  const uniformF32 = new Float32Array(uniformBuf)
  const uniformU32 = new Uint32Array(uniformBuf)
  let quadCap = 128, clipCap = 16, frameIx = 0
  let storage = allocate(quadCap * STRIDE.quad, GPUBufferUsage.STORAGE)
  let clips = allocate(clipCap * STRIDE.clip, GPUBufferUsage.STORAGE)
  const targetPx = allocate(STRIDE.targetPx, GPUBufferUsage.UNIFORM)
  const targetPxBuf = new ArrayBuffer(STRIDE.targetPx)
  const targetPxF32 = new Float32Array(targetPxBuf)
  let staging = new Uint8Array(0)
  const bind = () => device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: BINDING.uniforms, resource: { buffer: uniforms } },
      { binding: BINDING.quads, resource: { buffer: storage } },
      { binding: BINDING.clips, resource: { buffer: clips } },
      { binding: BINDING.targetPx, resource: { buffer: targetPx } },
    ],
  })
  let group = bind()
  let strokeCap = 0, strokeStorage = null, strokeStaging = new Uint8Array(0), strokeGroup = null
  const bindStrokes = () => device.createBindGroup({
    layout: strokePipeline.getBindGroupLayout(0),
    entries: [
      { binding: BINDING.uniforms, resource: { buffer: uniforms } },
      { binding: BINDING.clips, resource: { buffer: clips } },
      { binding: BINDING.strokes, resource: { buffer: strokeStorage } },
      { binding: BINDING.targetPx, resource: { buffer: targetPx } },
    ],
  })
  let triCap = 0, triStorage = null, triStaging = new Uint8Array(0), triGroup = null
  const bindTris = () => device.createBindGroup({
    layout: triPipeline.getBindGroupLayout(0),
    entries: [
      { binding: BINDING.uniforms, resource: { buffer: uniforms } },
      { binding: BINDING.clips, resource: { buffer: clips } },
      { binding: BINDING.triangles, resource: { buffer: triStorage } },
      { binding: BINDING.targetPx, resource: { buffer: targetPx } },
    ],
  })

  const prepare = (frame, width, height, scale, pxW, pxH) => {
    const quadCount = validCount(frame.quads, frame.count, STRIDE.quad)
    const strokeCount = validCount(frame.strokes, frame.strokeCount, STRIDE.stroke)
    const triCount = validCount(frame.tris, frame.triCount, STRIDE.tri)
    const fbClipCount = validCount(frame.clips, frame.clipCount, STRIDE.clip)
    const [field, pointerFocus] = suppressionTargets(frame)
    const part = scanQuads(frame.quads, quadCount, fbClipCount, field, pointerFocus)
    const strokePart = scanStrokes(frame.strokes, strokeCount, fbClipCount)
    const triPart = scanTris(frame.tris, triCount, fbClipCount)
    const validQuads = part.baseCount + part.overlayCount
    const validStrokes = strokePart.baseCount + strokePart.overlayCount
    const validTris = triPart.baseCount + triPart.overlayCount

    let rebind = false
    if (validQuads > quadCap) {
      while (quadCap < validQuads) quadCap *= 2
      storage.destroy()
      storage = allocate(quadCap * STRIDE.quad, GPUBufferUsage.STORAGE)
      rebind = true
    }
    let clipsGrew = false
    if (fbClipCount > clipCap) {
      while (clipCap < fbClipCount) clipCap *= 2
      clips.destroy()
      clips = allocate(clipCap * STRIDE.clip, GPUBufferUsage.STORAGE)
      rebind = true
      clipsGrew = true
    }
    if (rebind) group = bind()

    let rebindStrokes = false
    if (validStrokes > strokeCap) {
      strokeCap = Math.max(64, strokeCap)
      while (strokeCap < validStrokes) strokeCap *= 2
      strokeStorage?.destroy?.()
      strokeStorage = allocate(strokeCap * STRIDE.stroke, GPUBufferUsage.STORAGE)
      rebindStrokes = true
    }
    if (strokeStorage && (rebindStrokes || clipsGrew)) strokeGroup = bindStrokes()

    let rebindTris = false
    if (validTris > triCap) {
      triCap = Math.max(64, triCap)
      while (triCap < validTris) triCap *= 2
      triStorage?.destroy?.()
      triStorage = allocate(triCap * STRIDE.tri, GPUBufferUsage.STORAGE)
      rebindTris = true
    }
    if (triStorage && (rebindTris || clipsGrew)) triGroup = bindTris()

    uniformF32[0] = width
    uniformF32[1] = height
    uniformF32[2] = scale
    uniformU32[3] = frameIx++ >>> 0
    device.queue.writeBuffer(uniforms, 0, uniformBuf)
    targetPxF32[0] = pxW
    targetPxF32[1] = pxH
    device.queue.writeBuffer(targetPx, 0, targetPxBuf)

    const { baseFirst, ovFirst } = buildLayerOffsets(part)
    const { baseFirst: strokeBaseFirst, ovFirst: strokeOvFirst } = buildLayerOffsets(strokePart)
    const { baseFirst: triBaseFirst, ovFirst: triOvFirst } = buildLayerOffsets(triPart)

    if (validQuads > 0) {
      if (part.direct) {
        device.queue.writeBuffer(storage, 0, frame.quads.buffer, frame.quads.byteOffset, validQuads * STRIDE.quad)
      } else {
        const totalBytes = validQuads * STRIDE.quad
        if (staging.byteLength < totalBytes) {
          let cap = Math.max(128 * STRIDE.quad, staging.byteLength)
          while (cap < totalBytes) cap *= 2
          staging = new Uint8Array(cap)
        }
        const data = new DataView(frame.quads.buffer, frame.quads.byteOffset, quadCount * STRIDE.quad)
        const srcBytes = new Uint8Array(frame.quads.buffer, frame.quads.byteOffset, quadCount * STRIDE.quad)
        scatterQuadsByBand(data, quadCount, fbClipCount, field, pointerFocus, part, baseFirst, ovFirst, (slot, srcOff) => {
          staging.set(srcBytes.subarray(srcOff, srcOff + STRIDE.quad), slot * STRIDE.quad)
        })
        device.queue.writeBuffer(storage, 0, staging.buffer, 0, totalBytes)
      }
    }
    if (validStrokes > 0) {
      if (strokePart.direct) {
        device.queue.writeBuffer(strokeStorage, 0, frame.strokes.buffer, frame.strokes.byteOffset, validStrokes * STRIDE.stroke)
      } else {
        const totalBytes = validStrokes * STRIDE.stroke
        if (strokeStaging.byteLength < totalBytes) {
          let cap = Math.max(64 * STRIDE.stroke, strokeStaging.byteLength)
          while (cap < totalBytes) cap *= 2
          strokeStaging = new Uint8Array(cap)
        }
        const data = new DataView(frame.strokes.buffer, frame.strokes.byteOffset, strokeCount * STRIDE.stroke)
        const srcBytes = new Uint8Array(frame.strokes.buffer, frame.strokes.byteOffset, strokeCount * STRIDE.stroke)
        scatterStrokesByBand(data, strokeCount, fbClipCount, strokePart, strokeBaseFirst, strokeOvFirst, (slot, srcOff) => {
          strokeStaging.set(srcBytes.subarray(srcOff, srcOff + STRIDE.stroke), slot * STRIDE.stroke)
        })
        device.queue.writeBuffer(strokeStorage, 0, strokeStaging.buffer, 0, totalBytes)
      }
    }
    if (validTris > 0) {
      if (triPart.direct) {
        device.queue.writeBuffer(triStorage, 0, frame.tris.buffer, frame.tris.byteOffset, validTris * STRIDE.tri)
      } else {
        const totalBytes = validTris * STRIDE.tri
        if (triStaging.byteLength < totalBytes) {
          let cap = Math.max(64 * STRIDE.tri, triStaging.byteLength)
          while (cap < totalBytes) cap *= 2
          triStaging = new Uint8Array(cap)
        }
        const data = new DataView(frame.tris.buffer, frame.tris.byteOffset, triCount * STRIDE.tri)
        const srcBytes = new Uint8Array(frame.tris.buffer, frame.tris.byteOffset, triCount * STRIDE.tri)
        scatterTrisByBand(data, triCount, fbClipCount, triPart, triBaseFirst, triOvFirst, (slot, srcOff) => {
          triStaging.set(srcBytes.subarray(srcOff, srcOff + STRIDE.tri), slot * STRIDE.tri)
        })
        device.queue.writeBuffer(triStorage, 0, triStaging.buffer, 0, totalBytes)
      }
    }
    if (fbClipCount > 0) {
      device.queue.writeBuffer(clips, 0, frame.clips.buffer, frame.clips.byteOffset, fbClipCount * STRIDE.clip)
    }
    return { part, baseFirst, ovFirst, strokePart, strokeBaseFirst, strokeOvFirst, triPart, triBaseFirst, triOvFirst }
  }

  let offTex = null, offView = null, offGroup = null, offW = 0, offH = 0
  const retiredTex = []
  const flushRetired = () => {
    while (retiredTex.length) {
      try { retiredTex.pop().destroy?.() } catch {}
    }
  }
  const ensureOffscreen = (w, h) => {
    if (offTex && offW === w && offH === h) return { view: offView, group: offGroup }
    const scoped = typeof device.pushErrorScope === 'function'
      && typeof device.popErrorScope === 'function'
    if (scoped) {
      device.pushErrorScope('out-of-memory')
      device.pushErrorScope('validation')
    }
    let tex = null, view = null, nextGroup = null
    try {
      tex = device.createTexture({
        size: [w, h],
        format: linearFormat,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      })
      view = tex.createView()
      nextGroup = device.createBindGroup({
        layout: presentPipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: view }],
      })
    } catch (err) {
      try { tex?.destroy?.() } catch {}
      throw err
    } finally {
      if (scoped) {
        // Evict asynchronously on OOM/validation so a transient failure is not cached forever;
        // draw() is synchronous through queue.submit(), so this never runs mid-encoder.
        const created = tex
        const evict = err => {
          if (!err || !created || offTex !== created) return
          offTex = null
          offView = null
          offGroup = null
          offW = 0
          offH = 0
          try { created.destroy?.() } catch {}
        }
        Promise.resolve(device.popErrorScope()).then(evict, () => {})
        Promise.resolve(device.popErrorScope()).then(evict, () => {})
      }
    }
    if (offTex) retiredTex.push(offTex)
    offTex = tex
    offView = view
    offGroup = nextGroup
    offW = w
    offH = h
    return { view: offView, group: offGroup }
  }

  const encodeLayers = (command, dst, layers) => {
    if (!dst) return
    if (!hasLayerDraws(layers)) {
      const clear = command.beginRenderPass({ colorAttachments: [{
        view: dst.view, loadOp: 'clear', clearValue: [0, 0, 0, 0], storeOp: 'store',
      }] })
      clear.end()
      return
    }
    const off = ensureOffscreen(dst.width, dst.height)
    const pass = command.beginRenderPass({ colorAttachments: [{
      view: off.view, loadOp: 'clear', clearValue: [0, 0, 0, 0], storeOp: 'store',
    }] })
    let activeKind = null
    let pending = null
    const flush = () => {
      if (!pending) return
      if (activeKind !== pending.kind) {
        pass.setPipeline(pending.kind === 'quad' ? pipeline : pending.kind === 'tri' ? triPipeline : strokePipeline)
        pass.setBindGroup(0, pending.kind === 'quad' ? group : pending.kind === 'tri' ? triGroup : strokeGroup)
        activeKind = pending.kind
      }
      pass.draw(pending.kind === 'tri' ? 3 : 6, pending.count, 0, pending.first)
      pending = null
    }
    const queue = (kind, first, count) => {
      if (pending && pending.kind === kind && pending.first + pending.count === first) {
        pending.count += count
        return
      }
      flush()
      pending = { kind, first, count }
    }
    for (const layer of layers) {
      if (!layer.qTotal && !layer.sTotal && !layer.tTotal) continue
      const max = Math.max(layer.qMax, layer.sMax, layer.tMax ?? 0)
      const lo = layer.loBand ?? 0
      const hi = Math.min(layer.hiBand ?? max, max)
      if (lo > hi) continue
      for (let b = lo; b <= hi; b++) {
        const qn = bandCount(layer.qCounts, layer.qTotal, b)
        if (qn > 0) queue('quad', layer.qFirst ? layer.qFirst[b] : layer.qBase, qn)
        const tn = bandCount(layer.tCounts, layer.tTotal, b)
        if (tn > 0) queue('tri', layer.tFirst ? layer.tFirst[b] : layer.tBase, tn)
        const sn = bandCount(layer.sCounts, layer.sTotal, b)
        if (sn > 0) queue('stroke', layer.sFirst ? layer.sFirst[b] : layer.sBase, sn)
      }
    }
    flush()
    pass.end()
    const present = command.beginRenderPass({ colorAttachments: [{
      view: dst.view, loadOp: 'clear', clearValue: [0, 0, 0, 0], storeOp: 'store',
    }] })
    present.setPipeline(presentPipeline)
    present.setBindGroup(0, off.group)
    present.draw(3)
    present.end()
  }

  const submitLayers = (dst, layers) => {
    if (!dst) return
    try {
      const command = device.createCommandEncoder()
      encodeLayers(command, dst, layers)
      device.queue.submit([command.finish()])
    } finally {
      flushRetired()
    }
  }

  const destroy = () => {
    flushRetired()
    try { offTex?.destroy?.() } catch {}
    offTex = null
    offView = null
    offGroup = null
    offW = 0
    offH = 0
    try { uniforms.destroy?.() } catch {}
    try { storage.destroy?.() } catch {}
    try { clips.destroy?.() } catch {}
    try { targetPx.destroy?.() } catch {}
    try { strokeStorage?.destroy?.() } catch {}
    try { triStorage?.destroy?.() } catch {}
  }
  return { prepare, encodeLayers, submitLayers, flushRetired, destroy }
}
