// The spectrum in the panel "Remove a sound…" with the shapes over it. The app says what to show; see `app_paint_view`.
import { analyser } from './clip-spectrum.js'
import { spectrogram } from './spectrogram.js'
import { pull } from './wasm.js'

const TILE = 64
const HEAD = 13
// The shape in hand and the last one stand out from those before.
const INKS = ['#7a4a00', '#a3152a', '#a3152a']

/** Splits the numbers of the app into the view and its lines. */
export function readPaintView(words) {
  if (words.length < HEAD) return null
  const [clip, sample, offset, dur, left, top, width, height, from, span, low, high, steps] = words
  const lines = []
  for (let at = HEAD; at + 3 <= words.length; ) {
    const count = words[at + 2]
    lines.push({ kind: words[at], closed: words[at + 1] === 1, points: words.subarray(at + 3, at + 3 + 2 * count) })
    at += 3 + 2 * count
  }
  return { clip, sample, offset, dur, left, top, width, height, from, span, low, high, steps, lines }
}

/** Where the picture of one view lies in another, as `[x, y, width, height]`. Pitches are drawn by their logarithm. */
export function moved(old, now, width, height) {
  const tall = Math.log(now.high / now.low)
  const y = Math.log(now.high / old.high) / tall * height
  return [(old.from - now.from) / now.span * width, y, old.span / now.span * width, Math.log(old.high / old.low) / tall * height]
}

function mono([left, right], from, to) {
  const out = left.slice(from, to)
  if (right) for (let i = 0; i < out.length; i++) out[i] = (out[i] + right[from + i]) / 2
  return out
}

/** `result()` gives the audio of the clip as it would become, or nothing while there is none. */
export function paintView(surface, store, result, report) {
  const layer = (id) => {
    const canvas = document.createElement('canvas')
    canvas.id = id
    canvas.hidden = true
    canvas.setAttribute('aria-hidden', 'true')
    canvas.dataset.ownSize = '' // or the app gives it the size of the window
    surface.append(canvas)
    return canvas
  }
  const picture = layer('paint-spectrum')
  const shapes = layer('paint-shapes')
  let current // the clip on show
  let shown // the view that `picture` has
  let seen = ''

  function close() {
    current?.worker?.close()
    current = shown = null
    seen = ''
    picture.hidden = shapes.hidden = true
  }

  function place(canvas, view, scale) {
    Object.assign(canvas.style, { left: view.left + 'px', top: view.top + 'px', width: view.width + 'px', height: view.height + 'px' })
    const [w, h] = [Math.round(view.width * scale), Math.round(view.height * scale)]
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h })
    canvas.hidden = false
  }

  // What is on show already moves at once; the sharp picture follows tile by tile.
  function draw(view, again) {
    const mine = current
    const ctx = picture.getContext('2d')
    if (shown && !again) {
      const old = new OffscreenCanvas(picture.width, picture.height)
      old.getContext('2d').drawImage(picture, 0, 0)
      place(picture, view, 1)
      ctx.clearRect(0, 0, picture.width, picture.height)
      ctx.drawImage(old, ...moved(shown, view, picture.width, picture.height))
    } else place(picture, view, 1)
    shown = view
    if (!mine.worker) return
    const step = view.span * mine.rate / picture.width
    const first = Math.max(0, Math.round(view.from * mine.rate / step))
    const rows = picture.height
    mine.worker.show({ first, end: first + picture.width, step, rows, scale: 1, low: view.low, high: Math.min(view.high, mine.rate / 2) }, (x, pixels) => {
      if (mine === current) ctx.putImageData(new ImageData(pixels, TILE, rows), x - first, 0)
    })
  }

  function outline(view) {
    place(shapes, view, devicePixelRatio)
    const ctx = shapes.getContext('2d')
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0)
    ctx.clearRect(0, 0, view.width, view.height)
    ctx.lineJoin = 'round'
    for (const { kind, closed, points } of view.lines) {
      if (!points.length) continue
      ctx.beginPath()
      for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1])
      if (points.length === 2) ctx.arc(points[0], points[1], 4, 0, 2 * Math.PI)
      if (closed) ctx.closePath()
      // Light under dark can be seen on quiet and on loud places.
      for (const [ink, wide] of [['#ffffff', 4], [INKS[kind], 1.75]]) {
        ctx.strokeStyle = ink
        ctx.lineWidth = wide
        ctx.stroke()
      }
    }
  }

  async function open(mine, audio) {
    const failed = (error) => {
      if (mine === current) report('Cannot show frequencies: ' + error.message)
    }
    try {
      const [module, { rate, channels, offset, dur }] = await Promise.all([analyser(), audio])
      if (mine !== current || mine.audio !== audio) return
      const from = Math.round(offset * rate)
      const samples = mono(channels, from, Math.min(channels[0].length, from + Math.ceil(dur * rate)))
      mine.worker?.close()
      mine.rate = rate
      mine.worker = spectrogram({ module, samples, rate, width: TILE, onError: failed })
      draw(shown, true)
    } catch (error) {
      failed(error)
    }
  }

  async function original({ sample, offset, dur }) {
    const audio = await store.sample(sample)
    if (!audio) throw Error('the recording is missing from storage')
    return { ...audio, offset, dur }
  }

  return ({ exports: x, handle }) => {
    const words = pull(x, Float64Array, (p, n) => x.app_paint_view(handle, p, n))
    const view = readPaintView(words)
    if (!view) {
      if (current) close()
      return
    }
    if (current && (current.clip !== view.clip || current.sample !== view.sample)) close()
    current ??= { clip: view.clip, sample: view.sample }
    // While the next result is being made, the last one stays on show.
    const after = view.steps ? result() : null
    const from = after ?? (view.steps ? current.from : view.sample)
    const key = words.join()
    if (key !== seen) {
      seen = key
      const { left, top, width, height, from, span, low, high } = view
      if (!shown || [left, top, width, height, from, span, low, high].some((v, i) => v !== [shown.left, shown.top, shown.width, shown.height, shown.from, shown.span, shown.low, shown.high][i])) draw(view)
      outline(view)
    }
    if (from !== current.from) {
      current.from = from
      current.audio = after ?? original(view)
      open(current, current.audio)
    }
  }
}
