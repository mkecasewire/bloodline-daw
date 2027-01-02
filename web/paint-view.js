// The spectrum in the panel "Remove a sound…" with the shapes over it. The app says what to show; see `app_paint_view`.
import { analyser } from './clip-spectrum.js'
import { scaleOf, spectrogram } from './spectrogram.js'
import { pull } from './wasm.js'

const TILE = 64
const HEAD = 17
// From dark to light, and from blue to yellow: everybody can tell these apart, whatever colours they see.
const SCALE = scaleOf([[9, 12, 26], [44, 78, 152], [104, 118, 146], [196, 172, 92], [255, 245, 184]])
// The shape in hand and the last one stand out from those before.
const INKS = ['#c8ccd2', '#ffffff', '#ffffff', '#ffffff']
const PAINT = 'rgba(255, 96, 128, 0.34)'
// The forms of a line of `app_paint_view`.
const [CLOSED, BOXES, BRUSH] = [1, 2, 3]
const ERASER = 3

/** Splits the numbers of the app into the view and its lines. */
export function readPaintView(words) {
  if (words.length < HEAD) return null
  const [clip, sample, offset, dur, left, top, width, height, from, span, low, high, steps, contrast, radius, x, y] = words
  const lines = []
  for (let at = HEAD; at + 3 <= words.length; ) {
    const count = words[at + 2]
    lines.push({ kind: words[at], form: words[at + 1], points: words.subarray(at + 3, at + 3 + 2 * count) })
    at += 3 + 2 * count
  }
  return { clip, sample, offset, dur, left, top, width, height, from, span, low, high, steps, contrast, brush: radius > 0 ? { radius, x, y } : null, lines }
}

/** Where the picture of one view lies in another, as `[x, y, width, height]`. Pitches are drawn by their logarithm. */
export function moved(old, now, width, height) {
  const tall = Math.log(now.high / now.low)
  const y = Math.log(now.high / old.high) / tall * height
  return [(old.from - now.from) / now.span * width, y, old.span / now.span * width, Math.log(old.high / old.low) / tall * height]
}

