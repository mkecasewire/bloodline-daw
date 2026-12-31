// The window of an instrument: a frame that floats over the song, or a window of the system for a second screen. Both show
// face.html, which draws a second surface of the same app, so everything done there is done in the song.

import { pull } from './wasm.js'

const PLACE = 'bloodline-face'
// The calls that are meant for the surface in front.
const FRONT = /^(step_surface|edit_surface|read_surface_\w+|app_cursor|app_pointer|app_held)$/

/** The functions of the app as the second page uses them: each puts its own surface in front first and the song back after it. */
export function facing(exports, handle, device, reduced) {
  const front = (call) => (...args) => {
    if (!exports.app_face_front(handle, 1)) return 0
    try { return call(...args) } finally { exports.app_face_front(handle, 0) }
  }
  const own = {
    memory: exports.memory, blood_alloc: exports.blood_alloc, blood_free: exports.blood_free,
    open_surface: (width, height) => (exports.app_face_open(handle, device, width, height, reduced) ? handle : 0n),
    close_surface: () => exports.app_face_close(handle),
  }
  for (const [name, call] of Object.entries(exports)) if (FRONT.test(name)) own[name] = front(call)
  return own
}

/** Opens the window of the instrument `device`. A window that is open turns to it. `ui` is the app in this page. */
export function openFace(ui, device, { reduced = false, onAppError } = {}) {
  close()
  const size = ui.exports.app_face_size(ui.handle, device)
  if (!size) return
  const width = size >>> 16, height = size & 0xffff
  const opener = document.activeElement
  let face = null, popped = null
  const link = window.faceLink = {
    size: { width, height }, title: 'Instrument', app: facing(ui.exports, ui.handle, device, reduced), onAppError,
    // What was done here shows on the page, and the other way round. Each answers one frame of the other.
    onFrame() { if (ui.exports.app_face_waits(ui.handle)) ui.wake() },
    ready(own) {
      face = own
      own.listenFor(new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_shortcuts(ui.handle, ptr, length))))
    },
  }
  link.wake = () => { if (face && ui.exports.app_face_waits(ui.handle)) face.wake() }
  link.close = () => {
    if (window.faceLink !== link) return
    window.faceLink = undefined
    face?.close()
    popped?.close()
    frame.remove()
    ui.wake()
    if (opener?.isConnected) opener.focus({ preventScroll: true })
  }

  const kept = JSON.parse(localStorage.getItem(PLACE) ?? '{}')
  const scale = Math.min(kept.scale ?? 1, (innerWidth - 20) / width, (innerHeight - 60) / height)
  const frame = document.createElement('section')
  frame.id = 'face'
  frame.setAttribute('aria-label', 'Window of the instrument')
  frame.innerHTML = `
    <style>
      #face { position:fixed; z-index:5; display:flex; flex-direction:column; background:var(--field); border:1px solid var(--detail-rule);
        box-shadow:0 12px 40px #0007; color:var(--text); font:12px system-ui,sans-serif; resize:both; overflow:hidden; min-width:320px; min-height:200px }
      #face header { display:flex; gap:6px; align-items:center; padding:4px 6px; cursor:grab; touch-action:none; user-select:none }
      #face header strong { flex:1 }
      #face button { background:var(--button); color:inherit; border:1px solid var(--button-edge); padding:3px 8px; font:inherit }
      #face iframe { flex:1; border:0; width:100% }
      #face.moving iframe { pointer-events:none }
    </style>
    <header><strong></strong><button type="button" id="face-out">Own window</button><button type="button" id="face-close">Close</button></header>
    <iframe title="Instrument"></iframe>`
  const find = (selector) => frame.querySelector(selector)
  const put = (left, top) => {
    frame.style.left = `${Math.max(0, Math.min(innerWidth - 120, left))}px`
    frame.style.top = `${Math.max(0, Math.min(innerHeight - 40, top))}px`
  }
  frame.style.width = `${Math.round(width * scale) + 2}px`
  frame.style.height = `${Math.round(height * scale) + 34}px`
  put(kept.left ?? (innerWidth - width * scale) / 2, kept.top ?? 60)
  const keep = () => {
    if (!frame.offsetWidth) return
    localStorage.setItem(PLACE, JSON.stringify({ left: frame.offsetLeft, top: frame.offsetTop, scale: (frame.offsetWidth - 2) / width }))
  }
  find('strong').textContent = link.title
  find('header').onpointerdown = (e) => {
    if (e.target.tagName === 'BUTTON') return
    const [x, y] = [e.clientX - frame.offsetLeft, e.clientY - frame.offsetTop]
    const head = e.currentTarget
    head.setPointerCapture(e.pointerId)
    frame.classList.add('moving')
    head.onpointermove = (move) => put(move.clientX - x, move.clientY - y)
    head.onpointerup = head.onpointercancel = () => { head.onpointermove = null; frame.classList.remove('moving'); keep() }
  }
  find('#face-close').onclick = () => { keep(); link.close() }
  find('#face-out').onclick = () => {
    const out = open('face.html', 'bloodline-face', `popup,width=${width},height=${height}`)
    if (!out) return
    popped = out
    keep()
    frame.remove()
    // The person closed it.
    const watch = setInterval(() => { if (out.closed) { clearInterval(watch); link.close() } }, 500)
  }
  document.body.append(frame)
  find('iframe').src = 'face.html'
}

export function close() { window.faceLink?.close() }
