// Lines up recordings of the same moment away from the page.
import { instantiate, lend } from './wasm.js'
import { fetchPart } from './late.js'

const empty = new Float32Array(0)

function sliceChannel(channel, rate, offset, dur) {
  if (offset == null && dur == null) return channel
  const start = Math.max(0, Math.round((offset ?? 0) * rate))
  const end = dur == null ? channel.length : Math.min(channel.length, start + Math.max(0, Math.round(dur * rate)))
  return start >= channel.length ? empty : channel.subarray(start, end)
}

function channelsOf(clip) {
  const [left = empty, right = empty] = clip?.channels ?? []
  return [
    sliceChannel(left, clip.rate, clip.offset, clip.dur),
    right.length ? sliceChannel(right, clip.rate, clip.offset, clip.dur) : empty,
  ]
}

/**
 * Finds where `target` starts relative to `ref` using `align.wasm`.
 * Both clips carry `{ rate, channels }` (and optional `offset`, `dur` in seconds).
 * Returns `{ ok: true, offsetS, confidence, flipped }` on a match, or `{ ok: false }` (with `reason` on rate/invalid,
 * and `several` if it fits equally well in more than one place).
 */
export function lineUpPair(x, ref, target) {
  if (!ref || !target || !Number.isFinite(ref.rate) || !Number.isFinite(target.rate)) {
    return { ok: false, reason: 'invalid' }
  }
  if (ref.rate !== target.rate) {
    return { ok: false, reason: 'rate' }
  }
  const [left, right] = channelsOf(ref)
  const [secondLeft, secondRight] = channelsOf(target)
  const out = new Float64Array(4)
  return lend(x, [left, right, secondLeft, secondRight, out], (lPtr, lLen, rPtr, rLen, slPtr, slLen, srPtr, srLen, outPtr, outLen) => {
    const wrote = x.align_line_up(lPtr, lLen, rPtr, rLen, slPtr, slLen, srPtr, srLen, ref.rate, outPtr, outLen)
    if (wrote === 1) return { ok: false, several: true }
    if (wrote !== 4) return { ok: false }
    const [offset, , confidence, flipped] = new Float64Array(x.memory.buffer, outPtr, 4)
    if (!Number.isFinite(offset) || !Number.isFinite(confidence)) return { ok: false }
    return {
      ok: true,
      offsetS: offset / ref.rate,
      confidence,
      flipped: flipped !== 0,
    }
  })
}

async function load(url) {
  const response = await fetchPart(url ?? new URL('./align.wasm', import.meta.url))
  if (!response.ok) throw Error(`align.wasm could not be loaded (${response.status})`)
  return instantiate(await WebAssembly.compile(await response.arrayBuffer()))
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  let align
  let alignUrl
  let last = Promise.resolve()

  async function run(data) {
    try {
      if (data.wasmUrl && data.wasmUrl !== alignUrl) {
        alignUrl = data.wasmUrl
        align = await load(alignUrl)
      }
      if (!data.ref || !Array.isArray(data.targets)) return
      align ??= await load(alignUrl)
      const { ref, targets } = data
      const results = []
      for (let i = 0; i < targets.length; i++) {
        const target = targets[i]
        const match = lineUpPair(align, ref, target)
        results.push({ id: target.id, ...match })
        postMessage({ progress: (i + 1) / targets.length })
      }
      postMessage({ done: true, results })
    } catch (error) {
      postMessage({ error: error.message })
    }
  }

  onmessage = ({ data }) => { last = last.then(() => run(data)) }
}
