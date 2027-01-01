// The album refers to saved songs. It never loads one into the open editor.
import { prepareEngine } from './audio.js'
import { exportMix, showOmissions } from './listen-first.js'
import { findClicks, withoutClicks } from './click-track.js'
import { readCover } from './cover.js'
import { encode } from './encode.js'
import { Engine } from './engine.js'
import { zipFiles } from './export-zip.js'
import { flacTags, wavTags } from './file-tags.js'
import { fileName } from './stems.js'
import { toEars } from './to-ears.js'
import { breathe, chunks, lend, planSamples, pull } from './wasm.js'
import { convertChannels, encodeFlac, encodeWav, renderMix, songSpan, tagsOf, turnedDown } from './wav.js'

export const RATE = 48000
const LIMIT = -1.1 // leave room for rounding to 24 bits
const BLOCK = 4096
const pad = n => String(n).padStart(2, '0')
const stereo = n => [new Float32Array(n), new Float32Array(n)]

/** Sound in the blocks that the writers take. */
export function blocksOf(channels) {
  const blocks = []
  for (let i = 0; i < channels[0].length; i += BLOCK) blocks.push(channels.map(side => side.subarray(i, i + BLOCK)))
  return blocks
}

// Use the hidden song's own group membership. Marks from the editor may have the same
// numbers as unrelated tracks in another song.
function albumMarks(host, app, id) {
  const marks = host.marks?.(id) ?? []
  if (!marks.length) return []
  const x = host.x
  lend(x, [Uint32Array.from(marks), new TextEncoder().encode('Second')], (p, n, q, size) => {
    if (!x.app_use_marks(app, p, n) || !x.app_seconds(app, 1, false, q, size)) throw Error('Could not check Listen first.')
  })
  return pull(x, Uint32Array, (p, n) => x.app_second(app, p, n)).subarray(1)
}

export async function readTrack(track, host, engine, signal, include = false) {
  if (track.file) {
    const decoder = new OfflineAudioContext(2, 1, RATE)
    const sound = await decoder.decodeAudioData(await track.file.arrayBuffer())
    if (sound.numberOfChannels > 2) throw Error('Choose a mono or stereo WAV.')
    const channels = [sound.getChannelData(0), sound.numberOfChannels === 1 ? sound.getChannelData(0).slice() : sound.getChannelData(1)]
    return { blocks: blocksOf(channels), frames: sound.length }
  }
  const song = await host.store.wholeSong(track.id, undefined, undefined, { includeRenders: true })
  signal.throwIfAborted()
  if (!song) throw Error('This song is no longer saved here.')
  if (song.missing) throw Error('A recording is missing from this song.')
  const { x } = host
  const { plan, span, tags } = host.withHiddenApp(app => {
    if (!host.loadInto(app, song.json)) throw Error('Could not open this song.')
    const read = (name, Type, ...args) => pull(x, Type, (ptr, len) => x[name](app, ...args, ptr, len))
    // Finished stretches may have been deleted to make room. This copy of the app then says that they are to be made.
    for (const id of read('app_stretches', Uint32Array)) if (!song.samples.has(id)) x.app_stretch_drop(app, id)
    const plugins = JSON.parse(new TextDecoder().decode(read('app_plugin_list', Uint8Array)) || '[]')
    if (plugins.some(p => !p.frozen) || read('app_stretch_next', Float64Array).length) {
      throw Error('Export this song with its plugins and stretched clips as a WAV first.')
    }
    const settings = JSON.parse(new TextDecoder().decode(read('app_export_settings', Uint8Array)))
    return {
      tags: tagsOf(settings),
      plan: exportMix(withoutClicks(read('app_plan', Float64Array, 0), findClicks((what) => read('app_click_tracks', Uint32Array, what))),
        albumMarks(host, app, track.id), include),
      span: songSpan(settings),
    }
  })
  await prepareEngine(engine, plan)
  for (const id of planSamples(plan)) {
    const sample = song.samples.get(id)
    if (!sample) throw Error('A recording is missing. Try exporting the song as a WAV first.')
    const channels = await convertChannels(engine.x, sample.channels, sample.rate, RATE, signal)
    if (!engine.begin(id, channels.length, channels[0].length)) throw Error('There is too much audio in this song.')
    for (const { at, parts } of chunks(channels)) {
      signal.throwIfAborted()
      engine.write(id, at, parts)
      await breathe()
    }
  }
  return { ...await renderMix(engine, plan, RATE, { ...span, signal }), tags }
}

