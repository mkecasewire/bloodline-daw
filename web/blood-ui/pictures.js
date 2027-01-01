// Bloodline: pictures in the app. A text that begins with U+0003 names a file of web/art/ and which picture of its strip:
// "\u0003knob-black-64 17". The number at the end of a name says how many pictures lie below each other in the file. A strip is
// normally loaded when it is first drawn. A window can bring its opening strips along.
import { fetchPart } from '../late.js'

const strips = new Map()
const waiting = new Set()

/** Calls `fn` when a picture that was drawn before it had arrived is there. Returns how to stop that. */
export function onPicture(fn) {
  waiting.add(fn)
  return () => waiting.delete(fn)
}

async function decode(name) {
  const { ok, arrayBuffer } = await fetchPart(new URL(`../art/${name}.webp`, import.meta.url))
  if (!ok) throw Error(`There is no picture ${name}`)
  return { image: await createImageBitmap(new Blob([await arrayBuffer()])), frames: Number(name.split('-').pop()) || 1 }
}

/** Start decoding in the song page while the instrument document and its scripts load.
 * The returned entries belong to that window only, and survive a move to another screen. */
export function preparePictures(names) {
  return names.map(name => {
    const entry = { name }
    entry.ready = decode(name).then(strip => (entry.strip = strip), () => null)
    return entry
  })
}

/** Adopt finished strips synchronously. Slow ones follow the normal repaint path
 * without holding up the controls, and a failed preload gets a regular load. */
export function usePictures(entries) {
  for (const { name, strip, ready } of entries) {
    if (strip) strips.set(name, strip)
    else {
      strips.set(name, null)
      load(name, ready).catch(error => console.warn(error.message))
    }
  }
}

async function load(name, prepared) {
  strips.set(name, (prepared && await prepared) || await decode(name))
  for (const fn of waiting) fn()
}

/** Draws a text run that names a picture, in the space of the page. */
export function paintPicture(ink, { text, x, y, w, h }) {
  const [name, frame] = text.slice(1).split(' ')
  if (!strips.has(name)) {
    strips.set(name, null)
    load(name).catch((error) => console.warn(error.message))
  }
  const strip = strips.get(name)
  if (!strip) return
  const { image, frames } = strip
  const high = image.height / frames
  ink.drawImage(image, 0, high * Math.min(frames - 1, Number(frame) || 0), image.width, high, x, y, w, h)
}
