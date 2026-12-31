// The words and the sound of docs/design/sound-driver.md against a companion that was built with -DTIMER_DRIVER=ON, for check.mjs.
import assert from 'node:assert/strict'

// 8 ms. Wine hands on what goes through pipes too slowly for that.
const HEAD = 48, MARGIN = process.env.WINE ? 1920 : 384

/** A page on a connection of its own. It answers each block at once with a tone, and keeps what it hears. */
async function connect(Socket, key) {
  const socket = new Socket('ws://127.0.0.1:47813/')
  socket.binaryType = 'arraybuffer'
  const waiting = new Map(), events = [], heard = []
  let last = 0
  const page = { socket, events, heard, blocks: 0, outputs: 1, spoil: (data) => data, closed: new Promise((resolve) => (socket.onclose = resolve)) }
  page.ask = (words) => new Promise((resolve) => { waiting.set(++last, resolve); socket.send(`${last} ${words}`) })
  socket.onmessage = ({ data }) => {
    if (typeof data === 'string') {
      const message = JSON.parse(data)
      if ('re' in message) { waiting.get(message.re)?.(message); waiting.delete(message.re) } else events.push(message)
      // The answer to sound that does not fit.
      if (message.re === 0) events.push(message)
      return
    }
    const view = new DataView(data), frames = view.getUint32(12, true), at = view.getFloat64(16, true), count = view.getUint32(40, true)
    assert.deepEqual([view.getUint32(0, true), data.byteLength], [7, HEAD + frames * count * 4])
    assert.equal(at, page.blocks++ * frames, 'no block is missing')
    for (let c = 0; c < count; c++) (heard[c] ??= []).push(...new Float32Array(data, HEAD + c * frames * 4, frames))
    const answer = new ArrayBuffer(HEAD + frames * page.outputs * 4)
    const to = new DataView(answer)
    to.setUint32(0, 8, true)
    to.setUint32(12, frames, true)
    to.setFloat64(16, at, true)
    to.setUint32(40, page.outputs, true)
    for (let c = 0; c < page.outputs; c++) new Float32Array(answer, HEAD + c * frames * 4, frames).forEach((_, i, all) => (all[i] = tone(c, at + i)))
    socket.send(page.spoil(answer))
  }
  await new Promise((resolve) => (socket.onopen = resolve))
  page.hello = await page.ask(`hello ${key}`)
  return page
}
const tone = (channel, at) => Math.fround(Math.sin(at * (0.01 + channel * 0.004)) / 2)
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(what) {
  for (const end = Date.now() + 15_000; Date.now() < end; await pause(20)) if (what()) return
  assert.fail(`waited too long: ${what}`)
}

/** False if the companion does not have that driver. `press` answers the questions of the companion. */
export async function checkDriver({ Socket, key, press }) {
  const stranger = await connect(Socket, 'x')
  const page = await connect(Socket, key)
  if (!page.hello.drivers) {
    assert.match((await page.ask('drivers')).error, /Unknown/)
    return false
  }
  assert.match((await stranger.ask('drivers')).error, /not paired/)
  assert.match((await stranger.ask('driver open x')).error, /not paired/)
  const { drivers } = await page.ask('drivers')
  const id = drivers.find((one) => one.name === 'Timer')?.id
  if (!id) return false

  // ---- What a page must not send
  assert.match((await page.ask('driver start 48000 128 384 - 0')).error, /not open/)
  for (const wrong of ['', 'x', `${id}0`, id.toUpperCase()]) assert.match((await page.ask(`driver open ${wrong}`)).error, /not on this computer/)
  // A refused helper must give up its place even while its page stays connected.
  const other = await connect(Socket, key)
  assert.match((await other.ask(`driver open ${'0'.repeat(32)}`)).error, /not on this computer/)
  const open = await page.ask(`driver open ${id}`)
  assert.deepEqual([open.name, open.inputs.length, open.outputs.length, open.rate, open.buffer, open.listening], ['Timer', 4, 4, 48000, 128, true])
  for (const wrong of ['1 128 384 - 0', '48000 100 384 - 0', '48000 128 -1 - 0', '48000 128 1e9 - 0', '48000 128 384 - 4', '48000 128 384 - 0,0', '48000 128 384 - NaN', '48000 128 384 - -', ''])
    assert.ok((await page.ask(`driver start ${wrong}`)).error, wrong)
  assert.match((await page.ask('driver margin 400')).error, /not started/)
  assert.match((await page.ask('driver dance')).error, /Unknown/)

  // ---- No input without a yes
  const [refused] = await Promise.all([page.ask('driver start 48000 128 384 0 0'), press('no')])
  assert.match(refused.error, /may not give pages the inputs/)
  assert.match((await page.ask('driver start 48000 128 384 0 0')).error, /may not give pages the inputs/, 'it does not ask again')
  assert.equal(page.blocks, 0)
  // Playing goes on without them.
  assert.ok((await page.ask('driver start 48000 128 384 - 0')).out)
  await until(() => page.blocks > 100)
  assert.equal(page.heard.length, 0)

  // ---- Two pages at once, and sound of the wrong length
  assert.match((await other.ask(`driver open ${id}`)).error, /Another page/)
  assert.equal((await other.ask('drivers')).drivers.length, drivers.length)
  page.spoil = (data) => data.slice(0, -4)
  await until(() => page.events.some((one) => one.re === 0 && /does not fit/.test(one.error)))
  // Its own sound stops, so blocks are missing from here on.
  page.socket.close()
  await page.closed
  assert.equal((await other.ask(`driver open ${id}`)).listening, false, 'a page that vanishes closes the driver, and the next one is told about the inputs')

  // ---- Ten seconds with inputs, at a margin of 8 ms
  await press('inputs')
  other.outputs = 2
  const { in: before, out: after } = await other.ask(`driver start 48000 128 ${MARGIN} 1,0 0,1`)
  await until(() => other.heard[0]?.length >= 480_000)
  const late = other.events.filter((one) => one.late)
  assert.deepEqual(late, [], 'no block came late')
  const way = MARGIN + before + after
  for (const [heard, played] of [[0, 1], [1, 0]])
    for (let i = way + 64; i < 480_000; i++) if (other.heard[heard][i] !== tone(played, i - way)) assert.fail(`frame ${i} of input ${heard}: ${other.heard[heard][i]}`)
  // A larger margin moves what comes after it.
  assert.ok(!(await other.ask(`driver margin ${MARGIN + 256}`)).error)
  const from = other.heard[0].length + 2048
  await until(() => other.heard[0].length > from + 128)
  for (let i = from; i < from + 128; i++) assert.equal(other.heard[0][i], tone(1, i - way - 256))
  let step = 0
  for (let i = way + 1; i < from; i++) step = Math.max(step, Math.abs(other.heard[0][i] - other.heard[0][i - 1]))
  assert.ok(step < 0.03, `a click of ${step}`)

  // ---- Blocks that come late are counted, and the driver asks for a restart
  other.spoil = (data) => { for (const end = performance.now() + (other.blocks % 40 ? 0 : 80); performance.now() < end; ); return data }
  await until(() => other.events.some((one) => one.event === 'driver' && one.late > 0))
  other.spoil = (data) => data
  await other.ask('driver panel')
  await until(() => other.events.some((one) => one.reset))

  // ---- The box in the window takes the inputs back
  await press('inputs')
  await until(() => other.events.some((one) => one.gone))
  assert.match(other.events.find((one) => one.gone).why, /may not give pages the inputs/)
  assert.ok(!(await other.ask('driver close')).error)
  for (const one of [stranger, other]) one.socket.close()
  return true
}
