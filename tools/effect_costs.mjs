// Measures every effect in catalog/ through dist/engine.wasm.
// Usage:
//   node tools/effect_costs.mjs [--json out.json] [--rounds 3]
//   node tools/effect_costs.mjs --compare path/to/other [--rounds 3]
//   node tools/effect_costs.mjs --diff path/to/other
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const BLOCK = 128
const RATES = [48000, 96000]
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const BUDGET_US = (rate) => (BLOCK / rate) * 1e6

function quantile(values, q) {
  const sorted = [...values].sort((a, b) => a - b)
  const i = (sorted.length - 1) * q
  return sorted[Math.floor(i)] + (i % 1) * (sorted[Math.ceil(i)] - sorted[Math.floor(i)])
}
const median = (values) => quantile(values, 0.5)
const db = (value) => (value <= 0 ? -Infinity : 20 * Math.log10(value))
const fmtDb = (value) => (Number.isFinite(value) ? `${value.toFixed(1)} dB` : '-inf dB')

// ---- Automatic discovery of all effects and parameters from catalog/ ----

function stripComments(src) {
  return src.replace(/\/\/[^\n]*/g, '')
}

function collectConsts(files) {
  const consts = new Map()
  const re = /(?:pub|priv)?\s*const\s+([A-Z0-9_]+)\s*:\s*(?:u32|u64|i32|i64|f32|f64)\s*=\s*([^\n;]+)/g
  for (const text of files.values()) {
    let m
    while ((m = re.exec(text)) !== null) {
      const name = m[1]
      const raw = m[2].trim().replace(/_/g, '')
      if (/^-?\d+(?:\.\d+)?$/.test(raw)) {
        consts.set(name, Number(raw))
      }
    }
  }
  return consts
}

function evalNum(expr, consts) {
  let s = expr.trim().replace(/(?<=\d)_(?=\d)/g, '')
  s = s.replace(/\.to_f64\(\)/g, '').replace(/\.to_u64\(\)/g, '').replace(/\.to_u32\(\)/g, '')
  s = s.replace(/([A-Z][A-Z0-9_]*)/g, (tok) => (consts.has(tok) ? String(consts.get(tok)) : tok))
  s = s.replace(/(\d+(?:\.\d+)?)(?:f64|f32|u64|u32|i64|i32)\b/g, '$1')
  if (!/^[0-9eE.+\-*/() ]+$/.test(s)) return null
  try {
    const val = Function(`"use strict"; return (${s})`)()
    return typeof val === 'number' && Number.isFinite(val) ? val : null
  } catch {
    return null
  }
}

function splitTopLevel(str, sep = ',') {
  const parts = []
  let depth = 0
  let inStr = false
  let start = 0
  for (let i = 0; i < str.length; i++) {
    const ch = str[i]
    if (ch === '"' && str[i - 1] !== '\\') inStr = !inStr
    else if (!inStr) {
      if (ch === '(' || ch === '[' || ch === '{') depth++
      else if (ch === ')' || ch === ']' || ch === '}') depth--
      else if (ch === sep && depth === 0) {
        parts.push(str.slice(start, i).trim())
        start = i + 1
      }
    }
  }
  const tail = str.slice(start).trim()
  if (tail) parts.push(tail)
  return parts
}

function extractBlock(text, openIndex) {
  let depth = 0
  let inStr = false
  for (let i = openIndex; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"' && text[i - 1] !== '\\') inStr = !inStr
    else if (!inStr) {
      if (ch === '{') depth++
      else if (ch === '}') {
        depth--
        if (depth === 0) return text.slice(openIndex + 1, i)
      }
    }
  }
  return ''
}

