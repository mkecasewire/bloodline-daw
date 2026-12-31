// Saved songs and finished files that run into each other as one set. `app/song_mix.blood` lays them out as a new song; this has
// the panel, the sound of each song and the finished file.
import { RATE, measure, panelStyle, play, readTrack, savedList, wave } from './album.js'
import { Engine } from './engine.js'
import { zipFiles } from './export-zip.js'
import { wavTags } from './file-tags.js'
import { harmony } from './listen.js'
import { names, scales } from './setlist.js'
import { fileName } from './stems.js'
import { partFrames } from './stretch-loop.js'
import { startWorker, stretchRows } from './stretches.js'
import { beatSeconds, secondsBeat } from './tempo.js'
import { breathe, chunks, lend, planPlaces, planSeconds, pull } from './wasm.js'
import { encodeWav } from './wav.js'
import { workerFault } from './late.js'

const BLOCK = 4096
const KINDS = ['Blend', 'Bass swap', 'Cut']
const CUT = 2
const JOINS = [8, 16, 32]
// A new song keeps all its audio in memory while it is stored.
const LONGEST_SONG_S = 90 * 60
// Blocks of the finished file that are kept before they are encoded, about a minute.
const PIECE = 700
// Blocks between two looks at which songs are needed next.
const LOOK = 32
// Beats closer together than this are the same.
const NEAR = 1e-6

const beatsOf = ({ beats, value = 4 }) => beats * 4 / value
// A saved song that changes them has all its tempos in `tempos` and all its time signatures in `meters`, as in its project.
const temposOf = track => track.tempos ?? [{ beat: 0, bpm: track.bpm }]
const metersOf = track => track.meters ?? [{ bar: 0, beats: track.beats, value: track.value }]

// The beat on which a bar of the song begins.
function beatOf(track, bar) {
  const meters = metersOf(track)
  return meters.reduce((sum, meter, i) => sum + Math.max(0, Math.min(bar, meters[i + 1]?.bar ?? bar) - meter.bar) * beatsOf(meter), 0)
}

// The bar that begins on a beat or has it in it, counted on from there.
function barsUntil(track, beat) {
  const meters = metersOf(track)
  for (const [i, meter] of meters.entries()) {
    const bars = beat / beatsOf(meter)
    if (!meters[i + 1] || meter.bar + bars <= meters[i + 1].bar) return meter.bar + bars
    beat -= (meters[i + 1].bar - meter.bar) * beatsOf(meter)
  }
}

const meterAt = (track, bar) => metersOf(track).findLast(meter => meter.bar <= bar)
const secondsOf = track => beatSeconds(beatOf(track, track.bars), temposOf(track))
// The tempo with which a song ends.
function lastBpm(track) {
  const end = beatOf(track, track.bars)
  return temposOf(track).findLast(({ beat, ramp }) => beat < end - NEAR || ramp && beat <= end + NEAR).bpm
}

// Whether the tempo stays the same between two beats.
function steady(track, from, to) {
  const tempos = temposOf(track)
  return tempos.every(({ beat, bpm, ramp }, i) => !i || bpm === tempos[i - 1].bpm ||
    (ramp ? beat <= from + NEAR || tempos[i - 1].beat >= to - NEAR : beat <= from + NEAR || beat >= to - NEAR))
}

// Whether the bars stay the same between two of them.
const even = (track, from, to) => metersOf(track).every(({ bar }) => bar <= from || bar >= to)

/** Seconds as in a list of titles: 4:05 or 1:04:05. */
export function clock(seconds) {
  const s = Math.floor(seconds + 0.001)
  const pad = n => String(n).padStart(2, '0')
  return s < 3600 ? Math.floor(s / 60) + ':' + pad(s % 60) : Math.floor(s / 3600) + ':' + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60)
}

// How far the notes of each scale lie from those of major on the same tonic, on the circle of fifths.
const FIFTHS = [0, -3, -3, -3, -2, -4, 1, -1, -5, 0, -3, -3]

/** Whether two keys, as in a saved song, share all notes but one or have the same. Unknown ones do not clash. */
export function keysFit(a, b) {
  if (!a || !b) return true
  const place = ({ tonic, scale }) => tonic * 7 + FIFTHS[scale]
  const far = (((place(a) - place(b)) % 12) + 12) % 12
  return Math.min(far, 12 - far) <= 1
}

