// Attacks every instrument, effect and note effect in the catalogue while moving every setting,
// playing notes with bends and pressure, varying block lengths from 1 to 4096, across three sample
// rates, with stop and start.
//
// Integrated into tools/fuzz.mjs as target `devices`, and can also sweep every kind directly:
//   node tools/fuzz/devices.mjs [--seed 1] [--rounds 1] [--only "name or id"]
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pull } from '../../web/wasm.js'
import { Random } from './damage.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const OUT = join(root, 'out/fuzz')
const randFloat = (r) => r.below(1_000_000) / 1_000_000

const RATES = [44100, 48000, 96000]
const BLOCKS = [1, 3, 7, 16, 32, 64, 127, 128, 256, 513, 1024, 2048, 4096]
const SYNTH_KIND = 101
const SAMPLED_KIND = 110
const ROOM_KIND = 19
const AMPCAP_KIND = 56
const SPLIT_KIND = 55
const DRUMS_KIND = 103
const GRANULAR_KIND = 109
const DRONE_KIND = 121
const KICK_MAKER = 127
const SYNTH80 = 137
const SIBYL = 141
const NOTE_LENGTH = 206
const WAVETABLE_KIND = 105
const PLUS_12_DB = 10 ** (12 / 20) // ~3.981
const MIN_PEAK_CEIL = 4.0 // +12 dBFS floor so quiet defaults do not false-positive
const HANG_RMS = 0.0158 // -36 dBFS
const TAIL_RMS = 0.001 // -60 dBFS
const SLOW_FACTOR = 10
const SLOW_MIN_MS = 5.0
// `HAND_WORDS` in engine/hand.blood (2 * notefx.MAX_EVENTS).
const HAND_WORDS = 2048

// Parameter names that intentionally hold notes or reverb tails forever when active.
const FREEZE_KINDS = new Set([23, 24, 33, 37, 54]) // Echo freeze, Space freeze, Grains freeze, Spectral freeze, Looper

// Count explicit boosts only on the wet path. Do not count
// drive into a nonlinear stage, resonance or the number of simultaneous notes.
export function outputBoost(kind, p, defaults) {
  const wet = (db, mix) => 1 + (10 ** (Math.max(0, db) / 20) - 1) * mix / 100
  switch (kind) {
    case 106: { // Organ sums nine partials. Compare their combined power
      // with the single full drawbar of the default registration.
      const partials = Math.hypot(...p.slice(0, 9)) / Math.hypot(...defaults.slice(0, 9))
      return Math.max(1, partials * p[15] / defaults[15])
    }
    case 119: return Math.max(1, p[8] / defaults[8]) // Transitions
    case 126: return Math.max(1, p[145] / defaults[145]) // Six operators
    case 6: return wet(p[3], p[4]) // Saturator, positive Output only
    case 17: return 10 ** (Math.max(0, p[11]) / 20) // Amp
    case 34: { // Distortion bands are parallel, then Output is in series.
      // A bypassed band passes unity. If all bands attenuate, their
      // least attenuation still offsets Output before the unity floor.
      let loudest = -Infinity
      for (const i of [10, 18, 23].slice(0, p[0] + 1)) {
        loudest = Math.max(loudest, p[i + 1] ? p[i] : 0)
      }
      return wet(p[8] + loudest, p[9])
    }
    case 38: { // Equaliser 8. Only stack boosts with the same shape,
      // centre and channel. Bound the allowance at one full +24 dB
      // control range so eight extreme bands cannot hide a runaway filter.
      const stacks = new Map()
      let db = 0
      for (let i = 0; i < 40; i += 5) {
        if (!p[i]) continue
        const shape = p[i + 1], gain = p[i + 3]
        if (shape > 2 && shape !== 6) continue // cuts and notch
        // A tilt uses opposed half-gain shelves. Keep the largest intermediate boost.
        const key = [shape, p[i + 2], p[48 + i / 5]].join('/')
        const sum = (stacks.get(key) ?? 0) + gain
        stacks.set(key, sum)
        db = Math.max(db, shape === 6 ? Math.abs(sum) / 2 : sum)
      }
      return wet(Math.min(24, db), p[56])
    }
    default: return 1
  }
}

