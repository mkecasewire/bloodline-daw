// The worker owns the wasm instance and the output. Only one input piece is in flight.
import { alloc, CHUNK, instantiate, lend, pull } from './wasm.js'
import { fetchPart } from './late.js'

function rows(words, start, width) {
  const result = []
  for (let i = start; i < words.length; i += width) result.push(Array.from(words.subarray(i, i + width)))
  return result
}

function analyse(x, { kind, rate, channels, frames }) {
  const handle = x.listen_open(kind, rate, channels, frames)
  if (!handle) throw Error('Unsupported recording or analysis length')
  let at = 0
  return (input) => {
    if (input) {
      if (!lend(x, input, (...args) => x.listen_feed(handle, ...args))) throw Error('Invalid audio samples')
      at += input[0].length
    }
    // Finishing takes a moment too.
    const length = Math.min(CHUNK, frames - at)
    postMessage({ start: at, length, progress: 0.9 * at / frames })
    if (length) return
    const words = pull(x, Float64Array, (p, n) => x.listen_finish(handle, p, n))
    x.listen_close(handle)
    if (!words.length) throw Error('Could not finish analysis')
    const result = kind === 0
      ? {
          key: words[1] < 0 ? null : Array.from(words.subarray(1, 4)),
          runnerUp: words[4] < 0 ? null : Array.from(words.subarray(4, 7)),
          chords: rows(words, 7, 4),
        }
      : kind === 4
        ? {
            start: words[1] ?? 0,
            pitch: words[2] > 0 ? { hz: words[2], key: words[3], cents: words[4] } : null,
            loops: rows(words, 5, 4),
          }
        : kind === 5 ? Array.from(words.subarray(1)) : rows(words, 1, kind === 1 || kind === 6 ? 5 : 3)
    postMessage({ result })
  }
}

function separate(x, { method, rate, channels, frames }) {
  const handle = x.parts_open(method, rate, channels, frames)
  if (!handle) throw Error('Unsupported separation settings')
  const result = Array.from({ length: method === 3 ? 4 : method === 0 ? 3 : 2 }, () => ({
    rate, channels: Array.from({ length: channels }, () => new Float32Array(frames)),
  }))
  let at = 0
  return (input) => {
    if (input) {
      const count = lend(x, input, (...args) => x.parts_feed(handle, ...args))
      if (!count || at + count > frames) throw Error('Invalid separation input')
      const ptr = alloc(x, count * 4)
      try {
        for (let part = 0; part < result.length; part++) {
          for (let channel = 0; channel < channels; channel++) {
            if (!x.parts_read(handle, part, channel, ptr, count)) throw Error('Could not read separated audio')
            result[part].channels[channel].set(new Float32Array(x.memory.buffer, ptr, count), at)
          }
        }
      } finally {
        x.blood_free(ptr, count * 4)
      }
      at += count
    }
    if (at === frames) {
      x.parts_close(handle)
      postMessage({ result }, result.flatMap((part) => part.channels.map((c) => c.buffer)))
      return
    }
    // Input requests include overlapping context. Outputs are consecutive.
    const start = x.parts_start(handle)
    const length = x.parts_length(handle)
    if (!length || start + length > frames) throw Error('Invalid separation request')
    postMessage({ start, length, progress: at / frames })
  }
}

let step
globalThis.onmessage = async ({ data }) => {
  try {
    if (!step) {
      const response = await fetchPart(new URL('./listen.wasm', import.meta.url))
      if (!response.ok) throw Error('Could not load listen.wasm')
      const x = instantiate(await WebAssembly.compile(await response.arrayBuffer()))
      step = data.kind === 3 ? separate(x, data) : analyse(x, data)
      step()
    } else {
      if (data.length === 1) data.push(new Float32Array(0))
      step(data)
    }
  } catch (error) {
    postMessage({ error: error.message || 'Analysis failed' })
  }
}
