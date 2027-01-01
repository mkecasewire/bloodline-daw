// Measures per-instrument CPU cost, note-start cost, memory, and sound diff using dist/engine.wasm.
// Usage:
//   node tools/voice_costs.mjs [--wasm dist/engine.wasm] [--compare baseline.wasm] [--rounds 3]
//   node tools/voice_costs.mjs --sound-diff baseline.wasm
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cpus, platform, release, arch } from 'node:os'
import { parseArgs } from 'node:util'
import { Engine } from '../web/engine.js'
import { wholeEngine } from './whole_engine.mjs'

const RATE = 48000
const BLOCK = 128
const BUDGET_US = (BLOCK / RATE) * 1e6
const NOTE_COUNTS = [1, 8, 32]
const WARM_BLOCKS = 4
const STEADY_BLOCKS = 64
const DIFF_BLOCKS = 16

function median(values) {
  const s = [...values].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length & 1 ? s[mid] : 0.5 * (s[mid - 1] + s[mid])
}

function db(value) {
  return value === 0 ? '-inf' : (20 * Math.log10(value)).toFixed(1)
}

/** Read instrument codes from catalog/catalog.blood so newly added instruments are noticed automatically. */
function readCatalogInstruments() {
  const src = readFileSync(new URL('../catalog/catalog.blood', import.meta.url), 'utf8')
  const consts = {}
  for (const m of src.matchAll(/^pub const (\w+): u32 = (\d+)/gm)) {
    consts[m[1]] = Number(m[2])
  }
  const listMatch = src.match(/pub const INSTRUMENTS: \[u32; \d+\] = \[([^\]]+)\]/)
  assert(listMatch, 'INSTRUMENTS list not found in catalog/catalog.blood')
  return listMatch[1].split(',').map((s) => s.trim()).filter(Boolean).map((name) => ({
    symbol: name,
    kind: consts[name],
  }))
}

function drumDefaults() {
  const kit = [
    [0, 0, 0.3, 0, 0.5], [1, 24, 0.03, -0.2, 0.26], [1, 0, 0.2, 0, 0.36], [3, 0, 0.2, 0.1, 0.3],
    [1, 5, 0.12, 0, 0.36], [4, -9, 0.45, 0.4, 0.4], [2, 0, 0.07, -0.25, 0.26], [4, -6, 0.4, 0.25, 0.4],
    [2, 0, 0.03, -0.25, 0.22], [4, -3, 0.35, 0.1, 0.4], [2, 0, 0.4, -0.25, 0.26], [4, 0, 0.3, -0.05, 0.4],
    [4, 3, 0.27, -0.2, 0.4], [5, 0, 1.4, 0.3, 0.3], [4, 7, 0.24, -0.35, 0.4], [5, 9, 0.6, -0.35, 0.22],
  ]
  const out = []
  for (const [src, pitch, decay, pan, level] of kit) {
    out.push(src, pitch, 0, 1, decay, pan, level, 18000, 1, src === 2 ? 1 : 0, 0, 1, 0)
  }
  return out
}

function sampledZone(sampleSlot, filterCutoff = 0) {
  // 38-word zone matching multisample/words.blood: Always loop across all keys.
  return [
    sampleSlot, 0, 127, 0, 127,
    60, 0, 100,
    0, 0,
    2, 0, 2.0,
    1.0, 0.0, 1.0, 1.0,
    0.0, 0.002, 0.0, 0.2, 0.8, 0.3,
    0, 0,
    1, 0, 0.0, 1.0,
    filterCutoff, filterCutoff > 0 ? 2.0 : 0.0, filterCutoff > 0 ? 2400.0 : 0.0,
    0.0, 0.005, 0.0, 0.3, 0.5, 0.3,
  ]
}

function withEdits(base, edits) {
  const arr = [...base]
  for (const [idx, val] of Object.entries(edits)) arr[Number(idx)] = val
  return arr
}

const SYNTH_DEFAULT = [
  0, 0, 8, 0.5, 0.5, 0, 4000, 0.1, 0, 0.005, 0.5, 0.5, 0.3,
  0.005, 0.5, 0.8, 0.3, 5, 0, 0, 0, 0.7, 0.2,
  1, 15, 0.5, 0, 0, 0, 0, 0, 0, 0.2, 0, 0.3,
  0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0,
]

const SAMPLER_DEFAULT = [
  60, 0, 0, 1, 0, 0, 0.01, 0, 0.5, 1, 0.05, 1, 0.5,
  0, 0, 4000, 0.1, 0, 0, 0, 0.5, 0, 0.3,
  0, 0, 0.5, 0, 0.3, 0, 0, 0, 0,
]

