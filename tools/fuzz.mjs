// Attacks our own file readers and WebAssembly exports with damaged files and hostile numbers.
// Usage: node tools/fuzz.mjs [target] [--seconds n] [--seed n]      all targets for 10 seconds each, unless told otherwise
//        node tools/fuzz.mjs out/fuzz/<saved case>                  repeats a failure
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { Random } from './fuzz/damage.mjs'
import { Failure, open, OUT, TARGETS, unattacked, uncovered } from './fuzz/targets.mjs'
import { SOUNDS } from './fuzz/sounds.mjs'

const HANG_MS = 2000
const BATCH_MS = 200
// While a hang is made smaller, a shorter wait will do: the result is checked with the full one.
const SMALLER_HANG_MS = 250
const SMALLER_MS = 10_000

/** Failures that have an issue. They are counted, but do not stop a run. Remove a line when its issue is closed. */
export const KNOWN = [
  { target: 'engine', failure: 'bl_demo_sample: takes more than', issue: 104 },
  { target: 'devices', failure: 'Amp (17, 48000 Hz): peak', issue: 1152 },
  { target: 'devices', failure: 'Organ (106, 96000 Hz): peak', issue: 1152 },
  { target: 'devices', failure: 'Six operators (126, 48000 Hz): peak', issue: 1152 },
  { target: 'devices', failure: 'Six operators (126, 96000 Hz): peak', issue: 1152 },
  { target: 'devices', failure: 'Saturator (6, 48000 Hz): peak', issue: 1152 },
  { target: 'devices', failure: 'Equaliser 8 (38, 44100 Hz): peak', issue: 1152 },
  { target: 'devices', failure: 'Equaliser 8 (38, 48000 Hz): peak', issue: 1152 },
  { target: 'devices', failure: 'Distortion (34, 44100 Hz): peak', issue: 1152 },
  { target: 'devices', failure: 'Distortion (34, 96000 Hz): peak', issue: 1152 },
  { target: 'devices', failure: 'Transitions (119, 48000 Hz): peak', issue: 1152 },
  { target: 'devices', failure: 'Kick maker (127, 48000 Hz): note hangs', issue: 1153 },
  { target: 'devices', failure: 'Kick maker (127, 48000 Hz): tail never ends', issue: 1153 },
  { target: 'devices', failure: 'synth-80 (137, 96000 Hz): tail never ends', issue: 1153 },
  { target: 'devices', failure: 'Sibyl (141, 96000 Hz): note hangs', issue: 1153 },
  { target: 'devices', failure: 'Note length (206, 48000 Hz): hanging notes', issue: 1153 },
]

/** Case `index` of a run. */
function make(target, name, seed, index) {
  const start = createHash('sha256').update(`${name} ${seed} ${index}`).digest().readInt32LE(0)
  return target.make(new Random(start))
}

/** Says how a case failed, or returns whether it was accepted. */
function attempt(target, bytes, beat) {
  try {
    return { accepted: target.run(bytes, beat) }
  } catch (error) {
    if (!(error instanceof Failure)) throw error
    return { failure: error.message }
  }
}

if (!isMainThread && workerData?.fuzz) {
  const { name, files, shared } = workerData
  const state = new Int32Array(shared)
  const target = open(name, files)
  const calls = []
  // Tells the main thread which call is running, so that it can say what hangs.
  const beat = (call) => {
    if (call && !calls.includes(call)) parentPort.postMessage({ call, number: calls.push(call) })
    Atomics.store(state, 1, call ? calls.indexOf(call) + 1 : 0)
    Atomics.add(state, 0, 1)
  }
  parentPort.on('message', ({ bytes, seed, from, to }) => {
    if (bytes) return parentPort.postMessage(attempt(target, bytes, beat))
    const end = performance.now() + BATCH_MS
    let [index, accepted, failure] = [from, 0]
    while (!failure && index < to && performance.now() < end) {
      Atomics.store(state, 2, index)
      const result = attempt(target, make(target, name, seed, index++), beat)
      failure = result.failure
      if (result.accepted) accepted++
    }
    parentPort.postMessage({ next: index, accepted, failure })
  })
  parentPort.postMessage({ ready: true })
}

/** A worker that is replaced when a call hangs. */
class Runner {
  constructor(name, files) {
    this.name = name
    this.files = files
  }

  async start() {
    this.state = new Int32Array(new SharedArrayBuffer(12))
    this.calls = ['']
    this.worker = new Worker(fileURLToPath(import.meta.url), { workerData: { fuzz: true, name: this.name, files: this.files, shared: this.state.buffer } })
    await this.answer(Infinity)
  }

  /** The worker's next answer, or `failure` when it makes no progress in a call for too long. */
  answer(limit = HANG_MS) {
    return new Promise((resolve, reject) => {
      const { worker } = this
      let [seen, since] = [-1, performance.now()]
      const done = (use) => (value) => {
        clearInterval(timer)
        worker.off('error', failed).off('message', heard)
        use(value)
      }
      const timer = setInterval(() => {
        const now = Atomics.load(this.state, 0)
        if (now !== seen || !Atomics.load(this.state, 1)) [seen, since] = [now, performance.now()]
        else if (performance.now() - since > limit) {
          const call = this.calls[Atomics.load(this.state, 1)]
          const index = Atomics.load(this.state, 2)
          this.stop().then(() => done(resolve)({ failure: `${call}: takes more than ${HANG_MS / 1000} seconds`, next: index + 1, accepted: 0 }))
          since = Infinity
        }
      }, 50)
      const failed = done(reject)
      const heard = (message) => {
        if (message.call) this.calls[message.number] = message.call
        else done(resolve)(message)
      }
      worker.on('error', failed).on('message', heard)
    })
  }

