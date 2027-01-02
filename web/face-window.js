// A second surface of the same app. Keep its lifetime in the song page, including when the window moves between screens.
import { EV } from './blood-ui/abi.js'
import { preparePictures } from './blood-ui/pictures.js'
import { pull } from './wasm.js'

// Keep at most one set for reopening. Switching instruments releases it.
let previousPictures
const PLACE = 'bloodline-face'
// The smallest texts of a front are 11 pixels high. Below this size they cannot be read.
const READABLE = 0.7
const TOOLBAR = 36, KEYS = 64
const FRONT = /^(step_surface|edit_surface|read_surface_\w+|app_cursor|app_pointer|app_held|app_face_(info|action|waits|keys|layout|bar|drip\w*))$/

/** Restore the song even when the window's read, edit or step fails. A retired page must never close a newer surface. */
export function facing(exports, handle, device, reduced) {
  let closed = false, held = false
  const front = (call) => (...args) => {
    if (closed || !exports.app_face_front(handle, 1)) return 0
    if (call === exports.step_surface) {
      const kind = args[2]
      if (kind === EV.down) held = true
      if (kind === EV.up || kind === EV.blur) held = false
      own.dragging = held && kind === EV.move
    }
    try { return call(...args) } finally { exports.app_face_front(handle, 0) }
  }
  const own = {
    memory: exports.memory, blood_alloc: exports.blood_alloc, blood_free: exports.blood_free,
    open_surface: (width, height) => (!closed && exports.app_face_open(handle, device, width, height, reduced) ? handle : 0n),
    close_surface() {
      if (closed) return
      closed = true
      exports.app_face_close(handle)
    },
  }
  for (const [name, call] of Object.entries(exports)) if (FRONT.test(name)) own[name] = front(call)
  return own
}

function saved() {
  try { return JSON.parse(localStorage.getItem(PLACE)) || {} } catch { return {} }
}

// The toolbar and keys have fixed heights. Scale the actual instrument, holding the opposite corner still.
export function resized({ left, top, width, height }, corner, dx, dy, size, chrome, limit) {
  const west = corner.includes('w'), north = corner.includes('n')
  const dw = west ? -dx : dx, dh = north ? -dy : dy
  const change = (dw * size.width + dh * size.height) / (size.width ** 2 + size.height ** 2)
  const scale = Math.min(limit, Math.max(360 / size.width, width / size.width + change))
  const w = Math.round(size.width * scale), h = Math.round(size.height * scale) + chrome
  return { left: west ? left + width - w : left, top: north ? top + height - h : top, width: w, height: h }
}

/** One pointer owns a gesture until release, cancellation or loss of capture, including outside the window. */
export function drag(node, event, move, end) {
  const id = event.pointerId
  node.setPointerCapture(id)
  const motion = e => { if (e.pointerId === id) move(e) }
  const stop = e => {
    if (e.pointerId !== id) return
    node.removeEventListener('pointermove', motion)
    for (const type of ends) node.removeEventListener(type, stop)
    end()
  }
  const ends = ['pointerup', 'pointercancel', 'lostpointercapture']
  node.addEventListener('pointermove', motion)
  for (const type of ends) node.addEventListener(type, stop)
}