const FM_DEFAULT = [
  1, 0.05, 0.75, 0.3, 0.65, 0.2,
  1, 0.75, 0.002, 0.6, 0.75, 20,
  2, 0.12, 0.002, 0.6, 0, 0.2,
  3, 0.05, 0.002, 0.6, 0, 0.2,
  4, 0.01, 0.002, 0.6, 0, 0.2,
  1, 15, 0.5, 0, 0, 0, 0, 0.2, 0, 0.3,
  0, 0, 0, 4000, 0.1, 5, 0, 0, 0, 0, 0, 0,
  1, 0, 0, 0, 0, 0, 0, 0,
]

const WT_DEFAULT = [
  0, 0.5, 0, 0, 1, 0.5, 0, 7, 0.35, 1, 10, 0,
  8000, 0.1, 20, 0, 0.7, 0.2,
  0.005, 0.5, 0.8, 0.18,
  0.005, 0.4, 0, 0.3,
  0.3, 1, 0.5, 0.5,
  5, 0, 0.5, 0, 0.2, 0, 120,
  0, 1, 0, 1, 1, 0, 2, 1, 0, 3, 1, 0, 4, 1, 0, 5, 1, 0,
  0, 0, 0, 0, 0, 0, 0,
]

const ORGAN_DEFAULT = [0, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1.2, 0.3]
const PIANO_DEFAULT = [0.5, 0.5, 0, 4, 0.3]
const STRINGS_DEFAULT = [0, 0.6, 0.5, 0.24, 0.65, 3, 0.2, 0.15, 0.5, 0.45, 0.8]
const GRANULAR_DEFAULT = [
  0, 1, 1, 0, 1, 0, 100, 8, 0.25,
  0, 0, 0, 0, 0, 60, 0,
  0.01, 0.2, 1, 0.15, 0, 0.4, 42,
]
const SAMPLED_DEFAULT = [0, 1, 1, 0.5, 0, ...Array(32).fill(0)]

const SPECS = {
  SYNTH: {
    name: 'Synth',
    slots: 0,
    first: () => SYNTH_DEFAULT,
    heavy: () => withEdits(SYNTH_DEFAULT, {
      1: 1, 4: 0.35, 5: 0.3, 6: 1800, 7: 0.6, 8: 3.0, 17: 3.5, 18: 25, 19: 1.5,
      23: 7, 24: 25, 25: 1.0, 27: 0.5, 28: 0, 29: 1, 30: 7, 32: 0.5,
      36: 0.3, 37: 0.4, 38: 0.5, 39: 1.7, 41: 15, 42: 1.2, 43: 0.2, 44: 0.3, 45: 0.4,
    }),
  },
  SAMPLER: {
    name: 'Sampler',
    slots: 1,
    samples: [1],
    first: () => SAMPLER_DEFAULT,
    heavy: () => withEdits(SAMPLER_DEFAULT, {
      4: 1, 5: 0.1, 6: 0.02, 13: 1, 14: 1, 15: 2200, 16: 0.5, 17: 0.5, 18: 3.0,
      20: 0.5, 23: 7, 25: 0.3,
    }),
  },
  DRUMS: {
    name: 'Drums',
    slots: 16 * 8,
    samples: Array(16 * 8).fill(0),
    keys: (n) => Array.from({ length: n }, (_, i) => 36 + (i % 16)),
    first: () => drumDefaults(),
    heavy: () => {
      const d = drumDefaults()
      for (let p = 0; p < 16; p++) {
        d[p * 13 + 4] = 2.0 // longer decay so all voices stay ringing
        d[p * 13 + 7] = 4000 // active lowpass
        d[p * 13 + 9] = 0 // no choke so voices accumulate
      }
      return d
    },
  },
  FM: {
    name: 'FM',
    slots: 0,
    first: () => FM_DEFAULT,
    heavy: () => withEdits(FM_DEFAULT, {
      0: 2, 1: 0.35, 13: 0.5, 19: 0.4, 25: 0.3, 17: 0.5, 23: 0.5, 29: 0.5,
      30: 7, 31: 25, 32: 1.0, 35: 7, 40: 0.4, 41: 1, 42: 1, 43: 2400, 44: 0.5,
      47: 20, 48: 1.5, 49: 0.2, 50: 0.4, 51: 0.4, 54: 12, 55: 1.0, 56: 0.2, 57: 0.3, 58: 0.3,
    }),
  },
  WAVETABLE: {
    name: 'Wavetable',
    slots: 2,
    samples: [0, 0],
    first: () => WT_DEFAULT,
    heavy: () => withEdits(WT_DEFAULT, {
      0: 4, 2: 1.0, 4: 7, 6: 1.0, 9: 7, 10: 25, 11: 0.5,
      12: 2400, 13: 0.5, 14: 200, 15: 0.3,
      39: 0.6, 42: 0.5, 45: 0.4, 48: 0.5, 51: 0.5, 54: 0.5,
      38: 12, 41: 14, 44: 1, 47: 5, 50: 37, 53: 38,
      55: 1.0, 58: 0, 59: 1,
    }),
  },
  ORGAN: {
    name: 'Organ',
    slots: 0,
    first: () => ORGAN_DEFAULT,
    heavy: () => [8, 8, 8, 8, 8, 8, 8, 8, 8, 0.8, 0.7, 0.85, 0.95, 1, 0.5, 0.25],
  },
  PIANO: {
    name: 'Electric piano',
    slots: 0,
    first: () => PIANO_DEFAULT,
    heavy: () => [0.95, 0.9, 0.8, 5.6, 0.3],
  },
  STRINGS: {
    name: 'Strings',
    slots: 0,
    first: () => STRINGS_DEFAULT,
    heavy: () => [1, 0.9, 0.9, 0.2, 0.94, 6.4, 2.0, 0.2, 1.0, 0.8, 0.7],
  },
  GRANULAR: {
    name: 'Granular',
    slots: 1,
    samples: [1],
    first: () => GRANULAR_DEFAULT,
    heavy: () => [
      0.5, -0.05, 1, 0.3, 0.8, 1, 470, 64, 0.5,
      0.4, 100, 0.7, 0.4, 1.0, 60, 12,
      0.01, 1.0, 0.9, 2.2, 6200, 0.35, 19,
    ],
  },
  SAMPLED: {
    name: 'SF2/SFZ',
    slots: 1,
    samples: [1],
    first: () => [...SAMPLED_DEFAULT, ...sampledZone(0, 0)],
    heavy: () => [...SAMPLED_DEFAULT, ...sampledZone(0, 2400)],
  },
}

