import assert from 'node:assert/strict'
import test from 'node:test'
import { sheetPages, showSheet } from './sheet-view.js'

function example(count) {
  const bars = Array.from({ length: count }, (_, i) => ({ top: 4, bottom: 4, length: 96, second: 2 * i }))
  const staff = (clef) => ({
    clef, octaves: bars.map(() => 0),
    bars: bars.map(() => Array.from({ length: 8 }, (_, i) => ({
      at: 12 * i, value: 8, voice: 0, dots: 0, beams: [i % 2 ? 'end' : 'begin'],
      heads: [{ pitch: 60, y: 5, sign: i === 3 ? '♯' : '' }],
    }))),
  })
  return { title: 'Spacing <test>', bars, parts: ['treble', 'bass'].map((clef) => ({
    name: clef, staves: [staff(clef)], keys: bars.map(() => -2), dynamics: [{ bar: 0, at: 0, text: 'mf' }],
  })) }
}

test('200 bars fit the paper with distinct note columns and complete systems', () => {
  const start = performance.now()
  const pages = sheetPages(example(200))
  assert.ok(pages.length > 1)
  assert.equal(pages.join('').match(/data-bar=/g).length, 400)
  for (const page of pages) {
    assert.doesNotMatch(page, /NaN|undefined|<test>/)
    assert.match(page, /Spacing &lt;test&gt;/)
    const bars = [...page.matchAll(/translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+) 1\)"><rect data-bar="(\d+)" y="(-[\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)]
    assert.ok(bars.length && bars.length % 2 === 0)
    for (const [,x,y,scale,,top,width,tall] of bars) {
      assert.ok(+x + scale * width <= 798.001 && +y + +top + +tall <= 1188)
    }
    const heads = [...page.matchAll(/translate\(([\d.]+) 20\)"><ellipse/g)].map((m) => Number(m[1]))
    assert.equal(heads.length, bars.length * 8)
    heads.forEach((x, i) => { if (i % 8) assert.ok(x - heads[i-1] > 16) })
  }
  console.log(`200 bars, two parts, ${pages.length} pages in ${Math.round(performance.now() - start)} ms`)
})

test('the bars of a sheet have the numbers of the song', () => {
  const numbers = (song) => [...sheetPages(song).join('').matchAll(/y="-37"[^>]*>(-?\d+)</g)].map((m) => Number(m[1]))
  assert.deepEqual(numbers(example(3)), [1, 2, 3])
  assert.deepEqual(numbers({ ...example(3), first: -1 }), [-1, 0, 1])
})

test('the tempo stands over the first staff where it begins and changes, also in a single part', () => {
  const song = { ...example(4), tempos: [{ bar: 0, at: 0, value: 4, dots: 0, bpm: 120 }, { bar: 2, at: 30, value: 4, dots: 1, bpm: 62.5 }] }
  const said = (part) => [...sheetPages(song, 'A4', part).join('').matchAll(/data-bar="(\d+)"|>= ([\d.]+)</g)]
    .reduce(({ out, bar }, [, i, bpm]) => ({ out: bpm ? [...out, [bar, bpm]] : out, bar: i ?? bar }), { out: [] }).out
  assert.deepEqual(said(-1), [['0', '120'], ['2', '62.5']])
  assert.deepEqual(said(1), said(-1))
})

test('Letter and a single part reflow without the other staff', () => {
  const pages = sheetPages(example(10), 'Letter', 1)
  assert.match(pages[0], /viewBox="0 0 840 1087"/)
  assert.doesNotMatch(pages[0], /treble/)
  assert.equal(pages.join('').match(/data-bar=/g).length, 10)
})

// Where each staff has its top line, going down the first page.
const staffLines = (pages) => [...new Set([...pages[0].matchAll(/translate\([\d.]+ ([\d.]+)\) scale/g)].map((m) => Number(m[1])))]

test('staves stand as far apart as their notes need', () => {
  const song = example(40)
  song.parts = [...song.parts, ...structuredClone(song.parts)]
  const lines = staffLines(sheetPages(song))
  assert.ok(lines.length >= 8, `${lines.length} staves on a page`)
  // Very low notes in the first staff push the second one down.
  for (const bar of song.parts[0].staves[0].bars) for (const mark of bar) mark.heads[0].y = 20
  const wide = staffLines(sheetPages(song))
  assert.ok(wide[1] - wide[0] > 20 * 4 + 40, `${wide[1] - wide[0]} between the staves`)
  assert.equal(wide[3] - wide[2], lines[3] - lines[2])
})

test('a dynamic moves below a low note and a stem that goes down', () => {
  const dynamic = (y, voice) => {
    const song = example(1)
    Object.assign(song.parts[0].staves[0].bars[0][0], { value: 4, voice, beams: [], heads: [{ pitch: 40, y, sign: '' }] })
    return Number(sheetPages(song, 'A4', 0)[0].match(/y="([\d.]+)"[^>]*>mf</)[1])
  }
  assert.equal(dynamic(4, 0), 58)
  // The letters are 11 high. The note lies at 4 for each step, and the stem is 26 long.
  assert.ok(dynamic(15, 0) - 11 > 15 * 4 + 3)
  assert.ok(dynamic(9, 1) - 11 > 9 * 4 + 26)
})

test('Print… keeps its colour under the mouse', () => {
  let page = ''
  globalThis.document = { createElement: () => ({ setAttribute() {}, set innerHTML(html) { page = html }, querySelectorAll() { throw Error('drawn') } }) }
  assert.throws(() => showSheet(example(1)), /drawn/)
  delete globalThis.document
  // Of rules that weigh the same, the last one counts.
  const last = [...page.matchAll(/([^{}]*):hover \{ background: ([^;}]*\))/g)].filter(([, who]) => /button$|\[data-print\]$/.test(who)).at(-1)
  assert.equal(last[2], 'var(--on)')
})

test('names, words and dynamics of a file stay text in the sheet', () => {
  const song = example(1)
  const bad = '<img src=x onerror=x()>'
  song.title = bad
  for (const part of song.parts) {
    part.name = bad
    part.dynamics[0].text = bad
    part.staves[0].bars[0][0].lyric = bad
  }
  const pages = sheetPages(song).join('') + sheetPages(song, 'A4', 0).join('')
  assert.doesNotMatch(pages, /<img/)
  assert.match(pages, /&lt;img src=x onerror=x\(\)&gt;/)
})

test('tablature has a line for each string with the frets on them, and no clef or key of notes', () => {
  const song = example(1)
  const staff = song.parts[0].staves[0]
  Object.assign(staff, { clef: 'tab', lines: 6 })
  for (const mark of staff.bars[0]) mark.heads = [{ pitch: 45, y: 10, fret: 5 }]
  const [page] = sheetPages(song, 'A4', 0)
  assert.equal(page.match(/M111 [\d.]+L798/g).length, 6)
  assert.equal(page.match(/y="43\.6" font-size="10"[^>]*>5</g).length, 8)
  assert.doesNotMatch(page, /ellipse|♭/)
})

test('the signs of tablature lie over nothing, also not over the staff below', () => {
  const song = example(1)
  song.parts[0].staves[0] = { ...song.parts[0].staves[0], clef: 'tab', lines: 6 }
  for (const part of song.parts) {
    const mark = part.staves[0].bars[0][0]
    mark.heads = [40, 44, 47].map((pitch, i) => ({ pitch, y: 10 - 2 * i, sign: '', fret: 0 }))
    Object.assign(mark, { lyric: 'word', three: true })
  }
  const [page] = sheetPages(song)
  const staves = [...page.matchAll(/<g transform="translate\([\d.]+ ([\d.]+)\) scale.*?(?=<g transform="translate\([\d.]+ [\d.]+\) scale|$)/g)]
  assert.equal(staves.length, 2)
  const signs = staves.map(([all, base]) => [...all.matchAll(/<text x="([\d.]+)" y="(-?[\d.]+)" font-size="(\d+)"[^>]*>(E|3|mf|word)</g)].map(([, x, y, size, what]) => {
    const half = what.length * size * 0.3, line = Number(base) + Number(y)
    return { what, left: x - half, right: Number(x) + half, top: line - size * 0.75, bottom: line + size * 0.25 }
  }))
  for (const list of signs) assert.deepEqual(list.map((s) => s.what).sort(), ['3', 'E', 'mf', 'word'])
  const all = signs.flat()
  for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) {
    assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top, `${a.what} lies over ${b.what}`)
  }
  // The stems of the tablature end 24 under its sixth line.
  const stems = Number(staves[0][1]) + 5 * 8 + 24
  for (const s of signs[0]) if (s.what !== 'E') assert.ok(s.top >= stems, `${s.what} lies over a stem`)
  assert.ok(Math.max(...signs[0].map((s) => s.bottom)) < Math.min(...signs[1].map((s) => s.top)))
})

