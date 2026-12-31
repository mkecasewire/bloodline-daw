// The words of a song on paper with the chords above them. The app says which chord stands above which letter; here it becomes pages.
import { escape, printPages } from './sheet-view.js'
import { pull } from './wasm.js'

// CSS pixels, as for sheet music: 840 is the width of A4 and of Letter.
const WIDTH = 840, EDGE = 56, TOP = 104, BETWEEN = 32
const SIZES = { small: 13, normal: 17, large: 22 }
const LARGEST = 22, SMALLEST = 11
const WORDS = 'Georgia,serif', CHORDS = 'system-ui,sans-serif'

const nice = (name) => name.replaceAll('#', '♯').replaceAll('b', '♭')
const text = (x, y, s, size, attrs = '') => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size}" xml:space="preserve" ${attrs}>${escape(s)}</text>`

/** Measures with a canvas, once for each text. The result grows evenly with the size. */
function measurer() {
  const pen = document.createElement('canvas').getContext('2d')
  const known = new Map()
  return (s, size, chord) => {
    const key = `${chord ? 'c' : 'w'}${s}`
    if (!known.has(key)) {
      pen.font = chord ? `600 100px ${CHORDS}` : `100px ${WORDS}`
      known.set(key, pen.measureText(s).width / 100)
    }
    return known.get(key) * size
  }
}

// The words of a row, each in pieces that begin at a chord. A word wider than the column is cut into words that fit.
function words(row, width, size, measure) {
  const letters = [...row.text], out = []
  let word = [], piece, used = 0
  const chords = row.chords.map((c, index) => ({ ...c, index, at: Math.min(c.at, letters.length) }))
  const close = () => { if (word.length) out.push(word); word = []; piece = undefined; used = 0 }
  let next = 0
  for (let at = 0; at <= letters.length; at++) {
    for (; next < chords.length && chords[next].at === at; next++) {
      piece = { at, text: '', name: nice(chords[next].name), chord: chords[next].index }
      word.push(piece)
    }
    if (at === letters.length) break
    const wide = measure(letters[at], size)
    if (used + wide > width && letters[at] !== ' ') {
      const chord = piece && !piece.text ? word.pop() : undefined
      close()
      if (chord) word.push(piece = chord)
    }
    if (!piece) word.push(piece = { at, text: '' })
    piece.text += letters[at]
    used += wide
    if (letters[at] === ' ' && letters[at + 1] !== ' ') close()
  }
  close()
  return out
}

// One row of the song as the lines that it needs in a column.
function lines(row, width, size, measure) {
  if (row.head) return cut(row.text, width, size, measure).map((s) => ({ head: s, height: size * 1.5 }))
  const small = size * 0.86
  const out = []
  let line = [], x = 0, free = 0
  const close = () => {
    if (line.length) out.push({ pieces: line, line: row.text ? row.line : -1, height: line.some((p) => p.name) ? (row.text ? size * 2.45 : size * 1.5) : size * 1.4 })
    line = []; x = 0; free = 0
  }
  // Puts a word at the end of the line, or says that it does not fit. No chord touches the one before it.
  const put = (word, always) => {
    let to = x, end = free
    const placed = []
    for (const [i, p] of word.entries()) {
      const from = p.name ? Math.max(to, end) : to
      if (i && from - to > size * 0.3 && word[i - 1].text) placed.push({ x: (to + from) / 2 - measure('-', size) / 2, at: p.at, text: '-', filler: true })
      placed.push({ ...p, x: from })
      if (p.name) end = from + measure(p.name, small, true) + size * 0.4
      to = from + measure(p.text, size)
      if (!always && (from + measure(p.text.trimEnd(), size) > width || (p.name && end - size * 0.4 > width))) return false
    }
    line.push(...placed); x = to; free = end
    return true
  }
  const fits = (word) => put(word) || (close(), put(word))
  for (const word of words(row, width, size, measure)) if (!fits(word)) for (const p of word) if (!fits([p])) put([p], true)
  close()
  return out.length ? out : [{ pieces: [], line: -1, height: size * 0.8 }]
}