/** Reads the catalogue JSON from the compiled readers module. */
export function loadCatalog(Instance, readersModule) {
  const it = new Instance(readersModule, () => {})
  const bytes = pull(it.x, Uint8Array, (ptr, len) => it.call('read_catalog', ptr, len))
  const data = JSON.parse(new TextDecoder().decode(bytes))
  data.drip_runs = data.drip_runs.map((r) => [r.lo, r.hi])
  return data
}

/** Valid random value for a catalogue parameter, respecting whole numbers and DRIP_RUNS gaps. */
function pickParamValue(r, p, dripRuns, mode) {
  const { min, max, whole, gaps } = p
  if (gaps) {
    const run = r.pick(dripRuns)
    const span = run[1] - run[0]
    if (mode === 'min') return run[0]
    if (mode === 'max') return run[1]
    return run[0] + r.below(span + 1)
  }
  if (whole) {
    if (mode === 'min') return min
    if (mode === 'max') return max
    return min + r.below(max - min + 1)
  }
  if (mode === 'min') return min
  if (mode === 'max') return max
  if (mode === 'mid') return (min + max) * 0.5
  return min + randFloat(r) * (max - min)
}

/** Clamps/rounds a glided parameter value so `bl_plan` accepts it. */
function sanitizeParamValue(p, val, dripRuns) {
  let v = Math.min(p.max, Math.max(p.min, Number.isFinite(val) ? val : p.default))
  if (p.gaps) {
    let best = dripRuns[0][0]
    let bestDist = Infinity
    for (const [lo, hi] of dripRuns) {
      const c = Math.min(hi, Math.max(lo, Math.round(v)))
      const d = Math.abs(c - v)
      if (d < bestDist) { bestDist = d; best = c }
    }
    return best
  }
  if (p.whole) return Math.round(v)
  return v
}

/** Minimal single-zone table for SAMPLED (SF2/SFZ) pointing to recording 0. */
function defaultSampledZone() {
  // Matches multisample.push_zone layout in multisample/zones.blood:
  // version/count header not used here — we build a clean 1-zone instrument in the plan.
  // Actually, valid_zones accepts empty own slice for slots <= MAX_RECORDINGS, so we start empty.
  return []
}

/** Builds a minimal valid version-2 plan for one track with one instrument (and optional effect). */
function buildPlanWords(spec, params, { whole = 1, bpm = 120, material = 1 }) {
  const isInst = spec.role === 'instrument'
  const isEffect = spec.role === 'effect'
  // Device list:
  // - instrument: [spec]
  // - effect: [SYNTH (default), spec]
  // - notefx: [SYNTH (default)] (note effects are driven via bl_note_effects)
  const devices = []
  let deviceSampleCount = 0
  let paramTotal = 0

  if (isInst) {
    const slots = spec.kind === SAMPLED_KIND ? 1 : spec.slots
    devices.push({ id: 10, role: 1, kind: spec.kind, params, slots })
    paramTotal += params.length
    deviceSampleCount += slots
  } else if (isEffect) {
    const synthDefaults = spec.synthDefaults
    devices.push({ id: 10, role: 1, kind: SYNTH_KIND, params: synthDefaults, slots: 0 })
    paramTotal += synthDefaults.length
    const slots = spec.slots
    // Effects that take a key or notes work with role 0 (default) too.
    devices.push({ id: 11, role: 0, kind: spec.kind, params, slots })
    paramTotal += params.length
    deviceSampleCount += slots
  } else {
    const synthDefaults = spec.synthDefaults
    devices.push({ id: 10, role: 1, kind: SYNTH_KIND, params: synthDefaults, slots: 0 })
    paramTotal += synthDefaults.length
  }

  const words = []
  // header (20)
  words.push(
    2, // version
    bpm,
    4, // signature (4/4)
    0, // metronome
    0, // loop_on
    0, // loop_start_s
    4, // loop_end_s
    1, // main_gain
    1, // track_count
    devices.length, // device_count
    paramTotal, // param_count
    deviceSampleCount, // device_sample_count
    0, // send_count
    material,
    whole,
    0, // clip_count
    0, // note_count
    0, // lane_count
    0, // point_count
    0, // cell_count
  )
  // track (6): id, gain, pan, audible, kind, out
  words.push(1, 1, 0, 1, 0, 1)
  // devices (6 each): id, owner, role, kind, param_count, sample_count
  for (const d of devices) words.push(d.id, 0, d.role, d.kind, d.params.length, d.slots)
  // params
  for (const d of devices) for (const v of d.params) words.push(v)
  // device samples (sample_id 1 for every slot, since we always upload sample 1)
  for (let i = 0; i < deviceSampleCount; i++) words.push(1)
  // when whole > 0: note count per track (1 word)
  if (whole > 0) words.push(0)
  return Float64Array.from(words)
}