  async ask(message, limit) {
    if (!this.worker) await this.start()
    this.worker.postMessage(message)
    return this.answer(limit)
  }

  async stop() {
    const { worker } = this
    this.worker = undefined
    await worker?.terminate()
  }
}

/** Leaves out as much of a case as possible while it still fails in the same way. Undefined if it does not fail again. */
async function smaller(runner, target, bytes, failure) {
  const end = performance.now() + SMALLER_MS
  let units = target.units(bytes)
  const build = (list) => Uint8Array.from(Buffer.from(list.join(''), 'latin1'))
  const fails = async (data, limit) => (await runner.ask({ bytes: data }, limit)).failure === failure
  if (!(await fails(bytes))) return undefined
  for (let size = Math.ceil(units.length / 2); ; size = Math.ceil(size / 2)) {
    for (let at = 0; at < units.length && performance.now() < end; ) {
      const rest = units.toSpliced(at, size)
      if (await fails(build(rest), SMALLER_HANG_MS)) units = rest
      else at += Math.ceil(size / 2)
    }
    if (size <= 1 || performance.now() > end) break
  }
  const small = build(units)
  return (await fails(small)) ? small : bytes
}

/**
 * Attacks one target for a time or a number of cases. Returns how many cases ran and were accepted, the known failures
 * by issue, and the new failures, each once, with the file that repeats it. `stop` ends the run at the first one.
 */
export async function fuzz(name, { seed = 1, seconds = Infinity, cases = Infinity, files, known = KNOWN, stop = false } = {}) {
  const target = open(name, files)
  const runner = new Runner(name, files)
  const found = { cases: 0, accepted: 0, known: {}, failures: [] }
  const end = performance.now() + seconds * 1000
  try {
    while (found.cases < cases && performance.now() < end) {
      const { next, accepted, failure } = await runner.ask({ seed, from: found.cases, to: cases })
      found.cases = next
      found.accepted += accepted
      if (!failure || found.failures.some((f) => f.failure === failure)) continue
      const issue = known.find((k) => k.target === name && failure.startsWith(k.failure))?.issue
      if (issue) {
        found.known[issue] = (found.known[issue] ?? 0) + 1
        continue
      }
      const whole = make(target, name, seed, next - 1)
      // A busy computer can look like a hang, so a failure counts only if it happens again.
      const bytes = await smaller(runner, target, whole, failure)
      if (!bytes) continue
      const file = join(OUT, `${name}-${createHash('sha256').update(bytes).digest('hex').slice(0, 8)}.${target.extension}`)
      mkdirSync(OUT, { recursive: true })
      writeFileSync(file, bytes)
      found.failures.push({ failure, file, bytes })
      if (stop) break
    }
  } finally {
    await runner.stop()
  }
  return found
}

/** Runs one saved case. The start of its name says which target it is for. */
export async function repeat(file, files) {
  const runner = new Runner(basename(file).split('-')[0], files)
  try {
    return await runner.ask({ bytes: new Uint8Array(readFileSync(file)) })
  } finally {
    await runner.stop()
  }
}

async function main(args) {
  const usage = () => {
    console.error('Usage: node tools/fuzz.mjs [target or saved case] [--seconds n] [--seed n]\nTargets: ' + TARGETS.join(', '))
    process.exit(2)
  }
  const options = { seconds: 10, seed: 1 }
  let what
  while (args.length) {
    const arg = args.shift()
    if (arg === '--seconds' || arg === '--seed') {
      const value = Number(args.shift())
      if (!(arg === '--seed' ? Number.isSafeInteger(value) : value > 0)) usage()
      options[arg.slice(2)] = value
    } else if (arg.startsWith('-') || what) usage()
    else what = arg
  }
  if (what && !TARGETS.includes(what)) {
    if (!TARGETS.includes(basename(what).split('-')[0])) usage()
    const { failure, accepted } = await repeat(what)
    console.log(failure ?? `No failure: the input was ${accepted ? 'accepted' : 'refused'}.`)
    return failure ? 1 : 0
  }
  let bad = 0
  for (const name of what ? [what] : TARGETS) {
    const found = await fuzz(name, options)
    console.log(`${name}: ${found.cases} cases with seed ${options.seed}, ${found.accepted} accepted`)
    for (const [issue, times] of Object.entries(found.known)) console.log(`  known, issue #${issue}: ${times} times`)
    for (const { failure, file, bytes } of found.failures) {
      bad = 1
      console.log(`  FAILURE ${failure}\n    ${bytes.length} bytes, repeat with: node tools/fuzz.mjs ${relative(process.cwd(), file)}`)
    }
  }
  const missing = uncovered(Object.assign({}, ...['app', 'spectro', ...Object.keys(SOUNDS)].map((name) => open(name).modules)))
  if (missing.length) console.log(`No target calls these exports yet: ${missing.join(', ')}`)
  if (!what && unattacked().length) console.log(`No target attacks these modules yet: ${unattacked().join(', ')}`)
  return bad
}

if (isMainThread && process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2))
