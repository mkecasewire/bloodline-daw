// Page geometry in CSS pixels at a fixed staff space of 8. All SVG outlines are original.
const WIDTH = 840, LEFT = 111, RIGHT = WIDTH - 42, SPACE = RIGHT - LEFT
const ink = '#17191c'
const escape = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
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

function chord(heads) {
  const notes = new Set(heads.map((h) => h.pitch % 12))
  if (notes.size < 3) return ''
  for (const root of notes) {
    const has = (d) => notes.has((d + root) % 12)
    if (!has(7) || (!has(3) && !has(4))) continue
    return ['C','D♭','D','E♭','E','F','F♯','G','A♭','A','B♭','B'][root] + (has(3) ? 'm' : '') + (has(10) ? '7' : has(11) ? 'maj7' : '')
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
// staff of notes above has it already.
function drawFrets(staff, index, positions, width, rhythm) {
  const marks = staff.bars[index], bottom = depth(staff)
  const poly = marks.some((m) => m.voice)
  let body = '', before, named = -1
  for (const m of marks) {
    const x = m.full ? width / 2 : positions.get(m.at)
    const up = poly && !m.voice, dir = up ? -1 : 1
    if (rhythm && !m.heads.length) body += group(x, (bottom - 32) / 2 + (poly ? (up ? -11 : 11) : 0), rest(m.full ? 1 : m.value))
    for (const h of m.heads) {
      const fret = h.before ? `(${h.fret})` : String(h.fret), room = 6 * fret.length + 2
      body += `<rect x="${x - room / 2}" y="${h.y * 4 - 4}" width="${room}" height="8" fill="white"/>`
        + text(x, h.y * 4 + 3.6, fret, 10, center + ' font-family="sans-serif"')
    }
    if (!rhythm) continue
    const name = chord(m.heads)
    if (name && named !== m.at) {
      body += text(x, -36, name, 13, center + ' font-family="sans-serif" font-weight="600"')
      named = m.at
    }
    if (m.lyric) body += text(x, bottom + 50, m.lyric, 12, center)
    if (m.three) body += text(x + 14, up ? -26 : bottom + 32, '3', 12, 'font-style="italic"')
    if (!m.heads.length) continue
    const from = up ? -8 : bottom + 8, end = from + dir * (m.value === 2 ? 8 : 16)
    for (let dot = 0; dot < m.dots; dot++) body += `<circle cx="${x + 5 + dot * 5}" cy="${from}" r="1.6"/>`
    if (m.value < 2) continue
    body += line(x, from, x, end, 1.3)
    for (const [n, beam] of m.beams.entries()) {
      const y = end - dir * n * 5
      if (beam === 'left' || beam === 'right') body += line(x, y, x + (beam === 'left' ? -8 : 8), y, 3)
      else if (beam !== 'begin' && before?.voice === m.voice) body += line(positions.get(before.at), y, x, y, 3)
    }
    if (!m.beams.length) for (let n = 0; n < Math.log2(m.value / 4); n++) body += line(x, end - dir * n * 5, x + 7, end - dir * (n * 5 + 4), 2)
    before = m
  }
  return body
}

function drawMeasure(staff, index, positions, width) {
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
  if (shift) body += text(2, -22, Math.abs(shift) === 2 ? '15ma' : shift > 0 ? '8va' : '8vb', 11)
  for (const m of marks) {
    const x = m.full ? width / 2 : positions.get(m.at)
    const heads = [...m.heads].sort((a, b) => a.y - b.y)
    if (!heads.length) body += group(x, poly ? (m.voice ? 11 : -11) : 0, rest(m.full ? 1 : m.value))
    const top = (heads[0]?.y ?? 4) * 4, bottom = (heads.at(-1)?.y ?? 4) * 4
    const up = poly ? !m.voice : m.beams.length ? true : top + bottom > 32
    const dir = up ? -1 : 1
    const name = staff.clef === 'drums' ? '' : chord(heads)
    if (name && lastChord !== m.at) {
      body += text(x, -36, name, 13, center + ' font-family="sans-serif" font-weight="600"')
      lastChord = m.at
    }
    if (m.three) body += text(x + 14, Math.min(-18, (beams.get(m) ?? 0) - 6), '3', 12, 'font-style="italic"')
    if (m.lyric) body += text(x, 74, m.lyric, 12, center)
    for (let y = -8; y >= top; y -= 8) body += line(x - 8, y, x + 8, y)
    for (let y = 40; y <= bottom; y += 8) body += line(x - 8, y, x + 8, y)
    let offset = 0, sign = 0
    for (const [i, h] of heads.entries()) {
      const y = h.y * 4
      offset = i && heads[i - 1].y + 1 === h.y && !offset ? 9 : 0
      if (h.sign) body += text(x - 8 - 9 * sign++, y + 5, h.sign, 16, 'text-anchor="end"')
      const head = h.cross ? line(-4,-4,4,4,1.8) + line(-4,4,4,-4,1.8) : `<ellipse rx="4.5" ry="3" stroke="${ink}" stroke-width="1.6" fill="${m.value <= 2 ? 'white' : ink}" transform="rotate(-19)"/>`
      body += group(x + offset, y, head)
      if (h.after) {
        const next = marks.find((n) => n.voice === m.voice && n.at > m.at)
        const end = (next ? positions.get(next.at) : width) - 4
        body += path(`M${x + 4} ${y + 5}Q${(end+x)/2} ${y+16} ${end} ${y+5}Q${(end+x)/2} ${y+12} ${x+4} ${y+5}`)
      }
      if (h.before && m.at === 0) body += group(x, y, path('M-16 7Q-9 12 -4 5Q-10 9 -16 7'))
    }
    for (let dot = 0; dot < m.dots; dot++) body += `<circle cx="${x + 9 + dot * 5}" cy="${top % 8 ? top : top - 4}" r="1.6"/>`
    if (!heads.length || m.value < 2) continue
    const sx = x - dir * 4.4, end = beams.get(m) ?? ((up ? top : bottom) + dir * 26)
    body += line(sx, up ? bottom : top, sx, end, 1.3)
    if (m.value < 8) continue
    if (!m.beams.length) {
      for (let n = 0; n < Math.log2(m.value / 4); n++) body += group(sx, end - n * dir * 6, path(`M0 0q11 ${-dir * 7} 6 ${-dir * 16}q1 ${dir * 7} -6 ${dir * 10}Z`))
    }
    for (const [n, beam] of m.beams.entries()) {
      const key = `${m.voice}/${n}`, sy = end - dir * n * 6
      const previous = stems.get(key)
      if (beam === 'left' || beam === 'right') body += line(sx, sy, sx + (beam === 'left' ? -8 : 8), sy, 4)
      else if (previous && beam !== 'begin') body += line(previous.x, previous.y, sx, sy, 4)
      stems.set(key, { x: sx, y: sy })
    }
  }
  return body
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
    const gap = 142
    const capacity = Math.floor((height - 118) / gap)
    for (let start = 0; start < staves.length; start += capacity) {
      const batch = staves.slice(start, start + capacity)
      if (!body || y + gap * batch.length > height - 38) { finish(); y = 80 }
      for (const { p, staff, first } of batch) {
        const base = y + 52
        if (first) body += text(LEFT - 10, base + 20, p.name.slice(0, 11), 11, 'text-anchor="end" font-family="sans-serif"')
        const bottom = depth(staff)
        for (let k = 0; k <= bottom; k += 8) body += line(LEFT, base + k, RIGHT, base + k, 0.75)
        let x = 0
        for (const c of row) {
          const width = c.col.width + extra
          const positions = new Map([...c.col.places].map(([at, off]) => [at, off * width / c.col.width]))
          let marks = signature(staff, song.bars[c.i], c.key ? p.keys[c.i] : 0, c.first, c.meter)
          if (staff === batch[0].staff) marks += text(2, -37, c.i + 1, 10, 'font-family="sans-serif"')
          marks += group(c.margin, 0, staff.clef === 'tab' ? drawFrets(staff, c.i, positions, width, first) : drawMeasure(staff, c.i, positions, width))
          if (first) for (const d of p.dynamics) if (d.bar === c.i) {
            marks += text(c.margin + (positions.get(d.at) ?? 8), bottom + (staff.clef === 'tab' ? 38 : 26), d.text, 15, center + ' font-style="italic" font-weight="bold"')
          }
          marks += line(0, 0, 0, bottom)
          body += `<g transform="translate(${LEFT + x * scale} ${base}) scale(${scale} 1)"><rect data-bar="${c.i}" y="-44" width="${width + c.margin}" height="${bottom + 94}" fill="transparent"/>${marks}</g>`
          x += c.margin + width
        }
        body += line(RIGHT, base, RIGHT, base + bottom, 1.5)
        y += gap
      }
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
function printPages(pages, paper, title) {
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

export function showSheet(song) {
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
    #sheet-view [data-print] { background: var(--on); color: var(--white-ink) }
    #sheet-view section { flex: 1; overflow: auto; padding: 20px; background: #626468 }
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
    footer.textContent = `${pages.length} page${pages.length === 1 ? '' : 's'} · To save a PDF, choose Save as PDF in the print dialog.`
    viewer.index = -1
  }
  part.onchange = paper.onchange = draw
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