/** Why these songs cannot be joined, or nothing. `app/song_mix.blood` has the same rules. */
export function problem(tracks) {
  for (const [i, track] of tracks.entries()) {
    const last = i + 1 === tracks.length
    const before = i ? tracks[i - 1].join : 0
    const after = !last && track.kind !== CUT ? track.join : 0
    if (i) {
      const [{ beats, value = 4 }, old] = [metersOf(track)[0], meterAt(tracks[i - 1], tracks[i - 1].bars - 1)]
      if (beatsOf({ beats, value }) !== beatsOf(old)) return `“${track.title}” counts ${beats}/${value} and the song before ${old.beats}/${old.value ?? 4}. Bars of one length are needed.`
    }
    if (track.bars < before + after + 1) return `“${track.title}” has ${track.bars} bars, too few for joins of ${before + after}. Choose shorter joins.`
    const end = beatOf(track, track.bars)
    const out = beatOf(track, track.bars - after)
    const moves = `“${track.title}” changes its tempo or its time signature where it `
    if (after && !(steady(track, out, end) && even(track, track.bars - after, track.bars))) return moves + 'joins the next song. Choose a shorter join, or another number of bars.'
    // A cut may not come in the middle of a slide.
    if (!last && temposOf(track).some((tempo, k, all) => k && tempo.ramp && tempo.bpm !== all[k - 1].bpm && all[k - 1].beat < end - NEAR && tempo.beat > end + NEAR)) return moves + 'ends. Choose another number of bars.'
    if (!i) continue
    const shared = tracks[i - 1].kind !== CUT
    const bpm = lastBpm(tracks[i - 1])
    if (track.bpm / bpm > 2 || track.bpm / bpm < 0.5) return `“${track.title}” is more than twice as fast or slow as the song before.`
    // After the join the set slides to the tempo of the song for a bar or more, and one bar later that may change.
    const bar = beatsOf(metersOf(track)[0])
    if (out < (before + 1) * bar) return `“${track.title}” is too short for joins of ${before + after} bars. Choose shorter joins.`
    const until = track.bpm !== bpm ? (before + 2) * bar : shared ? before * bar : 0
    if (!steady(track, 0, until) || shared && !even(track, 0, before)) return moves + 'begins. Choose a shorter join before it.'
  }
}

/** What the list shows of a saved song: `plan` is that of its project `json`. */
export function songDetails(json, plan) {
  const { project: { bpm, beats_per_bar: meter, key } } = JSON.parse(new TextDecoder().decode(json))
  const [tempos, meters] = [bpm, meter].map(list => Array.isArray(list) && list.length > 1 ? list : null)
  const [{ beats, value = 4 }] = Array.isArray(meter) ? meter : [{ beats: meter }]
  const track = { bpm: Array.isArray(bpm) ? bpm[0].bpm : bpm, beats, value, tempos, meters, first: 0, key: key ?? null }
  track.seconds = planSeconds(plan)
  if (!track.seconds) throw Error('This song has no clips in the arrangement.')
  track.bars = Math.max(1, Math.ceil(barsUntil(track, secondsBeat(track.seconds, temposOf(track))) - 0.02))
  return track
}

/**
 * The steady grid of a recording from the words of `beats_finish`: `{ bpm, beats, value, first, loose }`, with the second where its
 * first bar begins. `loose` says that its beats do not lie on such a grid. `known` is the tempo that the recording is said to have.
 */
export function gridOf([beats, count, ...rest], { rate, channels }, known = 0) {
  if (count < 8) throw Error('No beat was found in this file.')
  const times = rest.slice(0, count)
  const steps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b)
  const step = known ? 60 / known : steps[steps.length >> 1]
  // The number of each beat. Some may be missing.
  const at = [0]
  for (let i = 1; i < count; i++) at.push(at[i - 1] + Math.max(1, Math.round((times[i] - times[i - 1]) / step)))
  const middle = at.reduce((a, b) => a + b) / count
  const mean = times.reduce((a, b) => a + b) / count
  const slope = at.reduce((sum, k, i) => sum + (k - middle) * (times[i] - mean), 0) / at.reduce((sum, k) => sum + (k - middle) ** 2, 0)
  const seconds = channels[0].length / rate
  let bpm = 60 / slope
  // Nearly all songs have a whole tempo, or half of one.
  const whole = Math.round(bpm * 2) / 2
  if (seconds * Math.abs(bpm - whole) / bpm < 0.03) bpm = whole
  // A written tempo is often rounded. Only a long recording can be measured more exactly than that.
  if (known && !(seconds >= 60 && Math.abs(bpm - known) <= 0.5)) bpm = known
  const beat = 60 / bpm
  let first = mean - middle * beat
  const loose = Math.sqrt(times.reduce((sum, t, i) => sum + (t - first - at[i] * beat) ** 2, 0) / count) > 0.025
  first += attack(at.map(k => first + k * beat), { rate, channels })
  // Most first beats of a bar say where the bars begin.
  const votes = Array(beats).fill(0)
  rest.slice(count, 2 * count).forEach((place, i) => { if (place === 0) votes[at[i] % beats]++ })
  first += votes.indexOf(Math.max(...votes)) * beat
  first -= Math.floor((first + 0.001) / (beats * beat)) * beats * beat
  return { bpm, beats, value: 4, first: Math.max(0, first), loose }
}