/** Encodes a note-effect setting buffer for `bl_note_effects`. */
function buildNoteEffectWords(kind, params) {
  // [kind, count, ...params, 0 (courses)]
  return Float64Array.from([kind, params.length, ...params, 0])
}

/** Creates a deterministic clean test sample for sample-based devices. */
function makeSample(rate, kind) {
  if (kind === ROOM_KIND) {
    // Short decaying impulse response so convolution has sensible level.
    const len = Math.floor(rate * 0.1)
    const buf = new Float32Array(len)
    buf[0] = 0.5
    for (let i = 1; i < len; i++) {
      buf[i] = Math.sin(i * 0.17) * Math.exp(-i / (rate * 0.02)) * 0.05
    }
    return buf
  }
  const len = Math.floor(rate * 0.5)
  return Float32Array.from({ length: len }, (_, i) => {
    const t = i / rate
    const env = Math.min(1, i / 64) * Math.exp(-t * 2.0)
    return env * 0.5 * (Math.sin(2 * Math.PI * 220 * t) + 0.3 * Math.sin(2 * Math.PI * 440 * t))
  })
}

/** Generates a fuzz case (NDJSON bytes) for one catalogue kind and sample rate. */
export function makeDeviceCase(r, catalog, kindEntry, rate) {
  const { kind, role, params } = kindEntry
  const lines = [JSON.stringify({ kind, rate, bpm: 60 + r.below(140) })]
  const defaults = params.map((p) => p.default)

  // Always start playing and press a note.
  lines.push(JSON.stringify({ op: 'play', at: 0 }))

  const numSteps = 20 + r.below(20)
  let current = defaults.slice()
  let target = defaults.slice()
  let glideLeft = 0
  let glideSteps = 1
  let slamFlip = false
  const held = new Set()

  const pickTarget = (mode) => params.map((p) => pickParamValue(r, p, catalog.drip_runs, mode))

  for (let s = 0; s < numSteps; s++) {
    // 1. Move every setting: jump, glide, or slam min/max at each block.
    if (params.length > 0) {
      if (glideLeft > 0) {
        const t = 1 - (glideLeft - 1) / glideSteps
        current = current.map((v, i) => sanitizeParamValue(params[i], v + (target[i] - v) * t, catalog.drip_runs))
        glideLeft--
        lines.push(JSON.stringify({ op: 'set_all', p: current.map((v) => Number(v.toPrecision(6))) }))
      } else {
        const move = r.pick(['jump', 'jump', 'glide', 'min', 'max', 'slam'])
        if (move === 'glide') {
          target = pickTarget('rand')
          glideSteps = 2 + r.below(4)
          glideLeft = glideSteps
          const t = 1 / glideSteps
          current = current.map((v, i) => sanitizeParamValue(params[i], v + (target[i] - v) * t, catalog.drip_runs))
          glideLeft--
        } else if (move === 'slam') {
          slamFlip = !slamFlip
          current = pickTarget(slamFlip ? 'max' : 'min')
        } else {
          current = pickTarget(move === 'jump' ? 'rand' : move)
        }
        lines.push(JSON.stringify({ op: 'set_all', p: current.map((v) => Number(v.toPrecision(6))) }))
      }
    }

    // 2. Random notes (including high-velocity bursts and extreme pitches).
    if (r.chance(0.75)) {
      const key = r.chance(0.15) ? r.pick([0, 12, 24, 96, 108, 127]) : 24 + r.below(72)
      const vel = r.chance(0.25) ? 1 : Number((0.1 + randFloat(r) * 0.9).toFixed(3))
      if (held.size < 6 || r.chance(0.4)) {
        held.add(key)
        lines.push(JSON.stringify({ op: 'note', key, vel, on: true }))
      }
    }
    if (held.size > 0 && r.chance(0.45)) {
      const key = r.pick([...held])
      held.delete(key)
      lines.push(JSON.stringify({ op: 'note', key, vel: 0, on: false }))
    }

    // 3. Bends, pressure and sustain pedal.
    if (r.chance(0.45)) {
      lines.push(JSON.stringify({
        op: 'wheels',
        bend: Number((randFloat(r) * 2 - 1).toFixed(3)),
        mod: Number(randFloat(r).toFixed(3)),
        press: Number(randFloat(r).toFixed(3)),
      }))
    }
    if (r.chance(0.4) && role !== 'notefx') {
      const key = held.size ? r.pick([...held]) : 60
      lines.push(JSON.stringify({
        op: 'express',
        key,
        bend: Number(((randFloat(r) * 2 - 1) * 48).toFixed(2)),
        bright: Number((randFloat(r) * 2 - 1).toFixed(3)),
        press: Number(randFloat(r).toFixed(3)),
      }))
    }
    if (r.chance(0.2) && role !== 'notefx') {
      lines.push(JSON.stringify({ op: 'pedal', val: r.chance(0.5) ? 1 : 0 }))
    }

    // 4. Occasional stop / start / seek.
    if (r.chance(0.15)) {
      const action = r.pick(['stop', 'play', 'seek'])
      if (action === 'stop') lines.push(JSON.stringify({ op: 'stop' }))
      else if (action === 'play') lines.push(JSON.stringify({ op: 'play', at: Number((randFloat(r) * 2).toFixed(3)) }))
      else lines.push(JSON.stringify({ op: 'seek', at: Number((randFloat(r) * 4).toFixed(3)) }))
    }

    // 5. Render block with length from 1 to 4096.
    const n = r.pick(BLOCKS)
    lines.push(JSON.stringify({ op: 'render', n }))
  }

  return new TextEncoder().encode(lines.join('\n') + '\n')
}