function parseParamExpr(expr, consts, fallbackName = '') {
  const t = expr.trim().replace(/^\.Some\(([\s\S]*)\)$/, '$1').trim()
  let m = /^knob\(([\s\S]+)\)$/.exec(t)
  if (m) {
    const args = splitTopLevel(m[1])
    if (args.length >= 5) {
      const name = args[0].replace(/^"|"$/g, '') || fallbackName
      const unit = args[1].replace(/^"|"$/g, '')
      const min = evalNum(args[2], consts)
      const max = evalNum(args[3], consts)
      const def = evalNum(args[4], consts)
      if (min !== null && max !== null && def !== null) {
        return { name, unit, min, max, default: def, whole: false }
      }
    }
  }
  m = /^choice\(([\s\S]+)\)$/.exec(t)
  if (m) {
    const args = splitTopLevel(m[1])
    if (args.length >= 3) {
      const name = args[0].replace(/^"|"$/g, '') || fallbackName
      const max = evalNum(args[1], consts)
      const def = evalNum(args[2], consts)
      if (max !== null && def !== null) {
        return { name, unit: '', min: 0, max, default: def, whole: true }
      }
    }
  }
  m = /^Param\s*\{([\s\S]+)\}$/.exec(t)
  if (m) {
    const fields = new Map()
    for (const part of splitTopLevel(m[1])) {
      const kv = /^([a-z_]+)\s*:\s*([\s\S]+)$/.exec(part)
      if (kv) fields.set(kv[1], kv[2].trim())
    }
    const nameRaw = fields.get('name') ?? '""'
    const name = nameRaw.replace(/^"|"$/g, '') || fallbackName
    const unit = (fields.get('unit') ?? '""').replace(/^"|"$/g, '')
    const min = evalNum(fields.get('min') ?? '', consts)
    const max = evalNum(fields.get('max') ?? '', consts)
    const def = evalNum(fields.get('default') ?? '', consts)
    const whole = (fields.get('whole') ?? 'false') === 'true'
    if (min !== null && max !== null && def !== null) {
      return { name, unit, min, max, default: def, whole }
    }
  }
  return null
}

function parseArrayConst(allText, name, consts) {
  const re = new RegExp(`(?:pub|priv)?\\s*const\\s+${name}\\s*:\\s*\\[[^\\]]+\\]\\s*=\\s*\\[([\\s\\S]*?)\\]`)
  const m = re.exec(allText)
  if (!m) return []
  return splitTopLevel(m[1]).map((entry) => parseParamExpr(entry, consts)).filter(Boolean)
}

function parseFnBody(allText, fnName) {
  const re = new RegExp(`(?:pub|priv)?\\s*fn\\s+${fnName}\\s*\\([^)]*\\)\\s*->\\s*Option<Param>\\s*\\{`)
  const m = re.exec(allText)
  if (!m) return null
  return extractBlock(allText, m.index + m[0].length - 1)
}

function parseMatchParams(body, consts) {
  const entries = new Map()
  const matchIdx = body.indexOf('match ')
  if (matchIdx === -1) return null
  const brace = body.indexOf('{', matchIdx)
  if (brace === -1) return null
  const matchBody = extractBlock(body, brace)
  const lines = matchBody.split('\n').map((l) => l.trim()).filter(Boolean)
  for (const line of lines) {
    const m = /^([A-Z0-9_]+|\d+)\s*=>\s*([\s\S]+)$/.exec(line)
    if (!m) continue
    const keyRaw = m[1]
    const idx = /^\d+$/.test(keyRaw) ? Number(keyRaw) : consts.get(keyRaw)
    if (idx === undefined) continue
    const p = parseParamExpr(m[2], consts)
    if (p) entries.set(idx, p)
  }
  if (!entries.size) return null
  const maxIdx = Math.max(...entries.keys())
  const result = []
  for (let i = 0; i <= maxIdx; i++) {
    if (!entries.has(i)) return null
    result.push(entries.get(i))
  }
  return result
}

