// The driver owns the clock. Only the worker sees the packets, including the inputs.
import { connectCompanion } from './companion.js'

const HEAD = 48, BLOCK = 128
// A gap in the inputs longer than this many seconds is no gap any more.
const LONGEST_GAP = 10
const channels = count => Array.from({ length: count }, () => new Float32Array(BLOCK))
const packetFrames = buffer => buffer * Math.ceil(BLOCK / buffer)
// While the engine starts, no block can be answered. The companion tells of these up to a second later, and they say nothing about the margin.
const START_MS = 1500
const list = numbers => numbers.join(',') || '-'

// Two late answers in ten seconds buy one buffer more for the rest of this run.
export function driverMargin(rate, buffer) {
  const max = Math.floor(rate * 0.04)
  // The driver has advanced by a packet already. A partial final block needs the next packet too.
  const step = packetFrames(buffer)
  const least = step % BLOCK ? 2 * step : step
  if (least > max) throw Error('Choose a smaller driver buffer to fit the 40 ms margin.')
  let previous = -Infinity
  return {
    frames: Math.max(least, Math.ceil(rate * 0.008)),
    late(count, now) {
      if (count < 2 && now - previous > 10000) {
        previous = now
        return
      }
      previous = -Infinity
      if (this.frames >= max) return
      this.frames = Math.min(max, this.frames + buffer)
      return this.frames
    },
  }
}

// Give exactly the same blocks to both processors. A packet need not end on a block boundary.
// If it doesn't, finish the packet with the next inputs before sending it back.
function renderDriver({ rate, buffer, inputs, outputs }, preview) {
  const step = packetFrames(buffer)
  const input = channels(inputs.length)
  const main = channels(2), song = channels(32), second = channels(2)
  const engineIn = [input], engineOut = [main, song, second]
  const recorderIn = [input, song], recorderOut = [channels(1)]
  const bytes = new ArrayBuffer(HEAD + step * outputs.length * 4)
  const reply = new DataView(bytes), samples = new Float32Array(bytes, HEAD)
  reply.setUint32(0, 8, true)
  reply.setUint32(12, step, true)
  reply.setUint32(40, outputs.length, true)
  let engine, recorder, used = 0, written = 0, next = 0, tick = 0
  // What the companion says was lost, until the block after it arrives, and the frames of the last gap.
  let gap = null, lostFrom = 0, lostTo = 0
  const wasLost = (from, to) => from >= lostFrom && to <= lostTo
  const clock = { type: 'clock', frame: 0, time: 0 }

  function part(socket) {
    main[0].fill(0)
    main[1].fill(0)
    if (recorder) for (let i = 0; i < song.length; i++) song[i].fill(0)
    if (outputs.length > 2) { second[0].fill(0); second[1].fill(0) }
    if (engine && !engine.process(engineIn, engineOut)) engine = null
    // Pass the exact lost interval so non-128 buffers mark partial blocks accurately and keep intact song channels.
    if (recorder) {
      const missFrom = Math.max(currentFrame, lostFrom)
      const missTo = Math.min(currentFrame + BLOCK, lostTo)
      recorder.lost = missFrom < missTo ? [missFrom, missTo] : null
      recorderIn[0] = input
      if (!recorder.process(recorderIn, recorderOut)) recorder = null
      recorder && (recorder.lost = null)
    }
    preview?.mix(main[0], main[1])
    for (let i = 0; i < BLOCK; i++) {
      if (!written) reply.setFloat64(16, currentFrame + i, true)
      for (let c = 0; c < outputs.length; c++) {
        samples[c * step + written] = c < 2 ? main[c][i] : c < 4 ? second[c - 2][i] : 0
      }
      if (++written === step) {
        // Nobody waits for the answer to what was lost.
        const at = reply.getFloat64(16, true)
        if (!wasLost(at, at + step)) socket.send(bytes)
        written = 0
      }
    }
    globalThis.currentFrame += BLOCK
  }

  // The song goes on through the gap with silent inputs, so that all that follows is in time.
  function skip(to, socket) {
    lostFrom = next
    lostTo = to
    for (; next < to; next++) {
      for (let c = 0; c < input.length; c++) input[c][used] = 0
      if (++used === BLOCK) {
        part(socket)
        used = 0
      }
    }
  }

  return {
    node(name, processor) {
      if (name === 'bloodline-engine') engine = processor
      else recorder = processor
    },
    lost(at, frames) { gap = { at, to: at + frames } },
    block(data, socket) {
      // The socket gives a new ArrayBuffer. Read it in place with one view, keeping all sample buffers.
      const packet = new DataView(data)
      const at = data.byteLength < HEAD ? NaN : packet.getFloat64(16, true)
      const announced = gap?.at === next && gap.to === at && at % step === 0 && at - next <= LONGEST_GAP * rate
      gap = null
      if (data.byteLength !== HEAD + input.length * step * 4 || packet.getUint32(0, true) !== 7 ||
        packet.getUint32(12, true) !== step || (at !== next && !announced) || packet.getUint32(40, true) !== input.length) {
        throw Error('The driver sent an unexpected block of sound.')
      }
      if (at !== next) skip(at, socket)
      for (let i = 0; i < step; i++) {
        for (let c = 0; c < input.length; c++) input[c][used] = packet.getFloat32(HEAD + (c * step + i) * 4, true)
        if (++used === BLOCK) {
          part(socket)
          used = 0
        }
      }
      next += step
      if (currentFrame >= tick) {
        tick = currentFrame + rate / 30
        clock.frame = currentFrame
        clock.time = performance.timeOrigin + performance.now()
        postMessage(clock)
      }
    },
  }
}

