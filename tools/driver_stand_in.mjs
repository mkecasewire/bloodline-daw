// Stands in for the companion with an ASIO driver: speaks docs/design/sound-driver.md without a driver, for the page's side and its tests.
// `node tools/driver_stand_in.mjs` listens where the companion does. What the page plays comes back at the inputs, as with a cable.
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

const HEAD = 48
const FROM_DRIVER = 7, TO_DRIVER = 8
const LEAST = 128
const DRIVER = { id: '0'.repeat(32), name: 'Made-up interface' }
// The delays that it reports and keeps, in frames.
export const IN_DELAY = 180, OUT_DELAY = 196
const channels = (list) => (list === '-' ? [] : list.split(',').map(Number))

/** One frame of a WebSocket without a mask, which only a server may send. */
function packed(data, kind) {
  const { length } = data
  const head = Buffer.alloc(length < 126 ? 2 : length < 65536 ? 4 : 10)
  head[0] = 0x80 | kind
  if (length < 126) head[1] = length
  else if (length < 65536) head.writeUInt16BE(length, (head[1] = 126, 2))
  else head.writeBigUInt64BE(BigInt(length), (head[1] = 127, 2))
  return Buffer.concat([head, data])
}

/** Hands on each whole message, text as a string. Pages do not split theirs. */
function unpacker(onMessage, onEnd) {
  let rest = Buffer.alloc(0)
  return (more) => {
    rest = Buffer.concat([rest, more])
    while (rest.length >= 2) {
      let size = rest[1] & 127, at = 2
      if (size === 126) { if (rest.length < 4) return; size = rest.readUInt16BE(2); at = 4 }
      else if (size === 127) { if (rest.length < 10) return; size = Number(rest.readBigUInt64BE(2)); at = 10 }
      if (rest.length < at + 4 + size) return
      const mask = rest.subarray(at, at + 4), data = Buffer.from(rest.subarray(at + 4, at + 4 + size))
      for (let i = 0; i < size; i++) data[i] ^= mask[i & 3]
      const kind = rest[0] & 15
      rest = rest.subarray(at + 4 + size)
      if (kind === 8) return onEnd()
      if (kind === 1) onMessage(data.toString())
      else if (kind === 2) onMessage(data)
    }
  }
}

/**
 * Answers the words of one page and plays the part of the driver. `send(text or bytes)` goes to the page. `onOutput(at, channels)` sees what is heard,
 * `at` counted in frames of the output, `pace` is 0 for as fast as the page answers and 1 for real time.
 * `losses` has gaps in the inputs as `[at, frames]`, in whole messages, and `input(at, channel)` takes the place of the cable. With `old` it is a companion that
 * says only how many answers were late.
 */
