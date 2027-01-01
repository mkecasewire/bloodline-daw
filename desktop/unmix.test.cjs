const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { sample } = require('./unmix-probe.cjs')
const { spawn } = require('node:child_process')
const { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { test } = require('node:test')
const { MODEL, createUnmix } = require('./unmix.cjs')
const { serveTiny, tiny } = require('./tiny.spec.cjs')

/** The worker in a process of Node, which speaks as Electron's utilityProcess does. */
function launch() {
  const code = `process.parentPort = { on: (name, work) => process.on(name, data => work({ data })), postMessage: data => process.send(data) }
    require(${JSON.stringify(join(__dirname, 'unmix-worker.cjs'))})`
  const child = spawn(process.execPath, [...(typeof Float16Array === 'undefined' ? ['--js-float16array'] : []), '-e', code], {
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'], serialization: 'advanced', env: { ...process.env, ORT_DISABLE_TELEMETRY: '1' },
  })
  child.postMessage = (data) => child.connected && child.send(data, () => {})
  return child
}

async function installed(t, { model, spoil, ...options } = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'bloodline-unmix-'))
  const { contents, files } = tiny()
  const server = await serveTiny(contents, spoil)
  const news = []
  // A new one is the program after a restart.
  const start = (more) => {
    const parts = createUnmix({ folder, model: model ?? { address: server.address, files }, get: fetch, launch, tell: (state) => news.push(state), ways: ['cpu'], ...options, ...more })
    t.after(parts.end)
    return parts
  }
  t.after(() => { server.close(); rmSync(folder, { recursive: true, force: true }) })
  return { folder, contents, files, server, news, start }
}

const makeProbe = async () => ({ mel: new Float32Array(800 * 128), spectrum: new Float32Array(4 * 801 * 1025) })
const mel = () => new Float32Array(800 * 128).fill(0.25)
const spectrum = () => Float32Array.from({ length: 4 * 801 * 1025 }, (_, i) => Math.floor(i / (801 * 1025)) + 1)

test('every file of the real model has a fixed address, a size and a sum', () => {
  assert.match(MODEL.address, /^https:\/\/huggingface\.co\/[\w/-]+\/resolve\/[0-9a-f]{40}\/[\w-]+\/$/)
  for (const { name, bytes, sha256 } of MODEL.files) {
    assert.match(name, /^\w+\.onnx(\.data)?$/)
    assert.ok(Number.isSafeInteger(bytes) && bytes > 0)
    assert.match(sha256, /^[0-9a-f]{64}$/)
  }
})

test('a broken download goes on after a restart, and whole files stay', async t => {
  let broken = true
  const { contents, files, folder, news, server, start } = await installed(t, { spoil(request, response, data) {
    if (!broken || request.url !== '/separator.onnx') return false
    broken = false
    response.writeHead(200, { 'content-length': data.length })
    response.write(data.subarray(0, 100))
    setTimeout(() => response.destroy(), 300)
    return true
  } })
  const first = start()
  assert.equal((await first.state()).state, 'none')
  assert.match((await first.fetch()).error, /interrupted/)
  const { state, have, bytes } = await first.state()
  assert.equal(state, 'partial')
  assert.equal(have, files[0].bytes + files[1].bytes + 100)
  assert.ok(!existsSync(join(folder, 'separator.onnx')))
  const ready = await start().fetch()
  assert.deepEqual([ready.state, ready.have, ready.bytes], ['ready', bytes, bytes])
  assert.deepEqual(news.at(-1), ready)
  assert.deepEqual(server.asked, [['encoder.onnx', 0], ['encoder.onnx.data', 0], ['separator.onnx', 0], ['separator.onnx', 100], ['separator.onnx.data', 0]])
  for (const [name, data] of Object.entries(contents)) assert.deepEqual(readFileSync(join(folder, name)), data)
})

test('a file with a wrong sum is refused and deleted, and the next download can succeed', async t => {
  let wrong = true
  const { folder, start } = await installed(t, { spoil(request, response, data) {
    if (!wrong || request.url !== '/encoder.onnx') return false
    response.end(Buffer.alloc(data.length))
    return true
  } })
  const parts = start()
  assert.match((await parts.fetch()).error, /not Stem Fission/)
  for (const name of ['encoder.onnx', 'encoder.onnx.part']) assert.ok(!existsSync(join(folder, name)))
  assert.equal(await parts.run(mel(), spectrum()), 'broken')
  wrong = false
  assert.equal((await parts.fetch()).state, 'ready')
})

test('nothing is asked of the server without a sum or without room', async t => {
  const { files, server, start } = await installed(t)
  const model = (change) => ({ model: { address: server.address, files: files.map((file) => ({ ...file, ...change })) } })
  assert.match((await start(model({ sha256: '' })).fetch()).error, /cannot check/)
  assert.match((await start(model({ bytes: 2 ** 50 })).fetch()).error, /not enough room/)
  assert.deepEqual(server.asked, [])
})