function cut(s, width, size, measure) {
  const out = []
  let row = ''
  for (const letter of s) {
    if (row && measure(row + letter, size, true) > width) { out.push(row); row = '' }
    row += letter
  }
  return [...out, row]
}

/** Places the rows of a sheet: a list of pages, each a list of lines with their place. */
export function layOut(rows, { height, columns, size, measure }) {
  const width = (WIDTH - 2 * EDGE - (columns - 1) * BETWEEN) / columns
  const bottom = height - 52
  const pages = [[]]
  let column = 0, y = TOP
  const turn = () => {
    y = TOP
    if (++column === columns) { column = 0; pages.push([]) }
  }
  const all = rows.map((row) => ({ head: row.head, lines: lines(row, width, size, measure) }))
  const tall = (block) => block ? block.lines.reduce((sum, l) => sum + l.height, 0) : 0
  for (let i = 0; i < all.length; i++) {
    const block = all[i], own = tall(block)
    // The name of a part stays with what follows it, and a line that is broken stays together.
    let needs = own
    for (let k = i; all[k]?.head && k - i < 4;) needs += tall(all[++k])
    if (block.head && y > TOP) y += size * 0.7
    if (y > TOP && y + needs > bottom && needs < (bottom - TOP) / 2) turn()
    for (const l of block.lines) {
      if (y > TOP && y + l.height > bottom) turn()
      if (y === TOP && !l.head && !l.pieces.length) continue
      pages.at(-1).push({ ...l, x: EDGE + column * (width + BETWEEN), y: y + l.height })
      y += l.height
    }
  }
  return pages
}

/** The sheet as SVG pages. `size` is `fit`, `small`, `normal` or `large`; `fit` takes the largest that needs one page. */
export function songPages(sheet, { paper = 'A4', columns = 1, size = 'fit', about = '', measure = measurer() } = {}) {
  const height = paper === 'Letter' ? 1087 : 1188
  let letters = SIZES[size] ?? LARGEST
  let placed = layOut(sheet.rows, { height, columns, size: letters, measure })
  if (size === 'fit') {
    while (placed.length > 1 && letters > SMALLEST) placed = layOut(sheet.rows, { height, columns, size: --letters, measure })
    // Too long for one page: then it had better be easy to read.
    if (placed.length > 1) placed = layOut(sheet.rows, { height, columns, size: letters = SIZES.normal, measure })
  }
  const title = sheet.title || 'Song'
  const svg = placed.map((page, i) => {
    const body = page.map((l) => {
      if (l.head !== undefined) return text(l.x, l.y - letters * 0.35, l.head, letters, `font-weight="700" font-family="${CHORDS}"`)
      const base = l.y - letters * 0.35
      return l.pieces.map((p) => (p.text.trim() ? text(l.x + p.x, base, p.text, letters) : '')
        + (p.name ? chord(l, p, base - (l.line < 0 ? 0 : letters * 1.12)) : '')).join('')
    }).join('')
    const heading = text(EDGE, 58, [...title].slice(0, 48).join(''), 25, 'font-weight="bold"') + text(EDGE, 80, about, 13, `font-family="${CHORDS}"`)
    const footer = placed.length > 1 ? text(WIDTH / 2, height - 24, `${i + 1}`, 12, 'text-anchor="middle"') : ''
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${height}" fill="#17191c" font-family="${WORDS}"><rect width="100%" height="100%" fill="white"/>${heading}${body}${footer}</svg>`
  })
  function chord(l, p, y) {
    const name = text(l.x + p.x, y, p.name, (letters * 0.86).toFixed(2), `font-weight="600" font-family="${CHORDS}"`)
    if (l.line < 0) return name
    return `<g class="chord" data-line="${l.line}" data-chord="${p.chord}" data-at="${p.at}" tabindex="0" role="button" aria-label="${escape(p.name)}, before letter ${p.at + 1}">${name}</g>`
  }
  return { svg, placed, size: letters, measure }
}