function makePlan(kind, params, samples, noteCount, keyFn) {
  const notes = []
  for (let i = 0; i < noteCount; i++) {
    const key = keyFn ? keyFn(i) : (48 + (i % 36))
    notes.push(0.0, 4.0, key, 0.75)
  }
  const slots = samples.length
  const header = [
    2, 120, 4, 0, 0, 0, 0, 1,
    1, 1, params.length, slots, 0,
    1, 1, 0, noteCount, 0, 0, 0,
  ]
  const track = [1, 1.0, 0.0, 1, 0, 1]
  const device = [2, 0, 1, kind, params.length, slots]
  return Float64Array.from([...header, ...track, ...device, ...params, ...samples, noteCount, ...notes])
}

function loadSample(engine) {
  const frames = RATE * 2
  assert(engine.begin(1, 2, frames))
  const l = new Float32Array(16384)
  const r = new Float32Array(16384)
  for (let at = 0; at < frames; at += 16384) {
    const n = Math.min(16384, frames - at)
    for (let i = 0; i < n; i++) {
      const t = (at + i) / RATE
      l[i] = 0.25 * Math.sin(2 * Math.PI * 220 * t) + 0.1 * Math.sin(2 * Math.PI * 441 * t)
      r[i] = 0.25 * Math.sin(2 * Math.PI * 220.5 * t) + 0.1 * Math.sin(2 * Math.PI * 660 * t)
    }
    assert(engine.write(1, at, [l.subarray(0, n), r.subarray(0, n)]))
  }
}

