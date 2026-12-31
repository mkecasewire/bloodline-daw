// Which letters of a line have been sung, for lyrics whose words have times: `words` are `{ at, from }`, the letter before which each
// stands and its second. Letters are counted without spaces, so it does not matter how a line is broken into rows.

const letters = (text) => [...text].filter((c) => c.trim())

/** For each letter of `text` whether it has begun by `time`. A line without times for words is all there. */
export function sungLetters(text, words, time) {
  const next = words?.find(({ from }) => from > time)
  const done = next ? letters([...text].slice(0, next.at).join('')).length : Infinity
  return letters(text).map((_, i) => i < done)
}

/** The part of `row` that was sung, whose letters are those of `sung` from place `from`; and the place after it. */
export function sungPart(row, sung, from) {
  const all = letters(row).length
  let left = sung.slice(from, from + all).filter(Boolean).length
  let part = ''
  if (left) for (const c of row) {
    if (c.trim() && !left--) break
    part += c
  }
  return { part: part.trimEnd(), next: from + all }
}

/** Writes `row` with its middle at `x`, and what was sung of it again on top in its own way: `paint(true)` and `paint(false)` write it. */
export function paintSung(context, row, part, x, paint) {
  paint(false)
  if (!part) return
  const [whole, done] = [context.measureText(row).width, context.measureText(part).width]
  // Arabic and Hebrew begin at the right.
  const left = /[\u0590-\u08ff]/.test(row) ? x + whole / 2 - done : x - whole / 2
  context.save()
  context.beginPath()
  context.rect(left, -1e5, done, 2e5)
  context.clip()
  paint(true)
  context.restore()
}
