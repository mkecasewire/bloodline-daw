import { shownNote } from './note-names.js'

// Page geometry in CSS pixels at a fixed staff space of 8. All SVG outlines are original.
const WIDTH = 840, LEFT = 111, RIGHT = WIDTH - 42, SPACE = RIGHT - LEFT
// Free space between two staves, and what is added between two rows.
const STAFF_GAP = 10, ROW_GAP = 16
const ink = '#17191c'
export const escape = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const text = (x, y, s, size = 13, attrs = '') => `<text x="${x}" y="${y}" font-size="${size}" ${attrs}>${escape(s)}</text>`
const line = (x, y, x2, y2, width = 1) => `<path stroke="${ink}" stroke-width="${width}" d="M${x} ${y}L${x2} ${y2}"/>`
const path = (d) => `<path d="${d}"/>`
const group = (x, y, body) => `<g transform="translate(${x} ${y})">${body}</g>`
const center = 'text-anchor="middle"'
const clefs = {
  treble: '<path d="M13 29C1 34 -1 21 10 18C22 14 23 33 10 33C-3 33 -4 19 9 9C16 3 19 -5 13 -10C5 -3 10 9 13 23L16 39C18 48 4 48 6 40" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="7" cy="40" r="2.7"/>',
  bass: path('M2 26Q19 19 18 7C17 -4 0 -2 1 9C2 14 10 11 7 6Q5 4 3 6C6 -2 15 0 14 9Q14 18 2 26') + '<circle cx="22" cy="4" r="1.6"/><circle cx="22" cy="12" r="1.6"/>',
  alto: path('M0 0h4v32H0zM6 0h1.5v32H6zM8 16Q13 10 11 0C30 -4 26 15 15 14C26 17 30 36 11 32Q13 22 8 16M13 3Q14 9 12 12C21 14 23 -2 13 3M12 20Q14 23 13 29C23 34 21 18 12 20'),
  drums: path('M5 7h4v18H5zM13 7h4v18h-4z'),
  tab: [...'TAB'].map((letter, i) => text(12, 9 + i * 11, letter, 12, 'text-anchor="middle" font-family="sans-serif" font-weight="bold"')).join(''),
}

// The bottom line of a staff. Tablature has a line for each string.
const depth = (staff) => ((staff.lines ?? 5) - 1) * 8

function signature(staff, bar, key, start, meter) {
  const middle = (depth(staff) - 32) / 2
  let body = start ? group(4, staff.clef === 'tab' ? middle : 0, clefs[staff.clef]) : ''
  let x = start ? 34 : 4
  const signs = key > 0 ? [0, 3, -1, 2, 5, 1, 4] : [4, 1, 5, 2, 6, 3, 7]
  for (let i = 0; i < Math.abs(key); i++) {
    const shift = staff.clef === 'bass' ? 2 : staff.clef === 'alto' ? 1 : 0
    if (staff.clef !== 'drums' && staff.clef !== 'tab') body += text(x, 6 + (signs[i] + shift) * 4, key > 0 ? '♯' : '♭', 19)
    x += 10
  }
  if (meter) body += text(x + 10, 14 + middle, bar.top, 17, center) + text(x + 10, 30 + middle, bar.bottom, 17, center)
  return body
}

function rest(value) {
  if (value <= 2) return path(`M-5 ${value < 2 ? 8 : 12}h10v4h-10z`)
  if (value === 4) return path('M-4 2L4 11L0 17L5 22Q-5 18 -1 29Q-10 20 0 19L-4 14L0 9Z')
  let body = line(4, 10, -2, 26, 1.6)
  for (let i = 0; i < Math.log2(value / 4); i++) body += group(-2 * i, 6 * i, path('M4 10Q-5 17 -5 11C-5 7 0 8 -1 12Z'))
  return body
}

// How far a rest reaches above and below the top line.
const restTop = (value) => value === 2 ? 12 : value <= 2 ? 8 : value === 4 ? 2 : 7
const restBottom = (value) => value === 2 ? 16 : value <= 2 ? 12 : value === 4 ? 30 : 27