function parseBandedParams(body, allText, consts) {
  // Handles equaliser_param, dynamic_eq_param, and multiband_param cleanly.
  const namesMatch = /let\s+names\s*=\s*\[([\s\S]*?)\]/.exec(body)
  const names = namesMatch
    ? splitTopLevel(namesMatch[1]).map((s) => s.replace(/^"|"$/g, ''))
    : []
  if (!names.length) return null

  const matchIdx = body.indexOf('match ')
  const matchBody = matchIdx >= 0 ? extractBlock(body, body.indexOf('{', matchIdx)) : ''
  const lines = matchBody.split('\n').map((l) => l.trim()).filter(Boolean)
  const rules = new Map()
  let fallbackRule = null
  for (const line of lines) {
    const m = /^([A-Z0-9_]+|\d+|_)\s*=>\s*([\s\S]+)$/.exec(line)
    if (!m) continue
    const lhs = m[1]
    const rhs = m[2].trim().replace(/^\.Some\(([\s\S]*)\)$/, '$1').trim()
    if (lhs === '_') {
      fallbackRule = rhs
    } else {
      const k = /^\d+$/.test(lhs) ? Number(lhs) : consts.get(lhs)
      if (k !== undefined) rules.set(k, rhs)
    }
  }

  // Extract inline default arrays like `let freqs = [...]`, `let shapes = [...]`, `let centres = [...]`.
  const arrays = new Map()
  const arrRe = /let\s+([a-z_]+)\s*=\s*\[([^\]]+)\]/g
  let am
  while ((am = arrRe.exec(body)) !== null) {
    if (am[1] === 'names') continue
    const vals = splitTopLevel(am[2]).map((v) => evalNum(v, consts))
    if (vals.every((v) => v !== null)) arrays.set(am[1], vals)
  }

  // Extract literal header params for multiband (i == 0, i <= 3, i == 4).
  const fixed = new Map()
  const isMultiband = body.includes('MULTIBAND_GLOBALS')
  if (isMultiband) {
    const globals = consts.get('MULTIBAND_GLOBALS') ?? 5
    const bandParams = consts.get('MULTIBAND_BAND_PARAMS') ?? 10
    fixed.set(0, { name: names[0], unit: '', min: 2, max: 4, default: 3, whole: true })
    const defBorders = [160, 1400, 5000]
    for (let i = 1; i <= 3; i++) {
      fixed.set(i, { name: names[i], unit: 'Hz', min: 40, max: 16000, default: defBorders[i - 1], whole: false })
    }
    fixed.set(4, { name: names[4], unit: '%', min: 0, max: 100, default: 100, whole: false })
    const out = []
    for (let i = 0; i < names.length; i++) {
      if (fixed.has(i)) {
        out.push(fixed.get(i))
        continue
      }
      const mod = (i - globals) % bandParams
      const rhs = rules.get(mod) ?? fallbackRule ?? ''
      const p = parseParamExpr(rhs.replace(/\bname\b/g, JSON.stringify(names[i])), consts, names[i])
      if (p) out.push(p)
      else return null
    }
    return out
  }

  const bandParams = rules.size + (fallbackRule ? 1 : 0)
  const out = []
  for (let i = 0; i < names.length; i++) {
    const band = Math.floor(i / bandParams)
    const mod = i % bandParams
    let rhs = rules.get(mod) ?? fallbackRule ?? ''
    rhs = rhs.replace(/\bname\b/g, JSON.stringify(names[i]))
    rhs = rhs.replace(/([a-z_]+)\[[^\]]+\]/g, (full, arrName) => {
      const arr = arrays.get(arrName)
      return arr && arr[band] !== undefined ? String(arr[band]) : full
    })
    const p = parseParamExpr(rhs, consts, names[i])
    if (p) out.push(p)
    else return null
  }
  return out
}

