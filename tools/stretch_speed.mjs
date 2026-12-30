// Benchmarks stretch.wasm throughput, worker scaling (1, 2, 4, 8), and output quality against a baseline module.
//
// Usage:
//   node tools/stretch_speed.mjs [options]
//     --wasm <path>        Module to benchmark (default: dist/stretch.wasm)
//     --compare <path>     Baseline module for quality check (-90 dBFS, exact frame length)
//     --ab <base> <cand>   Run alternating A/B benchmarks between two wasm files
//     --runs <n>           Number of alternating A/B runs (default: 3)
//     --seconds <n>        Recording length in seconds for throughput bench (default: 300)
//     --rate <hz>          Sample rate in Hz (default: 48000)
//     --workers <list>     Comma-separated worker counts for scaling test (default: 1,2,4,8)
//     --scale-seconds <n>  Per-job length in seconds for worker scaling test (default: 60)
//     --cases <list>       Comma-separated cases: 0.8,1.1,1.5,1.1+3 (default: all)
//     --profile            Print per-case details and chunk timings
import { readFileSync } from 'node:fs'
import os from 'node:os'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { openStretch } from '../web/stretch-loop.js'

const CHUNK = 1 << 16 // 65536 frames per feed step

const ALL_CASES = [
  { id: '0.8', speed: 0.8, semitones: 0 },
  { id: '1.1', speed: 1.1, semitones: 0 },
  { id: '1.5', speed: 1.5, semitones: 0 },
  { id: '1.1+3', speed: 1.1, semitones: 3 },
]

/** Deterministic PRNG (xorshift32). */
function rng(seed) {
  let x = seed >>> 0
  return () => {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    return ((x >>> 0) / 0x100000000) * 2 - 1
  }
}

/** Generates a synthetic stereo music-like recording with tones, transients, and noise. */
function makeSignal(rate, frames, kind = 'mix') {
  const left = new Float32Array(frames)
  const right = new Float32Array(frames)
  const rand = rng(0x12345678)
  const twoPi = Math.PI * 2
  const w1 = (twoPi * 220) / rate
  const w2 = (twoPi * 329.6275569) / rate
  const w3 = (twoPi * 440) / rate
  const w4 = (twoPi * 880) / rate
  const beat = Math.max(1, Math.round(rate * 0.5))
  for (let i = 0; i < frames; i++) {
    if (kind === 'tones') {
      left[i] = 0.25 * Math.sin(w1 * i) + 0.2 * Math.sin(w2 * i) + 0.15 * Math.sin(w3 * i)
      right[i] = 0.25 * Math.sin(w1 * i + 0.3) + 0.2 * Math.sin(w2 * i - 0.2) + 0.15 * Math.sin(w4 * i)
    } else if (kind === 'clicks') {
      const p = i % beat
      const env = p < 200 ? Math.exp(-p / 25) : 0
      const hit = env * (p === 0 ? 0.9 : Math.sin(w4 * p) * 0.6)
      left[i] = hit
      right[i] = hit * 0.9
    } else if (kind === 'noise') {
      left[i] = 0.2 * rand()
      right[i] = 0.2 * rand()
    } else {
      const p = i % beat
      const env = p < 2000 ? Math.exp(-p / 400) : 0
      const n = rand() * 0.03
      const l = 0.2 * Math.sin(w1 * i) + 0.15 * Math.sin(w2 * i) + 0.1 * Math.sin(w3 * i) + env * 0.3 * Math.sin(w4 * p) + n
      const r = 0.2 * Math.sin(w1 * i + 0.4) + 0.15 * Math.sin(w2 * i - 0.3) + 0.1 * Math.sin(w4 * i) + env * 0.25 * Math.sin(w3 * p) + n * 0.8
      left[i] = l
      right[i] = r
    }
  }
  return [left, right]
}

/** Runs one stretch synchronously using openStretch, feeding in CHUNK-sized pieces. */
function runOne(module, rate, change, channels) {
  const frames = channels[0].length
  const step = openStretch({ module, change, rate, sides: channels.length, frames })
  const pieces = []
  for (let at = 0; at < frames; at += CHUNK) {
    const end = Math.min(frames, at + CHUNK)
    const slice = channels.map((c) => c.subarray(at, end))
    const out = step(slice)
    if (out[0].length > 0) pieces.push(out)
  }
  // Flush any remaining buffered output.
  const tail = step(channels.map(() => new Float32Array(0)))
  if (tail[0].length > 0) pieces.push(tail)
  return joinChannels(pieces, channels.length)
}

function joinChannels(pieces, sides) {
  return Array.from({ length: sides }, (_, s) => {
    let total = 0
    for (const p of pieces) total += p[s].length
    const out = new Float32Array(total)
    let at = 0
    for (const p of pieces) {
      out.set(p[s], at)
      at += p[s].length
    }
    return out
  })
}