// The rests of a bar, once its notes are drawn. With two voices, those of the upper one go up and those of the lower one down
// until they are clear of all in `boxes`. A rest that both have is drawn once.
function drawRests(marks, positions, width, boxes, bottom) {
  const rests = marks.filter((m) => !m.heads.length)
  const poly = marks.some((m) => m.voice)
  const middle = Math.floor((bottom - 32) / 16) * 8
  let body = ''
  for (const m of rests) {
    const both = rests.some((o) => o.voice !== m.voice && o.at === m.at && (m.full ? o.full : o.value === m.value && o.dots === m.dots))
    if (both && m.voice) continue
    const x = m.full ? width / 2 : positions.get(m.at), value = m.full ? 1 : m.value
    const step = m.voice ? 8 : -8
    let drop = middle + (poly && !both ? step : 0)
    const box = () => ({ left: x - 8, right: x + 8 + 5 * m.dots, top: drop + restTop(value) - 1, bottom: drop + restBottom(value) + 1 })
    const hit = (a) => boxes.some((b) => b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top)
    if (poly) while (hit(box())) drop += step
    body += group(x, drop, rest(value))
    for (let dot = 0; dot < m.dots; dot++) body += `<circle cx="${x + 9 + dot * 5}" cy="${drop + 12}" r="1.6"/>`
    // Outside the staff, a long rest has a line of its own to hang from or to lie on.
    const own = drop + (value === 2 ? 16 : 8)
    if (value <= 2 && (own < 0 || own > bottom)) body += line(x - 9, own, x + 9, own)
    boxes.push(box())
  }
  return body
}

function chord(heads, chromatic = 0) {
  const notes = new Set(heads.map((h) => (h.pitch - chromatic + 24) % 12))
  if (notes.size < 3) return ''
  for (const root of notes) {
    const has = (d) => notes.has((d + root) % 12)
    if (!has(7) || (!has(3) && !has(4))) continue
    return shownNote(['C','D♭','D','E♭','E','F','F♯','G','A♭','A','B♭','B'][root]) + (has(3) ? 'm' : '') + (has(10) ? '7' : has(11) ? 'maj7' : '')
  }
  return ''
}

// The widest sign at a given tick determines its column across all staves.
function columns(staves, index) {
  const places = new Map([[0, 24]])
  for (const { staff } of staves) {
    for (const mark of staff.bars[index]) {
      const signs = mark.heads.filter((h) => h.sign).length
      const width = Math.max(25 + signs * 10 + mark.dots * 5, 7 * (mark.lyric?.length || 0) + 9, mark.heads.length >= 3 ? 42 : 0)
      places.set(mark.at, Math.max(places.get(mark.at) || 0, width))
    }
  }
  const ticks = [...places.keys()].sort((a, b) => a - b)
  let width = 0
  for (const tick of ticks) {
    const space = places.get(tick)
    places.set(tick, width + space / 2)
    width += space
  }
  return { places, width: Math.max(102, width + 10) }
}

// Frets stand on the lines of their strings. The rhythm stands below them, or above for the first of two voices, unless a
// staff of notes above has it already. `boxes` and `signs` are as in drawMeasure.
function drawFrets(staff, index, positions, width, boxes, signs, rhythm, chromatic) {
  const marks = staff.bars[index], bottom = depth(staff)
  const poly = marks.some((m) => m.voice)
  let body = '', before, named = -1
  for (const m of marks) {
    const x = m.full ? width / 2 : positions.get(m.at)
    const up = poly && !m.voice, dir = up ? -1 : 1
    for (const h of m.heads) {
      const fret = h.before ? `(${h.fret})` : String(h.fret), room = 6 * fret.length + 2
      body += `<rect x="${x - room / 2}" y="${h.y * 4 - 4}" width="${room}" height="8" fill="white"/>`
        + text(x, h.y * 4 + 3.6, fret, 10, center + ' font-family="sans-serif"')
      boxes.push({ left: x - room / 2, right: x + room / 2, top: h.y * 4 - 4, bottom: h.y * 4 + 4 })
    }
    if (!rhythm) continue
    const name = chord(m.heads, chromatic)
    if (name && named !== m.at) {
      signs.push({ x, y: -36, size: 13, text: name, attrs: center + ' font-family="sans-serif" font-weight="600"' })
      named = m.at
    }
    if (m.lyric) signs.push({ x, size: 12, text: m.lyric, attrs: center, lyric: true })
    if (m.three) signs.push({ x: x + 17, y: up ? -26 : bottom + 32, size: 12, text: '3', attrs: center + ' font-style="italic"', down: !up })
    if (!m.heads.length) continue
    const from = up ? -8 : bottom + 8, end = from + dir * (m.value === 2 ? 8 : 16)
    for (let dot = 0; dot < m.dots; dot++) body += `<circle cx="${x + 5 + dot * 5}" cy="${from}" r="1.6"/>`
    boxes.push({ left: x - 9, right: x + Math.max(9, 2 + 5 * m.dots), top: Math.min(from, end) - 2, bottom: Math.max(from, end) + 2 })
    if (m.value < 2) continue
    body += line(x, from, x, end, 1.3)
    for (const [n, beam] of m.beams.entries()) {
      const y = end - dir * n * 5
      if (beam === 'left' || beam === 'right') body += line(x, y, x + (beam === 'left' ? -8 : 8), y, 3)
      else if (beam !== 'begin' && before?.voice === m.voice) {
        body += line(positions.get(before.at), y, x, y, 3)
        boxes.push({ left: positions.get(before.at), right: x, top: y - 2, bottom: y + 2 })
      }
    }
    if (!m.beams.length) for (let n = 0; n < Math.log2(m.value / 4); n++) body += line(x, end - dir * n * 5, x + 7, end - dir * (n * 5 + 4), 2)
    before = m
  }
  return rhythm ? body + drawRests(marks, positions, width, boxes, bottom) : body
}