// The synthkit voices lose about 8.7 dB in a quarter of Release, and the room
// loses 60 dB in Reverb time. Echo crosses both delay lines before it repeats.
// Choose a window long enough to see a clear drop even at maximum feedback.
function synthWindow(kind, p) {
  if (kind !== SIBYL && kind !== SYNTH80) return 1
  // sibyl/params.blood and synth80/params.blood, including both Synth-80 layers.
  const release = kind === SIBYL ? (p[48] ? p[47] : 0.03) : Math.max(p[21], p[48])
  const [delay, repeats, mix, room, , wet] = p.slice(kind === SIBYL ? 62 : 84)
  const feed = repeats * 0.96
  const roundTrip = feed * (0.35 + 0.65 * feed)
  const cycles = Math.max(1, Math.ceil(Math.log(0.6) / Math.log(roundTrip)))
  return Math.ceil(Math.max(1, release / 4, wet ? room / 10 : 0, mix ? 2 * delay * cycles : 0))
}

function checkTail(kind, params, longestKick, measure, check, label) {
  // Keep the usual four-second check cheap. Extend only suspicious tails.
  let levels = Array.from({ length: 4 }, () => measure(1))
  function failure([r0, r1, r2, r3]) {
    if (r3 > HANG_RMS && r3 >= r2 * 0.9 && r2 >= r1 * 0.9) return 'note hangs'
    if (r3 > TAIL_RMS && r3 >= r2 * 0.71 && r2 >= r1 * 0.71 && r0 > TAIL_RMS) return 'tail never ends'
  }
  if (!failure(levels)) return
  if (kind === KICK_MAKER && longestKick + 0.01 > 3) {
    // Even a flat four-second kick ends after Length plus KICK_AFTER.
    levels = [...levels.slice(1), measure(1)]
  } else {
    const seconds = synthWindow(kind, params)
    if (seconds > 1) levels = Array.from({ length: 4 }, () => measure(seconds))
  }
  const problem = failure(levels)
  check(!problem, `${label}: ${problem} after release (RMS ${levels.slice(1).map(x => x.toFixed(4)).join(' -> ')})`)
}

