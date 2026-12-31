// The clip detail has one tiled worker at a time. Only the selected source window leaves this page's thread.
import { paintStrip, spectrogram } from './spectrogram.js'
import { pull } from './wasm.js'
import { fetchPart } from './late.js'

const TILE = 64

// Use the worker's actual palette for the approximate dB reading, without copying a second plane of floats.
const db = Float32Array.from({ length: 256 }, (_, i) => (i - 255) * 96 / 255)
const rgba = new Uint8ClampedArray(256 * 4)
paintStrip(rgba, 256, 0, db, 256, 1)
const palette = new Map(Array.from(new Uint32Array(rgba.buffer), (colour, i) => [colour, Math.round(db[i])]))

let compiled
export async function analyser() {
  try {
    compiled ??= fetchPart(new URL('./spectro.wasm', import.meta.url)).then(async (response) => {
      if (!response.ok) throw Error('Could not load the spectrogram analyser.')
      return WebAssembly.compile(await response.arrayBuffer())
    })
    return await compiled
  } catch (error) {
    compiled = null
    throw error
  }
}

/** Follow the same selection, trims and geometry as the waveform, even if only the view changed. */
export function clipSpectrum(surface, store, report) {
  const canvas = surface.querySelector('#clip-spectrum')
  const hint = surface.querySelector('#spectrum-reading')
  const ctx = canvas.getContext('2d')
  const tiles = new Map()
  let current
  let pointer

  function reading() {
    hint.hidden = true
    if (!pointer || canvas.hidden || !current?.worker) return
    const x = Math.floor((pointer.x - current.left) * canvas.width / current.width)
    const y = Math.floor((pointer.y - current.top) * canvas.height / current.height)
    if (x < 0 || x >= canvas.width || y < 0 || y >= canvas.height) return
    const pixels = tiles.get(x - x % TILE)
    if (!pixels) return
    const level = palette.get(pixels[y * TILE + x % TILE])
    const hz = 20 * (current.rate / 40) ** (1 - (y + 0.5) / canvas.height)
    const value = level === -96 ? '≤ −96' : level === 0 ? '≥ 0' : '≈ ' + level
    hint.textContent = Math.round(hz) + ' Hz   ·   ' + value + ' dBFS   ·   Channel 1'
    hint.hidden = false
  }

  surface.addEventListener('pointermove', (event) => {
    if (!current) return
    const rect = surface.getBoundingClientRect()
    const scale = surface.offsetWidth / rect.width
    pointer = { x: (event.clientX - rect.left) * scale, y: (event.clientY - rect.top) * scale }
    reading()
  })
  surface.addEventListener('pointerleave', () => { pointer = null; reading() })

  function place(view) {
    const { left, top, width, height } = view
    Object.assign(canvas.style, {
      left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px',
    })
    canvas.width = Math.min(65536, Math.ceil(width))
    canvas.height = Math.ceil(height)
    tiles.clear()
    canvas.hidden = false
    hint.hidden = true
    if (!view.worker) return
    const rows = canvas.height
    view.worker.show({ first: 0, end: canvas.width, step: view.frames / canvas.width, rows, scale: 1 }, (x, pixels) => {
      if (view !== current) return
      tiles.set(x, new Uint32Array(pixels.buffer))
      ctx.putImageData(new ImageData(pixels, TILE, rows), x, 0)
      reading()
    })
  }

  async function open(view) {
    function failed(error) {
      if (view !== current) return
      canvas.hidden = hint.hidden = true
      report('Cannot show frequencies: ' + error.message)
    }
    try {
      const [module, audio] = await Promise.all([analyser(), store.sample(view.sample)])
      if (view !== current) return
      if (!audio) throw Error('The recording is missing from storage.')
      const { channels, rate } = audio
      // Never transfer a buffer borrowed from the project, or analyse sound beyond the trim.
      const from = Math.round(view.offset * rate)
      const samples = channels[0].slice(from, from + Math.round(view.duration * rate))
      if (!samples.length) throw Error('The clip has no audio in this range.')
      view.rate = rate
      view.frames = samples.length
      view.worker = spectrogram({ module, samples, rate, width: TILE, onError: failed })
      place(view)
    } catch (error) {
      failed(error)
    }
  }

  return ({ exports: x, handle }) => {
    const [clip, sample, offset, duration, left, top, width, height] =
      pull(x, Float64Array, (p, n) => x.app_spectrum(handle, p, n))
    if (current && (clip !== current.clip || sample !== current.sample ||
        offset !== current.offset || duration !== current.duration)) {
      clearTimeout(current.timer)
      current.worker?.close()
      current = null
      tiles.clear()
      canvas.hidden = hint.hidden = true
    }
    if (!clip) return
    const bounds = { left, top, width, height }
    if (!current) {
      const view = { clip, sample, offset, duration, ...bounds }
      current = view
      place(view)
      // Let a trim or a burst of clip selections settle before copying audio.
      view.timer = setTimeout(() => open(view), 60)
    } else if (left !== current.left || top !== current.top || width !== current.width || height !== current.height) {
      place(Object.assign(current, bounds))
    }
  }
}