function loadCatalog(rootDir) {
  const dir = join(rootDir, 'catalog')
  const files = new Map()
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.blood') || name.endsWith('_tests.blood')) continue
    files.set(name, stripComments(readFileSync(join(dir, name), 'utf8')))
  }
  const consts = collectConsts(files)
  const catText = files.get('catalog.blood')
  const allText = [...files.values()].join('\n')

  // EFFECTS list
  const effMatch = /pub\s+const\s+EFFECTS\s*:\s*\[[^\]]+\]\s*=\s*\[([\s\S]*?)\]/.exec(catText)
  assert(effMatch, 'Could not find catalog.EFFECTS')
  const effectSymbols = splitTopLevel(effMatch[1]).map((s) => s.trim()).filter(Boolean)

  // kind_name map
  const nameFn = extractBlock(catText, catText.indexOf('{', catText.indexOf('pub fn kind_name(')))
  const names = new Map()
  for (const m of nameFn.matchAll(/([A-Z0-9_]+)\s*=>\s*\.Some\("([^"]+)"\)/g)) {
    names.set(m[1], m[2])
  }

  // sample_count map
  const sampleFn = extractBlock(catText, catText.indexOf('{', catText.indexOf('pub fn sample_count(')))
  const sampleCounts = new Map()
  for (const m of sampleFn.matchAll(/([A-Z0-9_|\s]+?)\s*=>\s*(\d+)/g)) {
    const count = Number(m[2])
    for (const sym of m[1].split('|').map((s) => s.trim())) {
      if (sym && sym !== '_') sampleCounts.set(sym, count)
    }
  }

  // takes_key set
  const keyLine = /pub\s+fn\s+takes_key\([^{]*\{([^}]+)\}/.exec(catText)?.[1] ?? ''
  const takesKey = new Set([...keyLine.matchAll(/kind\s*==\s*([A-Z0-9_]+)/g)].map((m) => m[1]))

  // param dispatch map
  const paramFn = extractBlock(catText, catText.indexOf('{', catText.indexOf('pub fn param(')))
  const dispatch = new Map()
  for (const m of paramFn.matchAll(/([A-Z0-9_]+)\s*=>\s*([a-z_]+)\(index\)/g)) {
    dispatch.set(m[1], m[2])
  }

  const effects = []
  for (const sym of effectSymbols) {
    const kind = consts.get(sym)
    const name = names.get(sym) ?? sym
    const fnName = dispatch.get(sym)
    assert(kind !== undefined, `Unknown kind constant ${sym}`)
    assert(fnName, `No param dispatch for ${sym}`)
    const body = parseFnBody(allText, fnName)
    assert(body, `Could not find fn ${fnName}`)

    let params = null
    const arrRef = /([A-Z0-9_]+)_PARAMS/.exec(body)
    if (arrRef && body.includes(`${arrRef[1]}_PARAMS[`)) {
      params = parseArrayConst(allText, `${arrRef[1]}_PARAMS`, consts)
    }
    if (!params?.length) params = parseMatchParams(body, consts)
    if (!params?.length) params = parseBandedParams(body, allText, consts)
    assert(params?.length, `Could not parse parameters for ${name} (${fnName})`)

    effects.push({
      sym,
      kind,
      name,
      params,
      sampleCount: sampleCounts.get(sym) ?? 0,
      takesKey: takesKey.has(sym),
    })
  }
  return effects
}

// Derive heavy (most expensive) settings from parameter metadata, with small hints
// only where a choice index is not monotonic in DSP cost (e.g. Amp character 3 has 4 stages,
// character 4 is bass with 2; Room source 2 is Velvet Tail, source 3 needs a recording).
const HEAVY_HINTS = {
  AMP: { 0: 3, 9: 3, 2: 1 }, // High gain (4 stages), Large cabinet, Gate on
  ROOM: { 8: 2, 0: 250, 1: 100, 2: 0 }, // Velvet Tail, max pre-delay & length, no fade-out
  GLITCH: { 0: 6, 9: 1 }, // High-pass sweep, wet 100%
  MULTIBAND: { 0: 4, 1: 120, 2: 1000, 3: 5000, 4: 100 }, // 4 bands, ordered borders
}

function defaultParams(effect) {
  return effect.params.map((p) => p.default)
}

function heavyParams(effect) {
  const hints = HEAVY_HINTS[effect.sym] ?? {}
  return effect.params.map((p, i) => {
    if (i in hints) return hints[i]
    const n = p.name.toLowerCase()
    if (p.whole) {
      if (n.includes('listen')) return 0
      if (n.includes('hold')) return 0
      if (n.includes('invert')) return 0
      if (n.includes('on') || n.includes('gate') || n.includes('sync') || n.includes('upwards')) return p.max
      if (n.includes('built-in')) return 1
      return p.max
    }
    if (n.includes('fade-out') || n.includes('floor') || n.includes('threshold')) return p.min
    if (n.includes('ratio')) return p.max
    if (n.includes('mix') || n.includes('wet') || n.includes('dry')) return p.max
    if (n.includes('low cut') || n.includes('high cut') || n.includes('tone')) {
      return n.includes('low cut') ? 120 : n.includes('high cut') ? 8000 : 4000
    }
    if (n.includes('mono below')) return 200
    if (n.includes('drive') || n.includes('depth') || n.includes('feedback') || n.includes('size')) return p.max
    if (n.includes('decay') || n.includes('pre-delay') || n.includes('time') || n.includes('release')) return p.max
    if (n.includes('attack') && !n.includes('env')) return p.default
    if (n.includes('amount')) return p.max
    if (n.includes('harmonic') || n.includes('dynamics') || n.includes('hardness') || n.includes('offset')) return p.max
    if (n.includes('width') || n.includes('sibilance')) return p.max
    if (n.includes('gain') && !n.includes('input') && !n.includes('output')) return p.default === 0 ? 6 : p.max
    if (n.includes('offset') || n.includes('shift') || n.includes('balance')) return p.max
    return p.max
  })
}