// Moves a sign up or down from its usual baseline until it lies over nothing, and keeps its place in `boxes`.
function place(boxes, x, width, y, size, down) {
  for (;;) {
    const top = y - size * 0.75, bottom = y + size * 0.25
    const hit = boxes.find((b) => b.left < x + width / 2 && b.right > x - width / 2 && b.top < bottom && b.bottom > top)
    if (!hit) {
      boxes.push({ left: x - width / 2, right: x + width / 2, top, bottom })
      return y
    }
    y = down ? hit.bottom + size * 0.75 + 2 : hit.top - size * 0.25 - 2
  }
}

// The notes of a bar. `boxes` gets the space they take, and `signs` what has to find a place around them.
function drawMeasure(staff, index, positions, width, boxes, signs, chromatic) {
  const marks = staff.bars[index]
  const poly = marks.some((m) => m.voice)
  let body = '', lastChord = -1
  const stems = new Map()
  // Give each run one straight primary beam, clearing the highest (or lowest) head.
  const beams = new Map()
  let run = []
  for (const m of marks) {
    if (m.beams[0] === 'begin') run = []
    if (!m.beams.length) continue
    run.push(m)
    if (m.beams[0] !== 'end') continue
    const heights = run.flatMap((note) => note.heads.map((h) => h.y * 4))
    if (!heights.length) continue
    const level = m.voice ? Math.max(...heights) + 25 : Math.min(...heights) - 25
    for (const note of run) beams.set(note, level)
    run = []
  }
  const shift = staff.octaves[index]
  if (shift) signs.push({ x: 13, y: -22, size: 11, text: Math.abs(shift) === 2 ? '15ma' : shift > 0 ? '8va' : '8vb', attrs: center })
  for (const m of marks) {
    const x = m.full ? width / 2 : positions.get(m.at)
    const heads = [...m.heads].sort((a, b) => a.y - b.y)
    const top = (heads[0]?.y ?? 4) * 4, bottom = (heads.at(-1)?.y ?? 4) * 4
    const up = poly || staff.clef === 'drums' ? !m.voice : m.beams.length ? true : top + bottom > 32
    const dir = up ? -1 : 1
    const name = staff.clef === 'drums' ? '' : chord(heads, chromatic)
    if (name && lastChord !== m.at) {
      signs.push({ x, y: -36, size: 13, text: name, attrs: center + ' font-family="sans-serif" font-weight="600"' })
      lastChord = m.at
    }
    if (m.three) signs.push({ x: x + 17, y: -18, size: 12, text: '3', attrs: center + ' font-style="italic"' })
    if (m.lyric) signs.push({ x, size: 12, text: m.lyric, attrs: center, lyric: true })
    if (!heads.length) continue
    boxes.push({ left: x - 8 - 10 * heads.filter((h) => h.sign).length, right: x + 9 + 5 * m.dots, top: top - 5, bottom: bottom + 5 })
    // The lines between a far note and the staff take space, too.
    if (top < 0) boxes.push({ left: x - 8, right: x + 8, top, bottom: 0 })
    if (bottom > 32) boxes.push({ left: x - 8, right: x + 8, top: 32, bottom })
    for (let y = -8; y >= top; y -= 8) body += line(x - 8, y, x + 8, y)
    for (let y = 40; y <= bottom; y += 8) body += line(x - 8, y, x + 8, y)
    let offset = 0, sign = 0
    const next = marks.find((n) => n.voice === m.voice && n.at > m.at)
    const end = (next ? positions.get(next.at) : width) - 4
    for (const [i, h] of heads.entries()) {
      const y = h.y * 4
      offset = i && heads[i - 1].y + 1 >= h.y && !offset ? 9 : 0
      if (h.sign) body += text(x - 8 - 9 * sign++, y + 5, h.sign, 16, 'text-anchor="end"')
      const fill = `stroke="${ink}" stroke-width="1.6" fill="${m.value <= 2 ? 'white' : ink}"`
      const head = h.shape === 'cross' ? line(-4,-4,4,4,1.8) + line(-4,4,4,-4,1.8)
        : h.shape === 'diamond' ? `<path d="M-4.5 0L0 -4L4.5 0L0 4Z" ${fill}/>`
        : h.shape === 'triangle' ? `<path d="M-4.5 3.5L0 -4L4.5 3.5Z" ${fill}/>`
        : `<ellipse rx="4.5" ry="3" ${fill} transform="rotate(-19)"/>`
      body += group(x + offset, y, head)
      if (h.mark) signs.push({ x, y: -10, size: 13, text: h.mark, attrs: center + ' font-family="sans-serif"' })
      if (h.before || h.after) boxes.push({ left: h.before ? x - 16 : x, right: h.after ? end : x, top: y, bottom: y + 12 })
      if (h.after) {
        body += path(`M${x + 4} ${y + 5}Q${(end+x)/2} ${y+16} ${end} ${y+5}Q${(end+x)/2} ${y+12} ${x+4} ${y+5}`)
      }
      if (h.before && m.at === 0) body += group(x, y, path('M-16 7Q-9 12 -4 5Q-10 9 -16 7'))
    }
    for (let dot = 0; dot < m.dots; dot++) body += `<circle cx="${x + 9 + dot * 5}" cy="${top % 8 ? top : top - 4}" r="1.6"/>`
    if (m.value < 2) continue
    const sx = x - dir * 4.4, tip = beams.get(m) ?? ((up ? top : bottom) + dir * 26)
    body += line(sx, up ? bottom : top, sx, tip, 1.3)
    boxes.push({ left: sx - 2, right: sx + (m.value < 8 || m.beams.length ? 2 : 12), top: Math.min(top, tip - 2), bottom: Math.max(bottom, tip + 2) })
    if (m.value < 8) continue
    if (!m.beams.length) {
      for (let n = 0; n < Math.log2(m.value / 4); n++) body += group(sx, tip - n * dir * 6, path(`M0 0q11 ${-dir * 7} 6 ${-dir * 16}q1 ${dir * 7} -6 ${dir * 10}Z`))
    }
    for (const [n, beam] of m.beams.entries()) {
      const key = `${m.voice}/${n}`, sy = tip - dir * n * 6
      const previous = stems.get(key)
      if (beam === 'left' || beam === 'right') body += line(sx, sy, sx + (beam === 'left' ? -8 : 8), sy, 4)
      else if (previous && beam !== 'begin') {
        body += line(previous.x, previous.y, sx, sy, 4)
        // Nothing goes between a beam and the staff.
        boxes.push({ left: previous.x, right: sx, top: Math.min(sy - 2, up ? 0 : 32), bottom: Math.max(sy + 2, up ? 0 : 32) })
      }
      stems.set(key, { x: sx, y: sy })
    }
  }
  return body + drawRests(marks, positions, width, boxes, depth(staff))
}