// The same integrated loudness and oversampled peak as Finish for release.
export async function measure({ x, handle }, blocks, signal) {
  x.bl_measure(handle, 1)
  const feed = sides => {
    if (!lend(x, sides, (...slices) => x.bl_measure_audio(handle, ...slices))) throw Error('Could not measure the song.')
  }
  for (const [i, sides] of blocks.entries()) {
    signal.throwIfAborted()
    feed(sides)
    if (i % 32 === 31) await breathe()
  }
  feed(stereo(32)) // flush the peak meter at a cut
  const values = pull(x, Float32Array, (ptr, n) => x.bl_measured(handle, ptr, n))
  return { loudness: values[4], peak: values[8] }
}

// Copy only the overlap or a few seconds to audition. Views would keep the entire WAV alive.
function excerpt(blocks, start, end) {
  const copy = stereo(end - start)
  let at = 0
  for (const block of blocks) {
    const next = at + block[0].length
    if (next > start) block.forEach((side, i) => copy[i].set(side.subarray(Math.max(0, start - at), end - at), Math.max(0, at - start)))
    at = next
    if (at >= end) break
  }
  return copy
}

function adjust(blocks, db, previous = null) {
  const gain = 10 ** (db / 20)
  const blend = previous?.[0].length ?? 0
  let at = 0
  for (const block of blocks) {
    block.forEach((side, channel) => {
      for (let i = 0; i < side.length; i++) {
        const pos = at + i
        const value = side[i] * gain
        if (pos < blend) {
          const weight = blend === 1 ? 0.5 : pos / (blend - 1)
          side[i] = previous[channel][pos] * (1 - weight) + weight * value
        } else side[i] = value
      }
    })
    at += block[0].length
  }
}

// Pauses belong to the preceding file. A blend begins on the first sample of the following file.
// Wait for the encoder before asking for another song. Only an independent, short overlap crosses the boundary.
export async function assemble(album, module, signal, read, consume) {
  let previous = null
  let start = 0
  for (const [index, track] of album.tracks.entries()) {
    signal.throwIfAborted()
    const engine = new Engine(module, RATE)
    try {
      const { blocks, frames, peak, tags } = await read(track, engine)
      signal.throwIfAborted()
      const join = index + 1 === album.tracks.length ? 0 : Math.round(track.seconds * RATE)
      const overlap = Math.max(0, -join)
      const pause = Math.max(0, join)
      if (overlap >= frames || (previous?.[0].length ?? 0) + overlap > frames) throw Error('Shorten the blend for this song.')
      const before = await measure(engine, blocks, signal)
      const even = album.even && before.loudness > -70 ? Math.min(6, -16 - before.loudness) : 0
      const gain = Math.min(even + track.trim, LIMIT - before.peak)
      adjust(blocks, gain, previous)
      const tail = overlap ? excerpt(blocks, frames - overlap, frames) : null
      let cut = overlap
      while (cut) {
        const last = blocks.pop()
        const n = last[0].length
        if (cut < n) blocks.push(last.map(side => side.subarray(0, n - cut)))
        cut -= Math.min(n, cut)
      }
      if (pause) blocks.push(...blocksOf(stereo(pause)))
      const after = await measure(engine, blocks, signal)
      const correction = Math.min(0, LIMIT - after.peak)
      if (correction < 0) adjust(blocks, correction)
      const mix = { blocks, frames: frames + join, peak: 1 }
      // The export of a song that is too loud for a file is turned down, and its loudness is said as that.
      const stats = { before: before.loudness + turnedDown(peak), after: after.loudness + correction, peak: after.peak + correction }
      signal.throwIfAborted()
      await consume({ track, tags, index, mix, start, stats, engine, pause, blend: previous?.[0].length ?? 0 })
      start += mix.frames
      previous = tail
    } catch (error) {
      signal.throwIfAborted()
      throw Error(track.title + ' — ' + error.message)
    } finally {
      engine.x.bl_close(engine.handle)
    }
  }
}

