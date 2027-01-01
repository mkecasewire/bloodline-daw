// What it costs to prepare the real instruments while a song plays, after: node tools/build.mjs engine && node tools/build.mjs families
// node tools/family_steps.mjs [--families other.wasm] [--rate 48000] [--runs 9]   The longest step of every instrument in Node, in
//   WebAssembly instructions, which are the same each time, and in ms: the shortest of the runs, and the first run in a cold module.
// node tools/family_steps.mjs --live [--families other.wasm] [--runs 3]   Chooses all of them one after the other in Chrome while a
//   song plays, and lists the blocks that took too long on its audio thread and the gaps that the audio device counted.
//   It needs a sound output. In a container a PulseAudio with module-null-sink keeps time like a sound card.
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { Engine } from '../web/engine.js'
import { counters, meter } from './block_work.mjs'

const KINDS = ['pianos', 'plucked', 'bowed', 'horns', 'woodwinds', 'mallets', 'organs']
const FIRST = 142
const TABLES = 104, DROP_TABLES = 105, WAIT = 106, CANCEL = 107, STEP = 108, FINISH = 109, CLOSE = 101

// Handles cross the border as the bits of a double.
const box = new DataView(new ArrayBuffer(8))
const bits = (x) => (box.setFloat64(0, x), box.getBigUint64(0))
const double = (x) => (box.setBigUint64(0, x), box.getFloat64(0))

/** Calls `measured(step)` for every step of one instrument, where `step()` does it. False if there is no such instrument. */
function prepare(ask, kind, index, rate, measured) {
  const tables = bits(ask(0n, TABLES, kind, index, rate)), waiting = bits(ask(0n, WAIT, 0, 0, 0))
  let more = true
  while (more) measured(() => (more = ask(waiting, STEP, double(tables), 0, 0) === 1))
  const player = ask(waiting, FINISH, 0, 0, 0)
  if (player) ask(bits(player), CLOSE, 0, 0, 0)
  else ask(waiting, CANCEL, 0, 0, 0)
  ask(tables, DROP_TABLES, 0, 0, 0)
  return !!player
}

/** Calls `visit(kind, index)` for each instrument until it answers false for the next family. */
function each(visit) {
  for (let kind = FIRST; kind < FIRST + KINDS.length; kind++) for (let index = 0; visit(kind, index); index++);
}

function start(module) {
  const { exports } = new WebAssembly.Instance(module, {})
  exports.__wasm_call_ctors()
  return exports
}

/** The instructions of each step of all instruments: `{ kind, index, steps }`. */
export function stepWork(bytes, rate) {
  const metered = meter(bytes)
  const x = start(new WebAssembly.Module(metered.bytes))
  const read = counters(x, metered.names)
  const total = () => read().reduce((sum, n) => sum + n, 0)
  const rows = []
  each((kind, index) => {
    const steps = []
    const found = prepare(x.family_ask, kind, index, rate, (step) => {
      const before = total()
      step()
      steps.push(total() - before)
    })
    if (found) rows.push({ kind, index, steps })
    return found
  })
  return rows
}

function stepTimes(bytes, rate, runs) {
  const rows = new Map()
  const timed = (x, kind, index, done) => {
    const steps = []
    const found = prepare(x.family_ask, kind, index, rate, (step) => {
      const before = performance.now()
      step()
      steps.push(performance.now() - before)
    })
    if (found) done(steps)
    return found
  }
  // A new module has no code of the one before.
  each((kind, index) => timed(start(new WebAssembly.Module(bytes)), kind, index, (steps) => rows.set(`${kind}/${index}`, { cold: Math.max(...steps), steps: steps.map(() => Infinity) })))
  const x = start(new WebAssembly.Module(bytes))
  for (let run = 0; run < runs; run++) {
    each((kind, index) => timed(x, kind, index, (steps) => {
      const row = rows.get(`${kind}/${index}`)
      row.steps = row.steps.map((least, i) => Math.min(least, steps[i]))
    }))
  }
  return rows
}

