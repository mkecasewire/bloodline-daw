// Bloodline: pictures in the app. A text that begins with U+0003 names a file of web/art/ and which picture of its strip:
// "\u0003knob-black-64 17". The number at the end of a name says how many pictures lie below each other in the file. A strip is
// loaded when it is first drawn, kept in a bounded LRU cache shared with the song page when open in an instrument window, and
// notifications wait until all pictures started together finish so the window paints once.
import { fetchPart } from '../late.js'

const MAX_BYTES = 64 * 1024 * 1024
const waiting = new Set()
const pending = new Set()
const tracked = new Set()

export function createPictureStore(maxBytes = MAX_BYTES) {
  return { strips: new Map(), loading: new Map(), bytes: 0, maxBytes }
}

const localStore = createPictureStore()

function getStore() {
  const owner = typeof parent !== 'undefined' && parent !== window ? parent : typeof opener !== 'undefined' ? opener : null
  return owner?.faceLink?.pictures ?? localStore
}

function stripBytes(entry) {
  return entry?.bytes ?? 0
}

function trim(store, incoming) {
  while (store.bytes + incoming > store.maxBytes && store.strips.size > 0) {
    const oldest = store.strips.keys().next().value
    const entry = store.strips.get(oldest)
    store.strips.delete(oldest)
    store.bytes -= stripBytes(entry)
    entry?.image?.close?.()
  }
}

function touch(store, name, entry) {
  store.strips.delete(name)
  store.strips.set(name, entry)
}

let batchLoaded = false

function finish(name, loaded) {
  tracked.delete(name)
  if (loaded) batchLoaded = true
  if (pending.delete(name) && pending.size === 0 && batchLoaded) {
    batchLoaded = false
    for (const fn of waiting) fn()
  }
}

/** Calls `fn` when all pictures that were drawn before they had arrived are there. Returns how to stop that. */
export function onPicture(fn) {
  waiting.add(fn)
  return () => waiting.delete(fn)
}

function startLoad(store, name, { loader = fetchPart, decode = (blob) => createImageBitmap(blob) } = {}) {
  const existing = store.loading.get(name)
  if (existing) return existing
  const promise = (async () => {
    const { ok, arrayBuffer } = await loader(new URL(`../art/${name}.webp`, import.meta.url))
    if (!ok) throw Error(`There is no picture ${name}`)
    const image = await decode(new Blob([await arrayBuffer()]))
    if (store.strips.has(name)) {
      image?.close?.()
      return true
    }
    const bytes = 4 * image.width * image.height
    trim(store, bytes)
    store.strips.set(name, { image, frames: Number(name.split('-').pop()) || 1, bytes })
    store.bytes += bytes
    return true
  })().finally(() => {
    store.loading.delete(name)
  })
  store.loading.set(name, promise)
  return promise
}

/** Draws a text run that names a picture, in the space of the page. */
export function paintPicture(ink, { text, x, y, w, h }, options) {
  const store = options?.store ?? getStore()
  const [name, frame] = text.slice(1).split(' ')
  const strip = store.strips.get(name)
  if (strip) {
    touch(store, name, strip)
    const { image, frames } = strip
    const high = image.height / frames
    ink.drawImage(image, 0, high * Math.min(frames - 1, Number(frame) || 0), image.width, high, x, y, w, h)
    return
  }
  if (!tracked.has(name)) {
    tracked.add(name)
    pending.add(name)
    let loaded = false
    startLoad(store, name, options)
      .then(() => { loaded = true })
      .catch((error) => console.warn(error.message))
      .finally(() => finish(name, loaded))
  }
}