function stamp(frames) {
  const ticks = Math.round(frames * 75 / RATE)
  return [Math.floor(ticks / 4500), Math.floor(ticks / 75) % 60, ticks % 75].map(pad).join(':')
}

const quoted = text => '"' + text.replace(/["\r\n]/g, ' ') + '"'

export function wave(header, pcm, tags) {
  if (pcm.size + 36 + tags.length >= 2 ** 32) throw Error('This is too long for one WAV.')
  const head = header.slice()
  const view = new DataView(head.buffer)
  view.setUint32(4, pcm.size + 36 + tags.length, true)
  view.setUint32(40, pcm.size, true)
  return new Blob([head, pcm, tags], { type: 'audio/wav' })
}

// Encoded files are Blobs so the browser can keep them on disk. The long WAV reuses the numbered WAV audio.
export function albumFiles(album, signal) {
  const files = []
  const long = []
  const common = { artist: album.artist, album: album.name, year: album.year, picture: album.picture }
  // What Credits and Details of the song say, but not its chapters: a player would show those instead of the album.
  const own = ({ composer, lyricist, genre, language, copyright, explicit, isrc, bpm, artist, year, lyrics } = {}) => ({
    composer, lyricist, genre, language, copyright, explicit, isrc, bpm, lyrics, artist: album.artist || artist, year: album.year || year,
  })
  const name = fileName(album.name || 'Album') + '.wav'
  const cue = ['PERFORMER ' + quoted(album.artist), 'TITLE ' + quoted(album.name), 'FILE ' + quoted(name) + ' WAVE']
  let header
  return {
    async add({ engine, mix, start, track, index, tags: song }) {
      const tags = { ...common, ...own(song), title: track.title, track: index + 1, tracks: album.tracks.length }
      const prefix = pad(tags.track) + ' ' + fileName(tags.title)
      if (album.format === 'flac') {
        const parts = await encodeFlac(engine.x, mix, RATE, { signal })
        parts[0][4] &= 0x7f
        parts.splice(1, 0, flacTags(tags))
        files.push({ name: prefix + '.flac', blob: new Blob(parts, { type: 'audio/flac' }) })
      }
      if (album.format === 'mp3') files.push({ name: prefix + '.mp3', blob: await encode(mix, RATE, { format: 'mp3', bitrate: 256000, tags }, undefined, signal) })
      if (album.format === 'wav' || album.long) {
        const parts = await encodeWav(mix, RATE, { signal })
        header = parts.shift()
        const pcm = new Blob(parts)
        if (album.format === 'wav') files.push({ name: prefix + '.wav', blob: wave(header, pcm, wavTags(tags)) })
        if (album.long) {
          long.push(pcm)
          cue.push('  TRACK ' + pad(tags.track) + ' AUDIO', '    TITLE ' + quoted(tags.title), ...(tags.isrc ? ['    ISRC ' + tags.isrc] : []), '    INDEX 01 ' + stamp(start))
        }
      }
    },
    finish() {
      if (album.long) {
        files.push({ name, blob: wave(header, new Blob(long), wavTags({ ...common, title: album.name })) })
        files.push({ name: name.slice(0, -4) + '.cue', blob: new Blob([cue.join('\r\n') + '\r\n']) })
      }
      return files
    },
  }
}

/** The list kept under `name` in this browser, and how to keep the next one. */
export function savedList(name) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('bloodline-album', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('lists')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const read = db.transaction('lists').objectStore('lists').get(name)
      read.onerror = () => { db.close(); reject(read.error) }
      read.onsuccess = () => resolve({
        list: read.result,
        save(list, fail) {
          const tx = db.transaction('lists', 'readwrite')
          tx.onabort = fail
          tx.objectStore('lists').put(list, name)
        },
        close: () => db.close(),
      })
    }
  })
}

export function play(context, pieces, signal) {
  signal.throwIfAborted()
  const n = pieces.reduce((count, pair) => count + pair[0].length, 0)
  const buffer = context.createBuffer(2, n, RATE)
  let at = 0
  for (const pair of pieces) {
    pair.forEach((side, i) => buffer.copyToChannel(side, i, at))
    at += pair[0].length
  }
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(toEars(context))
  return new Promise(resolve => {
    const stop = () => source.stop()
    signal.addEventListener('abort', stop)
    source.onended = () => {
      source.disconnect()
      signal.removeEventListener('abort', stop)
      resolve()
    }
    source.start()
  })
}