// How many seconds after these places the level rises most, on average. The beats themselves are known to 10 ms only.
function attack(places, { rate, channels }) {
  const width = Math.round(rate / 1000)
  const rises = new Float64Array(81)
  for (const place of places) {
    let before
    for (let j = -41; j <= 40; j++) {
      const from = Math.round(place * rate) + j * width
      if (from < 0 || from + width > channels[0].length) { before = undefined; continue }
      let level = 0
      for (const side of channels) for (let i = from; i < from + width; i++) level += Math.abs(side[i])
      level = Math.log(level / width / channels.length + 0.001)
      if (before !== undefined && level > before) rises[j + 40] += level - before
      before = level
    }
  }
  return (rises.indexOf(Math.max(...rises)) - 40) / 1000
}

/** Turns blocks into something the browser can keep on disk, with the gain that evens the songs out. */
export function keepSound({ blocks, frames }, loudness) {
  const even = loudness > -70 ? Math.min(6, -16 - loudness) : 0
  return { frames, gain: 10 ** (even / 20), blob: new Blob([0, 1].flatMap(side => blocks.map(block => block[side]))) }
}

async function soundOf({ blob, frames }) {
  const bytes = await blob.arrayBuffer()
  return { rate: RATE, channels: [new Float32Array(bytes, 0, frames), new Float32Array(bytes, frames * 4, frames)] }
}

/**
 * Lays the tracks out as a song. `ready` has what `keepSound` gave for each and `x` is the app's module. Returns the project as
 * `json`, the second where each song begins as `starts`, its `plan`, and `sample(id)` with the audio the plan plays.
 * `work(question)` stretches, as in `createStretches`.
 */
export async function makeSet(x, name, tracks, ready, { stretch, work = startWorker, signal }) {
  const app = x.open_surface(1, 1, 0)
  try {
    const own = new Map()
    const pieces = []
    for (const [i, track] of tracks.entries()) {
      signal?.throwIfAborted()
      const { channels } = await soundOf(ready[i])
      const id = lend(x, [new TextEncoder().encode(track.title)], (ptr, n) => x.app_import_begin(app, ptr, n, RATE, 2, ready[i].frames)) >>> 0
      if (!id) throw Error('There is too much audio in this set.')
      for (const { parts } of chunks(channels)) lend(x, parts, (...slices) => x.app_import_feed(app, id, ...slices))
      own.set(id, ready[i])
      const { title, first, bars, kind, join } = track
      pieces.push({ sample: id, title, bpm: temposOf(track), meter: metersOf(track), first, bars, gain: ready[i].gain, kind, join })
      await breathe()
    }
    const words = new TextEncoder().encode(JSON.stringify({ name, pieces }))
    if (!lend(x, [words], (ptr, n) => x.app_song_mix(app, ptr, n))) throw Error('These songs cannot be joined. Check their bars and tempos.')
    const json = pull(x, Uint8Array, (ptr, n) => x.app_save(app, ptr, n))
    const { project } = JSON.parse(new TextDecoder().decode(json))
    // A song can have two clips: on the way to its own tempo, and then as it is.
    const starts = [...own.keys()].map(id => beatSeconds(Math.min(...project.clips.filter(clip => clip.sample === id).map(clip => clip.start)), project.bpm))
    // The plan is to play the stretched audio, which is made when it is needed.
    const made = new Map()
    for (;;) {
      const rows = stretchRows(pull(x, Float64Array, (ptr, n) => x.app_stretch_next(app, ptr, n)))
      if (!rows.length) break
      for (const row of rows) {
        const map = pull(x, Float64Array, (ptr, n) => x.app_stretch_map(app, row.id, ptr, n))
        const part = partFrames(row, { rate: RATE, channels: [{ length: own.get(row.sample).frames }] })
        const frames = map.length ? Math.round(map.at(-1) * RATE) : Math.floor(part.count / row.speed + 0.5)
        if (!x.app_stretch_done(app, row.id, frames)) throw Error('A song could not be stretched.')
        made.set(row.id, { ...row, ...part, frames, change: { ...row, ...(map.length ? { map } : {}) } })
      }
    }
    const plan = pull(x, Float64Array, (ptr, n) => x.app_plan(app, 0, ptr, n))
    async function sample(id) {
      if (own.has(id)) return soundOf(own.get(id))
      const { sample: source, start, count, frames, change } = made.get(id)
      const { channels } = await soundOf(own.get(source))
      const worker = work({ module: await stretch(), change, rate: RATE, sides: 2, frames: count })
      const stop = () => worker.stop()
      signal?.addEventListener('abort', stop, { once: true })
      try {
        const result = await Promise.race([
          worker.step(channels.map(side => side.slice(start, start + count))),
          new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason), { once: true })),
        ])
        return { rate: RATE, channels: result.map(side => {
          const whole = new Float32Array(frames)
          whole.set(side.subarray(0, frames))
          return whole
        }) }
      } finally {
        signal?.removeEventListener('abort', stop)
        worker.stop()
      }
    }
    return { json, starts, plan, sample, samples: own }
  } finally {
    x.close_surface(app)
  }
}