test('the model answers, a crash is reported and the next piece works', async t => {
  let child
  const { folder, start } = await installed(t, { launch: () => (child = launch()) })
  const parts = start()
  await parts.fetch()
  async function works() {
    const masks = await parts.run(mel(), spectrum())
    assert.ok(masks instanceof Float32Array)
    assert.equal(masks.length, 16 * 801 * 1025)
    // Twice the plane, and twice the mean of the mel spectrum.
    for (let plane = 0; plane < 16; plane++) assert.equal(masks[plane * 801 * 1025 + 7], 2 * (plane % 4 + 1) + 0.5)
  }
  await works()
  assert.equal(JSON.parse(readFileSync(join(folder, 'way.txt'), 'utf8')).way, 'cpu')
  const crashed = parts.run(mel(), spectrum())
  setImmediate(() => child.kill('SIGSEGV'))
  assert.equal(await crashed, 'broken')
  await works()

  const stopped = parts.run(mel(), spectrum())
  await parts.stop()
  assert.equal(await stopped, 'stopped')
  await works()
  assert.equal(await parts.run(mel(), new Float32Array(3)), 'broken')
  assert.equal((await parts.remove()).state, 'none')
  assert.ok(!existsSync(join(folder, 'encoder.onnx')))
})

test('a graphics card that fails leaves the work to the processor, which is remembered', async t => {
  const asked = []
  const { folder, start } = await installed(t, { ways: ['none', 'cpu'], expected: [], makeProbe, launch() {
    const child = launch()
    const { postMessage } = child
    child.postMessage = (data) => { if (data.way) asked.push(data.way); postMessage(data) }
    return child
  } })
  await start().fetch()
  for (let n = 0; n < 2; n++) assert.ok(await start().run(mel(), spectrum()) instanceof Float32Array)
  assert.deepEqual(asked, ['none', 'cpu', 'cpu'])

  // A file that was damaged on the disk since is found before it is used.
  writeFileSync(join(folder, 'encoder.onnx.data'), 'xx')
  const damaged = start()
  assert.equal(await damaged.run(mel(), spectrum()), 'broken')
  assert.equal((await damaged.state()).state, 'partial')
})


// The probe and the song have different inputs and answers. A probe must never reach the song.
async function card(t, fault) {
  const calls = []
  const masks = new Float32Array(16 * 801 * 1025).fill(0.5)
  const expected = fault === 'unavailable' ? null : sample(masks)
  function launch() {
    const child = new EventEmitter()
    let way
    child.kill = () => {
      calls.push('end ' + way)
      child.emit('exit', 0)
    }
    child.postMessage = data => {
      if (data.way) { way = data.way; return }
      const checking = data.mel[0] === 0
      calls.push(way + (checking ? ' check' : ' song'))
      if (way === 'dml' && fault === 'hang' && !checking) return
      masks.fill(checking ? (fault === 'wrong' ? 0.02 : 0.5005) : way === 'cpu' ? 2 : 1)
      queueMicrotask(() => child.emit('message', { masks }))
    }
    return child
  }
  const { start, folder } = await installed(t, { launch, expected, makeProbe, ways: ['dml', 'cpu'], cardLimit: 50 })
  const first = start()
  await first.fetch()
  const input = [mel(), spectrum()]
  const run = async (parts = first) => (await parts.run(...input))[0]
  return { calls, run, start, memo: join(folder, 'way.txt') }
}

test('without bundled reference values a card cannot be trusted', async t => {
  const { calls, run, memo } = await card(t, 'unavailable')
  writeFileSync(memo, 'dml')
  assert.equal(await run(), 2)
  assert.deepEqual(calls, ['cpu song'])
})

test('finite but wrong graphics results select the processor, including after restart', async t => {
  const { calls, run, start } = await card(t, 'wrong')
  assert.equal(await run(), 2)
  assert.equal(await run(start()), 2)
  assert.deepEqual(calls, ['dml check', 'end dml', 'cpu song', 'cpu song'])
})

test('a bare card choice is rechecked, then trusted only for this runtime, model and settings', async t => {
  const { calls, run, memo, start } = await card(t)
  writeFileSync(memo, 'dml')
  assert.equal(await run(), 1)
  assert.equal(await run(start()), 1)
  assert.deepEqual(calls, ['dml check', 'dml song', 'dml song'])
  const saved = JSON.parse(readFileSync(memo, 'utf8'))
  for (const field of ['runtime', 'sum', 'settings']) {
    writeFileSync(memo, JSON.stringify({ ...saved, [field]: 'old' }))
    assert.equal(await run(), 1)
    assert.deepEqual(calls.slice(-2), ['dml check', 'dml song'])
  }
})

test('a card that hangs on a song after passing the check is ended before CPU retry', async t => {
  const { calls, run } = await card(t, 'hang')
  assert.equal(await run(), 2)
  assert.deepEqual(calls, ['dml check', 'dml song', 'end dml', 'cpu song'])
})