function measureOne(module, entry, presetName, noteCount, recordBlocks = 0) {
  const spec = SPECS[entry.symbol]
  const engine = new Engine(module, RATE)
  const { x, handle } = engine
  try {
    const memStart = x.memory.buffer.byteLength
    const samples = spec.samples ?? []
    if (samples.includes(1)) loadSample(engine)
    const params = presetName === 'heavy' ? spec.heavy() : spec.first()
    const plan = makePlan(entry.kind, params, samples, noteCount, spec.keys ? (i) => spec.keys(noteCount)[i] : undefined)
    const planErr = engine.plan(plan)
    assert.equal(planErr, 0, `${spec.name} (${presetName}, ${noteCount}): plan failed with ${planErr}`)
    assert(x.bl_play(handle, 0))

    let audioL = null
    let audioR = null
    if (recordBlocks > 0) {
      audioL = new Float32Array(recordBlocks * BLOCK)
      audioR = new Float32Array(recordBlocks * BLOCK)
    }

    const t0 = performance.now()
    engine.render(BLOCK)
    const startUs = (performance.now() - t0) * 1000
    if (recordBlocks > 0) {
      audioL.set(engine.left, 0)
      audioR.set(engine.right, 0)
    }

    let peak = 0
    for (let i = 0; i < BLOCK; i++) {
      const a = engine.left[i], b = engine.right[i]
      assert(Number.isFinite(a) && Number.isFinite(b), `${spec.name} non-finite sample in start block`)
      peak = Math.max(peak, Math.abs(a), Math.abs(b))
    }

    const steady = []
    const total = recordBlocks > 0 ? Math.max(recordBlocks, WARM_BLOCKS + STEADY_BLOCKS) : WARM_BLOCKS + STEADY_BLOCKS
    for (let b = 1; b < total; b++) {
      const tb = performance.now()
      engine.render(BLOCK)
      const us = (performance.now() - tb) * 1000
      if (recordBlocks > 0 && b < recordBlocks) {
        audioL.set(engine.left, b * BLOCK)
        audioR.set(engine.right, b * BLOCK)
      }
      for (let i = 0; i < BLOCK; i++) {
        const a = engine.left[i], r = engine.right[i]
        assert(Number.isFinite(a) && Number.isFinite(r), `${spec.name} non-finite sample in block ${b}`)
        peak = Math.max(peak, Math.abs(a), Math.abs(r))
      }
      if (b >= WARM_BLOCKS && b < WARM_BLOCKS + STEADY_BLOCKS) steady.push(us)
    }

    const memBytes = x.memory.buffer.byteLength - memStart
    const steadyUs = median(steady)
    return {
      startUs,
      steadyUs,
      budgetPct: (steadyUs / BUDGET_US) * 100,
      memBytes,
      peak,
      audio: recordBlocks > 0 ? [audioL, audioR] : null,
    }
  } finally {
    x.bl_close(handle)
  }
}

function measureAll(module, entries) {
  // Warm up V8/Wasm JIT once so the first instrument does not show cold-start latency.
  if (entries.length > 0 && SPECS[entries[0].symbol]) {
    measureOne(module, entries[0], 'first', 1)
  }
  const results = {}
  for (const entry of entries) {
    if (!SPECS[entry.symbol]) {
      console.warn(`Skipping unknown catalog instrument ${entry.symbol} (${entry.kind})`)
      continue
    }
    for (const preset of ['first', 'heavy']) {
      for (const n of NOTE_COUNTS) {
        const key = `${entry.symbol}|${preset}|${n}`
        results[key] = measureOne(module, entry, preset, n)
      }
    }
  }
  return results
}

function printMachine() {
  const list = cpus()
  const model = list[0]?.model ?? 'unknown'
  console.log(`Machine: ${model} (${list.length} cores), ${platform()} ${release()} ${arch()}, Node ${process.version}`)
  console.log(`Block: ${BLOCK} frames @ ${RATE} Hz (budget ${BUDGET_US.toFixed(1)} us)`)
}

function formatTable(results, entries) {
  console.log('\nInstrument     Preset  Notes  Start(us)  Steady(us)  Budget%  Mem(KB)  Peak')
  console.log('-------------  ------  -----  ---------  ----------  -------  -------  ----')
  for (const entry of entries) {
    const spec = SPECS[entry.symbol]
    if (!spec) continue
    for (const preset of ['first', 'heavy']) {
      for (const n of NOTE_COUNTS) {
        const r = results[`${entry.symbol}|${preset}|${n}`]
        console.log(
          `${spec.name.padEnd(13)}  ${preset.padEnd(6)}  ${String(n).padStart(5)}  ` +
          `${r.startUs.toFixed(1).padStart(9)}  ${r.steadyUs.toFixed(1).padStart(10)}  ` +
          `${r.budgetPct.toFixed(1).padStart(6)}%  ${(r.memBytes / 1024).toFixed(0).padStart(7)}  ` +
          `${r.peak.toFixed(3)}`
        )
      }
    }
  }
  console.log('\nEstimated max simultaneous notes in one 128-frame block (heavy preset, from 32-note cost):')
  for (const entry of entries) {
    const spec = SPECS[entry.symbol]
    if (!spec) continue
    const r = results[`${entry.symbol}|heavy|32`]
    const est = r.steadyUs > 0 ? Math.floor((32 * BUDGET_US) / r.steadyUs) : 0
    console.log(`  ${spec.name.padEnd(14)} ${r.steadyUs.toFixed(1).padStart(8)} us @ 32 notes -> ~${est} notes/block`)
  }
}