// The note that a tempo counts, its middle left of `x`.
const counted = (x, y, dots) => group(x + 4, y - 2, '<ellipse rx="3.6" ry="2.5" transform="rotate(-19)"/>' + line(3.3, 0, 3.3, -11, 1.1))
  + Array.from({ length: dots }, (_, i) => `<circle cx="${x + 11 + i * 4}" cy="${y - 2}" r="1.3"/>`).join('')

// One staff of a row, and how far it reaches above and below its top line. Lyrics share a baseline under all else.
function drawStaff({ p, staff, first }, { bars, tempos = [], rehearsals = [] }, row, extra, scale, number) {
  const bottom = depth(staff)
  const boxes = [{ left: 0, right: 0, top: -12, bottom: bottom + 12 }]
  const drawn = []
  const words = []
  let x = 0
  for (const c of row) {
    const width = c.col.width + extra
    const positions = new Map([...c.col.places].map(([at, off]) => [at, off * width / c.col.width]))
    const own = [], signs = []
    let marks = signature(staff, bars[c.i], c.key ? p.keys[c.i] : 0, c.first, c.meter)
      + group(c.margin, 0, staff.clef === 'tab' ? drawFrets(staff, c.i, positions, width, own, signs, first, p.chromatic) : drawMeasure(staff, c.i, positions, width, own, signs, p.chromatic))
      + line(0, 0, 0, bottom)
    if (c.first) own.push({ left: -c.margin, right: -c.margin + 30, top: -12, bottom: bottom + 12 })
    if (first) for (const d of p.dynamics) if (d.bar === c.i) {
      signs.push({ x: positions.get(d.at) ?? 8, y: bottom + 26, size: 15, text: d.text, attrs: center + ' font-style="italic" font-weight="bold"', down: true })
    }
    // Over the first staff only. A change between two notes stands over the one before it.
    if (number !== null) for (const t of tempos) if (t.bar === c.i) {
      const column = Math.max(...[...positions.keys()].filter((at) => at <= t.at))
      const said = `= ${t.bpm}`, room = 14 + 4 * t.dots + said.length * 7.2
      signs.push({ x: positions.get(column) - 6 + room / 2, y: -38, size: 12, text: said, attrs: 'font-weight="bold"', room, dots: t.dots })
    }
    if (number !== null) for (const r of rehearsals) if (r.bar === c.i) {
      const column = Math.max(...[...positions.keys()].filter((at) => at <= r.at))
      const label = [...r.text].slice(0, 36).join('')
      const room = label.length * 8 + 12
      const left = Math.min(positions.get(column) - 6, SPACE / scale - x - c.margin - room)
      signs.push({ x: left + room / 2, y: -56, size: 20, text: label, room, boxed: true })
    }
    // Last, so that it is the number that gives way to a chord name.
    if (number !== null) signs.push({ x: 6 - c.margin, y: -37, size: 10, text: c.i + number, attrs: center + ' font-family="sans-serif"' })
    const bar = { x, c, width, marks }
    const reach = (b) => ({ ...b, left: b.left + x + c.margin, right: b.right + x + c.margin })
    boxes.push(...own.map(reach))
    for (const s of signs) {
      if (s.lyric) { words.push({ bar, s }); continue }
      const y = place(boxes, x + c.margin + s.x, s.room ?? String(s.text).length * s.size * 0.6, s.y, s.size, s.down)
      if (s.boxed) {
        const mid = c.margin + s.x
        bar.marks += `<rect x="${mid - s.room / 2}" y="${y - 14}" width="${s.room}" height="18" fill="none" stroke="${ink}"/>`
          + text(mid, y, s.text, 13, center + ' font-weight="bold"')
      } else if (s.room) bar.marks += counted(c.margin + s.x - s.room / 2, y, s.dots) + text(c.margin + s.x - s.room / 2 + 13 + 4 * s.dots, y, s.text, s.size, s.attrs)
      else bar.marks += text(c.margin + s.x, y, s.text, s.size, s.attrs)
    }
    drawn.push(bar)
    x += c.margin + width
  }
  let below = Math.max(...boxes.map((b) => b.bottom))
  if (words.length) {
    const y = Math.max(bottom + 26, below + 12)
    for (const { bar, s } of words) bar.marks += text(bar.c.margin + s.x, y, s.text, s.size, s.attrs)
    below = y + 4
  }
  const above = Math.max(...boxes.map((b) => -b.top))
  const draw = (base) => drawn.map(({ x, c, width, marks }) => `<g transform="translate(${LEFT + x * scale} ${base}) scale(${scale} 1)"><rect data-bar="${c.i}" y="${-above}" width="${width + c.margin}" height="${above + below}" fill="transparent"/>${marks}</g>`).join('')
  return { p, first, above, bottom, height: above + below, draw }
}

