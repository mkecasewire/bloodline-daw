// The same module runs on the page (tile requests) and in a dedicated worker (analysis and colour).
import { alloc, breathe, instantiate } from './wasm.js'
import { workerFault } from './late.js'

// Light paper, then shades of the workbench blue. Every RGB channel darkens, so
// differences survive loss of hue and a greyscale printout.
const stops = [[237, 238, 238], [192, 211, 231], [115, 158, 204], [36, 87, 166], [17, 32, 58]]
/** 256 colours between some stops, as bytes and as one number each. */
export function scaleOf(stops) {
  const bytes = Array.from({ length: 256 }, (_, i) => {
    const at = (i / 255) * (stops.length - 1)
    const k = Math.min(stops.length - 2, Math.floor(at))
    return [...stops[k].map((x, j) => Math.round(x + (stops[k + 1][j] - x) * (at - k))), 255]
  })
  return { bytes, words: new Uint32Array(Uint8Array.from(bytes.flat()).buffer) }
}
const BLUES = scaleOf(stops)
// Only how loud it is, for a page that colours the picture itself.
const LEVELS = scaleOf([[0, 0, 0], [255, 255, 255]])
const DB_SCALE = 255 / 96

/** Copy a row-major strip into a tile, with high frequencies at the top and -96 to 0 dB visible. */
export function paintStrip(pixels, width, offset, levels, columns, rows, { bytes, words } = BLUES) {
  if ((pixels.byteOffset & 3) === 0) {
    const out32 = new Uint32Array(pixels.buffer, pixels.byteOffset, pixels.byteLength >>> 2)
    for (let row = 0; row < rows; row++) {
      let target = (rows - 1 - row) * width + offset
      let src = row * columns
      for (let x = 0; x < columns; x++, target++, src++) {
        const index = Math.round((levels[src] + 96) * DB_SCALE)
        out32[target] = words[!(index > 0) ? 0 : index >= 255 ? 255 : index]
      }
    }
    return
  }
  for (let row = 0; row < rows; row++) {
    let target = ((rows - 1 - row) * width + offset) * 4
    let src = row * columns
    for (let x = 0; x < columns; x++, target += 4, src++) {
      const index = Math.round((levels[src] + 96) * DB_SCALE)
      pixels.set(bytes[!(index > 0) ? 0 : index >= 255 ? 255 : index], target)
    }
  }
}

/**
 * One worker and a byte-limited cache per recording. Pass a compiled spectro.wasm and one
 * disposable Float32Array channel. With `plain` the tiles are grey, 0 for -96 dB and 255 for 0 dB. The worker takes ownership of its buffer.
 */