// ---- Engine driver ----

function makeNoise(frames, seed = 0x12345678, amp = 0.25) {
  let s = seed >>> 0
  const next = () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return ((s >>> 0) / 0x80000000 - 1) * amp
  }
  const left = new Float32Array(frames)
  const right = new Float32Array(frames)
  for (let i = 0; i < frames; i++) {
    left[i] = next()
    right[i] = next()
  }
  return [left, right]
}

function createEngine(module, rate) {
  const instance = new WebAssembly.Instance(module, {})
  const x = instance.exports
  x.__wasm_call_ctors?.()
  const h = x.bl_open(rate)
  assert.notEqual(h, 0n, `bl_open(${rate}) failed`)

  const alloc = (bytes) => {
    const p = x.blood_alloc(bytes, 16) >>> 0
    assert.notEqual(p, 0, 'blood_alloc failed')
    return p
  }
  const lend = (data, use) => {
    const p = alloc(data.byteLength)
    new data.constructor(x.memory.buffer, p, data.length).set(data)
    try {
      return use(p, data.length)
    } finally {
      x.blood_free(p, data.byteLength)
    }
  }

  const outL = alloc(BLOCK * 4)
  const outR = alloc(BLOCK * 4)
  const render = () => {
    const n = x.bl_render(h, outL, BLOCK, outR, BLOCK)
    assert.equal(n, BLOCK)
  }
  const readOut = () => [
    new Float32Array(x.memory.buffer, outL, BLOCK).slice(),
    new Float32Array(x.memory.buffer, outR, BLOCK).slice(),
  ]
  const writeSample = (id, [l, r]) => {
    assert.equal(x.bl_sample_begin(h, id, 2, l.length), 1)
    for (let at = 0; at < l.length; at += 4096) {
      const partL = l.subarray(at, at + 4096)
      const partR = r.subarray(at, at + 4096)
      assert.equal(lend(partL, (p, n) => x.bl_sample_write(h, id, 0, at, p, n)), 1)
      assert.equal(lend(partR, (p, n) => x.bl_sample_write(h, id, 1, at, p, n)), 1)
    }
  }
  const close = () => x.bl_close(h)
  return { x, h, lend, render, readOut, writeSample, close }
}

function buildPlan({ effect, values, devices = 1, clipDur, material = 1, keyTrack = false }) {
  const trackCount = keyTrack ? 2 : 1
  const devCount = devices
  const paramCount = values.length * devCount
  const devSampleCount = effect.sampleCount * devCount
  const clips = [[0, 1, 0, 0, clipDur, 1, 0, 0, 1]]
  if (keyTrack) clips.push([1, 2, 0, 0, clipDur, 1, 0, 0, 1])

  const header = [
    2, 120, 4, 0, 0, 0, 0, 1,
    trackCount, devCount, paramCount, devSampleCount, 0,
    material, 1, clips.length, 0, 0, 0, 0,
  ]
  const tracks = [1, 1, 0, 1, 0, trackCount]
  if (keyTrack) tracks.push(2, 1, 0, 0, 0, trackCount) // silent key track feeding sidechain/vocoder

  const devs = []
  const params = []
  const devSamples = []
  const role = keyTrack ? 2 + 2 * 1 : 0 // follow track 1 before its effects
  for (let i = 0; i < devCount; i++) {
    devs.push(100 + i, 0, role, effect.kind, values.length, effect.sampleCount)
    params.push(...values)
    for (let s = 0; s < effect.sampleCount; s++) devSamples.push(0)
  }

  return Float64Array.from([
    ...header, ...tracks, ...devs, ...params, ...devSamples,
    ...clips.flat(), ...Array(trackCount).fill(0),
  ])
}

function timedUs(fn) {
  const t0 = process.hrtime.bigint()
  fn()
  return Number(process.hrtime.bigint() - t0) / 1000
}