/** Measures throughput without retaining output arrays (keeps memory flat on 5-min recordings). */
function benchOne(module, rate, change, channels) {
  const frames = channels[0].length
  const step = openStretch({ module, change, rate, sides: channels.length, frames })
  const t0 = performance.now()
  let outFrames = 0
  for (let at = 0; at < frames; at += CHUNK) {
    const end = Math.min(frames, at + CHUNK)
    const slice = channels.map((c) => c.subarray(at, end))
    outFrames += step(slice)[0].length
  }
  outFrames += step(channels.map(() => new Float32Array(0)))[0].length
  const ms = performance.now() - t0
  return { ms, outFrames, xrt: (frames / rate) / (ms / 1000) }
}

if (!isMainThread) {
  const { wasmPath, rate, frames, change } = workerData
  const bytes = readFileSync(wasmPath)
  const module = new WebAssembly.Module(bytes)
  const channels = makeSignal(rate, frames, 'mix')
  const res = benchOne(module, rate, change, channels)
  parentPort.postMessage(res)
  process.exit(0)
}

function parseArgs(argv) {
  const opts = {
    wasm: 'dist/stretch.wasm',
    compare: null,
    ab: null,
    runs: 3,
    seconds: 300,
    rate: 48000,
    workers: [1, 2, 4, 8],
    scaleSeconds: 60,
    cases: ALL_CASES,
    profile: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--wasm') opts.wasm = argv[++i]
    else if (a === '--compare') opts.compare = argv[++i]
    else if (a === '--ab') opts.ab = [argv[++i], argv[++i]]
    else if (a === '--runs') opts.runs = Number(argv[++i])
    else if (a === '--seconds') opts.seconds = Number(argv[++i])
    else if (a === '--rate') opts.rate = Number(argv[++i])
    else if (a === '--workers') opts.workers = argv[++i].split(',').map(Number)
    else if (a === '--scale-seconds') opts.scaleSeconds = Number(argv[++i])
    else if (a === '--cases') {
      const wanted = new Set(argv[++i].split(','))
      opts.cases = ALL_CASES.filter((c) => wanted.has(c.id))
    } else if (a === '--profile') opts.profile = true
    else throw Error(`Unknown argument: ${a}`)
  }
  return opts
}

function loadModule(path) {
  return new WebAssembly.Module(readFileSync(resolve(path)))
}

function printHardware() {
  const cpus = os.cpus()
  console.log(`Hardware: ${cpus[0]?.model ?? 'unknown'} (${cpus.length} logical CPUs), Node ${process.version}, ${(os.totalmem() / (1024 ** 3)).toFixed(1)} GiB RAM`)
}

function errorDbfs(a, b) {
  if (a.length !== b.length || a[0].length !== b[0].length) {
    return { rmsDb: Infinity, peakDb: Infinity, lengthMatch: false, gotLen: b[0]?.length, wantLen: a[0]?.length }
  }
  let sumSq = 0
  let maxErr = 0
  let count = 0
  for (let s = 0; s < a.length; s++) {
    const ca = a[s]
    const cb = b[s]
    for (let i = 0; i < ca.length; i++) {
      const d = Math.abs(ca[i] - cb[i])
      sumSq += d * d
      if (d > maxErr) maxErr = d
    }
    count += ca.length
  }
  const rms = Math.sqrt(sumSq / Math.max(1, count))
  const rmsDb = rms > 0 ? 20 * Math.log10(rms) : -Infinity
  const peakDb = maxErr > 0 ? 20 * Math.log10(maxErr) : -Infinity
  return { rmsDb, peakDb, lengthMatch: true, gotLen: b[0].length, wantLen: a[0].length }
}

function runQuality(basePath, candPath, rate) {
  const baseMod = loadModule(basePath)
  const candMod = loadModule(candPath)
  const frames = rate * 4 // 4 seconds covers multiple FFT windows & transients
  const kinds = ['tones', 'clicks', 'noise', 'mix']
  console.log(`\nQuality check (${basePath} vs ${candPath}, ${frames} frames @ ${rate} Hz):`)
  let failed = false
  for (const kind of kinds) {
    const sig = makeSignal(rate, frames, kind)
    for (const c of ALL_CASES) {
      const ref = runOne(baseMod, rate, c, sig)
      const got = runOne(candMod, rate, c, sig)
      const { rmsDb, peakDb, lengthMatch, gotLen, wantLen } = errorDbfs(ref, got)
      const ok = lengthMatch && rmsDb <= -90 && peakDb <= -90
      if (!ok) failed = true
      const status = ok ? 'OK' : 'FAIL'
      console.log(`  [${status}] ${kind.padEnd(6)} ${c.id.padEnd(6)} len=${gotLen}/${wantLen}  rms=${rmsDb === -Infinity ? '-inf' : rmsDb.toFixed(1)} dBFS  peak=${peakDb === -Infinity ? '-inf' : peakDb.toFixed(1)} dBFS`)
    }
  }
  if (failed) {
    console.error('Quality check FAILED (threshold: -90 dBFS and exact frame length).')
    process.exitCode = 1
  }
  return !failed
}

