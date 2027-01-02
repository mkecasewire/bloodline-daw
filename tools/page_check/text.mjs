// Finds every text on the page with its place, colour and background, and what is wrong with it.

/** Runs in the page before anything else. Notes each text painted on a canvas, and forgets those that something covers. */
export function watchText() {
  const proto = CanvasRenderingContext2D.prototype
  const clips = new WeakMap()
  const state = (ink) => clips.get(ink) ?? clips.set(ink, { clip: null, stack: [], path: null, part: false }).get(ink)
  const meet = (a, b) => (!a ? b : [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])])
  // A rectangle in pixels of the canvas.
  const place = (ink, x, y, w, h) => {
    const m = ink.getTransform()
    return [m.a * x + m.e, m.d * y + m.f, m.a * (x + w) + m.e, m.d * (y + h) + m.f]
  }
  const layer = (canvas) => [...document.querySelectorAll('canvas')].indexOf(canvas)
  const within = (r, s) => {
    const w = Math.min(r[2], s[2]) - Math.max(r[0], s[0]), h = Math.min(r[3], s[3]) - Math.max(r[1], s[1])
    return w > 0 && h > 0 ? (w * h) / ((r[2] - r[0]) * (r[3] - r[1])) : 0
  }
  const watched = (window.watchedText = { runs: [], hide: false })
  // A solid area hides the text below it, and so does the shade behind a dialog, which is not to be read then.
  const cover = (ink, rect, colour) => {
    // Waveforms are thousands of narrow areas.
    if (rect[2] - rect[0] < 8 || rect[3] - rect[1] < 5) return
    if (typeof colour !== 'string' || state(ink).part) return
    const alpha = Number(/^rgba\(.*,\s*([\d.]+)\)$/.exec(colour)?.[1] ?? 1)
    const whole = within([0, 0, ink.canvas.width, ink.canvas.height], rect) > 0.98
    if (alpha < 1 && !(whole && alpha > 0.05)) return
    const at = layer(ink.canvas)
    // What lies half behind a panel is not to be read either.
    watched.runs = watched.runs.filter((r) => r.layer > at || within(r.shown, rect) < 0.05)
  }
  const wrap = (name, before) => {
    const old = proto[name]
    proto[name] = function (...args) {
      if (before(this, args) === false) return undefined
      return old.apply(this, args)
    }
  }
  wrap('save', (ink) => { const s = state(ink); s.stack.push([s.clip, s.part]) })
  wrap('restore', (ink) => { const s = state(ink); if (s.stack.length) [s.clip, s.part] = s.stack.pop() })
  wrap('beginPath', (ink) => { state(ink).path = null })
  for (const name of ['rect', 'roundRect']) wrap(name, (ink, a) => { state(ink).path = place(ink, ...a) })
  wrap('clip', (ink) => { const s = state(ink); if (s.path) s.clip = meet(s.clip, s.path) })
  wrap('clearRect', (ink, a) => {
    const s = state(ink), { width, height } = ink.canvas
    // To clear all within a clip begins to paint a part of the page again, such as level bars that move. What is noted of the whole page
    // stays true then: the edge of that part cuts no text, and a panel on the canvas above still covers what it did.
    if (s.clip && within([0, 0, width, height], place(ink, ...a)) > 0.98 && within([0, 0, width, height], s.clip) < 0.98) s.part = true
    if (s.part) return
    const at = layer(ink.canvas), rect = meet(s.clip, place(ink, ...a))
    watched.runs = watched.runs.filter((r) => r.layer !== at || within(r.shown, rect) < 0.5)
  })
  wrap('fillRect', (ink, a) => cover(ink, meet(state(ink).clip, place(ink, ...a)), ink.fillStyle))
  wrap('fill', (ink) => { const s = state(ink); if (s.path) cover(ink, meet(s.clip, s.path), ink.fillStyle) })
  wrap('fillText', (ink, [text, x, y]) => {
    if (watched.hide) return false
    if (state(ink).part) return true
    const m = ink.measureText(text)
    const [w, h] = [m.actualBoundingBoxLeft + m.actualBoundingBoxRight, m.actualBoundingBoxAscent + m.actualBoundingBoxDescent]
    if (!text.trim() || !(w > 0 && h > 0)) return true
    const full = place(ink, x - m.actualBoundingBoxLeft, y - m.actualBoundingBoxAscent, w, h)
    const own = state(ink).clip ?? [-1e6, -1e6, 1e6, 1e6]
    // A left-aligned J can extend before its origin. A clip that starts right at
    // the origin takes only the overhang. A clip further in still loses letters.
    if (ink.textAlign === 'left' && m.actualBoundingBoxLeft > 0) {
      const origin = place(ink, x, y, 0, 0)[0]
      if (Math.abs(own[0] - origin) < 0.01) full[0] = origin
    }
    const wanted = meet(own, full), shown = meet([0, 0, ink.canvas.width, ink.canvas.height], wanted)
    if (!(wanted[2] - wanted[0] > 1 && wanted[3] - wanted[1] > 1)) return true
    // A list or a lane may end within a line. The box of the text itself may not.
    const box = state(ink).clip && state(ink).path
    const cut = !!box && box[3] - box[1] < 1.7 * (full[3] - full[1]) + 4 && (full[1] < box[1] - 1.5 || full[3] > box[3] + 1.5)
    watched.runs.push({ text, full, wanted, shown, cut, colour: ink.fillStyle, layer: layer(ink.canvas) })
    return true
  })

  /** What can be read now, from the canvases and from the page around them, in pixels of the window. */
  watched.all = () => {
    const surface = document.querySelector('#surface')
    const out = []
    for (const r of watched.runs) {
      const canvas = document.querySelectorAll('canvas')[r.layer]
      const box = canvas.getBoundingClientRect()
      const [sx, sy] = [box.width / canvas.width, box.height / canvas.height]
      const page = ([a, b, c, d]) => [box.x + a * sx, box.y + b * sy, box.x + c * sx, box.y + d * sy]
      const full = page(r.full), shown = page(r.shown), wanted = page(r.wanted)
      const middle = (shown[1] + shown[3]) / 2
      if ([shown[0] + 1, (shown[0] + shown[2]) / 2, shown[2] - 1].some((x) => !surface.contains(document.elementFromPoint(x, middle) ?? surface))) continue
      const off = [...document.querySelectorAll('#access :disabled, #access-overlay :disabled, #access [aria-disabled=true], #access-overlay [aria-disabled=true]')].some((e) => {
        const b = e.getBoundingClientRect()
        const [x, y] = [(full[0] + full[2]) / 2, (full[1] + full[3]) / 2]
        return b.x <= x && x <= b.right && b.y <= y && y <= b.bottom
      })
      out.push({ text: r.text, full, wanted, shown, cut: r.cut, colour: r.colour, off })
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node; (node = walker.nextNode());) {
      const e = node.parentElement
      if (!node.data.trim() || surface.contains(e) || !e.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      let clip = [0, 0, innerWidth, innerHeight]
      for (let p = e; p; p = p.parentElement) {
        if (getComputedStyle(p).overflow === 'visible') continue
        const b = p.getBoundingClientRect()
        clip = meet(clip, [b.x, b.y, b.right, b.bottom])
      }
      for (const b of range.getClientRects()) {
        // The letters without the space between lines.
        const pad = b.height * 0.2
        const full = [b.x, b.y + pad, b.right, b.bottom - pad], shown = meet(clip, full)
        if (!(shown[2] - shown[0] > 1 && shown[3] - shown[1] > 1)) continue
        const top = document.elementFromPoint((shown[0] + shown[2]) / 2, (shown[1] + shown[3]) / 2)
        if (top && !e.contains(top) && !top.contains(e)) continue
        out.push({ text: node.data.trim().replace(/\s+/g, ' ').slice(0, 60), full, wanted: shown, shown, cut: false, colour: getComputedStyle(e).color, off: !!e.closest(':disabled, [aria-disabled=true]'), page: true })
      }
    }
    return out
  }
}