// Two bars with rests in both voices: the upper ones over low notes, the lower ones under high notes.
function twoVoices(tab) {
  const mark = (voice, at, value, y, more) => ({ at, voice, value, dots: 0, beams: [], heads: y === undefined ? [] : [{ y, pitch: 60, sign: '', fret: 5 }], ...more })
  const song = example(2)
  song.parts.length = 1
  const [staff] = song.parts[0].staves
  if (tab) Object.assign(staff, { clef: 'tab', lines: 6 })
  staff.bars = [[
    mark(0, 0, 4), mark(0, 24, 4, 0), mark(0, 48, 4, 8), mark(0, 72, 8), mark(0, 84, 8, 2),
    mark(1, 0, 4, 0), mark(1, 24, 4), mark(1, 48, 8), mark(1, 60, 8, 10), mark(1, 72, 4, 0),
  ], [
    // Both rest together, for a crotchet and then for a dotted one.
    mark(0, 0, 4), mark(0, 24, 4, 2), mark(0, 48, 4, undefined, { dots: 1 }), mark(0, 84, 8, 2),
    mark(1, 0, 4), mark(1, 24, 4, 10), mark(1, 48, 4, undefined, { dots: 1 }), mark(1, 84, 8, 10),
  ]]
  return song
}

// The boxes of all rests and heads or frets of each bar, from what is drawn.
function inkOfBars(page) {
  const QUARTER = 'M-4 2L4', EIGHTH = 'M4 10L-2 26'
  return page.split('<rect data-bar=').slice(1).map((bar) => {
    const rests = [...bar.matchAll(/<g transform="translate\(([\d.]+) (-?[\d.]+)\)"><path (?:stroke="[^"]*" stroke-width="[^"]*" )?d="([^"]*)/g)]
      .filter(([, , , d]) => d.startsWith(QUARTER) || d === EIGHTH)
      .map(([, x, y, d]) => ({ what: 'rest', left: +x - 5, right: +x + 5, top: +y + (d === EIGHTH ? 7 : 2), bottom: +y + (d === EIGHTH ? 26 : 29) }))
    const heads = [...bar.matchAll(/translate\(([\d.]+) (-?[\d.]+)\)"><ellipse/g)].map(([, x, y]) => ({ what: 'note', left: +x - 5, right: +x + 5, top: +y - 4, bottom: +y + 4 }))
    const frets = [...bar.matchAll(/<rect x="([\d.]+)" y="(-?[\d.]+)" width="(\d+)" height="8"/g)].map(([, x, y, w]) => ({ what: 'fret', left: +x, right: +x + +w, top: +y, bottom: +y + 8 }))
    const stems = [...bar.matchAll(/stroke-width="1.3" d="M([\d.]+) (-?[\d.]+)L[\d.]+ (-?[\d.]+)/g)].map(([, x, a, b]) => ({ what: 'stem', left: +x - 0.6, right: +x + 0.6, top: Math.min(a, b), bottom: Math.max(a, b) }))
    return { rests, all: [...rests, ...heads, ...frets, ...stems] }
  })
}

for (const [where, tab] of [['on a staff', false], ['in tablature', true]]) {
  test(`rests of two voices ${where} lie over nothing, and a shared one is drawn once`, () => {
    const bars = inkOfBars(sheetPages(twoVoices(tab))[0])
    assert.deepEqual(bars.map((b) => b.rests.length), [4, 2])
    for (const { rests, all } of bars) for (const a of rests) for (const b of all) {
      assert.ok(a === b || a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top, `a rest lies over a ${b.what}`)
    }
    const [low, high] = [bars[0].rests[0], bars[0].rests.find((r) => r.left > bars[0].rests[0].left && r.top > 0)]
    assert.ok(low.top < 0 && high.top > low.top)
  })
}

test('a bar of drums has crosses above, the kick below and marks over the hi-hat', () => {
  const song = example(1)
  song.parts.length = 1
  const [staff] = song.parts[0].staves
  staff.clef = 'drums'
  const hat = (at, mark, more = []) => ({ at, voice: 0, value: 4, dots: 0, beams: [], heads: [{ y: -1, pitch: 42, sign: '', shape: 'cross', mark }, ...more] })
  const kick = (at) => ({ at, voice: 1, value: 2, dots: 0, beams: [], heads: [{ y: 7, pitch: 36, sign: '', shape: '', mark: '' }] })
  // A snare and a clap on one line lie side by side.
  const snare = [{ y: 3, pitch: 38, sign: '', shape: '', mark: '' }, { y: 3, pitch: 39, sign: '', shape: 'diamond', mark: '' }]
  staff.bars = [[hat(0, ''), hat(24, '', snare), hat(48, 'o'), hat(72, '+'), kick(0), kick(48)]]
  const [page] = sheetPages(song)
  assert.equal(page.match(/translate\([\d.]+ -4\)"><path stroke="#17191c" stroke-width="1.8" d="M-4 -4L4 4"/g).length, 4)
  assert.equal(page.match(/translate\([\d.]+ 28\)"><ellipse/g).length, 2)
  const [, a] = page.match(/translate\(([\d.]+) 12\)"><ellipse/), [, b] = page.match(/translate\(([\d.]+) 12\)"><path d="M-4.5 0L0 -4/)
  assert.ok(Math.abs(a - b) >= 9)
  // Stems go up 26 from the heads. The marks stand above them.
  const marks = [...page.matchAll(/y="(-?[\d.]+)" font-size="13"[^>]*>([o+])</g)].map(([, y, mark]) => [mark, y < -4 - 26])
  assert.deepEqual(marks, [['o', true], ['+', true]])
  // Hands have their stems up also where no foot plays.
  staff.bars = [[hat(0, '')]]
  assert.match(sheetPages(song)[0], /stroke-width="1.3" d="M[\d.]+ -4L[\d.]+ -30"/)
})

test('signs lie over no ledger line, and a 3 does not lie between a beam and the staff', () => {
  const song = example(1)
  song.parts.length = 1
  const [staff] = song.parts[0].staves
  const marks = staff.bars[0]
  // A whole note far below the staff has no stem that would keep the dynamic away.
  staff.bars[0] = [{ at: 0, value: 1, voice: 0, dots: 0, beams: [], heads: [{ y: 17, pitch: 30, sign: '' }] }]
  assert.ok(Number(sheetPages(song)[0].match(/y="([\d.]+)"[^>]*>mf</)[1]) - 11 > 17 * 4)
  staff.bars[0] = marks
  for (const mark of marks) mark.heads[0].y = -1
  marks[0].three = true
  // The beam lies 25 above the heads at -4.
  assert.ok(Number(sheetPages(song)[0].match(/y="(-?[\d.]+)"[^>]*>3</)[1]) < -29)
})

test('a piano keeps both hands and a brace together under the boxed section name', () => {
  const song = example(1)
  song.rehearsals = [{ bar: 0, at: 0, text: 'Verse <1>' }]
  song.tempos = [{ bar: 0, at: 0, dots: 0, bpm: 98 }]
  song.parts[0].staves.push(song.parts.pop().staves[0])
  song.parts = Array(7).fill(song.parts[0])
  const pages = sheetPages(song, 'Letter')
  assert.ok(pages.length > 1)
  for (const svg of pages) {
    assert.equal(svg.match(/class="brace"/g).length * 2, svg.match(/data-bar=/g).length)
    assert.match(svg, /<rect [^>]*height="18"[^>]*\/><text [^>]*>Verse &lt;1&gt;<\/text>/)
    assert.equal(svg.match(/>= 98</g).length, 1)
  }
})