// Stretch a curly brace from the first line of the treble staff to the last of the bass.
function brace(y, height) {
  const curve = path('M0 0C-18 19 3 39 -12 50C3 61 -18 81 0 100C-12 81 9 61 -10 50C9 39 -12 19 0 0')
  return `<g class="brace" transform="translate(${LEFT - 3} ${y}) scale(1 ${height / 100})">${curve}</g>`
    + line(LEFT, y, LEFT, y + height)
}

/** Reflow the selected parts. Keep all staves on the same tick grid, even across a page break. */
export function sheetPages(song, paper = 'A4', part = -1) {
  const height = paper === 'Letter' ? 1087 : 1188
  const parts = song.parts.filter((_, i) => part < 0 || part === i)
  const staves = parts.flatMap((p) => p.staves.map((staff, i) => ({ p, staff, first: !i })))
  const pages = []
  let body = '', y = 0
  const title = song.title || 'Sheet music'
  function finish() {
    if (!body) return
    const heading = text(42, 52, title.slice(0, 41), 23, 'font-weight="bold"')
      + text(RIGHT, 52, part < 0 ? 'Full score' : parts[0].name.slice(0, 22), 13, 'text-anchor="end"')
    const footer = text(WIDTH / 2, height - 24, pages.length + 1, 12, center)
    pages.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${height}" fill="${ink}" font-family="Georgia,serif"><rect width="100%" height="100%" fill="white"/>${heading}${body}${footer}</svg>`)
    body = ''
  }
  for (let i = 0; i < song.bars.length;) {
    const row = []
    let used = 0
    while (i < song.bars.length) {
      const bar = song.bars[i], prev = song.bars[i - 1], first = !row.length
      const meter = !prev || prev.top !== bar.top || prev.bottom !== bar.bottom
      const key = first || parts.some((p) => p.keys[i] !== p.keys[i - 1])
      const margin = (first ? 34 : 4) + (key ? Math.max(0, ...parts.map((p) => Math.abs(p.keys[i]))) * 10 : 0) + (meter ? 24 : 0)
      const col = columns(staves, i)
      if (!first && used + margin + col.width > SPACE) break
      row.push({ i, margin, col, meter, key, first })
      used += margin + col.width
      i++
    }
    const extra = Math.max(0, SPACE - used) / row.length
    const scale = Math.min(1, SPACE / used)
    for (let start = 0; start < staves.length;) {
      // Make the page break before a player, never between their two staves.
      const batch = []
      let tall = 0
      while (start < staves.length) {
        const count = staves[start].p.staves.length
        const pair = staves.slice(start, start + count).map((s, i) =>
          drawStaff(s, song, row, extra, scale, batch.length || i ? null : song.first ?? 1))
        const needed = pair.reduce((sum, d) => sum + d.height + STAFF_GAP, 0)
        if (batch.length && tall + needed > height - 118) break
        batch.push(...pair)
        tall += needed
        start += count
      }
      if (!body || y + tall > height - 38) { finish(); y = 80 }
      let top = y
      for (const { p, first, above, bottom, height, draw } of batch) {
        const base = y + above
        const piano = p.staves.length === 2 && p.staves[1].clef === 'bass'
        if (first) top = base
        if (piano && !first) body += brace(top, base + bottom - top)
        if (piano ? !first : first) body += text(LEFT - (piano ? 20 : 10), (top + base + bottom) / 2 + 4, p.name.slice(0, 16), 11, 'text-anchor="end" font-family="sans-serif"')
        for (let k = 0; k <= bottom; k += 8) body += line(LEFT, base + k, RIGHT, base + k, 0.75)
        body += draw(base) + line(RIGHT, base, RIGHT, base + bottom, 1.5)
        y += height + STAFF_GAP
      }
      y += ROW_GAP
    }
  }
  finish()
  return pages
}