// A track with a note every half second, and one with a clip of a recording that is never sent, so it is silent.
function song(kind, settings) {
  const notes = Array.from({ length: 400 }, (_, i) => [i / 2, i / 2 + 0.4, 60, 0.8])
  return [
    2, 120, 4, 0, 0, 0, 0, 1, 2, 1, settings.length, 0, 0, 1, 1, 1, notes.length, 0, 0, 0,
    1, 1, -1, 1, 0, 2, 2, 1, 1, 1, 0, 2,
    10, 0, 1, kind, settings.length, 0, ...settings,
    1, 5, 0, 0, 4, 1, 0, 0, 1,
    notes.length, 0, ...notes.flat(),
  ]
}

/** One plan for each instrument. How many settings a family has is found by asking the engine. */
function songs(wasm, families) {
  const engine = new Engine(new WebAssembly.Module(wasm), 48000)
  engine.join(new WebAssembly.Module(families))
  const plans = []
  for (const { kind, index } of stepWork(families, 48000)) {
    const plan = Array.from({ length: 64 }, (_, n) => song(kind, [index, 0.5, ...Array(n).fill(0)])).find((words) => engine.plan(Float64Array.from(words)) === 0)
    if (!plan) throw Error(`The engine refuses instrument ${index} of ${kind}`)
    plans.push({ kind, index, plan })
  }
  return plans
}

// Loaded into the audio thread before worklet.js. That thread has no clock finer than a millisecond, so a worker keeps one in shared memory.
const PROBE = `
const register = registerProcessor
globalThis.registerProcessor = (name, Type) => register(name, class extends Type {
  constructor(options) {
    super(options)
    this.clock = options.processorOptions.clock
    this.blocks = []
    const { onmessage } = this.port
    this.port.onmessage = (event) => {
      if (event.data.type !== 'probe') return onmessage.call(this.port, event)
      this.port.postMessage({ type: 'probe', blocks: this.blocks })
      this.blocks = []
    }
  }
  process(...all) {
    const before = this.clock[0]
    const on = super.process(...all)
    this.blocks.push(this.clock[0] - before)
    return on
  }
})`

// Runs in the page.
async function play(plans, pause) {
  const clock = new Float64Array(new SharedArrayBuffer(8))
  const ticking = new Worker(URL.createObjectURL(new Blob(['onmessage = ({ data }) => { for (;;) data[0] = performance.now() }'])))
  ticking.postMessage(clock)
  const context = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 })
  for (const file of ['/probe.js', '/worklet.js']) await context.audioWorklet.addModule(file)
  const load = async (file) => (await fetch(file)).arrayBuffer()
  const node = new AudioWorkletNode(context, 'bloodline-engine', {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { wasm: await load('/engine.wasm'), clock },
  })
  node.connect(context.destination)
  const answers = {}
  node.port.onmessage = ({ data }) => {
    if (data.type === 'failed' || data.type === 'refused') throw Error(JSON.stringify(data))
    answers[data.type]?.(data)
  }
  const answer = (type) => new Promise((resolve) => (answers[type] = resolve))
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const gaps = () => context.playbackStats?.underrunEvents ?? null
  async function measure(name) {
    const before = gaps()
    await wait(pause)
    const probe = answer('probe')
    node.port.postMessage({ type: 'probe' })
    const { blocks } = await probe
    return { name, longest: Math.max(...blocks), late: blocks.filter((ms) => ms > 128000 / context.sampleRate).length, blocks: blocks.length, gaps: before === null ? null : gaps() - before }
  }
  const send = (words) => node.port.postMessage({ type: 'plan', words: Float64Array.from(words) })
  send(plans[0].plan)
  await context.resume()
  node.port.postMessage({ type: 'play', at: 0, seq: 1 })
  await measure()
  const ready = answer('families')
  node.port.postMessage({ type: 'families', wasm: await load('/families.wasm') })
  const loading = measure('loading the file')
  const { error } = await ready
  if (error) throw Error(error)
  const rows = [await loading]
  for (const round of ['first', 'again']) {
    for (const { kind, index, plan } of plans) {
      send(plan)
      rows.push({ kind, index, round, ...await measure() })
    }
  }
  for (let i = 0; i < 20; i++) rows.push({ round: 'nothing chosen', ...await measure() })
  ticking.terminate()
  await context.close()
  return { rows, latency: context.baseLatency, output: context.outputLatency }
}

