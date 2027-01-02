// A second surface of the same app. Keep its lifetime in the song page, including when the window moves between screens.
import { EV } from './blood-ui/abi.js'
import { createPictureStore, warmPicture } from './blood-ui/pictures.js'
import { pull } from './wasm.js'

const PLACE = 'bloodline-face'
// The smallest texts of a front are 11 pixels high. Below this size they cannot be read.
const READABLE = 0.7
const TOOLBAR = 36, KEYS = 64
const FRONT = /^(step_surface|edit_surface|read_surface_\w+|app_cursor|app_pointer|app_held|app_face_(info|action|waits|keys|layout|bar|drip\w*))$/
const pictures = createPictureStore()
const COMMON = ['knob-cream-64', 'knob-brass-64', 'knob-metal-64']
const SYNTH_EIGHTY = ['knob-brass-64', 'knob-steel-64', 'fader-cream-1', 'fader-metal-1']
let warmed = false

/** Restore the song even when the window's read, edit or step fails. A retired page must never close a newer surface. */
export function facing(exports, handle, device, reduced) {
  let closed = false, held = false, stays = false
  const front = (call) => (...args) => {
    if (closed || !stays && !exports.app_face_front(handle, 1)) return 0
    if (call === exports.step_surface) {
      const kind = args[2]
      if (kind === EV.down) held = true
      if (kind === EV.up || kind === EV.blur) held = false
      own.dragging = held && kind === EV.move
    }
    try { return call(...args) } finally { if (!stays) exports.app_face_front(handle, 0) }
  }
  const own = {
    memory: exports.memory, blood_alloc: exports.blood_alloc, blood_free: exports.blood_free,
    open_surface: (width, height) => (!closed && exports.app_face_open(handle, device, width, height, reduced) ? handle : 0n),
    close_surface() {
      if (closed) return
      closed = true
      exports.app_face_close(handle)
    },
    // Leaves the window in front for all calls of `run`, because each change of sides costs as much as a call. `run` must not call the page.
    together(run) {
      if (closed || stays || !exports.app_face_front(handle, 1)) return run()
      stays = true
      try { return run() } finally {
        stays = false
        exports.app_face_front(handle, 0)
      }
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

const meets = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

// The shadow of a window reaches this far, and must not fall on a panel in front of it.
const SHADOW = 80

// Cuts these boxes out of a window. Nested or crossing boxes are split first, or the even-odd rule would fill them again.
export function cutOut(bounds, boxes) {
  const holes = []
  for (const box of boxes) {
    let rest = [{
      left: Math.max(-SHADOW, Math.floor(box.left - bounds.left)), top: Math.max(-SHADOW, Math.floor(box.top - bounds.top)),
      right: Math.min(bounds.width + SHADOW, Math.ceil(box.right - bounds.left)), bottom: Math.min(bounds.height + SHADOW, Math.ceil(box.bottom - bounds.top)),
    }].filter(b => b.left < b.right && b.top < b.bottom)
    for (const hole of holes) rest = rest.flatMap(b => !meets(b, hole) ? [b] : [
      { ...b, bottom: hole.top }, { ...b, top: hole.bottom },
      { ...b, top: Math.max(b.top, hole.top), bottom: Math.min(b.bottom, hole.bottom), right: hole.left },
      { ...b, top: Math.max(b.top, hole.top), bottom: Math.min(b.bottom, hole.bottom), left: hole.right },
    ].filter(b => b.left < b.right && b.top < b.bottom))
    holes.push(...rest)
  }
  if (!holes.length) return ''
  const all = [{ left: -SHADOW, top: -SHADOW, right: bounds.width + SHADOW, bottom: bounds.height + SHADOW }, ...holes]
  return `path(evenodd, "${all.map(b => `M${b.left} ${b.top}H${b.right}V${b.bottom}H${b.left}Z`).join('')}")`
}

// The nearest place where a window covers none of these boxes, or undefined if there is no room.
export function beside(bounds, boxes, page) {
  const gap = 8
  const lefts = [bounds.left, ...boxes.flatMap(b => [b.left - gap - bounds.width, b.right + gap])]
  const tops = [bounds.top, ...boxes.flatMap(b => [b.top - gap - bounds.height, b.bottom + gap])]
  const places = lefts.flatMap(left => tops.map(top => ({ left, top, right: left + bounds.width, bottom: top + bounds.height })))
    .filter(b => b.left >= 0 && b.top >= page.top && b.right <= page.width && b.bottom <= page.height && !boxes.some(box => meets(b, box)))
  const far = b => Math.hypot(b.left - bounds.left, b.top - bounds.top)
  return places.sort((a, b) => far(a) - far(b))[0]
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
    // An effect stays open while other tracks are chosen.
    if (automatic && (window.faceLink.pinned || window.faceLink.effect)) return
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
  // The panels of the page by name, and those that lie in front of this window.
  let panels, before = new Set(), crowded = false
  const link = window.faceLink = {
    onAppError, drag, pinned: false, pictures,
    wake() {
      giveWay()
      layer()
      const next = x.app_face_selected(handle)
      if (next !== selected && next && !link.pinned && !link.effect) {
        show(next, false)
        return layer()
      }
      selected = next
      if (face && !link.hidden) child.keys(...link.app.together(() => [link.app.app_face_keys(handle), link.app.app_face_layout(handle)]))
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
      if (!popped) frame.contentWindow?.addEventListener?.('pointerdown', raise, { capture: true })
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
      window.removeEventListener?.('pointerdown', lower, { capture: true })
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

  // The page paints its panels in one canvas under the frame. A panel in front shows through a hole in it, which also lets
  // clicks through. What was opened last lies in front. A window that opened by itself leaves open panels where they are.
  function layer() {
    if (popped || !bounds || frame.style.visibility === 'hidden') return
    const now = new Map()
    const list = pull(x, Float64Array, (ptr, n) => x.app_floating_panels(handle, ptr, n), 75)
    for (let i = 0; i < list.length; i += 5) {
      const [name, left, top, width, height] = list.subarray(i, i + 5)
      now.set(name, { left, top, right: left + width, bottom: top + height })
    }
    const film = document.getElementById?.('film')
    if (film && !film.hidden) now.set('film', film.getBoundingClientRect())
    const opened = [...now.keys()].filter(name => !panels?.has(name))
    for (const name of panels ? opened : automatic ? now.keys() : []) before.add(name)
    for (const name of before) if (!now.has(name)) before.delete(name)
    panels = now
    crowded ||= opened.length > 0
    if (crowded && place) {
      crowded = false
      // One that was put somewhere by hand stays there.
      const free = place.left == null && beside(bounds, [...now.values()], { top: Math.min(60, bounds.top), width: innerWidth, height: innerHeight })
      if (free) return put({ ...bounds, left: free.left, top: free.top })
    }
    cut()
  }
  function cut() {
    const shape = cutOut(bounds, [...before].map(name => panels.get(name)))
    if (shape !== (frame.style.clipPath ?? '')) frame.style.clipPath = shape
  }
  function raise() {
    before.clear()
    if (bounds) cut()
  }
  // A press on what is still seen of a panel brings it in front of the window.
  function lower({ clientX, clientY }) {
    for (const [name, b] of panels ?? []) {
      if (clientX >= b.left && clientX < b.right && clientY >= b.top && clientY < b.bottom) before.add(name)
    }
    if (bounds) cut()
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
    raise()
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
    frame.title = name + (link.effect ? ' effect window' : ' instrument window')
    child.title(name, sound.join(' '))
  }
  function chrome() { return link.hidden ? TOOLBAR : TOOLBAR + KEYS }
  function limit() { return Math.min((innerWidth - 8) / link.size.width, (innerHeight - chrome() - 8) / link.size.height) }
  function put(box) {
    const left = Math.max(0, Math.min(innerWidth - box.width, box.left))
    const top = Math.max(0, Math.min(innerHeight - box.height, box.top))
    bounds = { ...box, left, top }
    for (const [name, value] of Object.entries(bounds)) frame.style[name] = value + 'px'
    cut()
  }
  function fit() {
    const { width: w, height: h } = link.size
    const first = automatic && place?.scale == null
    const room = () => first ? besidePanel(w, h, chrome()) : Math.min(1, limit())
    // The keys of the window make way before its texts get too small, unless the person chose.
    link.hidden = place?.hidden ?? false
    if (link.effect) link.hidden = true
    else if (place?.hidden == null) link.hidden = room() < READABLE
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
      if (link.hidden && !link.effect) place.hidden = true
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
    if (typeof createImageBitmap === 'function') {
      // SYNTH_EIGHTY_FACE is a hint only. The first frame still picks its own strips.
      const eighty = link.size.width === 1140 && link.size.height === 600
      for (const name of eighty ? SYNTH_EIGHTY : warmed ? [] : COMMON) warmPicture(pictures, name)
      warmed ||= !eighty
    }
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
    if (focus) raise()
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
    link.effect = !!x.app_face_effect?.(handle, id)
    selected = x.app_face_selected(handle)
    link.size = { width: size >>> 16, height: size & 65535 }
    info = place = undefined
    mount()
    if (focus) popped?.focus()
  }
  window.addEventListener?.('keydown', escape, { capture: true })
  window.addEventListener?.('resize', resize)
  window.addEventListener?.('pointerdown', lower, { capture: true })
  show(device, !automatic)
}

export function close() { window.faceLink?.close() }