/** Runs one NDJSON case against engine.wasm and throws Failure on any violation. */
export function runDeviceCase(bytes, beat, { modules, catalog, Instance, Failure, check }) {
  const text = new TextDecoder().decode(bytes)
  const rawLines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  if (!rawLines.length) return false
  let header
  const ops = []
  try {
    header = JSON.parse(rawLines[0])
    for (let i = 1; i < rawLines.length; i++) ops.push(JSON.parse(rawLines[i]))
  } catch {
    return false
  }
  if (!header || typeof header.kind !== 'number' || !RATES.includes(header.rate)) return false
  const spec = catalog.kinds.find((k) => k.kind === header.kind)
  const synthSpec = catalog.kinds.find((k) => k.kind === SYNTH_KIND)
  if (!spec || !synthSpec) return false
  const bpm = typeof header.bpm === 'number' && header.bpm >= 20 && header.bpm <= 400 ? header.bpm : 120
  const rate = header.rate
  const label = `${spec.name} (${spec.kind}, ${rate} Hz)`
  const fullSpec = { ...spec, synthDefaults: synthSpec.params.map((p) => p.default) }
  const defaults = spec.params.map((p) => p.default)

  const engine = new Instance(modules.engine, beat)
  const h = engine.call('bl_open', rate)
  check(h !== 0n && h !== 0, `${label}: bl_open failed`)

  // Upload sample 1 if the device uses sample slots.
  const needsSample = spec.slots > 0 || spec.kind === SAMPLED_KIND
  if (needsSample) {
    const wave = makeSample(rate, spec.kind)
    engine.held += wave.byteLength * 2
    check(engine.call('bl_sample_begin', h, 1, 2, wave.length), `${label}: bl_sample_begin failed`)
    engine.call('bl_sample_write', h, 1, 0, 0, wave.slice())
    engine.call('bl_sample_write', h, 1, 1, 0, wave.slice())
  }

  const plan0 = buildPlanWords(fullSpec, defaults, { whole: 1, bpm, material: 1 })
  const code0 = engine.call('bl_plan', h, plan0)
  if (code0 !== 0) {
    // Some container/special kinds (e.g. Split without branches) may be refused cleanly by the plan validator.
    engine.call('bl_close', h)
    return false
  }

  const noteOut = new Float64Array(HAND_WORDS)
  const isNoteFx = spec.role === 'notefx'
  if (isNoteFx) {
    const nw = buildNoteEffectWords(spec.kind, defaults)
    const ncode = engine.call('bl_note_effects', h, nw, noteOut) >>> 0
    check(ncode !== 0xffffffff, `${label}: bl_note_effects refused defaults`)
  }

  // Helper to render and check finiteness.
  const renderBlock = (n, limit = Infinity) => {
    const left = new Float32Array(n)
    const right = new Float32Array(n)
    const t0 = performance.now()
    engine.call('bl_render', h, left, right)
    const ms = performance.now() - t0
    let peak = 0
    let sq = 0
    for (let i = 0; i < n; i++) {
      const l = left[i]
      const ri = right[i]
      check(Number.isFinite(l) && Number.isFinite(ri), `${label}: non-finite sample at block size ${n}`)
      const al = Math.abs(l)
      const ar = Math.abs(ri)
      if (al > limit || ar > limit) {
        let allowance = boost
        for (const old of fading) if (i < old.left) allowance = Math.max(allowance, old.gain)
        const value = Math.max(al, ar)
        if (value > limit * allowance) {
          check(false, `${label}: peak ${value.toFixed(2)} exceeds +12 dB over baseline ${basePeak.toFixed(2)} (output x${allowance.toFixed(2)}, limit ${(limit * allowance).toFixed(2)})`)
        }
      }
      if (al > peak) peak = al
      if (ar > peak) peak = ar
      sq += l * l + ri * ri
    }
    return { peak, rms: Math.sqrt(sq / (2 * n)), ms }
  }

  // 1. Measure baseline peak with default settings (for +12 dB check).
  const TRACK_ID = 1
  let basePeak = 0
  if (!isNoteFx) {
    engine.call('bl_play', h, 0)
    check(engine.call('bl_live', h, TRACK_ID, 60, 0.8, true), `${label}: bl_live(baseline) returned false`)
    const baseFrames = Math.floor(rate * 0.2)
    for (let done = 0; done < baseFrames; done += 1024) {
      const { peak } = renderBlock(Math.min(1024, baseFrames - done))
      if (peak > basePeak) basePeak = peak
    }
    engine.call('bl_live', h, TRACK_ID, 60, 0, false)
    engine.call('bl_stop', h)
    // Drain briefly with a fresh plan so baseline state doesn't bleed into the attack.
    engine.call('bl_plan', h, buildPlanWords(fullSpec, defaults, { whole: 1, bpm, material: 2 }))
  }
  const baselineLimit = Math.max(basePeak * PLUS_12_DB, MIN_PEAK_CEIL)
  // Keep the old target during downward glides (10 ms in Organ and Transitions,
  // up to 20 ms for the effects and Six). A single block may outlast the glide.
  const glide = Math.ceil(rate * ([106, 119].includes(spec.kind) ? 0.01 : 0.02))
  // Expire each boost in rendered frames, even with many short blocks.
  const fading = []
  let boost = 1

  // 2. Execute the fuzz sequence.
  const perFrameTimes = []
  const blockRecords = []
  const heldKeys = new Set()
  let lastParams = defaults.slice()
  // Both settings are captured on attack. Later edits do not shorten existing notes.
  let longestKick = 0
  let longestBeats = 0
  function rememberLength(p) {
    if (spec.kind === KICK_MAKER) longestKick = Math.max(longestKick, p[3])
    if (spec.kind === NOTE_LENGTH) longestBeats = Math.max(longestBeats, p[0])
  }
  rememberLength(defaults)
  let maxPeak = 0

  let planMaterial = 2
  let sawNoteEvent = false
  const outDown = new Set()
  const trackNoteEvents = (count, tag = '') => {
    for (let i = 0; i < count; i++) {
      const k = noteOut[2 * i]
      const v = noteOut[2 * i + 1]
      check(Number.isFinite(k) && k >= 0 && k <= 127, `${label}: invalid${tag} note key ${k}`)
      check(Number.isFinite(v) && v >= 0 && v <= 1, `${label}: invalid${tag} note vel ${v}`)
      if (v > 0) outDown.add(k)
      else outDown.delete(k)
    }
  }
  if (isNoteFx) {
    engine.call('bl_play', h, 0)
    check(engine.call('bl_note_key', h, 60, 0.8, true), `${label}: bl_note_key(baseline on) failed`)
    const onCount = engine.call('bl_note_keys', h, 512, noteOut)
    trackNoteEvents(onCount, ' baseline')
    if (onCount > 0) sawNoteEvent = true
    engine.call('bl_note_key', h, 60, 0, false)
    engine.call('bl_note_keys', h, 512, noteOut)
    outDown.clear()
    engine.call('bl_stop', h)
    // Drain state so baseline note does not bleed into the attack.
    engine.call('bl_note_effects', h, buildNoteEffectWords(spec.kind, defaults), noteOut)
  }

  for (const op of ops) {
    switch (op.op) {
      case 'play':
        engine.call('bl_play', h, op.at ?? 0)
        break
      case 'stop':
        engine.call('bl_stop', h)
        break
      case 'seek':
        engine.call('bl_seek', h, op.at ?? 0)
        break
      case 'note': {
        const key = Math.min(127, Math.max(0, Math.round(op.key ?? 60)))
        const vel = op.on ? Math.min(1, Math.max(0.01, op.vel ?? 0.8)) : 0
        if (op.on) heldKeys.add(key)
        else heldKeys.delete(key)
        if (isNoteFx) engine.call('bl_note_key', h, key, vel, !!op.on)
        else engine.call('bl_live', h, TRACK_ID, key, vel, !!op.on)
        break
      }
      case 'wheels':
        engine.call('bl_wheels', h, TRACK_ID, op.bend ?? 0, op.mod ?? 0, op.press ?? 0)
        break
      case 'express':
        if (!isNoteFx) engine.call('bl_express', h, TRACK_ID, op.key ?? 60, op.bend ?? 0, op.bright ?? 0, op.press ?? 0)
        break
      case 'pedal':
        if (!isNoteFx) engine.call('bl_pedal', h, TRACK_ID, op.val ?? 0)
        break
      case 'set_all': {
        if (!Array.isArray(op.p) || op.p.length !== spec.params.length) break
        const next = op.p.map((v, i) => sanitizeParamValue(spec.params[i], v, catalog.drip_runs))
        const needsWhole = !isNoteFx && next.some((v, i) => spec.params[i].needs_whole && v !== lastParams[i])
        const gain = outputBoost(spec.kind, next, defaults)
        if (gain < boost) fading.push({ gain: boost, left: glide })
        boost = gain
        lastParams = next
        rememberLength(next)
        if (isNoteFx) {
          const ncode = engine.call('bl_note_effects', h, buildNoteEffectWords(spec.kind, next), noteOut) >>> 0
          check(ncode !== 0xffffffff, `${label}: bl_note_effects refused valid params`)
        } else {
          if (needsWhole) planMaterial++
          const code = engine.call('bl_plan', h, buildPlanWords(fullSpec, next, { whole: needsWhole ? 1 : 0, bpm, material: planMaterial }))
          check(code === 0, `${label}: bl_plan(whole=${needsWhole ? 1 : 0}) refused valid params with code ${code}`)
        }
        break
      }
      case 'render': {
        const n = Math.min(4096, Math.max(1, Math.round(op.n ?? 128)))
        let noteMs = 0
        if (isNoteFx) {
          const nt0 = performance.now()
          const count = engine.call('bl_note_keys', h, n, noteOut)
          noteMs = performance.now() - nt0
          if (count > 0) sawNoteEvent = true
          trackNoteEvents(count)
        }
        const { peak, ms } = renderBlock(n, isNoteFx ? Infinity : baselineLimit)
        const totalMs = ms + noteMs
        if (peak > maxPeak) maxPeak = peak
        for (const old of fading) old.left -= n
        while (fading[0]?.left <= 0) fading.shift()
        if (n >= 64) {
          perFrameTimes.push(totalMs / n)
          blockRecords.push({ n, ms: totalMs })
        }
        break
      }
    }
  }
  if (isNoteFx) check(sawNoteEvent || ops.every((o) => o.op !== 'note' || !o.on), `${label}: note effect emitted no note events`)

  // 3. Check block timing (> 10x median per-frame cost).
  if (perFrameTimes.length >= 8) {
    const sorted = perFrameTimes.slice().sort((a, b) => a - b)
    const median = sorted[sorted.length >> 1]
    for (const { n, ms } of blockRecords) {
      if (ms > Math.max(median * n * SLOW_FACTOR, SLOW_MIN_MS)) {
        throw new Failure(`${label}: block of ${n} frames took ${ms.toFixed(1)} ms (>10x median ${(median * n).toFixed(2)} ms)`)
      }
    }
  }

  // 4. Release all notes, stop transport, check for hanging notes & endless tail.
  if (isNoteFx) {
    // Release all keys, stop transport, and allow at least 6 s for echoes and one block past any fixed end.
    for (const key of heldKeys) engine.call('bl_note_key', h, key, 0, false)
    engine.call('bl_stop', h)
    // Turn off latch/hold-like params by restoring defaults when checking hang.
    engine.call('bl_note_effects', h, buildNoteEffectWords(spec.kind, defaults), noteOut)
    const total = Math.max(rate * 6, Math.ceil(rate * longestBeats * 60 / bpm) + 512)
    for (let done = 0; done < total; done += 512) {
      const count = engine.call('bl_note_keys', h, Math.min(512, total - done), noteOut)
      trackNoteEvents(count)
    }
    check(outDown.size === 0, `${label}: hanging notes after release: ${[...outDown].join(',')}`)
  } else {
    for (const key of heldKeys) engine.call('bl_live', h, TRACK_ID, key, 0, false)
    engine.call('bl_pedal', h, TRACK_ID, 0)
    engine.call('bl_wheels', h, TRACK_ID, 0, 0, 0)
    engine.call('bl_stop', h)
    // Restore defaults for hang/tail check so extreme max-release/freeze settings don't mask real hangs.
    // Wait: we first check with current settings only if NOT a freeze/drone kind; otherwise restore defaults.
    if (FREEZE_KINDS.has(spec.kind) || spec.kind === DRONE_KIND) {
      engine.call('bl_plan', h, buildPlanWords(fullSpec, defaults, { whole: 0, bpm, material: 2 }))
    }
    checkTail(spec.kind, lastParams, longestKick, (seconds) => {
      let sumSq = 0
      let frames = 0
      const step = rate * seconds
      for (let done = 0; done < step; done += 1024) {
        const n = Math.min(1024, step - done)
        const { rms } = renderBlock(n)
        sumSq += rms * rms * n
        frames += n
      }
      return Math.sqrt(sumSq / frames)
    }, check, label)
  }

  engine.call('bl_close', h)
  return true
}

