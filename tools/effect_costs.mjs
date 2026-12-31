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

function parseFnBody(allText, fnName) {
  const re = new RegExp(`(?:pub|priv)?\\s*fn\\s+${fnName}\\s*\\([^)]*\\)\\s*->\\s*Option<Param>\\s*\\{`)
  const m = re.exec(allText)
  if (!m) return null
  return extractBlock(allText, m.index + m[0].length - 1)
}

/**
 * Every setting of an effect, by running its param function for one index after the other until there are no more. `source` is all of
 * catalog/. Its small part of Blood becomes JavaScript: `let`, `if`, `match`, lists, constants and `Param`.
 */
function runParams(source, body) {
  const texts = []
  // Texts wait outside, so that nothing in them looks like code.
  const hide = (text) => text.replace(/"(?:[^"\\]|\\.)*"/g, (t) => `\0${texts.push(t) - 1}\0`)
  const show = (text) => text.replace(/\0(\d+)\0/g, (_, i) => `\`${texts[i].slice(1, -1).replace(/\$(\w+)/g, '${$1}')}\``)
  const block = (text, from) => {
    const open = text.indexOf('{', from)
    const inside = extractBlock(text, open)
    return { head: text.slice(from, open), inside, end: open + inside.length + 2 }
  }

  const simple = (text) => text
    .replace(/\.(?:clone|to_f64|to_u64|to_u32)\(\)/g, '')
    .replace(/\.len\(\)/g, '.length')
    .replace(/(\d)(?:f64|u64|u32)\b/g, '$1')
    .replace(/\.None\b/g, 'null')
    .replace(/\.Some\(/g, '(')
    // The place in a list is whole.
    .replace(/\[([^[\],]+\/[^[\],]+)\]/g, '[Math.floor($1)]')

  const value = (text) => {
    const at = text.search(/\b(?:match |if |[A-Z][a-z]\w*\s*\{)/)
    if (at < 0) return simple(text)
    const { head, inside, end } = block(text, at)
    let made, rest = text.slice(end)
    if (head.startsWith('match ')) {
      const arms = splitTopLevel(inside, '\n').filter(Boolean).map((arm) => {
        const [, keys, what] = /^(.+?)\s*=>\s*([\s\S]+)$/.exec(arm)
        return `[${keys === '_' ? 'null' : `[${keys.replaceAll('|', ',')}]`}, () => {${steps(what.startsWith('{') ? extractBlock(what, 0) : what)}}]`
      })
      made = `pick(${value(head.slice(6))}, [${arms}])`
    } else if (head.startsWith('if ')) {
      made = `(${value(head.slice(3))} ? ${value(inside)} : `
      for (let more = true; more; ) {
        const other = block(rest, 0)
        const [, next] = /^\s*else(?: if (.+))?\s*$/.exec(other.head)
        made += next ? `${value(next)} ? ${value(other.inside)} : ` : `${value(other.inside)})`
        rest = rest.slice(other.end)
        more = !!next
      }
    } else {
      made = `({${value(inside)}})`
    }
    return simple(text.slice(0, at)) + made + value(rest)
  }

  // The last step gives the result, as in Blood.
  const steps = (text) => splitTopLevel(text, '\n').filter(Boolean).map((step, i, all) => {
    const set = /^let (\w+)(?:: [^=]+)? = ([\s\S]+)$/.exec(step)
    if (set) return `const ${set[1]} = ${/^[^.[]*\//.test(set[2]) ? `Math.floor(${value(set[2])})` : value(set[2])}`
    if (step.startsWith('if ') && block(step, 0).end === step.length) {
      const { head, inside } = block(step, 0)
      return `if (${value(head.slice(3))}) {${steps(inside)}}`
    }
    return step.startsWith('return ') || i < all.length - 1 ? step.replace(/^return ([\s\S]+)$/, (_, what) => `return ${value(what)}`) : `return ${value(step)}`
  }).join('; ')

  // Commas may be left out at the end of a line.
  const commas = (js) => js.replace(/([^\s,([{])\s*\n\s*(?=[^\s)\]}])/g, '$1, ')
  const all = hide(source)
  const known = new Set(['Math'])
  const lists = []
  const define = (js) => {
    for (const [name] of js.matchAll(/\b[A-Z][A-Z0-9_]+\b/g)) {
      const at = known.has(name) ? null : new RegExp(`\\bconst ${name}\\s*:[^=]+= *`).exec(all)
      known.add(name)
      if (!at) continue
      const made = commas(value(splitTopLevel(all.slice(at.index + at[0].length, all.indexOf('\nconst ', at.index + 1) >>> 0), '\n')[0]))
      define(made)
      lists.push(`const ${name} = ${made}`)
    }
    return js
  }
  const js = define(commas(steps(hide(body))))
  const run = Function('pick', 'knob', 'choice', show(`"use strict"; ${lists.join('; ')}; return (index) => {${js}}`))(
    (what, arms) => arms.find(([keys]) => !keys || keys.includes(what))[1](),
    (name, unit, min, max, value) => ({ name, unit, min, max, default: value, whole: false }),
    (name, max, value) => ({ name, unit: '', min: 0, max, default: value, whole: true }),
  )
  const out = []
  for (let p; (p = run(out.length)); ) out.push({ whole: false, ...p })
  assert(out.every((p) => [p.min, p.max, p.default].every(Number.isFinite)), 'A setting has no range')
  return out
}

export function loadCatalog(rootDir) {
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

    const params = runParams(allText, body)
    assert(params.length, `Could not parse parameters for ${name} (${fnName})`)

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

export function heavyParams(effect) {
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
  // Some names only sound like one of these, such as "Bass overtones".
  }).map((x, i) => Math.min(effect.params[i].max, Math.max(effect.params[i].min, x)))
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