/** What becomes of the 256 levels with a contrast from 0 to 100. The middle stays, and 50 shows them as they are. Less brings out quiet sounds. */
export function contrasted(contrast, scale = SCALE) {
  const gain = 2 ** ((contrast - 50) / 40)
  return Uint32Array.from({ length: 256 }, (_, i) => scale.words[Math.round(Math.min(255, Math.max(0, (i - 128) * gain + 128)))])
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
  // How loud each pixel of `picture` is. Its colours follow from that and the contrast.
  const levels = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
  // The shapes that are done, so that the circle of the brush moves without drawing them again.
  const done = { canvas: document.createElement('canvas'), key: '' }
  const spare = document.createElement('canvas')
  let table = contrasted(50)
  let current // the clip on show
  let shown // the view that `picture` has
  let seen = ''

  function close() {
    current?.worker?.close()
    current = shown = null
    seen = done.key = ''
    picture.hidden = shapes.hidden = true
  }

  function place(canvas, view, scale) {
    Object.assign(canvas.style, { left: view.left + 'px', top: view.top + 'px', width: view.width + 'px', height: view.height + 'px' })
    const [w, h] = [Math.round(view.width * scale), Math.round(view.height * scale)]
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h })
    canvas.hidden = false
  }

  function colour(x = 0, wide = levels.canvas.width) {
    const image = levels.getImageData(x, 0, wide, levels.canvas.height)
    const words = new Uint32Array(image.data.buffer)
    for (let i = 0; i < words.length; i++) words[i] = table[words[i] & 255]
    picture.getContext('2d').putImageData(image, x, 0)
  }

  // What is on show already moves at once; the sharp picture follows tile by tile.
  function draw(view, again) {
    const mine = current
    place(picture, view, 1)
    const { width, height } = picture
    const old = shown && !again && levels.canvas.width > 1 ? new OffscreenCanvas(levels.canvas.width, levels.canvas.height) : null
    old?.getContext('2d').drawImage(levels.canvas, 0, 0)
    if (!shown || levels.canvas.width !== width || levels.canvas.height !== height) Object.assign(levels.canvas, { width, height })
    if (old) {
      levels.clearRect(0, 0, width, height)
      levels.drawImage(old, ...moved(shown, view, width, height))
    }
    shown = view
    colour()
    if (!mine.worker) return
    const step = view.span * mine.rate / width
    const first = Math.max(0, Math.round(view.from * mine.rate / step))
    mine.worker.show({ first, end: first + width, step, rows: height, scale: 1, low: view.low, high: Math.min(view.high, mine.rate / 2) }, (x, pixels) => {
      if (mine !== current) return
      levels.putImageData(new ImageData(pixels, TILE, height), x - first, 0)
      const from = Math.max(0, x - first)
      const wide = Math.min(width, x - first + TILE) - from
      if (wide > 0) colour(from, wide)
    })
  }

  function sharp(canvas, view) {
    const [w, h] = [Math.round(view.width * devicePixelRatio), Math.round(view.height * devicePixelRatio)]
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h })
    const ctx = canvas.getContext('2d')
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0)
    ctx.clearRect(0, 0, view.width, view.height)
    ctx.lineJoin = ctx.lineCap = 'round'
    return ctx
  }

  // Light on dark can be seen on quiet and on loud places.
  function edge(ctx, ink) {
    for (const [style, wide] of [['#000000', 4], [ink, 1.75]]) {
      ctx.strokeStyle = style
      ctx.lineWidth = wide
      ctx.stroke()
    }
  }

  function line(ctx, view, { kind, form, points }) {
    if (!points.length) return
    const ink = INKS[kind]
    if (form === BOXES) {
      // Only the edge around all boxes counts, so what lies inside is taken out again.
      const own = sharp(spare, view)
      own.beginPath()
      for (let i = 0; i < points.length; i += 4) own.rect(points[i], points[i + 1], points[i + 2] - points[i], points[i + 3] - points[i + 1])
      edge(own, ink)
      own.globalCompositeOperation = 'destination-out'
      own.fillStyle = '#000000'
      own.fill()
      own.globalCompositeOperation = 'source-over'
      own.fillStyle = PAINT
      own.fill()
      ctx.drawImage(spare, 0, 0, view.width, view.height)
      return
    }
    ctx.beginPath()
    for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1])
    if (form === BRUSH) {
      if (points.length === 2) ctx.lineTo(points[0] + 0.01, points[1])
      ctx.strokeStyle = kind === ERASER ? 'rgba(255, 255, 255, 0.4)' : PAINT
      ctx.lineWidth = 2 * (view.brush?.radius ?? 1)
      ctx.stroke()
      return
    }
    if (points.length === 2) ctx.arc(points[0], points[1], 4, 0, 2 * Math.PI)
    if (form === CLOSED) {
      ctx.closePath()
      ctx.fillStyle = PAINT
      ctx.fill()
    }
    edge(ctx, ink)
  }

  function outline(view) {
    place(shapes, view, devicePixelRatio)
    const made = view.lines.filter((l) => l.kind < 2)
    const key = [view.width, view.height, devicePixelRatio, ...made.map((l) => [l.kind, l.form, l.points].join())].join()
    if (key !== done.key) {
      done.key = key
      const ctx = sharp(done.canvas, view)
      for (const l of made) line(ctx, view, l)
    }
    const ctx = sharp(shapes, view)
    if (made.length) ctx.drawImage(done.canvas, 0, 0, view.width, view.height)
    for (const l of view.lines) if (l.kind >= 2) line(ctx, view, l)
    if (view.brush) {
      ctx.beginPath()
      ctx.arc(view.brush.x, view.brush.y, view.brush.radius, 0, 2 * Math.PI)
      edge(ctx, '#ffffff')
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
      mine.worker = spectrogram({ module, samples, rate, width: TILE, plain: true, onError: failed })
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
      const { left, top, width, height, from, span, low, high, contrast } = view
      if (contrast !== current.contrast) {
        current.contrast = contrast
        table = contrasted(contrast)
        if (shown) colour()
      }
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
