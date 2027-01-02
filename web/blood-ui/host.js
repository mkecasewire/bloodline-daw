import { EV, A11Y_ACT, ROLE, A11Y_FLAG, CTRL_OVERLAY, EDIT_OP, STRIDE } from './abi.js'
import { bindEditor } from './editor.js'
import { openWindow } from './window.js'
import { load, renderer } from './render.js'
import { onPicture } from './pictures.js' // Bloodline
import { fromHere, pressPlace } from './from-here.js' // Bloodline
import { isClip, settling } from './settle.js' // Bloodline
import { gestures, landing, reachable, HOLD_MS, ON_HANDLE, ZONE } from './touch.js' // Bloodline

// Browsers wrap `setTimeout` delays past signed 32-bit int max to 1 ms.
export const MAX_TIMEOUT_MS = 2_147_483_647

export function clampTimeoutMs(delayMs) {
  if (typeof delayMs !== 'number' || Number.isNaN(delayMs) || delayMs <= 0) return 0
  if (!Number.isFinite(delayMs) || delayMs >= MAX_TIMEOUT_MS) return MAX_TIMEOUT_MS
  return Math.ceil(delayMs)
}

function applyOverlayBoxStyle(el) {
  el.style.position = 'absolute'
  el.style.inset = '0'
  el.style.width = '100%'
  el.style.height = '100%'
  el.style.pointerEvents = 'none'
}

// Mounts `#overlay`, `#overlay-labels`, and `#access-overlay` directly after `#access` so
// opaque overlays paint above base HTML inputs while overlay-owned controls stay visible
// above `#overlay-labels` and `pointer-events: none` keeps uncovered controls interactive.
export function ensureOverlayCanvases(surface, access) {
  const createdIds = []
  const placeAfter = (id, tag, ariaHidden, after) => {
    let c = document.getElementById(id)
    if (!c) {
      c = document.createElement(tag)
      c.id = id
      createdIds.push(id)
    }
    if (ariaHidden) c.setAttribute('aria-hidden', 'true')
    applyOverlayBoxStyle(c)
    const next = after?.parentNode === surface ? after.nextSibling : null
    if (next !== c) {
      if (next) surface.insertBefore(c, next)
      else if (c.parentNode !== surface || c.nextSibling !== null) surface.appendChild(c)
    }
    return c
  }
  const overlayBack = placeAfter('overlay', 'canvas', true, access)
  const overlayLabels = placeAfter('overlay-labels', 'canvas', true, overlayBack)
  const accessOverlay = placeAfter('access-overlay', 'div', false, overlayLabels)
  return { overlayBack, overlayLabels, accessOverlay, createdIds }
}

const HOST_STYLE_ID = 'blood-ui-host-style'
const HOST_STYLE_CSS = `@layer blood-ui-host {
  #surface { position: relative; }
  #surface > :is(canvas, #access, #access-overlay),
  :is(#access, #access-overlay) button { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  /* Bloodline: square, in the theme's colours (web/style.css) */
  :is(#access, #access-overlay) button { margin: 0; background: none; border: 0; padding: 0; color: transparent; border-radius: 0; }
  :is(#access, #access-overlay) button:focus-visible { outline: 2px solid var(--on-ink); outline-offset: -1px; }
  :is(#access, #access-overlay) input { position: absolute; top: 0; left: 0; margin: 0; pointer-events: auto; user-select: text; touch-action: auto; background: transparent; border: 0; padding: 0 6px; font: 12px system-ui; color: var(--text); caret-color: var(--text); border-radius: 0; min-width: 0; box-sizing: border-box; outline: none; }
  :is(#access, #access-overlay):not(.blood-focus) input:focus-visible,
  :is(#access, #access-overlay).no-shapes input:focus-visible { outline: 2px solid var(--on-ink); outline-offset: -1px; }
  @media (forced-colors: none) {
    :is(#access, #access-overlay).blood-focus:not(.no-shapes) button:focus-visible { outline: none; }
  }
  @media (forced-colors: active) {
    :is(#access, #access-overlay) input:focus { outline: 2px solid Highlight; }
  }
  :is(#access, #access-overlay).pointer-focus :is(input, button):focus { outline: none; }
  .blood-ui-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; pointer-events: none; }
}`
const hostStyleState = new WeakMap()

// Prepends layered fallback CSS for the invisible accessibility mirror so host pages do not need
// to duplicate mirror positioning/hiding rules; both later host @layers and unlayered CSS win.
export function ensureHostStyle() {
  if (typeof document === 'undefined' || !document.head) return () => {}
  const doc = document
  const head = doc.head
  let state = hostStyleState.get(doc)
  if (!state) {
    state = { refs: 0, ownedEl: null }
    hostStyleState.set(doc, state)
  }
  const existingStyle = doc.getElementById(HOST_STYLE_ID)
  if (!existingStyle) {
    const styleEl = doc.createElement('style')
    styleEl.id = HOST_STYLE_ID
    styleEl.textContent = HOST_STYLE_CSS
    head.insertBefore(styleEl, head.firstChild ?? null)
    state.ownedEl = styleEl
  } else if (state.ownedEl && existingStyle !== state.ownedEl) {
    state.ownedEl = null
  }
  state.refs++
  let released = false
  return () => {
    if (released) return
    released = true
    state.refs = Math.max(0, state.refs - 1)
    if (state.refs === 0) {
      if (state.ownedEl && state.ownedEl.isConnected !== false) state.ownedEl.remove()
      state.ownedEl = null
      hostStyleState.delete(doc)
    }
  }
}

function applySrOnlyStyle(el) {
  el.style.position = 'absolute'
  el.style.width = '1px'
  el.style.height = '1px'
  el.style.padding = '0'
  el.style.margin = '-1px'
  el.style.overflow = 'hidden'
  el.style.clipPath = 'inset(50%)'
  el.style.whiteSpace = 'nowrap'
  el.style.border = '0'
  el.style.pointerEvents = 'none'
}

// Pre-mounts polite/assertive live regions as siblings before `surface` (outside `#access` and
// `#access-overlay`) so modal `inert` masking never silences announcements and `surface.children`
// ordering stays unchanged.
export function ensureLiveRegions(surface) {
  const parent = surface?.parentNode
  if (typeof document === 'undefined' || !parent) {
    return { polite: null, assertive: null, createdIds: [] }
  }
  const createdIds = []
  const mount = (id, politeness) => {
    let node = document.getElementById(id)
    let created = false
    if (!node) {
      node = document.createElement('div')
      node.id = id
      applySrOnlyStyle(node)
      createdIds.push(id)
      created = true
    }
    if (node.classList && !node.classList.contains('blood-ui-sr-only')) node.classList.add('blood-ui-sr-only')
    if (node.getAttribute?.('aria-live') == null) node.setAttribute?.('aria-live', politeness)
    if (node.getAttribute?.('aria-atomic') == null) node.setAttribute?.('aria-atomic', 'true')
    if ((created || !node.parentNode) && node.parentNode !== parent) parent.insertBefore(node, surface)
    return node
  }
  try {
    const polite = mount('blood-ui-live-polite', 'polite')
    const assertive = mount('blood-ui-live-assertive', 'assertive')
    return { polite, assertive, createdIds }
  } catch (err) {
    for (const id of createdIds) document.getElementById(id)?.remove()
    throw err
  }
}

// Clears synchronously and writes on a 0 ms timer (not requestAnimationFrame, which suspends in
// hidden tabs) so repeated identical messages re-announce and same-tick messages coalesce.
export function createAnnouncer(politeEl, assertiveEl) {
  let destroyed = false
  const makeSlot = el => ({ el, pending: [], timer: null })
  const politeSlot = makeSlot(politeEl)
  const assertiveSlot = makeSlot(assertiveEl)
  const flush = slot => {
    slot.timer = null
    if (destroyed || !slot.el || !slot.pending.length) { slot.pending.length = 0; return }
    const msg = slot.pending.join('\n')
    slot.pending.length = 0
    slot.el.textContent = msg
  }
  const announce = (text, polite = true) => {
    if (destroyed || typeof text !== 'string') return false
    const cleaned = text.replace(/\u200B+$/g, '')
    if (!cleaned.trim()) return false
    const slot = polite ? politeSlot : assertiveSlot
    if (!slot.el) return false
    slot.pending.push(cleaned)
    if (slot.timer === null) {
      slot.el.textContent = ''
      if (typeof setTimeout === 'function') {
        slot.timer = setTimeout(() => flush(slot), 0)
      } else {
        flush(slot)
      }
    }
    return true
  }
  const destroy = () => {
    destroyed = true
    for (const slot of [politeSlot, assertiveSlot]) {
      if (slot.timer !== null && typeof clearTimeout === 'function') clearTimeout(slot.timer)
      slot.timer = null
      slot.pending.length = 0
    }
  }
  return { announce, destroy }
}

const encoder = new TextEncoder()

const ev = { resize: EV.resize, move: EV.move, down: EV.down, up: EV.up, scroll: EV.scroll, key: EV.key, cancel: EV.blur, access: EV.a11yAction }
const press = A11Y_ACT.press, focus = A11Y_ACT.focus
const el = id => document.getElementById(id)
const setText = (id, text) => { const n = el(id); if (n) n.textContent = text }
const posFinite = v => Number.isFinite(v) && v > 0 ? v : 0
const clampI32 = v => v > 0x7fffffff ? 0x7fffffff : v < -0x80000000 ? -0x80000000 : (Math.round(v) || 0)
const isInputElement = node => !!node && (typeof HTMLInputElement !== 'undefined' ? node instanceof HTMLInputElement : node.tagName === 'INPUT')
const isEditableTarget = node => isInputElement(node) || (!!node && (node.tagName === 'TEXTAREA' || !!node.isContentEditable))
const isTextTarget = node => isEditableTarget(node) || (!!node && node.tagName === 'SELECT')
const isNodeComposing = node => typeof node?.isComposing === 'function' && !!node.isComposing()
const isFocusVisible = node => {
  if (typeof node?.matches !== 'function') return false
  try { return !!node.matches(':focus-visible') } catch { return false }
}
const INTERACTIVE_SELECTOR = 'a,button,summary,details,input,textarea,select,[contenteditable]:not([contenteditable="false"]),[tabindex]:not([tabindex="-1"])'
const INTERACTIVE_TAGS = new Set(['A', 'BUTTON', 'SUMMARY', 'DETAILS', 'INPUT', 'TEXTAREA', 'SELECT'])
const isInteractiveOutside = node => {
  for (let cur = node; cur; cur = cur.parentNode) {
    if (typeof cur.closest === 'function') return !!cur.closest(INTERACTIVE_SELECTOR)
    if (INTERACTIVE_TAGS.has(cur.tagName) || cur.isContentEditable) return true
    const ce = cur.attrs?.contenteditable
    if (ce !== undefined && ce !== 'false') return true
    const ti = cur.attrs?.tabindex ?? (typeof cur.tabIndex === 'number' && cur.tabIndex >= 0 ? String(cur.tabIndex) : undefined)
    if (ti !== undefined && ti !== '' && ti !== '-1') return true
  }
  return false
}
const f32Scratch = new Float32Array(1)
const u32Scratch = new Uint32Array(f32Scratch.buffer)