function measureEffect(module, effect, values, rate) {
  const keyTrack = effect.takesKey
  const burstS = 0.25
  const noise = makeNoise(Math.ceil(rate * 2.0), 0x51a7c0de, 0.25)
  const keyNoise = keyTrack ? makeNoise(Math.ceil(rate * 2.0), 0x0b0c0de1, 0.25) : null

  const eng = createEngine(module, rate)
  try {
    eng.writeSample(1, noise)
    if (keyTrack) eng.writeSample(2, keyNoise)

    const memBefore = eng.x.memory.buffer.byteLength
    const words = buildPlan({ effect, values, devices: 1, clipDur: 2.0, material: 1, keyTrack })
    const createUs = timedUs(() => {
      const code = eng.lend(words, (p, n) => eng.x.bl_plan(eng.h, p, n))
      assert.equal(code, 0, `${effect.name} bl_plan failed with code ${code}`)
      if (effect.sampleCount > 0 && eng.x.bl_room_step) {
        while (eng.x.bl_room_step(eng.h)) {}
      }
    })
    assert.equal(eng.x.bl_play(eng.h, 0), 1)
    for (let i = 0; i < 16; i++) eng.render()
    const memDelta1 = eng.x.memory.buffer.byteLength - memBefore

    // Active stereo noise block times
    const blocks = []
    for (let i = 0; i < 128; i++) {
      blocks.push(timedUs(eng.render))
    }

    // Check output is finite
    const [l, r] = eng.readOut()
    for (let i = 0; i < BLOCK; i++) {
      assert(Number.isFinite(l[i]) && Number.isFinite(r[i]), `${effect.name} produced non-finite output`)
    }

    // Silence cost: short burst ended, effect still awake (< 5s REST_S)
    const burstPlan = buildPlan({ effect, values, devices: 1, clipDur: burstS, material: 2, keyTrack })
    assert.equal(eng.lend(burstPlan, (p, n) => eng.x.bl_plan(eng.h, p, n)), 0)
    if (effect.sampleCount > 0 && eng.x.bl_room_step) {
      while (eng.x.bl_room_step(eng.h)) {}
    }
    assert.equal(eng.x.bl_play(eng.h, burstS + 0.5), 1)
    for (let i = 0; i < 16; i++) eng.render()
    const silenceBlocks = []
    for (let i = 0; i < 64; i++) {
      silenceBlocks.push(timedUs(eng.render))
    }

    // Better memory estimate using 8 copies in one chain when needed
    let memBytes = memDelta1
    if (effect.kind !== 0) {
      const engM = createEngine(module, rate)
      try {
        engM.writeSample(1, noise.map((c) => c.subarray(0, BLOCK * 4)))
        if (keyTrack) engM.writeSample(2, keyNoise.map((c) => c.subarray(0, BLOCK * 4)))
        const before = engM.x.memory.buffer.byteLength
        const p8 = buildPlan({ effect, values, devices: 8, clipDur: 0.01, material: 1, keyTrack })
        const code = engM.lend(p8, (p, n) => engM.x.bl_plan(engM.h, p, n))
        if (code === 0) {
          if (effect.sampleCount > 0 && engM.x.bl_room_step) {
            while (engM.x.bl_room_step(engM.h)) {}
          }
          engM.render()
          memBytes = Math.round((engM.x.memory.buffer.byteLength - before) / 8)
        }
      } finally {
        engM.close()
      }
    }

    return {
      createUs,
      memBytes,
      medianUs: median(blocks),
      worstUs: Math.max(...blocks),
      silenceUs: median(silenceBlocks),
    }
  } finally {
    eng.close()
  }
}

function measureBaseline(module, rate) {
  const noise = makeNoise(Math.ceil(rate * 2.0), 0x51a7c0de, 0.25)
  const eng = createEngine(module, rate)
  try {
    eng.writeSample(1, noise)
    const header = [2, 120, 4, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0]
    const words = Float64Array.from([...header, 1, 1, 0, 1, 0, 1, 0, 1, 0, 0, 2.0, 1, 0, 0, 1, 0])
    assert.equal(eng.lend(words, (p, n) => eng.x.bl_plan(eng.h, p, n)), 0)
    assert.equal(eng.x.bl_play(eng.h, 0), 1)
    for (let i = 0; i < 16; i++) eng.render()
    const blocks = Array.from({ length: 128 }, () => timedUs(eng.render))
    return { medianUs: median(blocks), worstUs: Math.max(...blocks) }
  } finally {
    eng.close()
  }
}