/** The letter of line `line` of the lyrics that is nearest to a point on a page, or -1. */
export function letterAt({ placed, size, measure }, page, line, x, y) {
  let best = -1, near = Infinity
  for (const l of placed[page] ?? []) {
    if (l.line !== line) continue
    const away = 4 * Math.max(0, l.y - l.height - y, y - l.y)
    for (const p of l.pieces) {
      if (p.filler) continue
      const letters = [...p.text]
      for (let i = 0; i <= letters.length; i++) {
        const far = away + Math.abs(l.x + p.x + measure(letters.slice(0, i).join(''), size) - x)
        if (far < near) { near = far; best = p.at + i }
      }
    }
  }
  return best
}

export function openSongSheet({ exports: x, handle, wake }, { save }) {
  document.getElementById('song-sheet')?.close()
  const read = (kind) => pull(x, Uint8Array, (ptr, length) => x.app_song_sheet(handle, Number(key.value), Number(capo.value), kind, ptr, length))
  const panel = document.createElement('dialog')
  panel.id = 'song-sheet'
  panel.setAttribute('aria-label', 'Sheet with words and chords')
  panel.innerHTML = `<style>
    #song-sheet { padding: 0; width: min(1120px,95vw); height: 92dvh; border: 1px solid var(--detail-rule); color: var(--text);
      background: var(--field); font: 13px/1.4 system-ui,sans-serif }
    #song-sheet[open] { display: flex; flex-direction: column }
    #song-sheet::backdrop { background: #17191c66 }
    #song-sheet header { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 12px }
    #song-sheet header strong { flex: 1 }
    #song-sheet header span { flex-basis: 100% }
    #song-sheet [data-text] { margin-left: auto }
    #song-sheet label { display: flex; gap: 5px; align-items: center }
    #song-sheet :is(button,select) { border: 1px solid var(--button-edge); background: var(--button); color: inherit; font: inherit; padding: 5px 9px; max-width: 200px }
    #song-sheet button:hover { background: var(--button-hover) }
    #song-sheet [data-print] { background: var(--on); color: var(--white-ink) }
    #song-sheet section { flex: 1; overflow: auto; padding: 20px; background: var(--base) }
    #song-sheet svg { color: #17191c; fill: currentColor; display: block; width: min(100%,840px); margin: 0 auto 16px; box-shadow: 0 2px 6px #17191c55 }
    #song-sheet .chord { cursor: ew-resize; touch-action: none; user-select: none }
    #song-sheet .chord:is(:hover,:focus,.held) { color: #0b63b5; fill: currentColor; outline: none; text-decoration: underline }
    #song-sheet footer { padding: 7px 12px; font-size: 12px }
  </style>
  <header><strong>Sheet with words and chords</strong><button data-follow>Use the song’s chords again</button><button data-close>Close</button><span></span>
    <label>Key<select data-key></select></label>
    <label>Capo<select data-capo><option value="0">None</option></select></label>
    <label>Columns<select data-columns><option>1</option><option>2</option></select></label>
    <label>Letters<select data-size><option value="fit">Fit one page</option><option value="small">Small</option><option value="normal">Normal</option><option value="large">Large</option></select></label>
    <label>Paper<select data-paper><option>A4</option><option>Letter</option></select></label>
    <button data-text>Save ChordPro</button><button data-print>Print…</button>
  </header><section tabindex="0" aria-label="Pages"></section><footer role="status"></footer>`
  const find = (name) => panel.querySelector(name)
  const [key, capo, columns, size, paper] = ['key', 'capo', 'columns', 'size', 'paper'].map((name) => find(`[data-${name}]`))
  for (let i = 1; i < 12; i++) capo.add(new Option(`Fret ${i}`, i))
  key.add(new Option('', 0))
  const scroll = find('section')
  const measure = measurer()
  let shown, title
  function draw() {
    const bytes = read(0)
    if (!bytes.length) return panel.close()
    const sheet = JSON.parse(new TextDecoder().decode(bytes))
    if (key.length < 12) {
      key.replaceChildren(...Array.from({ length: 12 }, (_, i) => new Option(sheet.keys[i] ? nice(sheet.keys[i].split(' ')[0]) + sheet.keys[i].slice(sheet.keys[i].indexOf(' '))
        : i ? `${i} semitone${i > 1 ? 's' : ''} higher` : 'As in the song', i)))
    }
    const [up, fret] = [Number(key.value), Number(capo.value)]
    const about = [sheet.keys.length || up ? key.options[up].text : '', fret ? `Capo on fret ${fret}` : ''].filter(Boolean).join(' · ')
    title = sheet.title
    shown = songPages(sheet, { paper: paper.value, columns: Number(columns.value), size: size.value, about, measure })
    const top = scroll.scrollTop
    scroll.innerHTML = shown.svg.join('')
    scroll.scrollTop = top
    find('[data-follow]').hidden = !sheet.own
    const count = shown.svg.length
    find('footer').textContent = `${count} page${count === 1 ? '' : 's'} · ${scroll.querySelector('.chord') ? 'Drag a chord to another letter, or choose it and press ← or →. '
      : sheet.untimed ? 'The words have no times yet, so chords of the chord track cannot stand above them. Set times in Lyrics. ' : ''}To save a PDF, choose it in the print window.`
  }
  function move(chord, at) {
    const { line } = chord.dataset
    if (at < 0 || at === Number(chord.dataset.at)) return
    const moved = x.app_song_sheet_move(handle, Number(line), Number(chord.dataset.chord), at)
    wake()
    draw()
    if (!moved) find('footer').textContent = 'The chord could not be moved. Stop recording first.'
    const same = [...scroll.querySelectorAll(`[data-line="${line}"]`)]
    same.findLast((c) => Number(c.dataset.at) <= at)?.focus({ preventScroll: true })
  }
  scroll.onpointerdown = (e) => {
    const chord = e.target.closest('.chord')
    if (!chord || e.button) return
    e.preventDefault()
    chord.focus({ preventScroll: true })
    chord.classList.add('held')
    chord.setPointerCapture(e.pointerId)
    const svg = chord.ownerSVGElement, page = [...scroll.querySelectorAll('svg')].indexOf(svg)
    const place = (e) => new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse())
    const from = place(e), box = chord.getBBox()
    chord.onpointermove = (e) => {
      const to = place(e)
      chord.setAttribute('transform', `translate(${to.x - from.x} ${to.y - from.y})`)
    }
    chord.onpointerup = (e) => {
      const to = place(e)
      stop()
      if (Math.hypot(to.x - from.x, to.y - from.y) < 3) return
      move(chord, letterAt(shown, page, Number(chord.dataset.line), box.x + to.x - from.x, box.y + box.height + to.y - from.y))
    }
    const stop = chord.onpointercancel = () => {
      chord.onpointermove = chord.onpointerup = chord.onpointercancel = null
      chord.classList.remove('held')
      chord.removeAttribute('transform')
    }
  }
  scroll.onkeydown = (e) => {
    const chord = e.target.closest('.chord'), way = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!chord || !way) return
    e.preventDefault()
    move(chord, Number(chord.dataset.at) + way)
  }
  key.onchange = capo.onchange = columns.onchange = size.onchange = paper.onchange = draw
  find('[data-follow]').onclick = () => { x.app_song_sheet_follow(handle); wake(); draw() }
  find('[data-text]').onclick = () => save(read(1))
  find('[data-print]').onclick = () => printPages(shown.svg, paper.value, title || 'Song')
  find('[data-close]').onclick = () => panel.close()
  panel.onclose = () => panel.remove()
  panel.onkeydown = (e) => e.stopPropagation()
  document.body.append(panel)
  draw()
  panel.showModal()
}