// Dual 32-bit FNV-1a snapshot of the rendered frame's geometry, text, and metadata planes,
// evaluated only around synchronous `EV.scroll` steps when `captureScroll` is false so unconsumed
// wheel/page-key events fall through to the host page without changing the ABI v2 wire contract.
function frameDigest(frame) {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  const mix = v => {
    const x = v >>> 0
    h1 = Math.imul(h1 ^ x, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ ((x >>> 16) | (x << 16)), 0x85ebca6b) >>> 0
  }
  const mixF32 = v => { f32Scratch[0] = v; mix(u32Scratch[0]) }
  const mixBytes = (view, count, stride) => {
    const n = (count || 0) * stride
    mix(n)
    if (!n || !view) return
    const len = Math.min(n, view.byteLength)
    const u8 = view instanceof Uint8Array ? view : new Uint8Array(view.buffer, view.byteOffset, len)
    let i = 0
    for (; i + 4 <= len; i += 4) {
      mix(u8[i] | (u8[i + 1] << 8) | (u8[i + 2] << 16) | (u8[i + 3] << 24))
    }
    for (; i < len; i++) mix(u8[i])
  }
  const mixStr = s => {
    if (!s) { mix(0); return }
    mix(s.length)
    for (let i = 0; i < s.length; i++) mix(s.charCodeAt(i))
  }
  mixBytes(frame.quads, frame.count, STRIDE.quad)
  mixBytes(frame.tris, frame.triCount, STRIDE.tri)
  mixBytes(frame.icons, frame.iconCount, STRIDE.icon)
  mixBytes(frame.glyphs, frame.glyphCount, STRIDE.glyph)
  mixBytes(frame.strokes, frame.strokeCount, STRIDE.stroke)
  mixBytes(frame.images, frame.imageCount, STRIDE.image)
  mixBytes(frame.clips, frame.clipCount, STRIDE.clip)
  mixBytes(frame.text, frame.textBytes, 1)
  mixBytes(frame.names, frame.nameBytes, 1)
  mixBytes(frame.runBytes, frame.runBytes ? frame.runBytes.byteLength : 0, 1)
  const runs = frame.runs
  mix(runs ? runs.length : 0)
  if (runs) {
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i]
      mixF32(r.x); mixF32(r.y); mixF32(r.w); mixF32(r.h)
      if (r.bounds) { mix(1); mixF32(r.bounds[0]); mixF32(r.bounds[1]); mixF32(r.bounds[2]); mixF32(r.bounds[3]) } else mix(0)
      if (r.radii) { mix(1); mixF32(r.radii[0]); mixF32(r.radii[1]); mixF32(r.radii[2]); mixF32(r.radii[3]) } else mix(0)
      mixF32(r.size); mix(r.face); mix(r.align); mix(r.overlay ? 1 : 0)
      mixStr(r.ink); mixStr(r.text)
    }
  }
  const ctrls = frame.controls
  mix(ctrls ? ctrls.length : 0)
  if (ctrls) {
    for (let i = 0; i < ctrls.length; i++) {
      const c = ctrls[i]
      mix(Number(c.id & 0xffffffffn)); mix(Number((c.id >> 32n) & 0xffffffffn))
      mix(c.role); mix(c.flags); mix(c.posInSet || 0); mix(c.setSize || 0)
      mixF32(c.rect[0]); mixF32(c.rect[1]); mixF32(c.rect[2]); mixF32(c.rect[3])
      mixStr(c.name); mixStr(c.value)
    }
  }
  mix(frame.modal ? 1 : 0)
  const surfs = frame.surfaces
  mix(surfs ? surfs.length : 0)
  if (surfs) {
    for (let i = 0; i < surfs.length; i++) {
      const s = surfs[i]
      mix(s.slotId); mix((s.visible ? 1 : 0) | (s.overlay ? 2 : 0))
      mixF32(s.rect[0]); mixF32(s.rect[1]); mixF32(s.rect[2]); mixF32(s.rect[3])
      mixF32(s.clip[0]); mixF32(s.clip[1]); mixF32(s.clip[2]); mixF32(s.clip[3])
      if (s.radii) { mix(1); mixF32(s.radii[0]); mixF32(s.radii[1]); mixF32(s.radii[2]); mixF32(s.radii[3]) } else mix(0)
    }
  }
  mix(frame.wakeup?.kind === 'now' ? 2 : frame.wakeup?.kind === 'at' ? 1 : 0)
  return `${h1}:${h2}`
}
const isNavKey = key => typeof key === 'string' && (
  key === 'Tab' || key === 'Enter' || key === ' ' ||
  key.startsWith('Arrow') || key === 'Home' || key === 'End' || key === 'PageUp' || key === 'PageDown'
)
// Bloodline: the cursors of `app_cursor`, by number, and those shown while the button is down.
const CURSORS = ['', 'grab', 'ew-resize', 'col-resize', 'row-resize', 'text', 'grab', 'ns-resize']
const HELD_CURSORS = { grab: 'grabbing' }

// Bloodline: the keys that the stock host drops, by the codes of the app. Ctrl also matches Cmd on a Mac.
const NAMED_KEYS = {
  ' ': 32, Home: 63273, End: 63275, PageUp: 63276, PageDown: 63277, Delete: 63272, Backspace: 127, ArrowUp: 63232, ArrowDown: 63233,
  ArrowLeft: 63234, ArrowRight: 63235, ContextMenu: 63285, Insert: 63271, '\u2212': 45,
}
const KEY_TEXT = {
  ' ': 'Space', PageUp: 'Page Up', PageDown: 'Page Down', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  ContextMenu: 'Menu', '\u2212': '-',
}
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
export const modBits = e => (e.metaKey ? (isMac ? 1 : 8) : 0) | (e.ctrlKey ? (isMac ? 8 : 1) : 0) | (e.shiftKey ? 2 : 0) | (e.altKey ? 4 : 0)
/** The key without what Shift, Alt or a layout of other letters makes of it: "Z", "1" and "," stay these. */
function baseKey(e) {
  if (e.key.length > 1 && e.key !== 'Dead') return e.key
  if (/^[a-z]$/i.test(e.key)) return e.key.toLowerCase()
  const code = e.code ?? ''
  if (/^Key[A-Z]$/.test(code)) return code[3].toLowerCase()
  if (/^Digit[0-9]$/.test(code) && (e.shiftKey || e.altKey)) return code[5]
  if ((e.shiftKey || e.altKey) && code === 'Comma') return ','
  if ((e.shiftKey || e.altKey) && code === 'Period') return '.'
  return e.key
}
const codeOf = key => {
  const f = /^F([1-9]|1[0-2])$/.exec(key)
  return f ? 63235 + Number(f[1]) : NAMED_KEYS[key] ?? (key.length === 1 ? key.codePointAt(0) : 0)
}
/** What was pressed, as the app writes shortcuts: "Ctrl+Shift+K". Empty for Ctrl, Shift or Alt alone and for keys that make no character. */
export function keyText(e) {
  const key = baseKey(e)
  if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Dead', 'Process', 'Unidentified'].includes(key)) return ''
  const mods = modBits(e)
  const name = KEY_TEXT[key] ?? (key.length === 1 ? key.toUpperCase() : key)
  return `${mods & 1 ? 'Ctrl+' : ''}${mods & 4 ? 'Alt+' : ''}${mods & 2 ? 'Shift+' : ''}${name}`
}
/** The shortcuts that the app listens for, from its table of commands (`app_shortcuts`): "held:code", and 1 if it also works
 * in the text fields of the app or 2 if it works everywhere on the page. */
export function readShortcuts(text) {
  return new Map(text.split('\n').filter(Boolean).map(line => {
    const [mods, code, typing] = line.split(' ')
    return [`${mods}:${code}`, Number(typing)]
  }))
}
// Controls such as sliders, note editors and lists have keys of their own, which are not commands.
const CONTROL_KEYS = new Set([32, 63232, 63233, 63234, 63235, 63272, 63273, 63275, 127])
const CONTROL_LETTERS = new Set(['d', 'v'])
const CONTROL_COMMANDS = new Set(['a', 'c', 'x', 'v', 'd', 'z', 'y'])
const isControlKey = (mods, code, key) =>
  (mods & ~2) === 0 ? CONTROL_KEYS.has(code) || (mods === 0 && CONTROL_LETTERS.has(key)) || (mods === 0 && (code === 63237 || code === 63285)) || (mods === 2 && code === 63245)
    : mods === 1 ? CONTROL_COMMANDS.has(key) : mods === 4 && (code === 63232 || code === 63233)
/** The code of a key that the app wants, 0 for one that stays with the browser. */
export function shortcutCode(e, shortcuts) {
  const mods = modBits(e)
  const key = baseKey(e)
  // On a button, Enter presses it. Shift and Enter is a command of its own.
  if (key === 'Enter') return (mods === 0 || (mods === 2 && shortcuts.has('2:13'))) && e.target?.tagName !== 'BUTTON' ? 13 : 0
  const code = codeOf(key)
  return code && (shortcuts.has(`${mods}:${code}`) || isControlKey(mods, code, key)) ? code : 0
}
// In a field of a menu, Up, Down and the page keys choose a line of its list. The app says which shortcuts work in any field.
const LIST_KEYS = new Set([63232, 63233, 63276, 63277])
/** Whether Down goes from this field to a list below it, which the app says by calling the field selectable. */
export const fieldHasList = c => c.role === ROLE.textField && !!(c.flags & A11Y_FLAG.selectable)
// Held down, these go on; other shortcuts act once.
const REPEATS = new Set([63232, 63233, 63234, 63235, 63276, 63277, 63272, 127, 43, 61, 45, 44, 46, 122, 121])
export const worksWhileTyping = (code, mods, inMenu, shortcuts) => !!shortcuts.get(`${mods}:${code}`) || (inMenu && mods === 0 && LIST_KEYS.has(code))
// Bloodline: Blood UI has buttons, switches and fields only. The app puts what else a control is in front of its value,
// after U+0001 (app/access.blood): `slider`, percent, text and what it does, `clip`,
// or `drawn`, a picture to draw on.
export function controlRole(value) {
  if (!value?.startsWith('\u0001')) return { value }
  const [, kind, now, text, about] = value.split('\u0001')
  return { kind, now, value: text, ...(about && { about }) }
}
// Bloodline: areas that only take the pointer, such as the edge that is dragged to make a panel higher, have no name. The
// keyboard and screen readers would stop at them for nothing. PoraUI gives the tabs and the choices of a list only a value, which is
// then the name.
// Bloodline: a row in a list of PoraUI has its text as its value and no name, and is named by it.
// A tab of PoraUI says its text only as a value, which is its name then. PoraUI gives the tabs and the choices of a list only a value, which is
// then the name.
export const forKeys = controls => controls
  
  .map(c => c.name || !(c.flags & A11Y_FLAG.selectable) || c.value?.startsWith('\u0001') ? c : { ...c, name: c.value })
  .map(c => c.name || !c.value || !(c.flags & A11Y_FLAG.selectable || c.role === ROLE.listItem) || c.value.startsWith('\u0001') ? c : { ...c, name: c.value.trim(), value: '' })
  
  .map(c => c.name || !(c.flags & A11Y_FLAG.selectable) || c.value?.startsWith('\u0001') ? c : { ...c, name: c.value })
  
  .map(c => !c.name && c.flags & A11Y_FLAG.selectable && c.value && !c.value.startsWith('\u0001') ? { ...c, name: c.value } : c)
  .flatMap(c => {
  if (c.name || c.role === ROLE.textField) return c
  const name = c.role === ROLE.button && !c.value?.startsWith('\u0001') && c.value?.trim()
  return name ? { ...c, name, value: '' } : []
})
// Bloodline: the title of a panel that lies over the page: its first text of 13 pixels or more. Menus have none.
export const panelTitle = runs => runs.find(r => r.overlay && r.size >= 13 && r.text.trim())?.text ?? ''
const setAttr = (node, name, value) => {
  if (value === undefined) { if (node.getAttribute(name) !== null) node.removeAttribute(name) }
  else if (node.getAttribute(name) !== value) node.setAttribute(name, value)
}
const keyCode = key => key === 'Enter' ? 13
  : key === 'Escape' ? 27
  : typeof key === 'string' && key.length === 1 ? key.codePointAt(0)
  : 0