const processors = new Map()
let nextPort, page, render, preview, ended = false, settled = Infinity

function gone(error) {
  if (ended) return
  ended = true
  page?.end()
  preview?.close()
  postMessage({ type: 'gone', why: error.message })
}

async function start({ key, url, id, rate, buffer, inputs, outputs, beside }) {
  globalThis.currentFrame = 0
  globalThis.sampleRate = rate
  globalThis.AudioWorkletProcessor = class { port = nextPort }
  globalThis.registerProcessor = (name, type) => processors.set(name, type)
  await Promise.all([import('./worklet.js'), import('./recorder-worklet.js')])
  // The preview bridge is optional on builds that have only the engine.
  const bridge = await import('./beside.js').catch(() => null)
  if (bridge) preview = new bridge.BesideMixer(beside, rate)
  let margin
  const onEvent = event => {
    if (event.event !== 'driver') return
    if (event.gone) return gone(Error(event.why || 'The driver stopped.'))
    if (event.reset) return postMessage({ type: 'reset' })
    if (event.lost > 0) return render?.lost(event.at, event.lost)
    if (margin && event.late > 0 && performance.now() > settled) {
      const frames = margin.late(event.late, performance.now())
      if (frames) page.driver(`margin ${frames}`).catch(gone)
      postMessage({ type: 'late', late: event.late, margin: margin.frames })
    }
  }
  page = await connectCompanion({
    key, url, Socket: WebSocket, onEvent, onClose: () => gone(Error('The connection to the driver ended.')),
    driverBlock(data, socket) {
      try { render.block(data, socket) } catch (error) { gone(error) }
    },
  })
  if (!page?.paired || !page.drivers) throw Error('The companion is not paired or does not offer drivers.')
  const device = await page.driver(`open ${id}`)
  if (!device.listening) inputs = []
  if (!device.rates.includes(rate) || !device.buffers.includes(buffer) ||
    inputs.some(i => i >= device.inputs.length) || outputs.some(i => i >= device.outputs.length)) {
    throw Error('These settings are not available on the driver.')
  }
  margin = driverMargin(rate, buffer)
  render = renderDriver({ rate, buffer, inputs, outputs }, preview)
  const info = await page.driver(`start ${rate} ${buffer} ${margin.frames} ${list(inputs)} ${list(outputs)}`)
  if (info.rate !== rate || info.buffer !== buffer) throw Error('The driver changed its rate or buffer size.')
  postMessage({ type: 'ready', info: { ...device, ...info, margin: margin.frames, late: 0,
    inputs: inputs.map(i => device.inputs[i]), outputs: outputs.map(i => device.outputs[i]) } })
}

if (typeof postMessage === 'function' && typeof document === 'undefined') globalThis.onmessage = ({ data }) => {
  if (data.type === 'start') return start(data).catch(gone)
  if (data.type === 'panel') return page.driver('panel').catch(gone)
  if (data.type === 'node') {
    try {
      nextPort = data.port
      const Processor = processors.get(data.name)
      render.node(data.name, new Processor(data.options))
      settled = performance.now() + START_MS
    } catch (error) {
      postMessage({ type: 'error', name: data.name, why: error.message })
    }
  }
}