export function spectrogram({ module, samples, rate, bytes = 16 * 1024 * 1024, width = 64, plain = false,
  worker = new Worker(import.meta.url, { type: 'module' }), onError = console.error }) {
  const recent = new Map()
  let used = 0
  let queue = []
  let running = null
  let draw
  let closed = false

  function close() {
    closed = true
    worker.terminate()
    recent.clear()
    queue = []
    used = 0
    running = draw = null
  }

  function fail(error) {
    close()
    onError(error)
  }

  function next() {
    if (closed || running || !queue.length) return
    running = queue.shift()
    worker.postMessage({ type: 'tile', ...running })
  }

  worker.onerror = (event) => fail(Error(workerFault(event)))
  worker.onmessage = ({ data }) => {
    if (closed) return
    if (data.error) return fail(Error(data.error))
    const tile = running
    running = null
    if (data.pixels && !tile.cancelled) {
      const { pixels } = data
      if (pixels.byteLength <= bytes) {
        while (used + pixels.byteLength > bytes) {
          const oldest = recent.keys().next().value
          used -= recent.get(oldest).byteLength
          recent.delete(oldest)
        }
        recent.set(tile.key, pixels)
        used += pixels.byteLength
      }
      draw(tile.first, pixels)
    }
    next()
  }
  worker.postMessage({ type: 'open', module, samples, rate, plain }, [samples.buffer])

  return {
    /** Show [first, end) in global columns. Step is frames per pixel. Scale is 0 linear, 1 log or 2 mel. With `low` and `high` only these pitches, on a log scale. */
    show({ first, end, step, rows, scale, low, high }, render) {
      if (closed) return
      if (!Number.isInteger(first) || first < 0 || !Number.isInteger(end) || end <= first ||
          end > 0xffffffff || end - first > 65536 || !Number.isInteger(width) || width < 1 || width > 1024 ||
          !Number.isInteger(rows) || rows < 1 || rows > 16384 || !(step > 0 && Number.isFinite(step))) {
        throw RangeError('Invalid spectrogram view')
      }
      draw = render
      const middle = (first + end) / 2
      queue = []
      let keep = false
      for (let x = Math.floor(first / width) * width; x < end; x += width) {
        const key = [x, step, rows, scale, low, high].join('/')
        const pixels = recent.get(key)
        if (pixels) {
          recent.delete(key)
          recent.set(key, pixels)
          draw(x, pixels)
        } else if (key === running?.key && !running.cancelled) {
          keep = true
        } else {
          queue.push({ key, first: x, step, rows, scale, width, low, high })
        }
      }
      const distance = (tile) => Math.abs(tile.first + width / 2 - middle)
      queue.sort((a, b) => distance(a) - distance(b))
      if (running && !keep && !running.cancelled) {
        running.cancelled = true
        worker.postMessage({ type: 'cancel' })
      }
      next()
    },
    cachedBytes: () => used,
    close,
  }
}

/** Yield between strips so a scroll can interrupt a tile that is already being drawn. */
export async function renderTile(tile, read, cancelled, pause = breathe, scale = BLUES) {
  const { width, rows, step, first } = tile
  const pixels = new Uint8ClampedArray(width * rows * 4)
  const batch = Math.max(1, Math.min(16, Math.floor(65536 / step)))
  for (let offset = 0; offset < width; offset += batch) {
    if (cancelled()) return null
    const count = Math.min(batch, width - offset)
    paintStrip(pixels, width, offset, read(first + offset, count), count, rows, scale)
    if (offset + count < width) await pause()
  }
  return pixels
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  let x, plan, source, frames, rate, colours
  let cancelled = false
  self.onmessage = async ({ data }) => {
    try {
      if (data.type === 'open') {
        x = instantiate(data.module)
        plan = x.spectro_plan_open ? x.spectro_plan_open() : 0n
        frames = data.samples.length
        colours = data.plain ? LEVELS : BLUES
        rate = data.rate
        source = alloc(x, frames * 4)
        new Float32Array(x.memory.buffer, source, frames).set(data.samples)
      } else if (data.type === 'cancel') {
        cancelled = true
      } else {
        cancelled = false
        const { rows, width, scale, step, low, high } = data
        const size = rows * Math.min(width, 16) * 4
        const out = alloc(x, size)
        try {
          const pixels = await renderTile(data, (first, count) => {
            const drawn = high
              ? (plan ? x.spectro_plan_zoom(plan, source, frames, rate, 0, step, first, count, rows, low, high, out, count * rows)
                      : x.spectro_zoom(source, frames, rate, 0, step, first, count, rows, low, high, out, count * rows))
              : (plan ? x.spectro_plan_levels(plan, source, frames, rate, 0, step, first, count, rows, scale, out, count * rows)
                      : x.spectro_levels(source, frames, rate, 0, step, first, count, rows, scale, out, count * rows))
            if (!drawn) {
              throw Error('Unsupported spectrogram dimensions or sample rate')
            }
            return new Float32Array(x.memory.buffer, out, count * rows)
          }, () => cancelled, breathe, colours)
          self.postMessage({ pixels }, pixels ? [pixels.buffer] : [])
        } finally {
          x.blood_free(out, size)
        }
      }
    } catch (error) {
      self.postMessage({ error: error.message })
    }
  }
}