/** Renders the seconds between `from` and `to` and hands on `take(blocks, frames)`, with no more than two or three songs in memory. */
export async function renderSet(engine, { plan, sample }, from, to, signal, take) {
  if (engine.plan(plan)) throw Error('The engine refused the set.')
  // Effects that look ahead make the sound late, so the engine is this much further than the file.
  const late = engine.x.bl_latency(engine.handle)
  const ahead = (LOOK * BLOCK + late) / RATE + 1
  const places = planPlaces(plan)
  const held = new Set()
  async function load(second) {
    for (const [id, spots] of places) {
      const near = spots.some(({ start, dur }) => start < second + ahead && start + dur > second - 1)
      if (near === held.has(id)) continue
      if (!near) {
        engine.x.bl_sample_drop(engine.handle, id)
        held.delete(id)
        continue
      }
      const { channels } = await sample(id)
      signal?.throwIfAborted()
      if (!engine.begin(id, channels.length, channels[0].length)) throw Error('There is not enough memory for these songs.')
      for (const { at, parts } of chunks(channels)) engine.write(id, at, parts)
      held.add(id)
    }
  }
  await load(from)
  if (!engine.x.bl_play(engine.handle, from)) throw Error('The set is too long.')
  for (let early = late; early > 0; early -= BLOCK) engine.render(Math.min(BLOCK, early))
  const total = Math.round((to - from) * RATE)
  let blocks = []
  let done = 0
  for (let at = 0; at < total; at += BLOCK) {
    if (at && at % (LOOK * BLOCK) === 0) {
      await load(from + at / RATE)
      await breathe()
      signal?.throwIfAborted()
    }
    const size = Math.min(BLOCK, total - at)
    engine.render(size)
    blocks.push([engine.left.slice(), engine.right.slice()])
    if (blocks.length < PIECE && at + size < total) continue
    await take({ blocks, frames: at + size - done, peak: 1 }, (at + size) / total)
    done = at + size
    blocks = []
  }
}

/** The finished set as a WAV and the list of its titles and times. */
export async function finishedFiles(engine, name, tracks, set, signal, report = () => {}) {
  const pcm = []
  let header
  await renderSet(engine, set, 0, planSeconds(set.plan), signal, async (mix, part) => {
    const parts = await encodeWav(mix, RATE, { signal })
    header = parts.shift()
    pcm.push(new Blob(parts))
    report(part)
  })
  const file = fileName(name || 'Set')
  const list = tracks.map((track, i) => clock(set.starts[i]) + '  ' + track.title).join('\r\n') + '\r\n'
  return [
    { name: file + '.wav', blob: wave(header, new Blob(pcm), wavTags({ title: name })) },
    { name: file + '.txt', blob: new Blob(['\ufeff' + list], { type: 'text/plain' }) },
  ]
}

