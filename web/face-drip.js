// The front of Drip Synth in its window: a canvas below everything else, into which the pixels go that the app has painted
// (`app/face_drip.blood`, `drip/front.blood`). Only places that changed are copied, and nothing runs while nothing moves.
import { alloc } from './wasm.js'

const LOOK = 'bloodline-drip-look'
const PLACES = 128
const DANCE = 1, HIDDEN = 3
// The dance needs no more than 30 pictures in a second. What a hand moves gets every one.
const DANCE_MS = 33

/** Returns what to call after every frame of the window, with its `ui`. `surface` holds the canvases of the app. */
export function dripFront(surface, { page = window } = {}) {
  let canvas, picture, waiting = 0, last = 0, look

  function frame(ui) {
    const { exports: app, handle } = ui
    if (!app.read_surface_drip) return
    if (look === undefined) {
      let kept
      try { kept = page.localStorage.getItem(LOOK) } catch {}
      look = app.read_surface_drip_look(handle, kept === null || kept === undefined ? 9 : Number(kept))
    }
    const box = surface.getBoundingClientRect(), pixels = Math.min(page.devicePixelRatio || 1, 3)
    const w = Math.round(box.width * pixels), h = Math.round(box.height * pixels)
    const now = page.performance.now()
    const dt = last ? (now - last) / 1000 : 0.016
    const list = alloc(app, PLACES * 4)
    let next
    try {
      const said = app.read_surface_drip(handle, w, h, dt, page.document.documentElement.dataset.motion === 'less' ? 1 : 0, list, PLACES)
      next = said >> 8
      if (canvas) canvas.hidden = next === HIDDEN
      if (next === HIDDEN) { last = 0; return }
      if (!canvas) {
        canvas = page.document.createElement('canvas')
        canvas.id = 'front'
        canvas.dataset.ownSize = ''
        canvas.setAttribute('aria-hidden', 'true')
        surface.prepend(canvas)
        picture = canvas.getContext('2d', { alpha: false })
      }
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
      const places = new Int32Array(app.memory.buffer, list, PLACES).slice(0, (said & 255) * 4)
      for (let i = 0; i < places.length; i += 4) put(app, handle, ...places.subarray(i, i + 4))
    } finally { app.blood_free(list, PLACES * 4) }
    const worn = app.read_surface_drip_look(handle, 9)
    if (worn !== look) {
      look = worn
      try { page.localStorage.setItem(LOOK, worn) } catch {}
    }
    last = next ? now : 0
    if (next && !waiting) waiting = page.requestAnimationFrame(() => again(ui, next))
  }

  function again(ui, next) {
    waiting = 0
    if (next === DANCE && page.performance.now() - last < DANCE_MS - 4) waiting = page.requestAnimationFrame(() => again(ui, next))
    else frame(ui)
  }

  function put(app, handle, x, y, w, h) {
    const count = w * h, at = alloc(app, count * 4)
    try {
      if (app.read_surface_drip_pixels(handle, x, y, w, h, at, count)) picture.putImageData(new page.ImageData(new Uint8ClampedArray(app.memory.buffer, at, count * 4), w, h), x, y)
    } finally { app.blood_free(at, count * 4) }
  }

  return (ui) => { if (ui) frame(ui) }
}