function runSuite(dir, effects) {
  const wasmBytes = readFileSync(join(dir, 'dist', 'engine.wasm'))
  const module = new WebAssembly.Module(wasmBytes)
  const baselines = {}
  const results = {}
  for (const rate of RATES) baselines[rate] = measureBaseline(module, rate)
  for (const effect of effects) {
    const defVals = defaultParams(effect)
    const hvyVals = heavyParams(effect)
    results[effect.sym] = {
      name: effect.name,
      kind: effect.kind,
      default: {},
      heavy: {},
    }
    for (const rate of RATES) {
      results[effect.sym].default[rate] = measureEffect(module, effect, defVals, rate)
      results[effect.sym].heavy[rate] = measureEffect(module, effect, hvyVals, rate)
    }
  }
  return { baselines, results }
}

function aggregateRuns(runs) {
  const out = { baselines: {}, results: {} }
  for (const rate of RATES) {
    out.baselines[rate] = {
      medianUs: median(runs.map((r) => r.baselines[rate].medianUs)),
      worstUs: median(runs.map((r) => r.baselines[rate].worstUs)),
    }
  }
  for (const sym of Object.keys(runs[0].results)) {
    out.results[sym] = {
      name: runs[0].results[sym].name,
      kind: runs[0].results[sym].kind,
      default: {},
      heavy: {},
    }
    for (const mode of ['default', 'heavy']) {
      for (const rate of RATES) {
        const pick = (k) => median(runs.map((r) => r.results[sym][mode][rate][k]))
        out.results[sym][mode][rate] = {
          createUs: pick('createUs'),
          memBytes: Math.round(pick('memBytes')),
          medianUs: pick('medianUs'),
          worstUs: pick('worstUs'),
          silenceUs: pick('silenceUs'),
        }
      }
    }
  }
  return out
}

function renderAudio(module, effect, values, rate = 48000, blocks = 128) {
  const keyTrack = effect.takesKey
  const frames = blocks * BLOCK
  const noise = makeNoise(frames, 0x51a7c0de, 0.25)
  const keyNoise = keyTrack ? makeNoise(frames, 0x0b0c0de1, 0.25) : null
  const eng = createEngine(module, rate)
  try {
    eng.writeSample(1, noise)
    if (keyTrack) eng.writeSample(2, keyNoise)
    const words = buildPlan({ effect, values, devices: 1, clipDur: frames / rate, material: 1, keyTrack })
    assert.equal(eng.lend(words, (p, n) => eng.x.bl_plan(eng.h, p, n)), 0)
    if (effect.sampleCount > 0 && eng.x.bl_room_step) {
      while (eng.x.bl_room_step(eng.h)) {}
    }
    assert.equal(eng.x.bl_play(eng.h, 0), 1)
    const left = new Float32Array(frames)
    const right = new Float32Array(frames)
    for (let b = 0; b < blocks; b++) {
      eng.render()
      const [l, r] = eng.readOut()
      left.set(l, b * BLOCK)
      right.set(r, b * BLOCK)
    }
    return [left, right]
  } finally {
    eng.close()
  }
}

function diffAudio(a, b) {
  let peak = 0
  let sumSq = 0
  const n = a[0].length
  for (let ch = 0; ch < 2; ch++) {
    for (let i = 0; i < n; i++) {
      const d = Math.abs(b[ch][i] - a[ch][i])
      if (!Number.isFinite(d)) return { peak: Infinity, rms: Infinity }
      if (d > peak) peak = d
      sumSq += d * d
    }
  }
  return { peak, rms: Math.sqrt(sumSq / (2 * n)) }
}

function printSingleTable(data) {
  const cpu = cpus()[0]?.model ?? 'unknown CPU'
  const lines = [
    `## Effect costs (${Object.keys(data.results).length} effects)`,
    `CPU: ${cpu} (${cpus().length} cores) | Empty track baseline: 48 kHz ${data.baselines[48000].medianUs.toFixed(1)} µs, 96 kHz ${data.baselines[96000].medianUs.toFixed(1)} µs`,
    '',
    '| Effect | Setting | 48k med (µs / %) | 48k worst (µs / %) | 96k med (µs / %) | 96k worst (µs / %) | Silence 48k (µs) | Create (µs) | Mem / unit |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|',
  ]
  const rows = Object.values(data.results).sort((a, b) => b.heavy[48000].medianUs - a.heavy[48000].medianUs)
  const fmt = (us, rate) => `${us.toFixed(1)} (${((us / BUDGET_US(rate)) * 100).toFixed(2)}%)`
  for (const r of rows) {
    for (const mode of ['default', 'heavy']) {
      const a = r[mode][48000]
      const b = r[mode][96000]
      lines.push(
        `| ${r.name} | ${mode} | ${fmt(a.medianUs, 48000)} | ${fmt(a.worstUs, 48000)} | ${fmt(b.medianUs, 96000)} | ${fmt(b.worstUs, 96000)} | ${a.silenceUs.toFixed(1)} | ${a.createUs.toFixed(1)} | ${(a.memBytes / 1024).toFixed(1)} KiB |`,
      )
    }
  }
  console.log(lines.join('\n'))
}

