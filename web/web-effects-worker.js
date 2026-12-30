// One check or one render per disposable worker. The caller ends it on completion, cancellation or timeout.
import { checkAudio, compilePlugin, pluginMath } from './web-effects.js'

const BLOCK = 128
const PAGE = 65536

function render(job) {
  const { module, entry, channels, rate, offset, dur, settings = {} } = job
  checkAudio(entry, { channels, rate, offset, dur, settings })
  postMessage({ progress: 0 })

  const x = new WebAssembly.Instance(module, { __proto__: null, env: pluginMath }).exports
  const state = x.memory.buffer
  const count = channels.length
  if (x.getNumInputs(0) !== count || x.getNumOutputs(0) !== count) {
    throw Error('The effect channel count does not match the recording.')
  }
  x.init(0, rate)
  for (const control of entry.settings) {
    const value = Object.hasOwn(settings, control.name) ? settings[control.name] : control.default
    x.setParamValue(0, control.index, value)
  }
  if (x.memory.buffer !== state) throw Error('The effect changed its memory during setup.')

  // Faust's state starts at zero. Keep the pointer tables and planar buffers together on one new page.
  const base = x.memory.grow(1) * PAGE
  const memory = x.memory.buffer
  const pointers = new Uint32Array(memory, base, count * 2)
  const planes = Array.from(pointers, (_, i) => {
    const address = base + 16 + i * BLOCK * 4
    pointers[i] = address
    return new Float32Array(memory, address, BLOCK)
  })

  const frames = channels[0].length
  const total = frames + Math.round(entry.tail * rate)
  const result = channels.map(() => new Float32Array(total))
  for (let at = 0; at < total; at += BLOCK) {
    const n = Math.min(BLOCK, total - at)
    for (let c = 0; c < count; c++) {
      // Feed silence after the recording so delays and reverbs can ring out.
      for (let i = 0; i < n; i++) {
        const sample = at + i < frames ? channels[c][at + i] : 0
        if (!Number.isFinite(sample)) throw Error('The recording contains a non-finite sample.')
        planes[c][i] = sample
      }
      planes[c].fill(0, n)
      planes[count + c].fill(0)
    }
    x.compute(0, n, base, base + count * 4)
    if (x.memory.buffer !== memory) throw Error('The effect changed its memory while processing audio.')
    // Never use a pointer supplied by the effect to locate a result.
    for (let i = 0; i < planes.length; i++) {
      if (pointers[i] !== planes[i].byteOffset) throw Error('The effect changed its audio pointers.')
    }
    for (let c = 0; c < count; c++) {
      const out = planes[count + c]
      for (let i = 0; i < n; i++) {
        const sample = out[i]
        if (!Number.isFinite(sample)) throw Error('The effect returned a non-finite sample.')
        if (Math.abs(sample) > 16) throw Error('The effect output was too loud.')
        result[c][at + i] = sample
      }
    }
    if (at + n < total && (at + n) % (BLOCK * 256) === 0) postMessage({ progress: (at + n) / total })
  }
  const whole = offset === 0 && dur === frames / rate
  postMessage({ channels: result, offset, dur: whole ? total / rate : dur }, result.map(c => c.buffer))
}

globalThis.onmessage = async ({ data }) => {
  try {
    if (data.bytes !== undefined) postMessage({ module: await compilePlugin(data.bytes, data.entry) })
    else render(data)
  } catch (error) {
    if (error instanceof WebAssembly.RuntimeError) postMessage({ error: 'The effect stopped with a WebAssembly trap.' })
    else if (error instanceof RangeError) postMessage({ error: 'There is not enough memory to run this effect.' })
    else postMessage({ error: error.message || 'The effect failed.' })
  }
}