/** The red, green, blue and alpha of a colour as a canvas or a style gives it. */
export function colourOf(css) {
  if (css.startsWith('#')) return [1, 3, 5].map((i) => parseInt(css.slice(i, i + 2), 16)).concat(1)
  const [r, g, b, a = 1] = css.match(/[\d.]+/g).map(Number)
  return [r, g, b, a]
}

function luminance(rgb) {
  const [r, g, b] = rgb.map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The contrast of two colours as WCAG defines it, 1 to 21. */
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** The contrast of a text with the picture of the page without texts. A thin line behind the letters does not count. */
export function textContrast(run, { width, height, rgba }) {
  const [r, g, b, a] = colourOf(run.colour)
  const all = []
  const [left, top, right, bottom] = run.shown
  for (let y = Math.max(0, Math.floor(top)); y < Math.min(height, Math.ceil(bottom)); y++) {
    for (let x = Math.max(0, Math.floor(left)); x < Math.min(width, Math.ceil(right)); x++) {
      const i = (y * width + x) * 4
      const under = [rgba[i], rgba[i + 1], rgba[i + 2]]
      all.push(contrast([r, g, b].map((v, k) => v * a + under[k] * (1 - a)), under))
    }
  }
  all.sort((x, y) => x - y)
  return all[Math.floor(all.length * 0.25)] ?? 21
}

const meets = (a, b) => [Math.min(a[2], b[2]) - Math.max(a[0], b[0]), Math.min(a[3], b[3]) - Math.max(a[1], b[1])]

/**
 * What is wrong with the texts of one page. `least` is the contrast a text needs. What cannot be used now has the colour
 * `faint` and needs 3 to 1.
 */
export function textFaults(runs, picture, least, faint = null) {
  const faults = new Set()
  const name = (r) => JSON.stringify(r.text)
  for (const r of runs) {
    const less = (a, b) => [b[0] - a[0], b[1] - a[1], a[2] - b[2], a[3] - b[3]].map((d) => d > 1.5)
    if (less(r.wanted, r.shown).includes(true)) { faults.add(`Outside the window: ${name(r)}`); continue }
    const [left, , right] = less(r.full, r.shown)
    if (left || right) faults.add(`Cut off: ${name(r)}`)
    else if (r.cut) faults.add(`Cut off above or below: ${name(r)}`)
    const found = textContrast(r, picture)
    if (found < (colourOf(r.colour).slice(0, 3).join() === faint?.join() || r.off ? 3 : least) - 0.05) faults.add(`Hard to read: ${name(r)}, ${found.toFixed(1)} to 1`)
  }
  for (let i = 0; i < runs.length; i++) {
    for (let j = i + 1; j < runs.length; j++) {
      const [w, h] = meets(runs[i].shown, runs[j].shown)
      if (w > 2 && h > 2) faults.add(`Over each other: ${name(runs[i])} and ${name(runs[j])}`)
    }
  }
  return [...faults].sort()
}