/** The look of a panel with a list of songs. `name` is `album` or `mix`. */
export function panelStyle(name) {
  const panel = `#${name}-panel`
  return `
  ${panel} { zoom:var(--size,1); width:min(930px,94vw); color:var(--text); background:var(--field);
    border:1px solid var(--detail-rule); font:13px/1.5 system-ui,sans-serif; padding:16px }
  ${panel}::backdrop { background:#16161650 }
  ${panel} h2 { margin:0 auto 0 0; font-size:17px }
  ${panel} :is(input,select,button) { color:inherit; background:var(--white); font:inherit;
    padding:4px 7px; border:1px solid var(--button-edge); max-width:100%; box-sizing:border-box }
  ${panel} button { background:var(--button); cursor:pointer }
  ${panel} button:hover { background:var(--button-hover) }
  ${panel} button:disabled { opacity:.5; cursor:default }
  ${panel} :focus-visible { outline:2px solid var(--on-ink); outline-offset:1px }
  ${panel} .row { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin:8px 0 }
  ${panel} fieldset { border:0; padding:0; margin:0; min-width:0 }
  ${panel} table { width:100%; font-variant-numeric:tabular-nums; white-space:nowrap; text-align:left }
  ${panel} td { padding:5px 2px; border-top:1px solid var(--detail-rule) }
  ${panel} input[type=number] { width:76px }
  ${panel} input[type=file] { width:215px }
  ${panel} #${name}-save:not(:disabled) { background:var(--on); color:var(--white-ink) }
  ${panel} input[type=checkbox] { width:24px; height:24px; margin:0; vertical-align:middle }
  ${panel} output { flex:1 }`
}

/** What to know about a cover that is not square. */
export const coverNote = (picture) => !picture || picture.width === picture.height ? '' : 'Shops want a square picture, usually 3000 × 3000.'