const { values } = parseArgs({
  options: {
    wasm: { type: 'string' },
    compare: { type: 'string' },
    'sound-diff': { type: 'string' },
    rounds: { type: 'string', default: '3' },
  },
})

const entries = readCatalogInstruments()
printMachine()

if (values['sound-diff']) {
  const baseMod = new WebAssembly.Module(readFileSync(values['sound-diff']))
  const curMod = new WebAssembly.Module(values.wasm ? readFileSync(values.wasm) : wholeEngine('dist'))
  console.log(`\nSound diff: ${values.wasm ?? 'dist/engine.wasm'} vs ${values['sound-diff']} (${DIFF_BLOCKS} blocks, 8 notes)`)
  console.log('Instrument     Preset  MaxDiff(dBFS)  RmsDiff(dBFS)')
  console.log('-------------  ------  -------------  -------------')
  let maxAll = 0
  for (const entry of entries) {
    const spec = SPECS[entry.symbol]
    if (!spec) continue
    for (const preset of ['first', 'heavy']) {
      const a = measureOne(baseMod, entry, preset, 8, DIFF_BLOCKS)
      const b = measureOne(curMod, entry, preset, 8, DIFF_BLOCKS)
      let maxD = 0
      let sumSq = 0
      let count = 0
      for (let ch = 0; ch < 2; ch++) {
        for (let i = 0; i < a.audio[ch].length; i++) {
          const d = Math.abs(b.audio[ch][i] - a.audio[ch][i])
          assert(Number.isFinite(d))
          if (d > maxD) maxD = d
          sumSq += d * d
          count++
        }
      }
      if (maxD > maxAll) maxAll = maxD
      console.log(
        `${spec.name.padEnd(13)}  ${preset.padEnd(6)}  ${db(maxD).padStart(13)}  ${db(Math.sqrt(sumSq / count)).padStart(13)}`
      )
    }
  }
  console.log(`Worst peak difference: ${db(maxAll)} dBFS`)
} else if (values.compare) {
  const rounds = Math.max(1, Number(values.rounds))
  const baseMod = new WebAssembly.Module(readFileSync(values.compare))
  const curMod = new WebAssembly.Module(values.wasm ? readFileSync(values.wasm) : wholeEngine('dist'))
  const baseRuns = []
  const curRuns = []
  for (let i = 0; i < rounds; i++) {
    baseRuns.push(measureAll(baseMod, entries))
    curRuns.push(measureAll(curMod, entries))
  }
  console.log(`\nAlternating comparison (${rounds} rounds): ${values.wasm ?? 'dist/engine.wasm'} vs ${values.compare}`)
  console.log('Instrument     Preset  Notes  Base(us)  Cur(us)  Change%  StartBase  StartCur  Start%')
  console.log('-------------  ------  -----  --------  -------  -------  ---------  --------  ------')
  for (const entry of entries) {
    const spec = SPECS[entry.symbol]
    if (!spec) continue
    for (const preset of ['first', 'heavy']) {
      for (const n of NOTE_COUNTS) {
        const k = `${entry.symbol}|${preset}|${n}`
        const bMed = median(baseRuns.map((r) => r[k].steadyUs))
        const cMed = median(curRuns.map((r) => r[k].steadyUs))
        const bsMed = median(baseRuns.map((r) => r[k].startUs))
        const csMed = median(curRuns.map((r) => r[k].startUs))
        const pct = ((cMed / bMed - 1) * 100).toFixed(1)
        const spct = ((csMed / bsMed - 1) * 100).toFixed(1)
        console.log(
          `${spec.name.padEnd(13)}  ${preset.padEnd(6)}  ${String(n).padStart(5)}  ` +
          `${bMed.toFixed(1).padStart(8)}  ${cMed.toFixed(1).padStart(7)}  ${pct.padStart(6)}%  ` +
          `${bsMed.toFixed(1).padStart(9)}  ${csMed.toFixed(1).padStart(8)}  ${spct.padStart(5)}%`
        )
      }
    }
  }
} else {
  const mod = new WebAssembly.Module(values.wasm ? readFileSync(values.wasm) : wholeEngine('dist'))
  const results = measureAll(mod, entries)
  formatTable(results, entries)
}