/** Opens a face or brings the existing one to the front. */
export function openFace(ui, device, { reduced = false, onAppError, update, press, listen, say, automatic = false } = {}) {
  if (window.faceLink) {
    if (automatic && window.faceLink.pinned) return
    return window.faceLink.show(device, !automatic)
  }
  const { exports: x, handle } = ui
  function fitsAutomatically(size) {
    if (!size) return false
    if (besidePanel(size >>> 16, size & 65535, TOOLBAR) >= READABLE) return true
    // The first notice can be covered by the message about keeping songs.
    const places = saved(), told = places.told ?? 0
    if (told < 2) {
      say?.('There is too little room for the instrument to open its window by itself. Click Window to open it.')
      store({ ...places, told: told + 1 })
    }
    return false
  }
  if (automatic && !fitsAutomatically(x.app_face_size(handle, device))) return
  let opener = document.activeElement, enter = !automatic
  const frame = document.createElement('iframe')
  frame.id = 'face'
  frame.title = 'Instrument'
  // Appended after the song at level zero, below the guide, loading controls and notices.
  frame.style.cssText = 'position:fixed;z-index:0;border:0;box-shadow:0 12px 40px #0007'
  let popped, face, child, unlisten, watch, info, place, pressed, selected, bounds, changed
  let deferred = false
  const link = window.faceLink = {
    onAppError, drag, pinned: false,
    wake() {
      giveWay()
      const next = x.app_face_selected(handle)
      if (next !== selected && next && !link.pinned) return show(next, false)
      selected = next
      if (face && !link.hidden) child.keys(link.app.app_face_keys(handle), link.app.app_face_layout(handle))
      if (face && x.app_face_waits(handle)) {
        changed = true
        face.wake()
      }
    },
    onFrame() {
      if (!face || window.faceLink !== link) return
      const edited = link.app.app_face_waits(handle)
      // A wake still reads and paints the song surface even if Blood kept its panel.
      // Drain every move here and let the first frame after the drag catch the page up.
      if (edited && link.app.dragging && update) {
        deferred = true
        update()
        return
      }
      const catchUp = deferred && !link.app.dragging
      if (changed || edited || catchUp) refresh()
      changed = false
      if (!edited && !catchUp) return
      deferred = false
      ui.wake()
      // A covered song may never get its scheduled frame. Drain edits from the visible window instead.
      if (popped) update()
    },
    // The computer keys go to the page that was clicked last, and still play the instrument there.
    listen(page) { unlisten = listen?.(page) },
    ready(own, page) {
      face = own
      child = page
      own.listenFor(new TextDecoder().decode(pull(x, Uint8Array, (ptr, n) => x.app_shortcuts(handle, ptr, n))))
      refresh()
      if (!face) return
      if (enter) focusFace()
      else ui.announce?.(frame.title + ' opened. F6 to enter.')
      ui.wake()
    },
    song() {
      if (popped) window.focus()
      const target = opener?.isConnected && opener !== document.body ? opener : document.getElementById?.('surface')
      target?.focus({ preventScroll: true })
    },
    action(code) {
      if (!face) return
      if (!link.app.app_face_action(handle, code) && code === 3) return link.close()
      face.wake()
    },
    note(note) { if (note.track === info?.track) child?.note(note.pitch, note.type === 'on') },
    play(pitch) {
      if (pitch === null && !pressed) return
      if (!x.app_face_key(handle, pitch === null ? 0 : 1)) return
      pressed = pitch !== null
      press(pitch)
    },
    pin() {
      link.pinned = !link.pinned
      if (!link.pinned) selected = 0
      ui.wake()
    },
    keys() {
      link.hidden = place.hidden = !link.hidden
      if (!link.hidden) ui.wake()
      if (!popped) fit()
      keep()
    },
    nudge(dx, dy, resize) {
      if (popped) return
      put(resize ? resized(bounds, 'se', dx, dy, link.size, chrome(), limit())
        : { ...bounds, left: bounds.left + dx, top: bounds.top + dy })
      keep(true)
    },
    move(node, event, corner) {
      const start = bounds
      drag(node, event, e => {
        const dx = e.screenX - event.screenX, dy = e.screenY - event.screenY
        put(corner ? resized(start, corner, dx, dy, link.size, chrome(), limit())
          : { ...start, left: start.left + dx, top: start.top + dy })
      }, () => keep(bounds !== start))
    },
    detach() {
      enter = true
      if (popped) {
        release()
        popped.close()
        popped = null
        clearInterval(watch)
        return mount()
      }
      const pos = place?.popup
      const opts = pos ? `left=${pos.left},top=${pos.top},width=${pos.width},height=${pos.height}` : `width=${bounds.width},height=${bounds.height}`
      const out = window.open('about:blank', 'bloodline-face', 'popup,' + opts)
      if (!out) return
      release()
      frame.remove()
      popped = out
      mount()
      watch = setInterval(() => {
        if (out.closed) link.close()
        else keep()
      }, 500)
    },
    show,
    close(reason) {
      if (window.faceLink !== link) return
      window.faceLink = undefined
      window.removeEventListener?.('keydown', escape, { capture: true })
      window.removeEventListener?.('resize', resize)
      clearInterval(watch)
      const page = child
      const returning = document.activeElement === frame || popped
      if (reason) pressed = false // The app has stopped. Do not call its exports for a note-off.
      release()
      if (reason) page?.stopped(reason)
      if (!reason) popped?.close()
      frame.remove()
      if (!reason) ui.wake()
      if (returning && !reason) link.song()
    },
  }

  // The transport, the track heads and the panel stay free of a window that opened by itself.
  function space() {
    const packed = x.app_face_space(handle)
    return { top: Math.floor(packed / 2 ** 32), wide: (packed >>> 16) - 8, tall: (packed & 65535) - 8 }
  }
  function besidePanel(width, height, above) {
    const { wide, tall } = space()
    return Math.min(1, wide / width, (tall - above) / height)
  }

  // The song paints its questions in the canvas. Keep the same browsing context, keys and
  // geometry throughout a menu change. Only the page surface can ask the frame to step aside.
  function giveWay() {
    if (popped) return
    // The song paints its messages in the lower right corner. The window leaves that corner out while there are any.
    const size = x.app_toasts_size?.(handle) ?? 0
    const box = size && frame.getBoundingClientRect()
    const left = size && innerWidth - Math.floor(size / 65536) - box.left, top = size && innerHeight - size % 65536 - box.top
    const clip = size && left < box.width && top < box.height
      ? `polygon(-60px -60px, calc(100% + 60px) -60px, calc(100% + 60px) ${top}px, ${left}px ${top}px, ${left}px calc(100% + 60px), -60px calc(100% + 60px))` : ''
    if (clip !== (frame.style.clipPath ?? '')) frame.style.clipPath = clip
    const waiting = !!x.app_page_waits(handle)
    if (waiting === (frame.style.visibility === 'hidden')) return
    if (waiting && document.activeElement === frame) {
      document.getElementById('surface').focus({ preventScroll: true })
    }
    frame.style.visibility = waiting ? 'hidden' : ''
  }

  function focusFace() {
    if (!popped && frame.style.visibility === 'hidden') return
    if (popped) popped.focus()
    if (child?.focus) child.focus()
    else if (!popped && face) frame.contentWindow.focus()
  }

  // The floating frame may never receive keyboard focus. Leave typing and modal dialogs alone.
  function escape(event) {
    const switchToFace = event.key === 'F6' && !event.ctrlKey && !event.altKey && !event.metaKey
    if ((!switchToFace && (popped || event.key !== 'Escape')) || event.isComposing || event.defaultPrevented ||
        frame.style.visibility === 'hidden' || event.target?.closest?.('#guide, #notice, #loading') ||
        event.target?.matches?.('input, textarea, [contenteditable=true]') || document.querySelector?.('dialog[open]')) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.repeat) return
    if (!switchToFace) return link.close()
    opener = document.activeElement
    enter = true
    focusFace()
  }
  function refresh() {
    const data = pull(x, Uint8Array, (ptr, n) => link.app.app_face_info(handle, ptr, n), 256)
    if (!data.length) return link.close()
    const [ids, name, ...sound] = new TextDecoder().decode(data).split('\n')
    const [id, kind, track] = ids.split(' ').map(Number)
    if (kind !== info?.kind) {
      place = saved()[kind] ?? {}
      const size = x.app_face_size(handle, id)
      link.size = { width: size >>> 16, height: size & 65535 }
      if (!popped) fit()
    }
    device = id
    info = { kind, track }
    frame.title = name + ' instrument window'
    child.title(name, sound.join(' '))
  }
  function chrome() { return link.hidden ? TOOLBAR : TOOLBAR + KEYS }
  function limit() { return Math.min((innerWidth - 8) / link.size.width, (innerHeight - chrome() - 8) / link.size.height) }
  function put(box) {
    const left = Math.max(0, Math.min(innerWidth - box.width, box.left))
    const top = Math.max(0, Math.min(innerHeight - box.height, box.top))
    bounds = { ...box, left, top }
    for (const [name, value] of Object.entries(bounds)) frame.style[name] = value + 'px'
  }
  function fit() {
    const { width: w, height: h } = link.size
    const first = automatic && place?.scale == null
    const room = () => first ? besidePanel(w, h, chrome()) : Math.min(1, limit())
    // The keys of the window make way before its texts get too small, unless the person chose.
    link.hidden = place?.hidden ?? false
    if (place?.hidden == null) link.hidden = room() < READABLE
    const scale = Math.max(0.1, Math.min(place?.scale || Math.max(READABLE, room()), limit()))
    const width = Math.round(w * scale), height = Math.round(h * scale) + chrome()
    const { top, wide } = first ? space() : { top: 56, wide: innerWidth - 8 }
    put({ left: place?.left ?? (wide + 8 - width) / 2, top: place?.top ?? top + 4, width, height })
  }
  // The window comes back inside a smaller page, and returns to where it was put in a larger one.
  function resize() {
    if (popped || !bounds) return
    fit()
    ui.wake()
  }
  function store(places) {
    try { localStorage.setItem(PLACE, JSON.stringify(places)) } catch { /* Storage can be unavailable. */ }
  }
  // Only what the person chose is kept. Otherwise a window that was small for want of room would stay small.
  function keep(moved = false) {
    if (!place || !info) return
    if (popped && !popped.closed) {
      const { screenX: left, screenY: top, innerWidth: width, innerHeight: height } = popped
      if (place.popup && left === place.popup.left && top === place.popup.top && width === place.popup.width && height === place.popup.height) {
        if (saved()[info.kind]?.hidden === place.hidden) return
      }
      place.popup = { left, top, width, height }
    } else if (moved) {
      Object.assign(place, { left: bounds.left, top: bounds.top, scale: bounds.width / link.size.width })
      if (link.hidden) place.hidden = true
    }
    store({ ...saved(), [info.kind]: place })
  }
  function release() {
    keep()
    link.play(null)
    unlisten?.()
    face?.close()
    face = child = unlisten = undefined
  }
  function mount() {
    link.app = facing(x, handle, device, reduced)
    if (popped) popped.location.replace('face.html')
    else {
      fit()
      giveWay()
      frame.src = 'face.html'
      if (!frame.isConnected) document.body.append(frame)
    }
  }
  function show(id, focus = true) {
    if (focus && document.activeElement !== frame) opener = document.activeElement
    enter = focus || document.activeElement === frame
    if (popped?.closed) { clearInterval(watch); popped = null; release() }
    if (id === device && face) {
      selected = x.app_face_selected(handle)
      giveWay()
      if (focus) focusFace()
      return
    }
    const size = x.app_face_size(handle, id)
    if (!size) return link.close()
    // Following a different track can need much more room than the first front.
    if (!popped && link.size && !focus && !fitsAutomatically(size)) return link.close()
    automatic = !focus
    release()
    device = id
    selected = x.app_face_selected(handle)
    link.size = { width: size >>> 16, height: size & 65535 }
    // SYNTH_EIGHTY_FACE is a hint only. The first frame still picks its own strips.
    if (link.size.width === 1140 && link.size.height === 600) {
      previousPictures ??= preparePictures(['knob-brass-64', 'knob-steel-64', 'fader-cream-1', 'fader-metal-1'])
    } else previousPictures = undefined
    link.pictures = previousPictures
    info = place = undefined
    mount()
    if (focus) popped?.focus()
  }
  window.addEventListener?.('keydown', escape, { capture: true })
  window.addEventListener?.('resize', resize)
  show(device, !automatic)
}

export function close() { window.faceLink?.close() }
