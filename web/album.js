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

const JOIN = 10

function loudnessCurve(blocks, frames, n = 32) {
  const out = []
  const win = Math.max(1, Math.floor(frames / n) || 1)
  for (let i = 0; i < n; i++) {
    const start = Math.min(frames, i * win)
    const end = i + 1 === n ? frames : Math.min(frames, start + win)
    let sum = 0, count = 0, at = 0
    for (const block of blocks) {
      const next = at + block[0].length
      if (next > start && at < end) {
        const from = Math.max(0, start - at)
        const to = Math.min(block[0].length, end - at)
        for (let k = from; k < to; k++) {
          const v = (block[0][k] + (block[1]?.[k] ?? block[0][k])) / 2
          sum += v * v
          count++
        }
      }
      at = next
      if (at >= end) break
    }
    const rms = count ? Math.sqrt(sum / count) : 0
    out.push(rms > 1e-9 ? 20 * Math.log10(rms) : -70)
  }
  return out
}

function pickFiles({ multiple = false, accept = '' } = {}) {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple, accept })
    input.onchange = () => resolve([...(input.files ?? [])])
    input.oncancel = () => resolve([])
    input.click()
  })
}

/** The three calls of the app for the album panel. */
export const albumApp = (ui) => ({
  tell(news) {
    const app = ui()
    if (!app) return
    lend(app.exports, [new TextEncoder().encode(JSON.stringify(news))], (ptr, length) => app.exports.app_album_news(app.handle, ptr, length))
    app.wake()
  },
  plan() {
    const app = ui()
    const bytes = app && pull(app.exports, Uint8Array, (ptr, length) => app.exports.app_album_plan(app.handle, ptr, length))
    return bytes?.length ? JSON.parse(new TextDecoder().decode(bytes)) : null
  },
  takes() {
    const app = ui()
    return !!app?.exports.app_album_takes(app.handle)
  },
})