// Each frame owns its control rectangles. Compare the fields mirrored on buttons,
// including focus for the tab stop of an unselected clip.
function sameButton(a, b) {
  return a === b || (a && a.name === b.name && a.value === b.value && a.role === b.role &&
    a.flags === b.flags && a.rect[0] === b.rect[0] && a.rect[1] === b.rect[1] &&
    a.rect[2] === b.rect[2] && a.rect[3] === b.rect[3])
}

// The DOM is a keyboard and accessibility surface split between base (`#access`) and overlay
// (`#access-overlay`) containers. Pointer hits are resolved inside Window.input, even when
// controls cross in the middle of a spring.
export function semantics(
  access, accessOverlay, send, commit, getPointerMode = null, onUserFocus = null,
) {
  const containers = accessOverlay ? [access, accessOverlay] : [access]
  const nodes = new Map()
  // A modal can temporarily remove the entire arrangement. Keep only detached
  // buttons, by ID so their handlers still target the same control. Never cache editors.
  const spare = new Map()
  const pendingMoves = new Map()
  const pendingBlurDrops = new Map()
  const parked = new Set()
  let syncing = false, destroyed = false, lastFocus = 0n, syncedFocus = 0n, blurring = null
  let lastSyncOwned = false, hadExternalBlur = false
  let focusVisibleSupported = false, unverifiedPointerFocus = null
  const focusEl = (el, pointerMode = !!(getPointerMode && getPointerMode())) => {
    if (!el || typeof el.focus !== 'function') return
    if (!pointerMode) {
      unverifiedPointerFocus = null
      el.focus({ preventScroll: true })
      return
    }
    const wasActive = typeof document !== 'undefined' && document.activeElement === el
    let probing = !focusVisibleSupported
    try {
      el.focus(focusVisibleSupported
        ? { preventScroll: true, focusVisible: false }
        : {
          preventScroll: true,
          get focusVisible() { if (probing) focusVisibleSupported = true; return false },
        })
    } finally {
      probing = false
    }
    // Browsers without FocusOptions.focusVisible ignore it, and Chromium skips updating
    // :focus-visible when focus() targets the already-active element.
    const stale = !focusVisibleSupported || (wasActive && isFocusVisible(el))
    unverifiedPointerFocus = stale ? el : null
  }
  let pendingTab = null, pendingTabTimer = null
  const noteTab = evOrOn => {
    if (pendingTabTimer !== null && typeof clearTimeout === 'function') {
      clearTimeout(pendingTabTimer)
      pendingTabTimer = null
    }
    pendingTab = (evOrOn && !destroyed) ? evOrOn : null
    // Sequential focus navigation runs as the keydown default action (after microtasks,
    // before the next task), so expire an unconsumed Tab on a 0 ms timer.
    if (pendingTab && typeof setTimeout === 'function') {
      pendingTabTimer = setTimeout(() => {
        pendingTabTimer = null
        pendingTab = null
      }, 0)
    }
  }
  let modalOpen = false, modalReturnId = 0n, modalReturnEl = null
  let prevAccessInert = false, prevAccessAriaHidden = null
  let prevOverlayRole = null, prevOverlayAriaModal = null, prevOverlayTabIndex = null, prevOverlayAriaLabel = null
  const restoreModalAttrs = () => {
    if (!modalOpen || !accessOverlay) return
    modalOpen = false
    access.inert = !!prevAccessInert
    if (prevAccessAriaHidden === null) access.removeAttribute?.('aria-hidden')
    else access.setAttribute?.('aria-hidden', prevAccessAriaHidden)
    if (prevOverlayRole === null) accessOverlay.removeAttribute?.('role')
    else accessOverlay.setAttribute?.('role', prevOverlayRole)
    if (prevOverlayAriaModal === null) accessOverlay.removeAttribute?.('aria-modal')
    else accessOverlay.setAttribute?.('aria-modal', prevOverlayAriaModal)
    if (prevOverlayTabIndex === null) accessOverlay.removeAttribute?.('tabindex')
    else accessOverlay.setAttribute?.('tabindex', prevOverlayTabIndex)
    if (prevOverlayAriaLabel === null) accessOverlay.removeAttribute?.('aria-label')
    else accessOverlay.setAttribute?.('aria-label', prevOverlayAriaLabel)
  }
  const action = (kind, id) => send(ev.access, kind, Number(id & 0xffffffffn), Number(id >> 32n))
  const inAccess = target => !!target && containers.some(c => c.contains(target))
  const setClass = (name, on) => { for (const c of containers) c.classList.toggle(name, on) }
  const parkNode = b => {
    b.dataset.offscreen = '1'
    b.style.position = 'fixed'
    b.style.left = '-9999px'
    b.style.top = '-9999px'
    b.style.width = '1px'
    b.style.height = '1px'
    b.style.opacity = '0'
    b.style.pointerEvents = 'none'
    b.style.overflow = 'hidden'
    b.style.transform = ''
  }
  const unparkNode = b => {
    delete b.dataset.offscreen
    b.style.position = ''
    b.style.left = ''
    b.style.top = ''
    b.style.width = ''
    b.style.height = ''
    b.style.opacity = ''
    b.style.pointerEvents = ''
    b.style.overflow = ''
  }
  const clearBlurDrop = b => {
    const entry = pendingBlurDrops.get(b)
    if (!entry) return undefined
    pendingBlurDrops.delete(b)
    if (entry.timer !== null && typeof clearTimeout === 'function') clearTimeout(entry.timer)
    return entry.id
  }
  const dropNode = (id, b) => {
    parked.delete(id)
    pendingMoves.delete(id)
    clearBlurDrop(b)
    if (unverifiedPointerFocus === b) unverifiedPointerFocus = null
    if (nodes.get(id) === b) nodes.delete(id)
    b.remove()
    if (!isInputElement(b)) {
      spare.set(id, b)
      if (spare.size > 1280) spare.delete(spare.keys().next().value)
    }
  }
  const scheduleBlurDrop = (id, b) => {
    if (!inAccess(b)) {
      const shouldClear = !syncing && lastFocus === id && !inAccess(document.activeElement)
      dropNode(id, b)
      if (shouldClear) action(focus, 0n)
      return
    }
    clearBlurDrop(b)
    // Keep `b` attached until `focusout` bubbles to `#access` / `#access-overlay` so an
    // external blur emits `action(focus, 0n)` before detaching; sweep on a macrotask (not a
    // microtask, which browsers run between `blur` and `focusout` while `activeElement` is
    // `body`) if a synthetic `blur` fires without a matching `focusout`.
    const entry = { id, timer: null }
    pendingBlurDrops.set(b, entry)
    if (typeof setTimeout === 'function') {
      entry.timer = setTimeout(() => {
        entry.timer = null
        if (destroyed || pendingBlurDrops.get(b) !== entry) return
        pendingBlurDrops.delete(b)
        if (!syncing && parked.has(id) && nodes.get(id) === b && !b.isComposing?.() && document.activeElement !== b) {
          const shouldClear = lastFocus === id && !inAccess(document.activeElement)
          dropNode(id, b)
          if (shouldClear) action(focus, 0n)
        }
      }, 0)
    }
  }
  const dropParked = (id, b) => {
    if (blurring === b) {
      scheduleBlurDrop(id, b)
      return
    }
    const shouldClear = !syncing && lastFocus === id && !inAccess(document.activeElement)
    dropNode(id, b)
    if (shouldClear) action(focus, 0n)
  }

  function insertPreservingFocus(b, host, ref, pointerMode) {
    const wasFocused = document.activeElement === b
    let saved = null, savedScroll = null
    if (wasFocused) {
      if (typeof b.setSelectionRange === 'function' && b.selectionStart != null && b.selectionEnd != null) {
        saved = { start: b.selectionStart, end: b.selectionEnd, dir: b.selectionDirection }
      }
      if (typeof b.scrollLeft === 'number') savedScroll = b.scrollLeft
    }
    b.setReparenting?.(true)
    try {
      host.insertBefore(b, ref)
      if (wasFocused) {
        focusEl(b, pointerMode)
        if (saved) b.setSelectionRange(saved.start, saved.end, saved.dir)
        if (savedScroll !== null) b.scrollLeft = savedScroll
      }
    } finally {
      b.setReparenting?.(false)
    }
  }

  function flushPendingMove(id, b) {
    const pending = pendingMoves.get(id)
    if (!pending || destroyed || nodes.get(id) !== b || b.isComposing?.()) return
    pendingMoves.delete(id)
    const { host, idx } = pending
    const ref = host.children[idx] ?? null
    if (b.parentNode === host && (ref === b || b.nextSibling === ref)) return
    const prevSyncing = syncing
    syncing = true
    try {
      insertPreservingFocus(b, host, ref === b ? b.nextSibling : ref)
    } finally {
      syncing = prevSyncing
    }
  }

  function create(id, input) {
    const b = document.createElement(input ? 'input' : 'button')
    if (input) {
      b.syncEditor = bindEditor(
        b,
        id,
        (cid, op, anchor, caret, text, basis) => {
          if (destroyed || nodes.get(id) !== b) return
          return commit(cid, op, anchor, caret, text, basis)
        },
        () => {
          if (destroyed || nodes.get(id) !== b) return
          if (parked.has(id) && !b.isComposing?.() && (document.activeElement !== b || lastFocus !== id)) {
            dropParked(id, b)
            return
          }
          flushPendingMove(id, b)
        },
      )
      const prevBlur = b.onblur
      b.onblur = e => {
        const prevBlurring = blurring
        blurring = b
        try {
          prevBlur?.(e)
        } finally {
          blurring = prevBlurring
        }
        if (!syncing && parked.has(id) && nodes.get(id) === b && !b.isComposing?.() && !pendingBlurDrops.has(b)) {
          scheduleBlurDrop(id, b)
        }
      }
    } else b.type = 'button'
    b.dataset.id = id.toString(16).padStart(16, '0')
    b.onfocus = () => {
      if (syncing) return
      const fromTab = !!pendingTab
        && !(typeof pendingTab === 'object' && pendingTab.defaultPrevented)
      noteTab(false)
      hadExternalBlur = false
      clearBlurDrop(b)
      for (const pid of [...parked]) {
        if (pid === id) continue
        const pb = nodes.get(pid)
        if (pb && !pb.isComposing?.()) dropNode(pid, pb)
      }
      const preValue = input ? b.value : ''
      const preSelectedAll = input && preValue.length > 0
        && b.selectionStart === 0 && b.selectionEnd === preValue.length
      const ambiguous = !fromTab && unverifiedPointerFocus === b
      if (fromTab || unverifiedPointerFocus !== b) unverifiedPointerFocus = null
      const focusMode = onUserFocus ? onUserFocus(b, input, fromTab, ambiguous) : null
      const pointerMode = focusMode
        ? focusMode.pointerMode
        : !!(getPointerMode && getPointerMode())
      const postBlur = !!(focusMode && focusMode.postBlur)
      setClass('pointer-focus', pointerMode)
      action(focus, id)
      if (input && !destroyed && nodes.get(id) === b && !b.readOnly && !b.isComposing?.()) {
        const end = encoder.encode(b.value).length
        const selectAll = (!pointerMode || postBlur)
          && (fromTab || (preSelectedAll && b.value === preValue))
        commit(id, EDIT_OP.select, selectAll ? 0 : end, end, '', b.syncEditor.rev())
      }
    }
    if (!input) b.onclick = () => action(press, id)
    nodes.set(id, b)
    return b
  }

  const onFocusOut = e => {
    const target = e.target
    const dropId = target ? clearBlurDrop(target) : undefined
    // Window blur keeps activeElement === target; in-page blur (e.g. clicking a div) moves it.
    const leftTarget = !!e.relatedTarget
      || (typeof document !== 'undefined' && document.activeElement !== target)
    if (!syncing && leftTarget && target === unverifiedPointerFocus) {
      unverifiedPointerFocus = null
    }
    if (!syncing && !inAccess(e.relatedTarget) && e.relatedTarget !== access.parentNode) {
      hadExternalBlur = true
    }
    const emitClear = !syncing && !inAccess(e.relatedTarget) && (dropId === undefined || lastFocus === dropId)
    if (dropId !== undefined && !syncing && parked.has(dropId) && !target.isComposing?.() && nodes.get(dropId) === target) {
      dropNode(dropId, target)
    }
    if (emitClear) action(focus, 0n)
  }
  const onKeyDown = e => {
    if (e.defaultPrevented || e.metaKey || e.altKey || e.ctrlKey || e.isComposing) {
      noteTab(false)
      return
    }
    const wasPointer = !!(getPointerMode && getPointerMode())
    if (isTextTarget(e.target)) {
      if (isNodeComposing(e.target) || e.keyCode === 229) {
        noteTab(false)
        return
      }
      const forward = inAccess(e.target) && (
        (e.key === 'Escape' && isEditableTarget(e.target)) ||
        (e.key === 'Enter' && isInputElement(e.target))
      )
      if (forward) {
        noteTab(false)
        e.preventDefault()
        setClass('pointer-focus', false)
        if (!e.repeat) send(ev.key, e.shiftKey ? 2 : 0, keyCode(e.key))
        else if (wasPointer) send(ev.key, 0, 0)
        return
      }
      if (e.key === 'Tab') {
        setClass('pointer-focus', false)
        noteTab(e)
        if (wasPointer) send(ev.key, 0, 0)
      } else {
        noteTab(false)
      }
      return
    }
    noteTab(e.key === 'Tab' && e.keyCode !== 229 ? e : false)
    const code = keyCode(e.key)
    if (code || isNavKey(e.key)) setClass('pointer-focus', false)
    if (!code) {
      // Emit zero-key sentinel when switching from pointer to keyboard so Blood clears
      // pointer modality without preventing native Tab/Shift+Tab or arrow navigation.
      if (wasPointer && isNavKey(e.key)) send(ev.key, 0, 0)
      return
    }
    e.preventDefault()
    if (!e.repeat) send(ev.key, e.shiftKey ? 2 : 0, code)
    else if (wasPointer) send(ev.key, 0, 0)
  }
  for (const c of containers) {
    c.addEventListener('focusout', onFocusOut)
    c.onkeydown = onKeyDown
  }

  const sync = (frame, pointerDown) => {
    const prevSyncing = syncing
    syncing = true
    let clearedParkedFocus = false
    let restoredFocusId = 0n
    const active = document.activeElement
    const prevFocus = lastFocus
    const nextFocus = frame.focus ?? 0n
    const surfaceEl = access.parentNode
    const isSurfaceOwned = node => !!node && (inAccess(node) || (surfaceEl != null && node === surfaceEl))
    const activeWasOwned = isSurfaceOwned(active)
    const activeWasInBase = !!(active && access.contains(active))
    const activeWasInAccess = inAccess(active)
    const activeComposing = !!(activeWasInAccess && active.isComposing?.())
    // Capture the active control's ID before control reconciliation drops occluded/removed nodes.
    let activeId = 0n
    if (activeWasInAccess) {
      for (const [id, b] of nodes) {
        if (b === active) { activeId = id; break }
      }
    }
    if (activeWasOwned) hadExternalBlur = false
    try {
      lastFocus = nextFocus
      const pointerFocus = !!(pointerDown || frame.pointerFocus || (getPointerMode && getPointerMode()))
      setClass('blood-focus', !!frame.ring && !pointerFocus)
      if (pointerFocus) setClass('pointer-focus', true)
      else if (getPointerMode || frame.pointerFocus === false || frame.ring || !frame.focus) setClass('pointer-focus', false)
      const live = new Set()
      for (const c of frame.controls) live.add(c.id)
      // Remove gone nodes before moving live ones so one removed clip does not shift every sibling behind it.
      for (const [id, b] of nodes) {
        if (live.has(id)) continue
        if (isInputElement(b) && frame.focus === id && frame.focusValue === null) {
          if (!b.readOnly) b.readOnly = true
          b.cancelComposition?.(false)
        }
        const composing = !!b.isComposing?.()
        if (isEditableTarget(b) && (composing || (document.activeElement === b && frame.focus === id))) {
          pendingMoves.delete(id)
          if (!parked.has(id)) {
            parked.add(id)
            parkNode(b)
          }
          if (frame.focus === id && frame.focusValue !== undefined && frame.focusValue !== null) {
            if (b.readOnly) b.readOnly = false
            b.syncEditor({ value: frame.focusValue }, frame)
          }
          continue
        }
        if (parked.has(id) && !composing && frame.focus === id && !inAccess(document.activeElement)) {
          clearedParkedFocus = true
        }
        dropNode(id, b)
      }
      let baseIx = 0, ovIx = 0
      for (const c of frame.controls) {
        const isOverlay = !!(c.flags & CTRL_OVERLAY)
        const host = (isOverlay && accessOverlay) ? accessOverlay : access
        const idx = host === accessOverlay ? ovIx++ : baseIx++
        const input = c.role === ROLE.textField
        let b = nodes.get(c.id)
        if (b && input !== isInputElement(b)) { dropNode(c.id, b); b = null }
        if (!b && !input && spare.has(c.id)) {
          b = spare.get(c.id)
          nodes.set(c.id, b)
        }
        if (!b || !b.parentNode) spare.delete(c.id)
        b ??= create(c.id, input)
        if (parked.delete(c.id)) {
          clearBlurDrop(b)
          unparkNode(b)
        }
        const clipTab = !input && isClip(c) && c.id === nextFocus
        if (!input && b.clipTab === clipTab && sameButton(b.control, c)) {
          if (host.children[idx] === b) continue
          if (!b.parentNode) {
            host.insertBefore(b, host.children[idx] ?? null)
            continue
          }
        }
        const prevRect = !input ? b.control?.rect : null
        if (!input) {
          b.control = c
          b.clipTab = clipTab
        }
        const [x, y, w, h] = c.rect
        if (!prevRect || prevRect[0] !== x || prevRect[1] !== y) {
          const transform = `translate3d(${x}px,${y}px,0)`
          if (b.style.transform !== transform) b.style.transform = transform
        }
        if (!prevRect || prevRect[2] !== w) {
          const width = `${w}px`
          if (b.style.width !== width) b.style.width = width
        }
        if (!prevRect || prevRect[3] !== h) {
          const height = `${h}px`
          if (b.style.height !== height) b.style.height = height
        }
        const disabled = !!(c.flags & A11Y_FLAG.disabled)
        if (b.disabled !== disabled) b.disabled = disabled
        const readOnly = !!(c.flags & A11Y_FLAG.readOnly)
        if (input) {
          if (b.readOnly !== readOnly) b.readOnly = readOnly
          // Bloodline: no label as a placeholder. The app draws its own hints.
        }
        if (b.ariaLabel !== c.name) b.ariaLabel = c.name
        b.hasList = fieldHasList(c)
        if (input) b.syncEditor(c, frame)
        const isPlainButton = !input && c.role !== ROLE.switch
        setAttr(b, 'aria-pressed', isPlainButton && (c.flags & A11Y_FLAG.selectable) ? String(!!(c.flags & A11Y_FLAG.selected)) : undefined)
        // Only emit aria-expanded="true" on plain buttons: the 6-bit A11Y_FLAG ABI has no EXPANDABLE
        // bit, and ARIA 1.2 disallows aria-expanded on textbox/switch (and aria-posinset/aria-setsize
        // on button/switch/checkbox/textbox; posInSet/setSize stay decoded for Phase 1 set roles).
        setAttr(b, 'aria-expanded', isPlainButton && (c.flags & A11Y_FLAG.expanded) ? 'true' : undefined)
        setAttr(b, 'aria-posinset', undefined)
        setAttr(b, 'aria-setsize', undefined)
        const isMixedSwitch = c.role === ROLE.switch && c.value === 'mixed'
        if (c.role === ROLE.switch) {
          const wantRole = isMixedSwitch ? 'checkbox' : 'switch'
          const checked = isMixedSwitch ? 'mixed' : String(!!(c.flags & A11Y_FLAG.checked))
          if (b.role !== wantRole) b.role = wantRole
          if (b.ariaChecked !== checked) b.ariaChecked = checked
        } else if (b.role && !(isPlainButton && c.value?.startsWith('\u0001slider'))) {
          b.removeAttribute('role')
          b.removeAttribute('aria-checked')
        }
        // Bloodline: sliders with a value, and clips. Tab stops only at a clip that is selected or has the focus; the arrow keys
        // reach the others.
        const special = isPlainButton ? controlRole(c.value) : { value: c.value }
        const isSlider = special.kind === 'slider', aClip = special.kind === 'clip'
        if (isSlider && b.role !== 'slider') b.role = 'slider'
        if (isPlainButton) {
          setAttr(b, 'aria-valuemin', isSlider ? '0' : undefined)
          setAttr(b, 'aria-valuemax', isSlider ? '100' : undefined)
          setAttr(b, 'aria-valuenow', isSlider ? special.now : undefined)
          setAttr(b, 'aria-valuetext', isSlider ? special.value : undefined)
          setAttr(b, 'aria-roledescription', aClip ? 'clip' : undefined)
          setAttr(b, 'tabindex', aClip && !(c.flags & A11Y_FLAG.selected) && c.id !== nextFocus ? '-1' : undefined)
        }
        const value = special.kind ? special.about : c.value
        const desc = !input && value && value !== c.name && !isMixedSwitch ? value : ''
        setAttr(b, 'aria-description', desc || undefined)
        const ref = host.children[idx] ?? null
        if (b.parentNode === host && (ref === b || b.nextSibling === ref)) {
          pendingMoves.delete(c.id)
        } else if (b.parentNode && typeof host.moveBefore === 'function' && b.isConnected && host.isConnected && (!b.getRootNode || !host.getRootNode || b.getRootNode() === host.getRootNode())) {
          pendingMoves.delete(c.id)
          b.setReparenting?.(true)
          try {
            host.moveBefore(b, ref === b ? b.nextSibling : ref)
          } finally {
            b.setReparenting?.(false)
          }
        } else if (b.parentNode && b.isComposing?.()) {
          pendingMoves.set(c.id, { host, idx })
        } else {
          pendingMoves.delete(c.id)
          insertPreservingFocus(b, host, ref === b ? b.nextSibling : ref, pointerFocus)
        }
      }
      const activeStillComposing = !!(activeWasInAccess && active.isComposing?.())
      const wantModal = !!(frame.modal && accessOverlay)
      let modalJustOpened = false
      let modalRestoreTarget = null
      let modalRestoreId = 0n
      if (wantModal && !modalOpen) {
        modalOpen = true
        modalJustOpened = true
        prevAccessInert = !!access.inert
        prevAccessAriaHidden = access.getAttribute?.('aria-hidden') ?? null
        prevOverlayRole = accessOverlay.getAttribute?.('role') ?? null
        prevOverlayAriaModal = accessOverlay.getAttribute?.('aria-modal') ?? null
        prevOverlayTabIndex = accessOverlay.getAttribute?.('tabindex') ?? null
        prevOverlayAriaLabel = accessOverlay.getAttribute?.('aria-label') ?? null
        modalReturnId = 0n
        modalReturnEl = null
        if (active && (activeWasInBase || (surfaceEl != null && active === surfaceEl))) {
          modalReturnEl = active
          modalReturnId = activeId
        } else if (activeWasInAccess) {
          modalReturnEl = surfaceEl ?? null
        }
        access.inert = true
        access.setAttribute?.('aria-hidden', 'true')
        accessOverlay.setAttribute?.('role', 'dialog')
        accessOverlay.setAttribute?.('aria-modal', 'true')
        if (prevOverlayAriaLabel === null && accessOverlay.getAttribute?.('aria-labelledby') == null) {
          accessOverlay.setAttribute?.('aria-label', 'Dialog')
        }
      } else if (!wantModal && modalOpen) {
        restoreModalAttrs()
        const savedId = modalReturnId
        const savedEl = modalReturnEl
        modalReturnId = 0n
        modalReturnEl = null
        const body = typeof document !== 'undefined' ? document.body : null
        const docEl = typeof document !== 'undefined' ? document.documentElement : null
        const canRestore = !activeStillComposing && (
          activeWasOwned || (lastSyncOwned && !hadExternalBlur && (active == null || active === body || active === docEl))
        )
        if (canRestore && (nextFocus === 0n || nextFocus === savedId)) {
          const byId = savedId !== 0n && !parked.has(savedId) ? nodes.get(savedId) ?? null : null
          let cand = savedId !== 0n ? byId : savedEl
          if (!cand || cand.dataset?.offscreen === '1' || cand.disabled || cand.isConnected === false || !isSurfaceOwned(cand)) {
            cand = surfaceEl ?? null
          }
          if (cand && typeof cand.focus === 'function') {
            modalRestoreTarget = cand
            if (byId && cand === byId) modalRestoreId = savedId
          }
        }
      }

      const focusMoved = nextFocus !== prevFocus
      if (focusMoved) syncedFocus = 0n
      const target = nextFocus !== 0n && !parked.has(nextFocus) ? nodes.get(nextFocus) ?? null : null
      const targetUsable = !!(target && !target.disabled && (!modalOpen || !access.contains(target)))
      const effectiveComposing = activeStillComposing && !(modalOpen && activeWasInBase)
      const focusDom = el => {
        if (!el || typeof el.focus !== 'function') return
        el.setReparenting?.(true)
        try {
          focusEl(el, pointerFocus)
        } finally {
          el.setReparenting?.(false)
        }
      }
      const focusOverlayFallback = () => {
        if (!accessOverlay) return
        const firstOv = [...(accessOverlay.children ?? [])].find(ch => !ch.disabled && !ch.dataset?.offscreen && typeof ch.focus === 'function')
        if (firstOv) {
          if (document.activeElement !== firstOv) focusDom(firstOv)
          for (const [id, b] of nodes) {
            if (b === firstOv) { syncedFocus = id; if (nextFocus !== id) restoredFocusId = id; break }
          }
        } else if (typeof accessOverlay.focus === 'function') {
          if (prevOverlayTabIndex === null) accessOverlay.setAttribute?.('tabindex', '-1')
          if (document.activeElement !== accessOverlay) focusDom(accessOverlay)
        } else if (surfaceEl && document.activeElement !== surfaceEl) {
          focusDom(surfaceEl)
        }
      }
      if (pointerDown) {
        if (targetUsable) {
          focusEl(target, true)
          syncedFocus = nextFocus
        } else if (modalJustOpened && activeWasInBase) {
          focusOverlayFallback()
        }
      } else if (!effectiveComposing) {
        if (targetUsable && syncedFocus !== nextFocus && activeWasOwned) {
          if (document.activeElement !== target) focusDom(target)
          syncedFocus = nextFocus
        } else if (targetUsable && document.activeElement === target) {
          syncedFocus = nextFocus
        } else if (modalJustOpened && activeWasOwned && (!accessOverlay.contains(active) || active.isConnected === false)) {
          focusOverlayFallback()
        } else if (modalRestoreTarget && document.activeElement !== modalRestoreTarget) {
          focusDom(modalRestoreTarget)
          if (modalRestoreId !== 0n) {
            syncedFocus = modalRestoreId
            if (nextFocus === 0n) restoredFocusId = modalRestoreId
          }
        } else if (focusMoved && nextFocus === 0n && activeWasInAccess) {
          if (modalOpen) focusOverlayFallback()
          else if (surfaceEl && typeof surfaceEl.focus === 'function') focusDom(surfaceEl)
          else active.blur?.()
        } else if (modalOpen && activeWasOwned && (!accessOverlay.contains(document.activeElement) || document.activeElement?.isConnected === false)) {
          focusOverlayFallback()
        }
      }
      lastSyncOwned = isSurfaceOwned(document.activeElement)
    } finally {
      syncing = prevSyncing
    }
    if (clearedParkedFocus && !destroyed && !syncing) action(focus, 0n)
    else if (restoredFocusId !== 0n && !destroyed && !syncing) action(focus, restoredFocusId)
  }
  sync.noteTab = noteTab
  sync.focusEl = focusEl
  sync.destroy = () => {
    destroyed = true
    unverifiedPointerFocus = null
    noteTab(false)
    restoreModalAttrs()
    lastSyncOwned = false
    hadExternalBlur = false
    modalReturnId = 0n
    modalReturnEl = null
    for (const c of containers) {
      c.removeEventListener('focusout', onFocusOut)
      c.onkeydown = null
    }
    for (const b of [...pendingBlurDrops.keys()]) clearBlurDrop(b)
    for (const id of [...parked]) nodes.get(id)?.remove()
    parked.clear()
    pendingMoves.clear()
    nodes.clear()
    spare.clear()
  }
  return sync
}