export function madeUpDriver(send, { pace = 1, listening = true, onOutput = () => {}, losses = [], input: heard, old = false } = {}) {
  let run = null
  const answer = (re, more = {}) => send(JSON.stringify({ re: Number(re), ...more }))

  /** The next part of the inputs: what was heard `IN_DELAY + OUT_DELAY` frames ago. */
  function ask() {
    const { step, inputs } = run
    const lost = losses.find(([at]) => at === run.at)
    if (lost) {
      send(JSON.stringify({ event: 'driver', at: lost[0], lost: lost[1] }))
      run.at += lost[1]
      run.answered = run.at
    }
    const { at } = run
    const data = Buffer.alloc(HEAD + inputs.length * step * 4)
    data.writeUInt32LE(FROM_DRIVER, 0)
    data.writeUInt32LE(step, 12)
    data.writeDoubleLE(at, 16)
    data.writeUInt32LE(inputs.length, 40)
    inputs.forEach((input, c) => {
      for (let i = 0; i < step; i++) data.writeFloatLE(heard ? heard(at + i, input) : run.heard.get(at + i - IN_DELAY - OUT_DELAY)?.[input % 2] ?? 0, HEAD + (c * step + i) * 4)
    })
    for (let i = 0; i < step; i++) run.heard.delete(at + i - IN_DELAY - OUT_DELAY)
    run.at += step
    send(data)
  }

  function turn(mine) {
    if (run !== mine) return
    if (pace) while (performance.now() >= mine.from + (mine.at / mine.rate / pace) * 1000) ask()
    else if (mine.at <= mine.answered) ask()
    mine.timer = pace ? setTimeout(turn, 1, mine) : setImmediate(turn, mine)
  }

  function stop() {
    if (run) { clearTimeout(run.timer); clearImmediate(run.timer) }
    run = null
  }

  function sound(data) {
    if (!run || data.readUInt32LE(0) !== TO_DRIVER) return
    const frames = data.readUInt32LE(12), at = data.readDoubleLE(16), count = data.readUInt32LE(40)
    if (data.length !== HEAD + frames * count * 4) throw Error('The page sent sound of the wrong size')
    run.answered = Math.max(run.answered, at + frames)
    const first = at + run.margin
    if (first < run.at) return send(JSON.stringify({ event: 'driver', late: ++run.late && 1 }))
    const all = Array.from({ length: count }, (_, c) => Float32Array.from({ length: frames }, (_, i) => data.readFloatLE(HEAD + (c * frames + i) * 4)))
    for (let i = 0; i < frames; i++) run.heard.set(first + i, all.map((one) => one[i]))
    onOutput(first, all)
  }

  function message(data) {
    if (typeof data !== 'string') return sound(data)
    const [re, word, verb, ...more] = data.split(' ')
    if (word === 'hello') return answer(re, { version: 1, drivers: true, paired: true })
    // The page asks for the plugins first.
    if (word === 'list') return answer(re, { plugins: [], failed: [], scanning: false })
    if (word === 'drivers') return answer(re, { drivers: [DRIVER] })
    if (word !== 'driver') return answer(re, { error: 'This stand-in only knows a driver' })
    if (verb === 'open' && more[0] === DRIVER.id) {
      return answer(re, { name: DRIVER.name, inputs: ['In 1', 'In 2', 'In 3', 'In 4'], outputs: ['Out 1', 'Out 2', 'Out 3', 'Out 4'],
        rates: [44100, 48000, 96000], rate: 48000, buffers: [64, 128, 256, 512], buffer: 128, panel: false, listening })
    }
    if (verb === 'start') {
      stop()
      const [rate, buffer, margin] = more.map(Number)
      const step = buffer * Math.ceil(LEAST / buffer)
      run = { rate, step, margin, inputs: listening ? channels(more[3]) : [], outputs: channels(more[4]), at: 0, answered: 0, late: 0,
        heard: new Map(), from: performance.now() }
      answer(re, { rate, buffer, in: IN_DELAY, out: OUT_DELAY, ...(old ? {} : { gaps: true }) })
      return turn(run)
    }
    if (verb === 'margin' && run) run.margin = Number(more[0])
    else if (verb === 'stop' || verb === 'close') stop()
    else return answer(re, { error: 'This stand-in cannot do that' })
    answer(re)
  }
  return { message, stop, late: () => run?.late ?? 0 }
}

/** The same behind a WebSocket. Returns the server, listening on 127.0.0.1. */
export function serveDriver(port = 47813, options) {
  const server = createServer((_, response) => response.writeHead(426).end())
  server.on('upgrade', (request, socket) => {
    const accept = createHash('sha1').update(request.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
    socket.setNoDelay(true)
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
    const driver = madeUpDriver((data) => socket.write(typeof data === 'string' ? packed(Buffer.from(data), 1) : packed(data, 2)), options)
    socket.on('data', unpacker(driver.message, () => socket.end()))
    socket.on('error', () => {})
    socket.on('close', driver.stop)
  })
  return server.listen(port, '127.0.0.1')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  serveDriver().on('error', (error) => { console.error(error.code === 'EADDRINUSE' ? 'The companion is running. Close it first.' : error.message); process.exit(1) })
    .on('listening', () => console.log('A made-up driver waits for the page. Ctrl+C ends it.'))
}
