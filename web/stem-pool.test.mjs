// Stems made side by side in real threads. Run after `node tools/build.mjs`.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Worker as Thread } from 'node:worker_threads'
import { unpackProject } from './bundle.js'
import { Engine } from './engine.js'
import { createPool } from './stem-pool.js'
import { exportStems } from './stems.js'
import { chunks, demoLoop, instantiate, lend, pull } from './wasm.js'

const RATE = 48000
const compile = async (name) => WebAssembly.compile(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const [app, module] = await Promise.all([compile('app'), compile('engine')])

const adapter = new URL('data:text/javascript,' + encodeURIComponent(`
  import { parentPort, workerData } from 'node:worker_threads'
  globalThis.postMessage = (data, transfers) => parentPort.postMessage(data, transfers)
  await import(workerData)
  parentPort.on('message', (data) => globalThis.onmessage({ data }))
`))
const threads = new Set()
/** A browser's worker, in a thread of Node. */
function start() {
  const thread = new Thread(adapter, { workerData: new URL('./stem-worker.js', import.meta.url).href })
  threads.add(thread)
  thread.on('exit', () => threads.delete(thread))
  const worker = { postMessage: (data, transfers) => thread.postMessage(data, transfers), terminate: () => thread.terminate(), thread }
  thread.on('message', (data) => worker.onmessage({ data }))
  thread.on('error', (error) => worker.onerror(error))
  return worker
}

/** A project in the app, as `exportStems` takes it. The page would copy the recordings too. */
function open(fill) {
  const x = instantiate(app)
  const h = x.open_surface(1440, 900, 0)
  const samples = fill(x, h)
  const read = (name, Type, ...args) => pull(x, Type, (p, n) => x[name](h, ...args, p, n))
  return {
    module, rate: RATE, plan: read('app_plan', Float64Array, 0), saved: JSON.parse(new TextDecoder().decode(read('app_save', Uint8Array))),
    sample: async (id) => samples.has(id) ? { rate: samples.get(id).rate, channels: samples.get(id).channels.map((data) => data.slice()) } : undefined,
  }
}

async function kept(version) {
  const file = new Blob([await readFile(new URL(`../tools/old_songs/${version}.bloodline`, import.meta.url))])
  const { json, samples } = await unpackProject(file)
  return open((x, h) => {
    assert.ok(lend(x, [json], (p, n) => x.app_load(h, p, n)))
    return samples
  })
}

const demo = () => open((x, h) => {
  const samples = new Map()
  const source = instantiate(module)
  const ids = ['Drums', 'Bass', 'Chords', 'Lead'].map((name, i) => {
    const channels = demoLoop(source, i, 112, RATE)
    const id = lend(x, [new TextEncoder().encode(name)], (p, n) => x.app_import_begin(h, p, n, RATE, channels.length, channels[0].length))
    for (const { parts: [l, r = l] } of chunks(channels)) lend(x, [l, r], (...at) => x.app_import_feed(h, id, ...at))
    samples.set(id, { rate: RATE, channels })
    return id
  })
  assert.ok(lend(x, [Uint32Array.from(ids)], (p, n) => x.app_demo(h, p, n)))
  return samples
})

const side = { room: () => 3, budget: 2 ** 30, start }
const bytes = async ({ file }) => Buffer.from(await file.arrayBuffer())

test('the ZIP is the same to the last byte, one after another or side by side', async () => {
  // The kept song has sidechains, groups, returns, frozen tracks and an effect of every kind.
  for (const [name, song, options, least] of [
    ['demo', await demo(), { range: [14, 22] }, 4],
    ['every kind of track', await kept(55), { range: [0.5, 3.5], groups: true, tracks: 'all' }, 40],
    ['a whole song that rings on', await kept(3), { bits: 32, groups: true }, 20],
  ]) {
    const progress = []
    const one = await exportStems({ ...song, ...options })
    const all = await exportStems({ ...song, ...options, ...side }, (x) => progress.push(x))
    assert.ok(one.count >= least, name)
    assert.ok((await bytes(one)).equals(await bytes(all)), name)
    assert.deepEqual({ ...all, file: 0 }, { ...one, file: 0 })
    assert.ok(progress.every((x, i) => x > (progress[i - 1] ?? 0)), name)
    assert.equal(progress.at(-1), 1)
  }
})

test('tracks that a stem does not need are not rendered with it', async (t) => {
  const song = await kept(55)
  const { plan } = Engine.prototype
  t.after(() => (Engine.prototype.plan = plan))
  const tracks = []
  Engine.prototype.plan = function (words) {
    tracks.push(words[8])
    return plan.call(this, words)
  }
  const { count } = await exportStems({ ...song, range: [0, 0.1] })
  const stems = tracks.slice(-count)
  assert.ok(song.plan[8] >= 40)
  assert.ok(stems.filter((n) => n < 12).length > 0.8 * count, stems.join())
})

test('a worker that dies, before or while it writes, changes nothing', async () => {
  const song = await demo()
  const options = { range: [14, 20] }
  const want = await bytes(await exportStems({ ...song, ...options }))
  for (const type of ['part', 'piece']) {
    let deaths = 0
    // The pool sets its listeners on the object that it was given.
    const watched = () => {
      const worker = start()
      if (deaths++) return worker
      let left = 2
      let heard
      return {
        postMessage: worker.postMessage,
        terminate: worker.terminate,
        set onmessage(listener) {
          heard = listener
          worker.onmessage = (event) => {
            heard(event)
            if (event.data.type !== type || --left) return
            worker.onmessage = () => {}
            this.onerror({ message: 'out of memory' })
          }
        },
      }
    }
    const warn = console.warn
    console.warn = () => {}
    try {
      assert.ok(want.equals(await bytes(await exportStems({ ...song, ...options, ...side, start: watched }))), type)
    } finally {
      console.warn = warn
    }
    assert.ok(deaths > 1)
  }
})

test('without workers the stems are made one after another', async () => {
  const song = await demo()
  const options = { range: [14, 16] }
  const warn = console.warn
  console.warn = () => {}
  try {
    const all = await exportStems({ ...song, ...options, ...side, start() { throw Error('no workers here') } })
    assert.ok((await bytes(await exportStems({ ...song, ...options }))).equals(await bytes(all)))
  } finally {
    console.warn = warn
  }
})

test('Stop ends every worker within a second', async () => {
  const song = await kept(55)
  for (const limit of [0.2, 0.7]) {
    const stop = new AbortController()
    let at = 0
    const work = exportStems({ ...song, ...side }, (x) => {
      if (at || x < limit) return
      assert.ok(threads.size > 1)
      at = performance.now()
      stop.abort()
    }, stop.signal)
    await assert.rejects(work, { name: 'AbortError' })
    while (threads.size) await new Promise((done) => setTimeout(done, 10))
    assert.ok(performance.now() - at < 1000)
  }
})

test('jobs keep to the room and to the memory, and a large one runs alone', async () => {
  let room = 4
  let running = 0
  let held = 0
  const seen = []
  const pool = createPool({
    here: 'here', room: () => room, budget: 100,
    start: () => ({ terminate() {} }),
  })
  const job = (weight) => pool.run(weight, async (hand) => {
    running++
    held += weight
    seen.push({ running, held, weight, here: hand === 'here' })
    await new Promise((done) => setTimeout(done, 2))
    running--
    held -= weight
    return weight
  })
  assert.deepEqual(await Promise.all([30, 30, 30, 30, 500, 10, 10, 10, 10, 10].map(job)), [30, 30, 30, 30, 500, 10, 10, 10, 10, 10])
  assert.equal(Math.max(...seen.map((x) => x.running)), 4)
  assert.ok(seen.every((x) => x.held <= 100 || x.running === 1))
  seen.length = 0
  // The song starts to play.
  room = 1
  await Promise.all([1, 1, 1].map(job))
  assert.ok(seen.every((x) => x.running === 1))
})

function makeMemoryScratch({ failAfterBytes = Infinity } = {}) {
  const files = new Map()
  let used = 0
  let discarded = false
  return {
    files,
    get used() { return used },
    get discarded() { return discarded },
    spec: (i) => ({
      async open() {
        const chunks = []
        let size = 0
        return {
          async write(bytes) {
            if (used + bytes.byteLength > failAfterBytes) {
              const err = new Error('Quota exceeded')
              err.name = 'QuotaExceededError'
              throw err
            }
            const copy = bytes.slice()
            chunks.push(copy)
            size += copy.byteLength
            used += copy.byteLength
          },
          async finish() {
            const merged = new Uint8Array(size)
            let at = 0
            for (const c of chunks) {
              merged.set(c, at)
              at += c.byteLength
            }
            chunks.length = 0
            files.set(i, merged)
          },
          async discard() {
            used -= size
            size = 0
            chunks.length = 0
            files.delete(i)
          },
        }
      },
    }),
    async openRead(i) {
      const buf = files.get(i)
      if (!buf) return null
      return {
        size: buf.byteLength,
        async read(offset, length) {
          return buf.subarray(offset, offset + length)
        },
        async close() {},
      }
    },
    async remove(i) {
      const buf = files.get(i)
      if (buf) used -= buf.byteLength
      files.delete(i)
    },
    async discard() {
      discarded = true
      files.clear()
      used = 0
    },
  }
}

test('one-pass scratch caching renders each stem once and matches 24-bit and 32-bit output byte for byte', async () => {
  const song = await kept(3)
  for (const [bits, range] of [[24, 'song'], [32, 'song'], [24, [0.5, 2.5]]]) {
    const scratch = makeMemoryScratch()
    const want = await bytes(await exportStems({ ...song, range, bits, scratch: null }))
    const got = await bytes(await exportStems({ ...song, range, bits, scratch }))
    assert.ok(want.equals(got), `${bits}-bit ${String(range)}`)
    assert.equal(scratch.files.size, 0, 'all scratch files removed after export')
    assert.equal(scratch.discarded, true)
  }
})

test('a full disk in the middle falls back to two passes, matches byte for byte and leaves nothing behind', async () => {
  const song = await demo()
  const want = await bytes(await exportStems({ ...song, range: [14, 18], bits: 24, scratch: null }))
  const scratch = makeMemoryScratch({ failAfterBytes: 128 * 1024 })
  const got = await bytes(await exportStems({ ...song, range: [14, 18], bits: 24, scratch }))
  assert.ok(want.equals(got))
  assert.equal(scratch.files.size, 0)
  assert.equal(scratch.discarded, true)
})

test('stopping in the middle leaves nothing in scratch storage', async () => {
  const song = await kept(55)
  const scratch = makeMemoryScratch()
  const stop = new AbortController()
  const work = exportStems({ ...song, range: [0.5, 2.5], bits: 24, scratch }, (x) => {
    if (x >= 0.3) stop.abort()
  }, stop.signal)
  await assert.rejects(work, { name: 'AbortError' })
  assert.equal(scratch.files.size, 0)
  assert.equal(scratch.discarded, true)
})

test('a worker that hangs without an error is noticed, stopped and named', async () => {
  const warnings = []
  const warn = console.warn
  console.warn = (...args) => warnings.push(args)
  let terminated = 0
  let calls = 0
  try {
    const song = await demo()
    const want = await bytes(await exportStems({ ...song, range: [14, 15], bits: 24, scratch: null }))
    const got = await bytes(await exportStems({
      ...song,
      range: [14, 15],
      bits: 24,
      scratch: null,
      room: () => 2,
      budget: 2 ** 30,
      workerTimeoutMs: 40,
      start: () => {
        if (calls++ === 0) {
          return {
            postMessage() {},
            terminate() { terminated++ },
          }
        }
        return start()
      },
    }))
    assert.ok(want.equals(got))
    assert.equal(terminated, 1)
    assert.ok(warnings.some((args) => args.some((a) => String(a).includes('stopped responding'))), warnings.map(String).join('; '))
  } finally {
    console.warn = warn
  }
})