/** Creates the `devices` target object expected by tools/fuzz/targets.mjs. */
export function devicesTarget(modules, { Instance, Failure, check }) {
  const catalog = loadCatalog(Instance, modules.readers)
  return {
    extension: 'ndjson',
    units: (bytes) => Buffer.from(bytes).toString('latin1').match(/[^\n]*\n|[^\n]+/g) ?? [],
    make(r) {
      const kindEntry = r.pick(catalog.kinds)
      const rate = r.pick(RATES)
      return makeDeviceCase(r, catalog, kindEntry, rate)
    },
    run(bytes, beat) {
      return runDeviceCase(bytes, beat, { modules, catalog, Instance, Failure, check })
    },
  }
}

/** Removes unnecessary NDJSON lines while keeping the exact same failure message. */
function shrinkCase(bytes, failure, ctx) {
  const lines = Buffer.from(bytes).toString('utf8').match(/[^\n]*\n|[^\n]+/g) ?? []
  if (lines.length <= 2) return bytes
  const end = performance.now() + 5000
  const fails = (data) => {
    try { ctx.run(data); return false } catch (e) { return e instanceof ctx.Failure && e.message === failure }
  }
  let units = lines.slice()
  for (let size = Math.ceil((units.length - 1) / 2); ; size = Math.ceil(size / 2)) {
    for (let at = 1; at < units.length && performance.now() < end; ) {
      const rest = units.toSpliced(at, size)
      if (fails(Buffer.from(rest.join(''), 'utf8'))) units = rest
      else at += Math.ceil(size / 2)
    }
    if (size <= 1 || performance.now() > end) break
  }
  const small = Buffer.from(units.join(''), 'utf8')
  return fails(small) ? small : bytes
}

