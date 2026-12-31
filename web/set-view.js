// The large view of a set list: the song that plays with its part, chords, words and beat, and beside it what comes next.
// Every box keeps its place and its size, also when it is empty, so that nothing jumps when the song changes.

/** The last one of `list` that has begun at `second`, or the first. */
export function reached(list, second) {
  let low = 0, high = list.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (list[middle].second <= second + 0.002) low = middle + 1
    else high = middle
  }
  return list[Math.max(0, low - 1)]
}

const about = (item) => [item.description, item.note].filter(Boolean).join(' · ')

/** What the view says `played` seconds into the current song. `state` is that of `stagePlayer`. */
export function viewOf({ current, next, pending, index }, entries, played) {
  const coming = pending || next || entries[index]
  // The one that waits to start is counted already.
  const later = entries.slice(pending ? index : index + 1).map(item => item.name || 'Missing song')
  // Before a song starts, it is the one to read about.
  const song = current || coming
  const view = {
    state: current ? 'Playing' : coming ? 'Ready to play' : '',
    song: song ? song.name || 'Missing song' : 'End of set', about: song ? about(song) : '',
    part: '', partNext: '', bars: '', barsLabel: '', chord: '', chordNext: '', words: '', wordsNext: '', count: -1, many: 0,
    upNext: '', upNextAbout: '', later: current ? later.slice(0, 4) : later.slice(1, 5),
  }
  const beside = current ? coming : entries[pending ? index : index + 1]
  if (beside) {
    view.upNext = beside.name || 'Missing song'
    view.upNextAbout = [beside.description, current && (beside.beat ? 'On the beat' : 'After the last sound'), beside.note].filter(Boolean).join(' · ')
  } else if (song) view.upNext = 'This is the last song.'
  const sheet = song?.sheet
  if (!sheet) return view
  const now = reached(sheet.moments, current ? played : 0)
  if (sheet.parts) Object.assign(view, { part: now.part, partNext: now.next ? 'Next: ' + now.next : 'Then the end' })
  Object.assign(view, {
    bars: String(now.bars), barsLabel: now.bars === 1 ? 'bar left' : 'bars left',
    chord: now.chord, chordNext: now.chord_next && 'Next: ' + now.chord_next, words: now.words, wordsNext: now.words_next,
  })
  const beat = sheet.counts.length ? reached(sheet.counts, current ? played : 0) : null
  if (beat) Object.assign(view, { count: current && played < current.buffer.duration ? beat.count : -1, many: beat.many })
  return view
}

const markup = `
<style>
.set-view {display:grid;grid-template-columns:minmax(0,1fr) minmax(0,29vw);gap:0 2vw;height:calc(100dvh - 186px);min-height:330px}
.set-view > div {display:grid;min-height:0}
.set-view .main {grid-template-rows:17fr 8fr 17fr 8fr 21fr 15fr 9fr 9fr;grid-template-columns:minmax(0,2fr) minmax(0,1fr);column-gap:2vw}
.set-view .side {grid-template-rows:7fr 15fr 17fr 5fr repeat(4,9fr) 7fr;border-left:1px solid #50616a;padding-left:2vw}
.set-view .main > :is(.song,.about,.words,.wordsNext,.beats) {grid-column:1/-1}
.set-view :is(p,h3) {margin:0;min-width:0;min-height:0;display:flex;align-items:center;line-height:1.15;overflow:hidden;overflow-wrap:normal;white-space:nowrap}
.set-view :is(.song,.part,.bars,.chord,.words,.upNext) {font-weight:600}
.set-view :is(.about,.partNext,.barsLabel,.chordNext,.wordsNext,.upNextAbout,.later,.label) {color:#c3d0d8}
.set-view .about {color:#ffda98}
.set-view .label {font-size:min(4vh,28px)}
.set-view :is(.bars,.barsLabel,.chordNext) {justify-content:flex-end}
.set-view :is(.words,.wordsNext) {justify-content:center}
.set-view .beats {display:flex;border-top:1px solid #50616a}
.set-view .beats span {flex:1;display:flex;align-items:center;justify-content:center;border-left:1px solid #50616a;font-size:min(5vh,34px)}
.set-view .beats span:first-child {border-left:0}
.set-view .beats .on {background:#98ebcc;color:#101c21}
</style>
<div class="main">
<h3 class="song"></h3><p class="about"></p>
<p class="part"></p><p class="bars"></p><p class="partNext"></p><p class="barsLabel"></p>
<p class="chord"></p><p class="chordNext"></p>
<p class="words"></p><p class="wordsNext"></p>
<div class="beats" aria-hidden="true"></div>
</div>
<div class="side"><p class="label">Up next</p><h3 class="upNext"></h3><p class="upNextAbout"></p><p class="label"></p>
<p class="later"></p><p class="later"></p><p class="later"></p><p class="later"></p></div>`

/** Draws the view into `box`. `show(view)` changes only what is different from before. */
export function createSetView(box) {
  box.innerHTML = markup
  box.classList.add('set-view')
  const get = name => box.querySelector('.' + name)
  const said = new Map()
  let count = -1, many = 0

  // The largest letters with which a text fits into its box on one line, and on two if they would be small.
  function fit(element) {
    const { clientWidth: w, clientHeight: h } = element
    if (!element.textContent || !w || !h) return
    const most = Math.min(h / 1.2, innerHeight * 0.16)
    // What goes over the left edge would not be measured.
    element.style.justifyContent = 'flex-start'
    element.style.whiteSpace = 'nowrap'
    element.style.fontSize = most + 'px'
    const one = most * Math.min(1, w / element.scrollWidth)
    let size = one
    element.style.whiteSpace = 'normal'
    let two = h / 2.35
    for (; two > one; two *= 0.93) {
      element.style.fontSize = two + 'px'
      if (element.scrollWidth <= w && element.scrollHeight <= h) break
    }
    if (two > one) size = two
    else element.style.whiteSpace = 'nowrap'
    element.style.fontSize = Math.max(14, Math.floor(size)) + 'px'
    element.style.justifyContent = ''
  }
  function say(element, text) {
    if (said.get(element) === text) return
    said.set(element, text)
    element.textContent = text
    fit(element)
  }
  const resize = () => { for (const element of said.keys()) fit(element) }

  return {
    resize,
    show(view) {
      for (const name of ['song', 'about', 'part', 'partNext', 'bars', 'barsLabel', 'chord', 'chordNext', 'words', 'wordsNext', 'upNext', 'upNextAbout']) say(get(name), view[name])
      box.querySelectorAll('.later').forEach((element, i) => say(element, view.later[i] || ''))
      const beats = get('beats')
      if (many !== view.many) {
        many = view.many
        beats.replaceChildren(...Array.from({ length: many }, (_, i) => Object.assign(document.createElement('span'), { textContent: i + 1 })))
        count = -1
      }
      if (count !== view.count) {
        beats.children[count]?.classList.remove('on')
        beats.children[view.count]?.classList.add('on')
        count = view.count
      }
    },
  }
}