/** The album panel: Blood keeps the look; this reads songs, measures, listens and writes the ZIP. */
export function createAlbumPanel(host) {
  const files = new Map()
  let saved, album, job, nextId = 1
  // Whether the panel has the kept list. Before that its own is empty and must not be kept. `opened` counts the times it was opened.
  let handedOver = false, opened = 0

  const tell = (news) => host.app.tell(news)

  function tracksFromPlan(plan) {
    return (plan?.tracks ?? []).map((t) => {
      const file = t.file ? files.get(t.id) : undefined
      return { id: t.id, song: t.song, file, title: t.title, trim: t.trim, seconds: t.seconds, include: !!t.include }
    })
  }

  function albumFromPlan(plan) {
    return {
      name: plan.name, artist: plan.artist, year: plan.year, format: plan.format, long: plan.long, even: plan.even,
      picture: album?.picture, cover: album?.cover, tracks: tracksFromPlan(plan),
    }
  }

  async function persist() {
    const plan = host.app.plan()
    if (!plan || !saved || !handedOver) return
    album = {
      name: plan.name, artist: plan.artist, year: plan.year, format: plan.format, long: plan.long, even: plan.even,
      picture: plan.cover ? album?.picture : undefined, cover: plan.cover ?? '',
      tracks: (plan.tracks ?? []).map((t) => t.file
        ? { file: files.get(t.id), title: t.title, trim: t.trim, seconds: t.seconds }
        : { id: t.song, title: t.title, trim: t.trim, seconds: t.seconds }),
    }
    try { saved.save(album, () => tell({ note: 'The list could not be kept. Check storage space before closing.' })) } catch {
      tell({ note: 'The list could not be kept. Check storage space before closing.' })
    }
  }

  async function songNews(track) {
    if (track.file) return { id: track.id, missing: false, note: '', file: true, title: track.title }
    try {
      const json = await host.store.readSong(track.song)
      if (!json) return { id: track.id, missing: true, note: `${track.title} is missing. This song is no longer saved here.`, title: track.title }
      const { omissions, isrc } = host.withHiddenApp((app) => {
        if (!host.loadInto(app, json)) throw Error('Could not open this song.')
        albumMarks(host, app, track.song)
        const data = pull(host.x, Uint8Array, (p, n) => host.x.app_export_settings(app, p, n))
        return JSON.parse(new TextDecoder().decode(data))
      })
      const bits = [isrc ? 'ISRC ' + isrc : '', omissions?.marked ? 'Left out, because they are marked Listen first: ' + omissions.marked : '', ...(omissions?.others ?? [])].filter(Boolean)
      return { id: track.id, missing: false, note: bits.join(' · '), title: track.title, can_include: !!omissions?.marked, include: !!track.include }
    } catch (error) {
      return { id: track.id, missing: true, note: `${track.title} is missing. ${error.message}`, title: track.title }
    }
  }

  async function load() {
    const turn = ++opened
    handedOver = false
    saved = undefined
    try { saved = await savedList('album') } catch { tell({ note: 'The list could not be kept. Check storage space before closing.' }) }
    album = saved?.list ?? { tracks: [], name: '', artist: '', year: '', format: 'wav', long: false, even: true }
    const songs = []
    try {
      for (const song of await host.store.songs()) songs.push({ id: song.id, name: song.name })
    } catch { tell({ note: 'Could not read saved songs.' }) }
    const tracks = []
    nextId = 1
    for (const track of album.tracks ?? []) {
      const id = nextId++
      if (track.file) files.set(id, track.file)
      tracks.push({
        id, song: track.file ? 0 : track.id, file: !!track.file,
        title: track.title, trim: track.trim ?? 0, seconds: track.seconds ?? 0,
      })
    }
    const news = []
    for (const track of tracks) news.push(await songNews(track))
    // Opened again meanwhile: the newer one reads the list.
    if (turn !== opened) return
    tell({
      replace: true, songs, tracks: tracks.map((t, i) => ({ ...t, ...news[i] })),
      name: album.name ?? '', artist: album.artist ?? '', year: album.year ?? '',
      format: album.format ?? 'wav', long: !!album.long, even: album.even !== false,
      cover: album.cover ?? '', cover_note: coverNote(album.picture),
      note: tracks.length ? '' : 'Add a saved song or a finished WAV.',
    })
    handedOver = true
  }

  async function addSong() {
    const plan = host.app.plan()
    if (!plan?.chosen) return
    const song = (await host.store.songs()).find((s) => s.id === plan.chosen)
    if (!song) return tell({ note: 'This song is no longer saved here.' })
    const id = nextId++
    const track = { id, song: song.id, file: false, title: song.name, trim: 0, seconds: 0 }
    const about = await songNews(track)
    tell({ tracks: [{ ...track, ...about }], songs: plan.songs })
    await persist()
  }

  async function addWavs() {
    const picked = await pickFiles({ multiple: true, accept: '.wav,audio/wav' })
    if (!picked.length) return
    const plan = host.app.plan() ?? { tracks: [] }
    const tracks = []
    for (const file of picked) {
      const id = nextId++
      files.set(id, file)
      tracks.push({ id, song: 0, file: true, title: file.name.replace(/\.wav$/i, ''), trim: 0, seconds: 0, missing: false, note: '' })
    }
    tell({ tracks })
    await persist()
  }

  async function chooseCover() {
    const [file] = await pickFiles({ accept: 'image/*' })
    if (!file) return
    try {
      album = { ...(album ?? {}), picture: await readCover(file), cover: file.name }
      tell({ cover: file.name, cover_note: coverNote(album.picture) })
      await persist()
    } catch (error) { tell({ note: error.message }) }
  }

  async function run(action) {
    const plan = host.app.plan()
    if (!plan?.tracks?.length) return
    job = new AbortController()
    const { signal } = job
    tell({ running: true, note: 'Preparing…' })
    try {
      if (action === 'listen') await host.context.resume()
      const module = await WebAssembly.compile(await host.loadEngine())
      const current = albumFromPlan(plan)
      const filesOut = action === 'export' && albumFiles(current, signal)
      const index = plan.listen_at ?? 0
      const selected = action === 'listen' ? { ...current, tracks: current.tracks.slice(index, index + 2) } : current
      const pieces = []
      const measured = []
      await assemble(selected, module, signal, async (track, engine) => {
        tell({ running: true, note: 'Preparing ' + (current.tracks.findIndex((t) => t.id === track.id) + 1) + ' of ' + current.tracks.length + ' · ' + track.title })
        const read = await readTrack(track.file ? track : { ...track, id: track.song }, host, engine, signal, !!track.include)
        return read
      }, async (row) => {
        const { mix, track, stats, pause, blend } = row
        if (action === 'listen') {
          const seconds = JOIN * RATE
          pieces.push(row.index === 0 ? excerpt(mix.blocks, Math.max(0, mix.frames - seconds - pause), mix.frames)
            : excerpt(mix.blocks, 0, Math.min(mix.frames, seconds + blend)))
        } else {
          // mix.frames already holds the pause or blend. The album adds the gap itself.
          const join = row.index + 1 === current.tracks.length ? 0 : Math.round(track.seconds * RATE)
          measured.push({
            id: track.id, loud: stats.before, after: stats.after, peak: stats.peak,
            curve: loudnessCurve(mix.blocks, mix.frames), length: (mix.frames - join) / RATE, missing: false,
          })
          tell({ running: true, tracks: measured, note: 'Measured ' + track.title })
          if (filesOut) await filesOut.add(row)
        }
      })
      signal.throwIfAborted()
      if (filesOut) {
        tell({ running: true, note: 'Putting the files into a ZIP…' })
        const zip = await zipFiles(filesOut.finish(), undefined, signal)
        host.download(zip, fileName(current.name || 'Album') + '.zip')
      } else if (action === 'listen') {
        tell({ running: true, note: 'Listening to the change…' })
        await play(host.context, pieces, signal)
      }
      signal.throwIfAborted()
      tell({ running: false, tracks: measured, note: filesOut ? 'ZIP ready.' : 'Done.' })
    } catch (error) {
      tell({ running: false, note: signal.aborted ? 'Stopped.' : error.message })
    } finally {
      job = null
    }
  }

  return {
    takes: () => host.app.takes(),
    /** Request 261 of the app. */
    async perform(argument) {
      if (argument === 0) return load()
      if (argument === 1) return addSong()
      if (argument === 2) return addWavs()
      if (argument === 3) return chooseCover()
      if (argument === 4) return run('measure')
      if (argument === 5) return run('listen')
      if (argument === 6) return run('export')
      if (argument === 7) return persist()
      if (argument === -1) return job?.abort()
    },
  }
}

/** Opens the album panel. Kept for tests that still call it. */
export async function openAlbum(host) {
  const panel = createAlbumPanel({
    ...host,
    app: host.app ?? albumApp(() => ({ exports: host.x, handle: host.handle, wake() {} })),
  })
  return panel.perform(0)
}
