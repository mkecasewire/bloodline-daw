// Bloodline: icons in the app. A text that begins with U+0004 names a shape of `icon-shapes.js`: "\u0004play", or "\u0004play on"
// for the filled one. It is painted in the colour of the text, as large as the text's box.
import { SHAPES } from './icon-shapes.js'

const GRID = 24
const paths = new Map()

function pathOf(words) {
  let path = paths.get(words)
  if (path === undefined) {
    const [name, on] = words.split(' ')
    const shape = Object.hasOwn(SHAPES, name) ? SHAPES[name][on ? 1 : 0] : null
    // `tools/page_check.mjs` fails on errors in the console.
    if (!shape) console.error(`There is no icon ${name}. Add it to a list in art/icons/ and run tools/icons.mjs`)
    paths.set(words, path = shape && new Path2D(shape))
  }
  return path
}

/** Draws a text run that names an icon, in the space of the page, from a whole pixel of the screen on. */
export function paintIcon(ink, { text, ink: colour, x, y, w, h }, scale) {
  const path = pathOf(text.slice(1))
  if (!path) return
  ink.save()
  ink.translate(Math.round(x * scale) / scale, Math.round(y * scale) / scale)
  ink.scale(w / GRID, h / GRID)
  ink.fillStyle = colour
  ink.fill(path)
  ink.restore()
}