function printCompareTable(before, after, otherDir) {
  const lines = [
    `## Effect cost comparison (vs ${otherDir})`,
    '',
    '| Effect | Setting | 48k before (µs) | 48k after (µs) | Change | 96k before (µs) | 96k after (µs) | Change |',
    '|---|---|---:|---:|---:|---:|---:|---:|',
  ]
  const pct = (a, b) => `${(((b - a) / a) * 100).toFixed(1)}%`
  const rows = Object.keys(after.results).sort(
    (x, y) => before.results[y].heavy[48000].medianUs - before.results[x].heavy[48000].medianUs,
  )
  for (const sym of rows) {
    const r0 = before.results[sym]
    const r1 = after.results[sym]
    for (const mode of ['default', 'heavy']) {
      const a0 = r0[mode][48000].medianUs
      const a1 = r1[mode][48000].medianUs
      const b0 = r0[mode][96000].medianUs
      const b1 = r1[mode][96000].medianUs
      lines.push(
        `| ${r1.name} | ${mode} | ${a0.toFixed(1)} | ${a1.toFixed(1)} | ${pct(a0, a1)} | ${b0.toFixed(1)} | ${b1.toFixed(1)} | ${pct(b0, b1)} |`,
      )
    }
  }
  console.log(lines.join('\n'))
}

function runDiff(otherDir, effects) {
  const modA = new WebAssembly.Module(readFileSync(join(otherDir, 'dist', 'engine.wasm')))
  const modB = new WebAssembly.Module(readFileSync(join(ROOT, 'dist', 'engine.wasm')))
  const lines = [
    `## Effect noise diff (current vs ${otherDir}, 48 kHz)`,
    '',
    '| Effect | Setting | Peak diff | RMS diff |',
    '|---|---|---:|---:|',
  ]
  let worstPeak = -Infinity
  for (const effect of effects) {
    for (const [mode, values] of [['default', defaultParams(effect)], ['heavy', heavyParams(effect)]]) {
      const outA = renderAudio(modA, effect, values)
      const outB = renderAudio(modB, effect, values)
      const d = diffAudio(outA, outB)
      const peakDb = db(d.peak)
      if (peakDb > worstPeak) worstPeak = peakDb
      lines.push(`| ${effect.name} | ${mode} | ${fmtDb(peakDb)} | ${fmtDb(db(d.rms))} |`)
    }
  }
  lines.push('', `Worst peak difference: ${fmtDb(worstPeak)}`)
  console.log(lines.join('\n'))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values } = parseArgs({
    options: {
      compare: { type: 'string' },
      diff: { type: 'string' },
      json: { type: 'string' },
      rounds: { type: 'string', default: '3' },
    },
  })
  const effects = loadCatalog(ROOT)
  if (values.diff) {
    runDiff(resolve(values.diff), effects)
  } else {
    const rounds = Math.max(1, Number(values.rounds) || 3)
    const otherDir = values.compare ? resolve(values.compare) : null
    const curRuns = []
    const baseRuns = []
    for (let i = 0; i < rounds; i++) {
      if (otherDir && i % 2 === 0) baseRuns.push(runSuite(otherDir, effects))
      curRuns.push(runSuite(ROOT, effects))
      if (otherDir && i % 2 === 1) baseRuns.push(runSuite(otherDir, effects))
    }
    const curAgg = aggregateRuns(curRuns)
    if (values.json) {
      writeFileSync(values.json, JSON.stringify({ cpu: cpus()[0]?.model, cores: cpus().length, ...curAgg }, null, 2))
    }
    if (otherDir) {
      printCompareTable(aggregateRuns(baseRuns), curAgg, otherDir)
    } else {
      printSingleTable(curAgg)
    }
  }
}