/** Standalone sweep: attacks EVERY kind in the catalogue across rates and reports all findings. */
async function sweep(args) {
  const { open, Failure, check, Instance } = await import('./targets.mjs')
  let seed = 1
  let rounds = 1
  let only = ''
  let rates = RATES
  let engineFile = ''
  while (args.length) {
    const a = args.shift()
    if (a === '--seed') seed = Number(args.shift())
    else if (a === '--rounds') rounds = Number(args.shift())
    else if (a === '--only') only = args.shift().toLowerCase()
    else if (a === '--rates') rates = args.shift().split(',').map(Number)
    else if (a === '--engine') engineFile = args.shift()
    else throw new Error(`Unknown arg: ${a}`)
  }

  const target = open('devices', engineFile ? { engine: engineFile } : {})
  const catalog = loadCatalog(Instance, target.modules.readers)
  const kinds = catalog.kinds.filter((k) => !only || k.name.toLowerCase().includes(only) || String(k.kind) === only)
  console.log(`Sweeping ${kinds.length} catalogue kinds x ${rates.length} rates x ${rounds} round(s) (seed ${seed})...`)

  const runOnce = (data) => runDeviceCase(data, () => {}, { modules: target.modules, catalog, Instance, Failure, check })
  const failures = []
  let passed = 0
  let skipped = 0
  let transient = 0

  for (const kindEntry of kinds) {
    for (const rate of rates) {
      for (let round = 0; round < rounds; round++) {
        const hash = createHash('sha256').update(`${kindEntry.kind} ${rate} ${seed} ${round}`).digest().readInt32LE(0)
        const bytes = makeDeviceCase(new Random(hash), catalog, kindEntry, rate)
        try {
          const accepted = runOnce(bytes)
          if (accepted) passed++
          else skipped++
        } catch (err) {
          if (!(err instanceof Failure)) throw err
          // Timing spikes can come from GC/OS scheduling; only report if it reproduces.
          let reproduced = false
          try { runOnce(bytes) } catch (err2) { reproduced = err2 instanceof Failure && err2.message === err.message }
          if (!reproduced && err.message.includes('took ')) { transient++; passed++; continue }
          const small = shrinkCase(bytes, err.message, { run: runOnce, Failure })
          mkdirSync(OUT, { recursive: true })
          const file = join(OUT, `devices-${createHash('sha256').update(small).digest('hex').slice(0, 8)}.ndjson`)
          writeFileSync(file, small)
          failures.push({ kind: kindEntry.kind, name: kindEntry.name, role: kindEntry.role, rate, failure: err.message, file: relative(root, file) })
          console.log(`  FAIL ${err.message}\n    ${small.length} bytes, repeat: node tools/fuzz.mjs ${relative(root, file)}`)
          break
        }
      }
    }
  }

  console.log(`\nSummary: ${passed} passed${transient ? ` (${transient} transient timing spikes ignored)` : ''}, ${skipped} skipped/refused, ${failures.length} failed (across ${kinds.length} kinds)`)
  process.exitCode = failures.length ? 1 : 0
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  setImmediate(() => sweep(process.argv.slice(2)).catch((e) => { console.error(e); process.exit(1) }))
}