/** Listens to a finished file in a worker and returns the words of `beats_finish`. `tempo` is its own if that is known. */
export function findBeats(sound, signal, tempo = 0) {
  const worker = new Worker(new URL('./beats-worker.js', import.meta.url), { type: 'module' })
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    worker.onerror = event => reject(Error(workerFault(event)))
    worker.onmessage = ({ data }) => {
      if (data.error) reject(Error(data.error))
      if (data.words) resolve(data.words)
    }
    worker.postMessage(sound)
    worker.postMessage({ hints: [0, tempo ? 60 / tempo : 0], turn: 0 })
  }).finally(() => worker.terminate())
}

export async function openSongMix(host) {
  if (document.getElementById('mix-panel')) return
  const { x } = host
  const panel = document.createElement('dialog')
  panel.id = 'mix-panel'
  panel.setAttribute('aria-labelledby', 'mix-title')
  panel.innerHTML = `
    <style>${panelStyle('mix')}
      #mix-panel { width:min(1080px,96vw) }
      #mix-panel .note { color:var(--text); white-space:normal }
    </style>
    <header class="row"><h2 id="mix-title">Mix songs into a set</h2><button id="close">Close</button></header>
    <fieldset disabled>
      <div class="row">
        <label>Name <input id="name" size="18"></label>
        <select id="songs" aria-label="Saved song"></select><button id="add">Add song</button>
        <label>Add files <input type="file" id="files" multiple accept="audio/*,.wav,.flac,.mp3"></label>
      </div>
      <div style="overflow:auto;max-height:46vh">
        <table><thead><tr><th>Order</th><th>Title</th><th>Tempo</th><th>Key</th><th>Length</th><th>Bars</th>
          <th>First bar (s)</th><th>Join with the next</th><th></th><th></th></tr></thead><tbody></tbody></table>
      </div>
      <div class="row"><button id="open">Open as a new song</button><button id="mix-save">Download file and list</button></div>
    </fieldset>
    <footer class="row"><output role="status">Opening list…</output><button disabled id="stop">Stop</button></footer>
    <div id="warning" role="alert"></div>`
  const find = id => panel.querySelector('#' + id)
  const status = text => { panel.querySelector('output').textContent = text }
  const warn = () => { find('warning').textContent = 'The list could not be kept. Check storage space before closing.' }
  const controls = panel.querySelector('fieldset')
  let saved, job
  find('close').onclick = () => panel.close()
  find('stop').onclick = () => job?.abort()
  panel.onclose = () => {
    job?.abort()
    saved?.close()
    panel.remove()
  }
  document.body.append(panel)
  panel.showModal()
  try { saved = await savedList('mix') } catch { warn() }
  if (!panel.open) return saved?.close()
  const list = saved?.list ?? { name: 'My set', tracks: [] }
  const { tracks } = list
  const body = panel.querySelector('tbody')
  const songs = find('songs')
  // The sound of songs that were heard or exported already.
  const ready = new Map()
  try {
    for (const song of await host.store.songs()) songs.add(new Option(song.name, song.id))
  } catch { status('Could not read saved songs.') }
  find('add').disabled = !songs.length
  const change = () => {
    try { saved?.save(list, warn) } catch { warn() }
    draw()
  }
  find('name').value = list.name
  find('name').onchange = () => { list.name = find('name').value; change() }

  async function readSaved(id) {
    const json = await host.store.readSong(id)
    if (!json) throw Error('This song is no longer in the browser.')
    return songDetails(json, host.withHiddenApp(app => {
      if (!host.loadInto(app, json)) throw Error('Could not open this song.')
      return pull(x, Float64Array, (ptr, n) => x.app_plan(app, 0, ptr, n))
    }))
  }

  async function readFile(file, signal) {
    const { blocks, frames } = await readTrack({ file })
    const sound = () => ({ rate: RATE, channels: [0, 1].map(side => {
      const whole = new Float32Array(frames)
      let at = 0
      for (const block of blocks) { whole.set(block[side], at); at += block[side].length }
      return whole
    }) })
    const channels = sound()
    const grid = gridOf(await findBeats(channels, signal), channels)
    const found = (await harmony(channels, () => {}, signal)).key
    const seconds = frames / RATE
    const track = { ...grid, seconds, key: found ? { tonic: found[0], scale: found[1] } : null }
    return { ...track, bars: Math.max(1, Math.floor((seconds - track.first) * track.bpm / 60 / beatsOf(track) + 0.05)) }
  }

  const joined = details => ({ kind: 0, join: 16, ...details })
  find('add').onclick = () => run(async () => {
    tracks.push(joined({ id: Number(songs.value), title: songs.selectedOptions[0].text, ...await readSaved(Number(songs.value)) }))
    return ''
  })
  find('files').onchange = event => {
    const files = [...event.target.files]
    event.target.value = ''
    run(async signal => {
      for (const file of files) {
        status('Finding the beat and the key of ' + file.name + '…')
        const details = await readFile(file, signal).catch(error => { throw signal.aborted ? error : Error(file.name + ' — ' + error.message) })
        tracks.push(joined({ file, title: file.name.replace(/\.[^.]*$/, ''), ...details }))
      }
      return ''
    })
  }

  function notesOf(track, next) {
    const notes = []
    if (track.loose) notes.push('Its tempo moves, so bars may drift apart.')
    if (next && !keysFit(track.key, next.key)) notes.push('The keys of this song and the next do not go together.')
    if (next && Math.abs(Math.log(next.bpm / lastBpm(track))) > Math.log(1.1)) notes.push('The tempos lie far apart.')
    return notes.join(' ')
  }

  function draw() {
    const wrong = tracks.length > 1 ? problem(tracks) : undefined
    find('open').disabled = find('mix-save').disabled = tracks.length < 2 || !!wrong
    body.replaceChildren()
    tracks.forEach((track, i) => {
      const next = tracks[i + 1]
      const row = body.insertRow()
      row.innerHTML = `<td><span></span> <button>↑</button><button>↓</button></td>
        <td><input size="14"></td><td><input type="number" min="20" max="400" step="any"></td><td></td><td></td>
        <td><input type="number" min="1" max="9999"></td><td><input type="number" min="0" max="600" step="any"></td>
        <td><select>${KINDS.map(kind => `<option>${kind}</option>`).join('')}</select>
        <select>${JOINS.map(bars => `<option value="${bars}">${bars} bars</option>`).join('')}</select></td>
        <td><button>Hear</button></td><td><button>Remove</button></td>`
      row.querySelector('span').textContent = String(i + 1)
      const [up, down, hear, remove] = row.querySelectorAll('button')
      const [title, bpm, bars, first] = row.querySelectorAll('input')
      const [kind, join] = row.querySelectorAll('select')
      for (const [element, name] of [[up, 'Move up'], [down, 'Move down'], [title, 'Title'], [bpm, 'Tempo'], [bars, 'Bars'],
        [first, 'Second of the first bar'], [kind, 'Kind of join'], [join, 'Length of the join'], [hear, 'Hear the join after'], [remove, 'Remove']]) {
        element.setAttribute('aria-label', name + ' · ' + (i + 1))
      }
      const number = (input, field) => {
        input.value = String(Math.round(track[field] * 1000) / 1000)
        input.onchange = () => {
          const wanted = Number(input.value)
          if (Number.isFinite(wanted)) track[field] = Math.max(Number(input.min), Math.min(Number(input.max), field === 'bars' ? Math.round(wanted) : wanted))
          change()
        }
      }
      number(bpm, 'bpm')
      number(bars, 'bars')
      number(first, 'first')
      // A saved song knows its tempo and begins with a bar.
      bpm.disabled = first.disabled = !track.file
      row.cells[3].textContent = track.key ? names[track.key.tonic] + ' ' + scales[track.key.scale] : '—'
      row.cells[4].textContent = clock(secondsOf(track))
      up.disabled = i === 0
      down.disabled = kind.disabled = join.disabled = !next
      hear.disabled = !next || !!problem([track, next])
      const move = to => { tracks.splice(to, 0, ...tracks.splice(i, 1)); change() }
      up.onclick = () => move(i - 1)
      down.onclick = () => move(i + 1)
      remove.onclick = () => { tracks.splice(i, 1); change() }
      hear.onclick = () => run(signal => hearJoin(i, signal))
      title.value = track.title
      title.onchange = () => { track.title = title.value; change() }
      kind.selectedIndex = track.kind
      kind.onchange = () => { track.kind = kind.selectedIndex; change() }
      join.value = String(track.join)
      join.onchange = () => { track.join = Number(join.value); change() }
      const note = notesOf(track, next)
      if (note) {
        const cell = body.insertRow().insertCell()
        cell.colSpan = 10
        cell.className = 'note'
        cell.textContent = '⚠ ' + track.title + ': ' + note
      }
    })
    status(wrong ?? (tracks.length > 1 ? 'Each song starts at the tempo of the one before and slides to its own after the join.' : 'Add two saved songs or finished files.'))
  }

  async function prepare(module, wanted, signal) {
    const sounds = []
    for (const [i, track] of wanted.entries()) {
      if (!ready.has(track)) {
        status('Preparing ' + (i + 1) + ' of ' + wanted.length + ' · ' + track.title)
        const engine = new Engine(module, RATE)
        try {
          const mix = await readTrack(track, host, engine, signal)
          ready.set(track, keepSound(mix, (await measure(engine, mix.blocks, signal)).loudness))
        } catch (error) {
          signal.throwIfAborted()
          throw Error(track.title + ' — ' + error.message)
        } finally {
          engine.x.bl_close(engine.handle)
        }
      }
      sounds.push(ready.get(track))
    }
    status('Putting the songs together…')
    return makeSet(x, list.name || 'Set', wanted, sounds, { stretch: host.loadStretch, signal })
  }

  const compile = async () => WebAssembly.compile(await host.loadEngine())

  async function hearJoin(index, signal) {
    await host.context.resume()
    const module = await compile()
    const pair = tracks.slice(index, index + 2)
    const set = await prepare(module, pair, signal)
    const bar = beatsOf(meterAt(pair[0], pair[0].bars - 1)) * 60 / lastBpm(pair[0])
    const start = set.starts[1]
    const engine = new Engine(module, RATE)
    const heard = []
    try {
      status('Preparing the join…')
      const end = Math.min(planSeconds(set.plan), start + (pair[0].join + 4) * bar)
      await renderSet(engine, set, Math.max(0, start - 4 * bar), end, signal, ({ blocks }) => { heard.push(...blocks) })
    } finally {
      engine.x.bl_close(engine.handle)
    }
    status('Listening to the join. It begins after four bars.')
    await play(host.context, heard, signal)
    return 'Done.'
  }

  /** Does one thing at a time. `work` returns what to say at the end. */
  async function run(work) {
    job = new AbortController()
    const { signal } = job
    controls.disabled = true
    find('stop').disabled = false
    let text
    try {
      text = await work(signal)
      signal.throwIfAborted()
    } catch (error) {
      text = signal.aborted ? 'Stopped.' : error.message
    }
    job = null
    if (!panel.open) return
    controls.disabled = false
    find('stop').disabled = true
    change()
    if (text) status(text)
  }

  find('mix-save').onclick = () => run(async signal => {
    const module = await compile()
    const set = await prepare(module, tracks, signal)
    const engine = new Engine(module, RATE)
    try {
      const files = await finishedFiles(engine, list.name, tracks, set, signal, part => status('Writing the file: ' + Math.floor(part * 100) + '%'))
      host.download(await zipFiles(files, undefined, signal), fileName(list.name || 'Set') + '.zip')
    } finally {
      engine.x.bl_close(engine.handle)
    }
    return 'ZIP ready, with the file and the list of titles and times.'
  })
  find('open').onclick = () => run(async signal => {
    const seconds = tracks.reduce((sum, track) => sum + secondsOf(track), 0)
    if (seconds > LONGEST_SONG_S) throw Error('This set is too long to open as a song. Download the file, or make it in two parts.')
    const set = await prepare(await compile(), tracks, signal)
    status('Storing the new song…')
    const samples = new Map()
    for (const [id, sound] of set.samples) samples.set(id, await soundOf(sound))
    signal.throwIfAborted()
    if (!await host.open(list.name || 'Set', set.json, samples)) throw Error('The new song could not be opened.')
    panel.close()
    return ''
  })

  // A saved song may have changed since.
  for (const track of tracks) {
    if (track.file) continue
    try {
      const { bars, ...now } = await readSaved(track.id)
      const shape = ({ seconds, bpm, tempos, meters }) => JSON.stringify([seconds, bpm, tempos, meters])
      Object.assign(track, now, shape(now) === shape(track) ? {} : { bars })
    } catch { /* Preparing it says what is wrong. */ }
  }
  if (!panel.open) return
  controls.disabled = false
  draw()
}