let viewer

/** Mark the bar on every staff, without moving a page the reader is looking at. */
export function markSheet(position, playing) {
  if (!viewer) return
  const { bars, panel } = viewer
  let low = 0, high = bars.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (bars[mid].second <= position) low = mid + 1
    else high = mid
  }
  const index = playing ? low - 1 : -1
  if (viewer.index === index) return
  viewer.index = index
  for (const rect of panel.querySelectorAll('.playing')) rect.classList.remove('playing')
  for (const rect of panel.querySelectorAll(`[data-bar="${index}"]`)) rect.classList.add('playing')
}

// A separate print document keeps the app canvas, modal backdrop and the playing bar off the paper.
export function printPages(pages, paper, title) {
  const frame = document.createElement('iframe')
  frame.title = 'Score for printing'
  frame.style.cssText = 'position:fixed;left:-200vw;top:0;width:1px;height:1px;border:0'
  document.body.append(frame)
  const doc = frame.contentDocument
  doc.title = title || 'Sheet music'
  const style = doc.createElement('style')
  style.textContent = `@page { size: ${paper} portrait; margin: 0 }
    body { margin: 0 }
    svg { display: block; width: 100%; height: 99.9vh; break-inside: avoid; break-after: page }
    svg:last-child { break-after: auto }`
  doc.head.append(style)
  doc.body.innerHTML = pages.join('')
  frame.contentWindow.onafterprint = () => frame.remove()
  frame.contentWindow.print()
}