export async function start(opts = {}) {
  const surface = el('surface'), access = el('access'), back = el('back'), labelsEl = el('labels')
  const missing = [
    ['#surface', surface],
    ['#access', access],
    ['#back', back],
    ['#labels', labelsEl],
  ].filter(([, node]) => !node).map(([id]) => id)
  if (missing.length) {
    throw Error(`Missing required surface element: ${missing.join(', ')}`)
  }
  const captureScroll = opts?.captureScroll !== undefined
    ? !!opts.captureScroll : surface.dataset.captureScroll === 'true'
  const fixedHeight = surface.dataset.height && surface.dataset.height !== 'auto'
    ? posFinite(Number(surface.dataset.height)) : 0
  if (fixedHeight > 0) surface.style.height = `${fixedHeight}px`
  const ink = labelsEl.getContext('2d')
  const { overlayBack, overlayLabels, accessOverlay, createdIds: createdOverlayIds } = ensureOverlayCanvases(surface, access)
  const overlayInk = overlayLabels.getContext('2d')
  let releaseHostStyle = () => {}
  let createdLiveIds = []
  let announcer = createAnnouncer(null, null)
  const removeCreatedOverlays = () => {
    announcer.destroy()
    for (const id of createdOverlayIds) el(id)?.remove()
    for (const id of createdLiveIds) el(id)?.remove()
    releaseHostStyle()
  }
  try {
    releaseHostStyle = ensureHostStyle()
    const live = ensureLiveRegions(surface)
    createdLiveIds = live.createdIds
    announcer = createAnnouncer(live.polite, live.assertive)
  } catch (err) {
    removeCreatedOverlays()
    throw err
  }

  let startupLoss = null
  let runtimeReady = false
  const onDeviceLost = err => {
    if (!runtimeReady) {
      startupLoss ??= err
      return
    }
    // Bloodline: the graphics watcher has already started saving the project.
    if (opts.problems) teardown()
    else failRuntime(err, true)
  }
  const [wasmRes, renRes] = await Promise.allSettled([
    opts.app ?? opts.wasmModule ?? load(opts.wasmUrl).then(r => r.arrayBuffer()), // Bloodline: compiled while the scripts load.
    renderer(back, onDeviceLost, overlayBack, opts.problems, opts.close), // Bloodline
  ])
  let destroyRenderer = renRes.status === 'fulfilled' ? renRes.value[2] : () => {}
  if (wasmRes.status === 'rejected') { destroyRenderer(); removeCreatedOverlays(); throw wasmRes.reason }
  if (renRes.status === 'rejected') { removeCreatedOverlays(); throw renRes.reason }
  if (startupLoss) { destroyRenderer(); removeCreatedOverlays(); throw startupLoss }
  const bytes = wasmRes.value
  const [kind, draw] = renRes.value
  let width = 0, height = fixedHeight || posFinite(surface.clientHeight) || 134
  let scale = 1, serial = 0, sendSeq = 0, raf = 0, timer = 0, pointer = null, pointerCaptured = false
  let detachWindowPointer = null, observer = null, sync = null, tornDown = false
  let lastInputWasPointer = false, bloodPointerMode = false
  let blurredSinceInput = false, syncKeyModeOnFocus = false
  let lastFrame = null, lastStepNow = 0
  let showShapes = el('back-toggle')?.checked !== false, showLabels = el('labels-toggle')?.checked !== false, lastInterleaved = false
  function applyShapesVis() {
    const vis = showShapes ? 'visible' : 'hidden'
    const backEl = el('back')
    if (backEl) backEl.style.visibility = vis
    const ov = el('overlay')
    if (ov) ov.style.visibility = vis
    access.classList.toggle('no-shapes', !showShapes)
    accessOverlay.classList.toggle('no-shapes', !showShapes)
  }
  function applyLabelsVis() {
    const vis = showLabels ? 'visible' : 'hidden'
    const lbl = el('labels')
    if (lbl) lbl.style.visibility = vis
    const ovl = el('overlay-labels')
    if (ovl) ovl.style.visibility = vis
  }
  const cleanups = []
  const listen = (target, type, fn, opts) => {
    if (!target) return
    target.addEventListener(type, fn, opts)
    cleanups.push(() => target.removeEventListener(type, fn, opts))
  }
  let ui
  try {
    ui = await openWindow(bytes, posFinite(surface.clientWidth), height, matchMedia('(prefers-reduced-motion: reduce)').matches)
  } catch (err) {
    // Bloodline: openWindow can replace a RuntimeError with a decoded Blood trap.
    if (err instanceof WebAssembly.RuntimeError || err.message?.startsWith('Blood Wasm trap ')) opts.onAppError?.(err)
    destroyRenderer()
    removeCreatedOverlays()
    throw err
  }
  if (startupLoss) {
    destroyRenderer()
    removeCreatedOverlays()
    try { ui?.close() } catch {}
    throw startupLoss
  }
  runtimeReady = true
  opts.beforeFirst?.(ui) // Bloodline
  let shownTitle = '' // Bloodline

  function clearSchedule() {
    if (raf) { cancelAnimationFrame(raf); raf = 0 }
    if (timer) { clearTimeout(timer); timer = 0 }
  }

  function paint(frame) {
    lastInterleaved = !!draw(frame, width, height, scale, { baseInk: ink, overlayInk, showShapes, showLabels })
  }

  function releasePointer() {
    if (detachWindowPointer) {
      const detach = detachWindowPointer
      detachWindowPointer = null
      detach()
    }
    if (pointer === null) return
    const id = pointer
    const wasCaptured = pointerCaptured
    pointer = null
    pointerCaptured = false
    if (!wasCaptured || typeof surface.releasePointerCapture !== 'function') return
    try {
      if (typeof surface.hasPointerCapture !== 'function' || surface.hasPointerCapture(id)) {
        surface.releasePointerCapture(id)
      }
    } catch {}
  }

  function teardown() {
    if (tornDown) return
    tornDown = true
    lastFrame = null
    lastInterleaved = false
    releasePointer()
    observer?.disconnect()
    clearSchedule()
    sync?.destroy()
    while (cleanups.length) cleanups.pop()()
    destroyRenderer()
    while (access.firstChild) access.firstChild.remove()
    while (accessOverlay.firstChild) accessOverlay.firstChild.remove()
    removeCreatedOverlays()
    try { ui?.close() } catch {}
  }

  function failRuntime(err, forceTeardown = false) {
    // Bloodline: rescue before teardown. The window marks itself dead on a decoded trap.
    const trapped = ui?.dead || err instanceof WebAssembly.RuntimeError
    if (trapped) opts.onAppError?.(err)
    lastFrame = null
    lastInterleaved = false
    if (forceTeardown || trapped) teardown()
    else clearSchedule()
    if (!trapped || !opts.onAppError) fail(err)
  }

  // Bloodline: the latest pointer move, until the next animation frame. A move draws the whole page, so it takes
  // the place of that frame's step instead of adding one.
  let move = null
  // Bloodline: fingers and pens; see touch.js.
  let stopGlide = () => {}

  function send(type = 0, mods = 0, a = 0, b = 0, now = performance.now()) {
    const syncFocusKeyMode = syncKeyModeOnFocus
    syncKeyModeOnFocus = false
    if (tornDown || ui.dead) return null
    if (move) {
      const latest = move
      move = null
      if (type === 0) [type, mods, a, b] = latest
      // Whatever else happens comes after the move, so that a quick drag still ends where it should.
      else if (type !== ev.move && !send(...latest, now)) return null
    }
    const mySeq = ++sendSeq
    let frame
    lastFrame = null
    lastInterleaved = false
    try {
      let preQuit = false
      if (type === ev.down) {
        bloodPointerMode = true
        blurredSinceInput = false
      } else if (type === ev.key) {
        lastInputWasPointer = false
        bloodPointerMode = false
        blurredSinceInput = false
      } else if (type === ev.access && mods === focus && syncFocusKeyMode && bloodPointerMode
          && (a !== 0 || b !== 0)) {
        // Post-blur keyboard focus (such as address-bar Tab with no keydown) drops JS
        // pointer mode inside onfocus; sync Blood's last_was_pointer before focusing.
        bloodPointerMode = false
        frame = ui.step(now, ev.key, 0, 0, 0)
        preQuit = !!frame.quit
      }
      lastStepNow = now
      if (!preQuit) frame = ui.step(now, type, mods, a, b)
      if (frame.quit) {
        setText('status', 'Closed')
        setText('counter', `${++serial} · closed`)
        teardown()
        return null
      }
      lastFrame = frame
      frame.pointerFocus = lastInputWasPointer
      paint(frame)
      sync({ ...frame, controls: settled(forKeys(frame.controls), frame.focus, `${width} ${height}`) }, type === ev.down) // Bloodline
      // Bloodline: a panel is a group with its title as the name, and is announced when it opens.
      const title = panelTitle(frame.runs)
      if (title !== shownTitle) {
        shownTitle = title
        setAttr(accessOverlay, 'role', title ? 'group' : undefined)
        setAttr(accessOverlay, 'aria-label', title || undefined)
        if (title) announcer.announce(title)
      }
    } catch (err) {
      failRuntime(err, serial === 0)
      return null
    }
    if (tornDown || ui.dead) return null
    if (sendSeq !== mySeq) return lastFrame
    const state = frame.wakeup.kind === 'now' ? 'moving' : frame.wakeup.kind === 'at' ? 'waiting' : 'at rest'
    setText('counter', `${++serial} · ${state}`)
    setText('stats', `${frame.count} shapes · ${frame.runs.length} labels · ${frame.controls.length} HTML controls`)
    clearSchedule()
    if (frame.wakeup.kind === 'now') {
      raf = requestAnimationFrame(() => { raf = 0; send() })
    } else if (frame.wakeup.kind === 'at') {
      const waitMs = clampTimeoutMs(frame.wakeup.deadline - performance.now())
      timer = setTimeout(() => { timer = 0; send() }, waitMs)
    }
    // Bloodline: the page drains effects after scheduling so that `wake` works in it.
    // The cursor also calls the app directly, outside openWindow's trap guard.
    try {
      const cursor = CURSORS[ui.exports.app_cursor(ui.handle)] ?? ''
      surface.style.cursor = (pointer !== null && HELD_CURSORS[cursor]) || cursor
      opts.onFrame?.()
    } catch (err) {
      failRuntime(err)
      return null
    }
    return frame
  }

  // Bloodline: a picture arrived that a frame before should have shown.
  cleanups.push(onPicture(() => { draw.forget?.(); nextFrame() }))
  // Bloodline: asks for a frame once the clips have stopped.
  let settleTimer = 0
  const settled = settling(ms => {
    clearTimeout(settleTimer)
    settleTimer = setTimeout(nextFrame, ms)
  })
  // Bloodline: steps and draws on the next animation frame.
  function nextFrame() {
    if (tornDown || ui.dead || raf) return
    clearSchedule()
    raf = requestAnimationFrame(() => { raf = 0; send() })
  }

  function repaintIfInterleaved() {
    if (!lastInterleaved || !lastFrame || tornDown || ui.dead || !(width > 0 && height > 0)) return
    try {
      paint(lastFrame)
    } catch (err) {
      failRuntime(err)
    }
  }

  // Reuses the same timestamp for the preceding `EV.move` and `EV.scroll` so `route_event_tick`
  // never injects a `Tick` between them; an unconsumed scroll leaves `FrameBuffers` untouched.
  function dispatchScroll(movePt, sx, sy) {
    const now = movePt ? performance.now() : lastStepNow
    if (movePt && !send(ev.move, 0, movePt[0], movePt[1], now)) return false
    if (tornDown || ui.dead) return false
    const before = !captureScroll && lastFrame ? frameDigest(lastFrame) : null
    const after = send(ev.scroll, 0, sx, sy, now)
    if (!after) return false
    return captureScroll || (before !== null && frameDigest(after) !== before)
  }

  function resize() {
    if (tornDown || ui.dead) return
    const nextW = posFinite(surface.clientWidth)
    const nextH = fixedHeight || posFinite(surface.clientHeight)
    const rawDpr = typeof devicePixelRatio === 'number' ? posFinite(devicePixelRatio) : 0
    // Bloodline: the page may scale the surface (web/style.css). The canvases then have a pixel for each of the screen's.
    const box = surface.getBoundingClientRect()
    const size = posFinite(box.width / surface.offsetWidth) || 1
    const pixels = Math.min(rawDpr || 1, 3)
    const nextS = pixels * (Math.abs(size - 1) < 0.01 ? 1 : size)
    if (!nextW || !nextH || (nextW === width && nextH === height && nextS === scale)) return
    width = nextW
    height = nextH
    scale = nextS
    for (const canvas of surface.querySelectorAll('canvas:not([data-own-size])')) {
      // Bloodline: assigning the same width/height still resets and clears the canvas backing store.
      const cw = Math.round(scale === pixels ? width * scale : box.width * pixels)
      const ch = Math.round(scale === pixels ? height * scale : box.height * pixels)
      if (canvas.width !== cw) canvas.width = cw
      if (canvas.height !== ch) canvas.height = ch
    }
    send(ev.resize, 0, Math.round(width * 16), Math.round(height * 16))
  }

  function readPoint(e) {
    const box = surface.getBoundingClientRect()
    const bw = posFinite(box?.width)
    const bh = posFinite(box?.height)
    if (!bw || !bh) return null
    const x = Math.round(16 * (e.clientX - box.left) * width / bw)
    const y = Math.round(16 * (e.clientY - box.top) * height / bh)
    return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null
  }

  // Bloodline: the UI wire uses button 1 for the right button, in bits 16 and 17.
  const pointerMods = e => modBits(e) | (e.button === 2 ? 1 << 16 : 0)
  function point(type, e) {
    const pt = readPoint(e)
    if (!pt) return false
    send(type, pointerMods(e), pt[0], pt[1]) // Bloodline: Shift, Ctrl and Alt change what a drag does
    return true
  }

  try {
    const hasTabIndex = (typeof surface.getAttribute === 'function'
      ? surface.getAttribute('tabindex')
      : surface.attrs?.tabindex) != null
    const addAttrOnce = (node, name, val) => {
      const had = (typeof node.getAttribute === 'function' ? node.getAttribute(name) : node.attrs?.[name]) != null
      if (!had && typeof node.setAttribute === 'function') {
        node.setAttribute(name, val)
        cleanups.push(() => node.removeAttribute?.(name))
      }
    }
    if (!hasTabIndex && typeof surface.setAttribute === 'function') {
      surface.setAttribute('tabindex', '-1')
      cleanups.push(() => surface.removeAttribute?.('tabindex'))
    }
    addAttrOnce(back, 'aria-hidden', 'true')
    addAttrOnce(labelsEl, 'aria-hidden', 'true')
    for (const c of [access, accessOverlay]) {
      addAttrOnce(c, 'translate', 'no')
      if (c.classList && !c.classList.contains('notranslate')) {
        c.classList.add('notranslate')
        cleanups.push(() => c.classList.remove('notranslate'))
      }
    }
    const resolveFocusMode = (node, input, fromTab, ambiguous = false) => {
      const postBlur = blurredSinceInput
      blurredSinceInput = false
      if (postBlur && lastInputWasPointer
          && (fromTab || (!input && !ambiguous && isFocusVisible(node)))) {
        lastInputWasPointer = false
        syncKeyModeOnFocus = bloodPointerMode
      }
      return { pointerMode: lastInputWasPointer, postBlur }
    }
    sync = semantics(access, accessOverlay, send, (id, op, anchor, caret, text, basis) => {
      if (tornDown || ui.dead) return false
      lastFrame = null
      lastInterleaved = false
      try {
        const ok = ui.edit(performance.now(), id, op, anchor, caret, text, basis)
        send()
        return ok
      } catch (err) {
        failRuntime(err)
        return false
      }
    }, () => lastInputWasPointer, resolveFocusMode)
    setText('status', `Blood / Wasm / ${kind}`)
    setText('renderer', kind === 'WebGPU' ? 'WebGPU uses the shared WGSL shader' : 'Canvas 2D draws the shapes here')
    const onPointerUp = e => {
      if (pointer === null || pointer !== e.pointerId) return
      releasePointer()
      if (!point(ev.up, e)) send(ev.cancel)
    }
    const onPointerCancel = e => {
      if (pointer === null || e.pointerId !== pointer) return
      releasePointer()
      send(ev.cancel)
    }
    // Bloodline: gives the keyboard to the surface after a press, unless a field has it.
    const focusSurface = (frame, target) => {
      if (frame && !tornDown && !access.contains(target) && !accessOverlay.contains(target)
          && (!frame.focus || (!access.contains(document.activeElement) && !accessOverlay.contains(document.activeElement)))
          && document.activeElement !== surface) {
        sync?.focusEl(surface, true)
      }
    }
    // Bloodline: fingers and pens. The app says what is where, touch.js what the fingers mean.
    const controlsAt = ({ x, y }) => lastFrame?.controls.filter(({ rect: [left, top, w, h] }) => x >= left && x < left + w && y >= top && y < top + h) ?? []
    const gesture = gestures((a, b) => {
      const ids = controlsAt(a).map(c => c.id)
      return controlsAt(b).some(c => !ids.includes(c.id))
    })
    let using = 'mouse', holding = 0
    // Whether a finger or a pen holds something. Until it lets go, nothing else moves the pointer of the app.
    let held = false
    const at = e => {
      const pt = readPoint(e)
      return pt && { x: pt[0] / 16, y: pt[1] / 16 }
    }
    const tell = (type, x, y) => {
      using = type === 'lifted' || type === 'rested' ? 'touch' : type
      return ui.exports.app_pointer(ui.handle, ['mouse', 'touch', 'pen', 'lifted', 'rested'].indexOf(type), x, y)
    }
    const placed = c => ({ rect: c.rect, value: c.value, over: !!(c.flags & CTRL_OVERLAY) })
    const zoneAt = (x, y) => {
      const zone = tell('touch', x, y) & ~ON_HANDLE
      if (zone === ZONE.press || zone === ZONE.pad) return zone
      const controls = reachable(controlsAt({ x, y }).map(placed), lastFrame?.modal)
      const slider = controls.find(c => c.value?.startsWith('\u0001slider'))
      if (!slider) return controls.some(c => c.value?.startsWith('\u0001drawn')) ? ZONE.hold : zone
      const [, , wide, high] = slider.rect
      // A knob with its name may be wider than high, and turns up and down all the same.
      return wide < high ? ZONE.upright : wide < 2 * high ? ZONE.hold : ZONE.sideways
    }
    // How far the press of the first finger lies from the finger, which a small control beside it draws to itself.
    let shift = [0, 0]
    const drawn = ({ x, y }) => {
      const zone = tell('touch', x, y)
      if (zone & ON_HANDLE || zone === ZONE.press || zone === ZONE.pad || !lastFrame) return [0, 0]
      const to = landing(lastFrame.controls.map(placed), lastFrame.modal, x, y)
      return [to.x - x, to.y - y]
    }
    // As the wheel of a mouse, which the page and the app know already. A factor zooms.
    const turn = (x, y, dx, dy, factor) => {
      const box = surface.getBoundingClientRect()
      surface.dispatchEvent(new WheelEvent('wheel', {
        clientX: box.left + x * box.width / width, clientY: box.top + y * box.height / height,
        deltaX: -dx, deltaY: factor ? Math.max(-49, Math.min(49, -50 * Math.log2(factor))) : -dy, ctrlKey: !!factor, bubbles: true, cancelable: true,
      }))
    }
    // Bloodline: the view slides on after the finger is lifted unless less motion is selected.
    const glide = (x, y, vx, vy) => {
      let last = performance.now(), frame = 0
      stopGlide = () => { cancelAnimationFrame(frame); stopGlide = () => {} }
      const slide = () => {
        const now = performance.now(), past = Math.min(50, now - last), slower = Math.exp(-past / 325)
        last = now
        if (tornDown || document.documentElement.dataset.motion === 'less' || Math.hypot(vx, vy) < 0.02) return stopGlide()
        turn(x, y, vx * past, vy * past)
        vx *= slower
        vy *= slower
        frame = requestAnimationFrame(slide)
      }
      frame = requestAnimationFrame(slide)
    }
    const act = (actions, e) => {
      for (const [name, x, y, a, b] of actions) {
        if (tornDown || ui.dead) return
        const [px, py] = [Math.round(x * 16), Math.round(y * 16)]
        if (name === 'down') held = true
        else if (name === 'up' || name === 'cancel') held = false
        const mods = name === 'cancel' ? 0 : modBits(e) | ui.exports.app_held(ui.handle)
        if (name === 'down') {
          focusSurface(send(ev.down, mods | (e.button === 2 ? 1 << 16 : 0), px, py), e.target)
        } else if (name === 'move') {
          if (e.pointerType === 'touch') tell('touch', x, y)
          move = [ev.move, mods, px, py]
          nextFrame()
        } else if (name === 'up') send(ev.up, mods | (e.button === 2 ? 1 << 16 : 0), px, py)
        else if (name === 'cancel') send(ev.cancel)
        else if (name === 'menu') {
          if (e.pointerType === 'touch') {
            // The app keeps the hint that the mouse would see here until the next touch.
            send(ev.move, mods, px, py)
            tell('rested', x, y)
          }
          send(ev.down, mods | 1 << 16, px, py)
          send(ev.up, mods | 1 << 16, px, py)
        } else if (name === 'scroll') turn(x, y, a, b)
        else if (name === 'zoom') turn(x, y, 0, 0, a)
        else if (name === 'throw') glide(x, y, a, b)
      }
    }
    const isTouch = e => e.pointerType === 'touch' || e.pointerType === 'pen'
    // True if the event belongs to a finger or a pen, and so not to the mouse.
    const touched = (type, e) => {
      if (tornDown || ui.dead || !isTouch(e)) return false
      const pt = at(e)
      if (!pt) return true
      const pen = e.pointerType === 'pen'
      if (type === 'down' && e.isPrimary) shift = pen || held ? [0, 0] : drawn(pt)
      if (!pen && e.isPrimary) { pt.x += shift[0]; pt.y += shift[1] }
      const event = { type, id: e.pointerId, ...pt, t: e.timeStamp, pen, wide: Math.max(e.width || 0, e.height || 0) }
      // Another finger or a palm beside one that holds something says nothing about the pointer in use.
      if (type === 'down' && (pen || !held)) {
        stopGlide()
        event.zone = pen ? tell('pen', pt.x, pt.y) : zoneAt(pt.x, pt.y)
        clearTimeout(holding)
        holding = setTimeout(() => act(gesture({ type: 'time', t: e.timeStamp + HOLD_MS + 1 }), e), HOLD_MS)
        try { surface.setPointerCapture(e.pointerId) } catch {}
      }
      act(gesture(event), e)
      // Nothing stays lit where the finger was.
      if (e.pointerType === 'touch' && (type === 'up' || type === 'cancel') && !held && pointer === null && !tornDown && !ui.dead) {
        tell('lifted', pt.x, pt.y)
        send(ev.move, 0, -16, -16)
      }
      return true
    }
    // Safari zooms the page although the surface forbids it.
    for (const type of ['gesturestart', 'gesturechange']) listen(document, type, e => e.preventDefault(), { passive: false })
    // Bloodline: keep the native menu and clipboard in editable fields.
    listen(surface, 'contextmenu', e => {
      if (!isTextTarget(e.target)) e.preventDefault()
    })
    // Bloodline: no mouse or finger reaches these buttons, which let the pointer through.
    const inSyncButton = node => node?.tagName === 'BUTTON' && (access.contains(node) || accessOverlay.contains(node))
    // Bloodline: Tab after a press on a place without a control; see from-here.js.
    const pressed = pressPlace()
    for (const el of [access, accessOverlay]) listen(el, 'focusin', pressed.forget)
    const tabFromHere = e => {
      const at = pressed.take()
      if (!at || document.activeElement !== surface) return
      const all = [...(access.inert ? [] : access.children), ...accessOverlay.children]
        .filter(el => !el.disabled && !el.dataset.offscreen && el.tabIndex >= 0)
      const next = fromHere(all.map(el => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height] }), ...at, e.shiftKey)
      if (!next) return
      sync?.focusEl(all[next.at], false)
      if (next.lands) e.preventDefault()
      else sync?.noteTab(e)
    }
    // Clear post-blur and pending-Tab state on any pointerdown (including outside #surface)
    // without forwarding external clicks to Blood.
    listen(window, 'pointerdown', () => {
      if (tornDown) return
      blurredSinceInput = false
      sync?.noteTab(false)
    }, { capture: true })
    listen(surface, 'pointerdown', e => {
      if (tornDown) return
      // Bloodline: a press by VoiceOver or Narrator on Chromium. The click that follows does it.
      if (inSyncButton(e.target)) return
      pressed.press(e) // Bloodline
      lastInputWasPointer = true
      blurredSinceInput = false
      sync?.noteTab(false)
      access.classList.add('pointer-focus')
      accessOverlay.classList.add('pointer-focus')
      // Bloodline
      if (isTouch(e) && !isTextTarget(e.target)) {
        e.preventDefault()
        touched('down', e)
        return
      }
      stopGlide()
      if (using !== 'mouse' && at(e)) tell('mouse', at(e).x, at(e).y)
      if (pointer !== null || (e.button !== 0 && e.button !== 2) || !e.isPrimary) return // Bloodline
      if (e.button === 2 && isTextTarget(e.target)) return
      if (isInputElement(e.target)) {
        if (point(ev.down, e)) send(ev.cancel)
        return
      }
      e.preventDefault()
      const pt = readPoint(e)
      if (!pt) return
      let captured = false
      if (typeof surface.setPointerCapture === 'function') {
        try {
          surface.setPointerCapture(e.pointerId)
          captured = true
        } catch {}
      }
      pointer = e.pointerId
      pointerCaptured = captured
      if (!captured) {
        const capture = { capture: true }
        window.addEventListener('pointerup', onPointerUp, capture)
        window.addEventListener('pointercancel', onPointerCancel, capture)
        detachWindowPointer = () => {
          window.removeEventListener('pointerup', onPointerUp, capture)
          window.removeEventListener('pointercancel', onPointerCancel, capture)
        }
      }
      focusSurface(send(ev.down, pointerMods(e), pt[0], pt[1]), e.target) // Bloodline
    })
    listen(surface, 'pointermove', e => {
      if (isInputElement(e.target)) return
      // Bloodline: a pen that is only near moves the pointer as the mouse does.
      if (isTouch(e) && (e.pointerType === 'touch' || e.buttons)) { touched('move', e); return }
      if (e.pointerType === 'pen') gesture({ type: 'move', id: -1, x: 0, y: 0, t: e.timeStamp, pen: true })
      if (held) return
      if (using !== (isTouch(e) ? e.pointerType : 'mouse') && at(e)) tell(isTouch(e) ? e.pointerType : 'mouse', at(e).x, at(e).y)
      if (!e.isPrimary || (pointer !== null && e.pointerId !== pointer)) return
      // Bloodline: one step per animation frame.
      const pt = readPoint(e)
      if (!pt || tornDown || ui.dead) return
      move = [ev.move, pointerMods(e), pt[0], pt[1]]
      nextFrame()
    })
    listen(surface, 'pointerup', e => { if (!touched('up', e)) onPointerUp(e) })
    listen(surface, 'pointerleave', () => { if (pointer === null && !held) send(ev.move, 0, -16, -16) })
    listen(surface, 'lostpointercapture', onPointerCancel)
    listen(surface, 'pointercancel', e => { if (!touched('cancel', e)) onPointerCancel(e) })
    listen(surface, 'wheel', e => {
      if (tornDown || ui.dead || e.defaultPrevented || e.ctrlKey || e.metaKey) return
      if (!Number.isFinite(e.deltaX) || !Number.isFinite(e.deltaY)) return
      const mult = e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? (height || 600) : 1
      // EV_SCROLL uses content-motion sign (+a content right, +b content down); DOM wheel is viewport-offset.
      const dx = -e.deltaX * mult
      const dy = -e.deltaY * mult
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return
      const sx = clampI32(dx * 16)
      const sy = clampI32(dy * 16)
      if ((dx === 0 && dy === 0) || (sx === 0 && sy === 0)) return
      if (dispatchScroll(readPoint(e), sx, sy)) e.preventDefault()
    }, { passive: false })
    // Bloodline: while a panel of the page blocks the app, keys without a target belong to the panel.
    const isRootTarget = node => (!node || node === window || node === document
      || (document.body != null && node === document.body)
      || (document.documentElement != null && node === document.documentElement))
      && !document.querySelector('dialog:modal')
    const inSurface = node => !!node && (surface.contains(node) || access.contains(node) || accessOverlay.contains(node))
    // Bloodline: runs before the stock handlers and takes only the app's own shortcuts.
    let shortcuts = new Map()
    listen(window, 'keydown', e => {
      if (tornDown || ui.dead || e.defaultPrevented || e.isComposing) return
      const inside = inSurface(e.target)
      const code = shortcutCode(e, shortcuts)
      if (!code) return
      const mods = modBits(e)
      const reach = shortcuts.get(`${mods}:${code}`)
      // Bloodline: even a page-wide command can be lost when the old song is replaced.
      if (reach !== undefined && opts.deferShortcut?.(e, () => send(ev.key, mods, code))) return
      if (!inside && !isRootTarget(e.target) && reach !== 2) return
      if (isTextTarget(e.target) && !(e.target.hasList && e.key === 'ArrowDown' && !mods) && !worksWhileTyping(code, mods, accessOverlay.contains(e.target), shortcuts)) return
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat || (e.key !== ' ' && reach === undefined) || REPEATS.has(code)) send(ev.key, mods, code)
    }, { capture: true })
    // Firefox would still click a focused button when Space is released.
    listen(window, 'keyup', e => {
      if (e.key === ' ' && inSurface(e.target) && !isTextTarget(e.target)) e.preventDefault()
    }, { capture: true })
    listen(window, 'keydown', e => {
      if (tornDown || ui.dead) return
      const noMod = !e.metaKey && !e.ctrlKey && !e.altKey
      const isTab = noMod && !e.isComposing && !e.defaultPrevented && e.key === 'Tab'
        && e.keyCode !== 229 && !isNodeComposing(e.target)
      sync?.noteTab(isTab ? e : false)
      let needKeyModeSync = false
      if (noMod && !e.isComposing && !e.defaultPrevented && (e.key === 'Tab' || (!isTextTarget(e.target) && isNavKey(e.key)))) {
        needKeyModeSync = lastInputWasPointer || bloodPointerMode
        lastInputWasPointer = false
        blurredSinceInput = false
        access.classList.remove('pointer-focus')
        accessOverlay.classList.remove('pointer-focus')
      }
      const syncKeyMode = () => {
        if (needKeyModeSync && !tornDown && !ui.dead) {
          needKeyModeSync = false
          send(ev.key, 0, 0)
        }
      }
      if (e.defaultPrevented || !noMod || e.isComposing) return
      if (isTextTarget(e.target)) { syncKeyMode(); return }
      if (e.key === 'PageDown' || e.key === 'PageUp') {
        syncKeyMode()
        if (e.shiftKey) return
        const active = document.activeElement
        if (active && !isRootTarget(active) && !inSurface(active)) return
        if (!inSurface(e.target) && !(captureScroll && isRootTarget(e.target))) return
        // PageDown scrolls the viewport down -> negative EV_SCROLL content-motion delta.
        const delta = (e.key === 'PageDown' ? -1 : 1) * Math.round((height || 600) * 0.85)
        const sy = clampI32(delta * 16)
        if (sy === 0) return
        if (dispatchScroll([Math.round(width * 8), Math.round(height * 8)], 0, sy)) {
          e.preventDefault()
        }
        return
      }
      if (access.contains(e.target) || accessOverlay.contains(e.target)) { syncKeyMode(); return }
      const active = document.activeElement
      const targetIn = inSurface(e.target)
      const activeIn = inSurface(active)
      const ownsKeys = (targetIn || (captureScroll && isRootTarget(e.target)))
        && (!active || activeIn || (captureScroll && isRootTarget(active)))
        && (targetIn || !isInteractiveOutside(e.target))
        && (!active || activeIn || !isInteractiveOutside(active))
      if (!ownsKeys) { syncKeyMode(); return }
      if (e.key === 'Escape') {
        e.preventDefault()
        if (!e.repeat) send(ev.key, e.shiftKey ? 2 : 0, 27)
        else syncKeyMode()
      } else if (typeof e.key === 'string' && e.key.length === 1) {
        e.preventDefault()
        if (!e.repeat) send(ev.key, e.shiftKey ? 2 : 0, e.key.codePointAt(0))
        else syncKeyMode()
      } else {
        syncKeyMode()
        if (isTab) tabFromHere(e) // Bloodline
      }
    })
    listen(window, 'blur', () => {
      sync?.noteTab(false)
      releasePointer()
      // Bloodline: fingers and pens let go too.
      gesture({ type: 'cancel' })
      held = false
      clearTimeout(holding)
      stopGlide()
      send(ev.cancel)
      blurredSinceInput = true
    })
    observer = new ResizeObserver(resize)
    observer.observe(surface)
    listen(window, 'resize', resize)
    listen(window, 'pagehide', e => {
      if (e.persisted) return
      teardown()
    })
    listen(el('back-toggle'), 'change', e => {
      showShapes = !!e.target.checked
      applyShapesVis()
      repaintIfInterleaved()
    })
    listen(el('labels-toggle'), 'change', e => {
      showLabels = !!e.target.checked
      applyLabelsVis()
      repaintIfInterleaved()
    })
    showShapes = el('back-toggle')?.checked !== false
    showLabels = el('labels-toggle')?.checked !== false
    listen(el('inspect'), 'change', e => {
      access.classList.toggle('inspect', e.target.checked)
      accessOverlay.classList.toggle('inspect', e.target.checked)
    })
    teardown.announce = announcer.announce
    if (!showShapes) applyShapesVis()
    if (!showLabels) applyLabelsVis()
    resize()
    // Bloodline: what the page needs. `wake` steps and draws again on the next animation frame.
    // Bloodline: `close` is for a trap in a host call, outside the UI step.
    // Bloodline: `announce` tells screen readers a short text, and `listenFor` takes the keys of `app_shortcuts`.
    return { exports: ui.exports, handle: ui.handle, close: teardown, wake: nextFrame, announce: announcer.announce, listenFor: text => { shortcuts = readShortcuts(text) } }
  } catch (err) {
    teardown()
    throw err
  }
}

function fail(err) {
  setText('status', 'Preview unavailable')
  const errEl = el('error')
  if (errEl) {
    errEl.hidden = false
    errEl.textContent = err?.message ?? String(err)
  }
}
// Bloodline: the page calls start() itself.