export async function openAlbum(host) {
  if (document.getElementById('album-panel')) return
  const panel = document.createElement('dialog')
  panel.id = 'album-panel'
  panel.setAttribute('aria-labelledby', 'album-title')
  panel.innerHTML = `
    <style>${panelStyle('album')}</style>
    <header class="row"><h2 id="album-title">Put together an album</h2><button id="close">Close</button></header>
    <fieldset disabled>
      <div class="row">
        <label>Album <input id="name" size="18"></label><label>Artist <input id="artist" size="16"></label>
        <label>Year <input id="year" size="4" maxlength="4" inputmode="numeric"></label>
        <label>Cover <input type="file" id="picture" accept="image/*"></label>
        <span id="cover"></span><button id="remove-cover">Remove cover</button><span id="cover-note"></span>
      </div>
      <div class="row">
        <select id="songs" aria-label="Saved song"></select><button id="add">Add song</button>
        <label>Add WAVs <input type="file" id="wavs" multiple accept=".wav,audio/wav"></label>
      </div>
      <div style="overflow:auto;max-height:46vh">
        <table><thead><tr><th>Order</th><th>Title</th><th>Trim (dB)</th><th>Then</th><th>Seconds</th>
          <th>Before → after (LUFS)</th><th>Peak (dBTP)</th><th>Join</th><th></th></tr></thead><tbody></tbody></table>
      </div>
      <div class="row">
        <label><input type="checkbox" id="even"> Even out</label><button id="measure">Measure</button>
        <select id="format" aria-label="File format"><option value="wav">WAV</option><option value="flac">FLAC</option><option value="mp3">MP3</option></select>
        <label><input type="checkbox" id="long"> Include one long WAV and cue sheet</label>
        <button id="album-save">Download ZIP</button>
      </div>
    </fieldset>
    <footer class="row"><output role="status">Opening list…</output><button disabled id="stop">Stop</button></footer>
    <div id="warning" role="alert"></div>`
  const find = id => panel.querySelector('#' + id)
  const status = text => { panel.querySelector('output').textContent = text }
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
  const warn = () => { find('warning').textContent = 'The list could not be kept. Check storage space before closing.' }
  try { saved = await savedList('album') } catch { warn() }
  if (!panel.open) return saved?.close()
  const album = saved?.list ?? { tracks: [], name: '', artist: '', year: '', format: 'wav', long: false, even: true }
  const tracks = album.tracks
  const body = panel.querySelector('tbody')
  const songs = find('songs')
  try {
    for (const song of await host.store.songs()) songs.add(new Option(song.name, song.id))
  } catch { status('Could not read saved songs.') }
  find('add').disabled = !songs.length
  const results = new Map()
  const rows = new Map()
  const pending = new Set()
  const persist = () => { try { saved?.save(album, warn) } catch { warn() } }
  function change() {
    persist()
    results.clear()
    draw()
  }
  for (const key of ['name', 'artist', 'year', 'format', 'long', 'even']) {
    const input = find(key)
    const prop = input.type === 'checkbox' ? 'checked' : 'value'
    input[prop] = album[key]
    input.onchange = () => { album[key] = input[prop]; key === 'even' ? change() : persist() }
  }
  find('picture').onchange = async event => {
    const [file] = event.target.files
    if (!file) return
    controls.disabled = true
    try {
      album.picture = await readCover(file)
      album.cover = file.name
      persist()
      draw()
    } catch (error) { status(error.message) }
    finally { controls.disabled = false; event.target.value = '' }
  }
  find('remove-cover').onclick = () => { delete album.picture; delete album.cover; persist(); draw() }
  find('add').onclick = () => {
    tracks.push({ id: Number(songs.value), title: songs.selectedOptions[0].text, trim: 0, seconds: 0 })
    change()
  }
  find('wavs').onchange = event => {
    for (const file of event.target.files) tracks.push({ file, title: file.name.replace(/\.wav$/i, ''), trim: 0, seconds: 0 })
    event.target.value = ''
    change()
  }

  function showResult(track, stats) {
    const row = body.rows[tracks.indexOf(track)]
    row.cells[5].textContent = stats.before.toFixed(1) + ' → ' + stats.after.toFixed(1)
    row.cells[6].textContent = stats.peak.toFixed(1)
  }

  function draw() {
    find('cover').textContent = album.cover || ''
    find('cover-note').textContent = coverNote(album.picture)
    find('remove-cover').hidden = !album.picture
    find('measure').disabled = find('album-save').disabled = !tracks.length
    for (const [track, { row }] of rows) {
      if (tracks.includes(track)) continue
      row.remove()
      rows.delete(track)
      pending.delete(track)
    }
    tracks.forEach((track, i) => {
      if (!rows.has(track)) rows.set(track, makeRow(track))
      const { row, show } = rows.get(track)
      // Moving an element takes the keyboard focus from it, so one that is in its place stays there.
      if (body.rows[i] !== row) body.insertBefore(row, body.rows[i] ?? null)
      show(i)
      if (results.has(track)) showResult(track, results.get(track))
    })
    status(tracks.length ? '24-bit stereo, or MP3 at 256 kbps · 48 kHz · Even out aims for −16 LUFS and raises a song by at most 6 dB.' : 'Add a saved song or a finished WAV.')
  }

  // A row stays as long as its track, so that the keyboard focus does too.
  function makeRow(track) {
    const row = document.createElement('tr')
    row.innerHTML = `<td><span></span> <button>↑</button><button>↓</button></td>
      <td><input size="15"></td><td><input type="number" min="-24" max="12" step="0.5"></td>
      <td><select><option>Pause</option><option>Blend</option></select></td>
      <td><input type="number" min="0" max="30" step="any"></td>
      <td></td><td></td><td><button>Listen</button></td><td><button>Remove</button></td>`
    const choice = document.createElement('div')
    choice.style.cssText = 'max-width:24em;white-space:normal;overflow-wrap:anywhere'
    row.cells[1].append(choice)
    let include
    if (!track.file) pending.add(track)
    if (!track.file) host.store.readSong(track.id).then(json => {
      if (!json || !panel.open || !tracks.includes(track)) return
      const { omissions, isrc } = host.withHiddenApp(app => {
        if (!host.loadInto(app, json)) throw Error('Could not open this song.')
        albumMarks(host, app, track.id)
        const data = pull(host.x, Uint8Array, (p, n) => host.x.app_export_settings(app, p, n))
        return JSON.parse(new TextDecoder().decode(data))
      })
      if (isrc) choice.append('ISRC ' + isrc)
      include = showOmissions(choice, omissions)
      include.onchange = change
    }).catch(error => { choice.textContent = error.message }).finally(() => pending.delete(track))
    const [up, down, listen, remove] = row.querySelectorAll('button')
    const [title, trim, seconds] = row.querySelectorAll('input')
    const kind = row.querySelector('select')
    function move(by) {
      const i = tracks.indexOf(track)
      tracks.splice(i + by, 0, ...tracks.splice(i, 1))
      change()
      const [button, other] = by < 0 ? [up, down] : [down, up]
      ;(button.disabled ? other : button).focus()
    }
    up.onclick = () => move(-1)
    down.onclick = () => move(1)
    remove.onclick = () => {
      const i = tracks.indexOf(track)
      tracks.splice(i, 1)
      change()
      const next = body.rows[Math.min(i, tracks.length - 1)]
      ;(next ? next.querySelector('td:last-child button') : songs).focus()
    }
    listen.onclick = () => run('listen', tracks.indexOf(track))
    title.onchange = () => { track.title = title.value; persist() }
    trim.onchange = () => { track.trim = Math.max(-24, Math.min(12, Number(trim.value))); change() }
    kind.onchange = seconds.onchange = () => {
      const value = Math.max(0, Math.min(30, Number(seconds.value)))
      track.seconds = kind.selectedIndex ? -(value || 1) : value
      change()
    }
    function show(i) {
      const last = i + 1 === tracks.length
      row.querySelector('span').textContent = pad(i + 1)
      for (const [element, name] of [[up, 'Move up'], [down, 'Move down'], [title, 'Title'], [trim, 'Trim in dB'],
        [kind, 'Transition'], [seconds, 'Seconds'], [listen, 'Listen after'], [remove, 'Remove']]) {
        element.setAttribute('aria-label', name + ' · ' + (i + 1))
      }
      up.disabled = i === 0
      down.disabled = listen.disabled = kind.disabled = seconds.disabled = last
      title.value = track.title
      trim.value = track.trim
      kind.selectedIndex = track.seconds < 0 ? 1 : 0
      seconds.value = Math.abs(track.seconds)
      row.cells[5].textContent = row.cells[6].textContent = '—'
    }
    return { row, show, include: () => !!include?.checked }
  }

  async function run(action, index) {
    if (pending.size) return status('Checking which tracks are left out. Try again in a moment.')
    job = new AbortController()
    const { signal } = job
    controls.disabled = true
    find('stop').disabled = false
    try {
      if (action === 'listen') await host.context.resume()
      const module = await WebAssembly.compile(await host.loadEngine())
      const files = action === 'export' && albumFiles(album, signal)
      const selected = action === 'listen' ? { ...album, tracks: tracks.slice(index, index + 2) } : album
      const pieces = []
      await assemble(selected, module, signal, async (track, engine) => {
        status('Preparing ' + (tracks.indexOf(track) + 1) + ' of ' + tracks.length + ' · ' + track.title)
        return readTrack(track, host, engine, signal, rows.get(track).include())
      }, async row => {
        const { mix, track, stats, pause, blend } = row
        if (action === 'listen') {
          const seconds = 4 * RATE
          pieces.push(row.index === 0 ? excerpt(mix.blocks, Math.max(0, mix.frames - seconds - pause), mix.frames)
            : excerpt(mix.blocks, 0, Math.min(mix.frames, seconds + blend)))
        } else {
          results.set(track, stats)
          showResult(track, stats)
          if (files) await files.add(row)
        }
      })
      signal.throwIfAborted()
      if (files) {
        status('Putting the files into a ZIP…')
        const zip = await zipFiles(files.finish(), undefined, signal)
        host.download(zip, fileName(album.name || 'Album') + '.zip')
      } else if (action === 'listen') {
        status('Listening to the change…')
        await play(host.context, pieces, signal)
      }
      signal.throwIfAborted()
      status(files ? 'ZIP ready.' : 'Done.')
    } catch (error) {
      status(signal.aborted ? 'Stopped.' : error.message)
    } finally {
      job = null
      controls.disabled = false
      find('stop').disabled = true
    }
  }
  find('measure').onclick = () => run('measure')
  find('album-save').onclick = () => run('export')
  controls.disabled = false
  draw()
}