async function live(wasm, families, runs) {
  const [{ open }, { serve }] = await Promise.all([import('./browser.mjs'), import('./serve.mjs')])
  const plans = songs(wasm, families)
  const files = serve(fileURLToPath(new URL('../dist', import.meta.url)))
  const made = { '/probe.html': ['text/html', '<!doctype html><title>Probe</title>'], '/probe.js': ['text/javascript', PROBE], '/families.wasm': ['application/wasm', families] }
  const server = createServer((request, response) => {
    // Shared memory needs these.
    response.setHeader('cross-origin-opener-policy', 'same-origin')
    response.setHeader('cross-origin-embedder-policy', 'require-corp')
    const own = made[request.url]
    if (!own) return files.emit('request', request, response)
    response.writeHead(200, { 'content-type': own[0] })
    response.end(own[1])
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    for (let run = 1; run <= runs; run++) {
      const page = await open(`http://127.0.0.1:${server.address().port}/probe.html`, ['--sound', '--autoplay-policy=no-user-gesture-required'])
      try {
        await page.run(`globalThis.result = undefined; (${play})(${JSON.stringify(plans)}, 600).then((r) => (result = r), (e) => (result = { error: String(e.stack) })); 0`)
        let result
        while (!(result = await page.run('globalThis.result'))) await new Promise((resolve) => setTimeout(resolve, 1000))
        if (result.error) throw Error(result.error)
        console.log(`run ${run}, latency ${(1000 * result.latency).toFixed(1)} ms`)
        const groups = Map.groupBy(result.rows, ({ name, round, kind }) => name ?? (kind ? `${round}: ${KINDS[kind - FIRST]}` : round))
        for (const [name, rows] of groups) {
          const worst = rows.reduce((a, b) => (b.longest > a.longest ? b : a))
          const sum = (key) => (rows[0][key] === null ? '?' : rows.reduce((total, row) => total + row[key], 0))
          console.log(`  ${name.padEnd(18)} longest block ${worst.longest.toFixed(2)} ms${worst.kind ? ` (${worst.index})` : ''}, late ${sum('late')} of ${sum('blocks')}, gaps ${sum('gaps')}`)
        }
      } finally {
        await page.close()
      }
    }
  } finally {
    server.close()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values } = parseArgs({ options: { families: { type: 'string' }, rate: { type: 'string', default: '48000' }, runs: { type: 'string' }, live: { type: 'boolean' } } })
  const dist = (name) => fileURLToPath(new URL('../dist/' + name, import.meta.url))
  const families = await readFile(values.families ?? dist('families.wasm'))
  if (values.live) await live(await readFile(dist('engine.wasm')), families, Number(values.runs ?? 3))
  else {
    const rate = Number(values.rate)
    const times = stepTimes(families, rate, Number(values.runs ?? 9))
    for (const { kind, index, steps } of stepWork(families, rate)) {
      const { cold, steps: ms } = times.get(`${kind}/${index}`)
      console.log(`${KINDS[kind - FIRST]}/${index}`.padEnd(14), `steps ${String(steps.length).padStart(3)}, longest ${(Math.max(...steps) / 1e6).toFixed(2).padStart(6)} M, ${Math.max(...ms).toFixed(2)} ms, cold ${cold.toFixed(2)} ms`)
    }
  }
}