/** Shows the pages. `keepPaper` hears whether US Letter was chosen. */
export function showSheet(song, keepPaper) {
  viewer?.panel.close()
  const panel = document.createElement('dialog')
  panel.id = 'sheet-view'
  panel.setAttribute('aria-label', 'Sheet music')
  panel.innerHTML = `<style>
    #sheet-view { padding: 0; width: min(1120px,95vw); height: 92dvh; border: 1px solid var(--detail-rule); color: var(--text);
      background: var(--field); font: 13px/1.4 system-ui,sans-serif }
    #sheet-view[open] { display: flex; flex-direction: column }
    #sheet-view::backdrop { background: #17191c66 }
    #sheet-view header { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 12px }
    #sheet-view header strong { margin-right: auto }
    #sheet-view :is(button,select) { border: 1px solid var(--button-edge); background: var(--button); color: inherit; font: inherit; padding: 5px 9px; max-width: 200px }
    #sheet-view button:hover { background: var(--button-hover) }
    #sheet-view [data-print], #sheet-view [data-print]:hover { background: var(--on); color: var(--white-ink) }
    #sheet-view section { flex: 1; overflow: auto; padding: 20px; background: var(--base) }
    #sheet-view svg { display: block; width: var(--zoom); margin: 0 auto 16px; box-shadow: 0 2px 6px #17191c55 }
    #sheet-view .playing { fill: #c2e4f3; fill-opacity: .55 }
    #sheet-view footer { padding: 7px 12px; font-size: 12px }
  </style>
  <header><strong>Sheet music</strong>
    <select aria-label="Part"><option value="-1">Full score</option></select>
    <select aria-label="Paper"><option>A4</option><option>Letter</option></select>
    <select aria-label="Zoom"><option value="100%">Fit width</option><option>75%</option><option>100%</option><option>125%</option><option>150%</option><option>200%</option></select>
    <button data-print>Print…</button><button data-pdf>Save as PDF…</button><button data-close>Close</button>
  </header><section tabindex="0" aria-label="Pages"></section><footer></footer>`
  const [part, paper, zoom] = panel.querySelectorAll('select')
  for (const [i, p] of song.parts.entries()) part.add(new Option(p.name || `Part ${i+1}`, String(i)))
  const scroll = panel.querySelector('section')
  const footer = panel.querySelector('footer')
  let pages
  function draw() {
    pages = sheetPages(song, paper.value, Number(part.value))
    scroll.innerHTML = pages.join('')
    scroll.scrollTop = 0
    footer.textContent = `${pages.length} page${pages.length === 1 ? '' : 's'} · To save a PDF, choose Save as PDF in the print dialog.${song.note ? ` ${song.note}` : ''}`
    viewer.index = -1
  }
  part.onchange = draw
  paper.value = song.paper
  paper.onchange = () => {
    keepPaper(paper.value === 'Letter')
    draw()
  }
  zoom.onchange = () => panel.style.setProperty('--zoom', zoom.selectedIndex ? `${WIDTH * parseInt(zoom.value) / 100}px` : '100%')
  panel.querySelector('[data-print]').onclick = panel.querySelector('[data-pdf]').onclick = () => printPages(pages, paper.value, song.title)
  panel.querySelector('[data-close]').onclick = () => panel.close()
  panel.onclose = () => {
    if (viewer?.panel === panel) viewer = undefined
    panel.remove()
  }
  panel.onkeydown = (e) => e.stopPropagation()
  document.body.append(panel)
  viewer = { panel, bars: song.bars }
  zoom.selectedIndex = 2
  zoom.onchange()
  draw()
  panel.showModal()
}