function runSingleBench(wasmPath, opts) {
  const mod = loadModule(wasmPath)
  const frames = Math.round(opts.seconds * opts.rate)
  const sig = makeSignal(opts.rate, frames, 'mix')
  console.log(`\nSingle-worker throughput (${wasmPath}, ${opts.seconds}s stereo @ ${opts.rate} Hz = ${frames} frames):`)
  const results = []
  for (const c of opts.cases) {
    const r = benchOne(mod, opts.rate, c, sig)
    results.push({ id: c.id, ...r })
    console.log(`  ${c.id.padEnd(6)} ${(r.ms / 1000).toFixed(3)}s  ${r.xrt.toFixed(2)}x realtime  out=${r.outFrames}`)
  }
  return results
}

function runWorkerScaling(wasmPath, opts) {
  const self = fileURLToPath(import.meta.url)
  const frames = Math.round(opts.scaleSeconds * opts.rate)
  const change = { speed: 1.1, semitones: 0 }
  console.log(`\nWorker scaling (${wasmPath}, ${opts.scaleSeconds}s stereo @ ${opts.rate} Hz per worker, speed=1.1):`)
  const jobs = []
  return (async () => {
    for (const count of opts.workers) {
      const t0 = performance.now()
      const workers = Array.from({ length: count }, () =>
        new Promise((res, rej) => {
          const w = new Worker(self, { workerData: { wasmPath: resolve(wasmPath), rate: opts.rate, frames, change } })
          w.once('message', res)
          w.once('error', rej)
          w.once('exit', (code) => { if (code !== 0) rej(Error(`worker exited ${code}`)) })
        })
      )
      await Promise.all(workers)
      const wallS = (performance.now() - t0) / 1000
      const totalAudioS = count * opts.scaleSeconds
      const aggXrt = totalAudioS / wallS
      jobs.push({ count, wallS, aggXrt })
      console.log(`  workers=${count}  wall=${wallS.toFixed(3)}s  total_audio=${totalAudioS}s  agg=${aggXrt.toFixed(2)}x realtime`)
    }
    const base = jobs.find((j) => j.count === 1)
    if (base) {
      console.log('  Scaling vs 1 worker:')
      for (const j of jobs) {
        console.log(`    ${j.count}w: ${(j.aggXrt / base.aggXrt).toFixed(2)}x`)
      }
    }
  })()
}

function runAB(basePath, candPath, opts) {
  const baseMod = loadModule(basePath)
  const candMod = loadModule(candPath)
  const frames = Math.round(opts.seconds * opts.rate)
  const sig = makeSignal(opts.rate, frames, 'mix')
  console.log(`\nAlternating A/B (${opts.runs} runs, ${opts.seconds}s stereo @ ${opts.rate} Hz):`)
  const baseTimes = new Map(opts.cases.map((c) => [c.id, []]))
  const candTimes = new Map(opts.cases.map((c) => [c.id, []]))
  for (let r = 0; r < opts.runs; r++) {
    const order = r % 2 === 0 ? [['A', baseMod, baseTimes], ['B', candMod, candTimes]] : [['B', candMod, candTimes], ['A', baseMod, baseTimes]]
    for (const [label, mod, map] of order) {
      for (const c of opts.cases) {
        const res = benchOne(mod, opts.rate, c, sig)
        map.get(c.id).push(res.xrt)
        console.log(`  run ${r + 1} ${label} ${c.id.padEnd(6)} ${(res.ms / 1000).toFixed(3)}s  ${res.xrt.toFixed(2)}x RT`)
      }
    }
  }
  console.log('\nMedian summary:')
  const med = (arr) => {
    const s = [...arr].sort((a, b) => a - b)
    return s[Math.floor(s.length / 2)]
  }
  for (const c of opts.cases) {
    const a = med(baseTimes.get(c.id))
    const b = med(candTimes.get(c.id))
    const pct = ((b / a) - 1) * 100
    console.log(`  ${c.id.padEnd(6)} A=${a.toFixed(2)}x RT  B=${b.toFixed(2)}x RT  change=${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% (${(b / a).toFixed(3)}x)`)
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  printHardware()
  if (opts.ab) {
    runAB(opts.ab[0], opts.ab[1], opts)
    return
  }
  if (opts.compare) {
    runQuality(opts.compare, opts.wasm, opts.rate)
  }
  if (!opts.compare) {
    runSingleBench(opts.wasm, opts)
    if (opts.workers.length > 0) {
      await runWorkerScaling(opts.wasm, opts)
    }
  }
}

main()
