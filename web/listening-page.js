// The renderer runs in the export worker. Only player() travels with the song.
import { showOmissions } from './listen-first.js'
const bitrate = 128000
const limit = 200
const width = 960

export function pageBytes(seconds, count) {
  // Base64 adds one byte in three to the compressed sound. Allow for the player and the wave too.
  return 16000 + Math.ceil(seconds * bitrate / 8 * 4 / 3 * count)
}

// Keep the original routing, automation, delays and length. Silence the other groups and their
// members, including their sends. Returns still carry sound from the chosen tracks.
export function groupPlan(plan, id) {
  const out = plan.slice()
  const row = i => 20 + i * 6
  for (let i = 0; i < plan[8]; i++) {
    if (plan[row(i) + 4] === 2) continue
    let top = i
    while (plan[row(top) + 5] < plan[8]) top = plan[row(top) + 5]
    const group = plan[row(top) + 4] === 1 ? plan[row(top)] : 0
    if (group !== id) out[row(i) + 3] = 0
  }
  return out
}

function wave({ frames, blocks }) {
  const peaks = new Float32Array(width)
  let at = 0
  for (const [left, right] of blocks) {
    for (let i = 0; i < left.length; i++) {
      const x = Math.floor(at++ * width / frames)
      peaks[x] = Math.max(peaks[x], Math.abs(left[i]), Math.abs(right[i]))
    }
  }
  return peaks
}

function base64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result.split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

export async function renderListening(options, progress, render) {
  const { settings, plan, signal } = options
  const { groups, parts, name, credits, lines } = settings.listening
  // One ordinary mix lets listeners hear the song without decoding every group.
  const sources = groups.length === 1 ? groups : [{ name }, ...groups]
  const tracks = []
  let seconds = 0
  for (const [i, source] of sources.entries()) {
    signal.throwIfAborted()
    const showWave = sources.length === 1 || i === 0
    let peaks
    const { files: [file], missing } = await render({
      ...options,
      plan: source.id === undefined ? plan : groupPlan(plan, source.id),
      onMix: mix => { if (showWave) peaks = wave(mix) },
      onProgress: (p, stage) => progress((i + p) / sources.length, stage),
    })
    if (missing) throw Error('Some recordings are missing. Find them before sharing the song.')
    const duration = file.frames / file.rate
    seconds = Math.max(seconds, duration)
    tracks.push({ name: source.name, slider: groups.length > 0, sound: await base64(new Blob(file.parts, { type: file.mime })), duration, peaks })
  }
  const peaks = new Float32Array(width)
  const first = tracks[0]
  for (let i = 0; i < width; i++) peaks[Math.floor(i * first.duration / seconds)] += first.peaks[i]
  for (const track of tracks) {
    delete track.duration
    delete track.peaks
  }
  const mix = groups.length > 1 ? tracks.shift() : null
  const scale = 100 / Math.max(0.001, ...peaks)
  return listeningFile({ name, parts, credits, lines, tracks, mix, seconds, peaks: Array.from(peaks, p => Math.round(p * scale)) })
}

// The only variable text in the file sits inside JSON. No name can end the script element.
export function listeningFile(data) {
  const json = JSON.stringify(data).replaceAll('<', '\\u003c')
  return new Blob([`<!doctype html>
<html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Listen</title>
<style>
/* The colours of app/theme.blood and app/themes.blood. The page follows the computer of whoever listens. */
:root{color-scheme:light;--base:#c8c9ca;--field:#edeeee;--white:#ffffff;--button:#dcddde;--button-edge:#8e9092;--text:#161616;--soft-rule:#a4a6a8;--on:#2457a6;--on-edge:#173b73;--link:#1f4c94;--off-text:#6b6d6f;--outline:#111111;--white-ink:#ffffff;--on-ink:#2457a6}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;--base:#262728;--field:#1d1e1f;--white:#131415;--button:#3b3d3f;--button-edge:#74777a;--text:#e8e9ea;--soft-rule:#45474a;--on:#2f62b5;--on-edge:#86aeeb;--link:#93bbf3;--off-text:#8d9093;--outline:#f4f4f4;--white-ink:#ffffff;--on-ink:#93bbf3}}
@media (prefers-contrast:more){:root{color-scheme:dark;--base:#000000;--field:#000000;--white:#000000;--button:#333333;--button-edge:#ffffff;--text:#ffffff;--soft-rule:#8c8c8c;--on:#0a4b9e;--on-edge:#9ccbff;--link:#9ccbff;--off-text:#bfbfbf;--outline:#ffffff;--white-ink:#ffffff;--on-ink:#9ccbff}}
*{box-sizing:border-box}
body{margin:auto;padding:clamp(16px,5vw,52px);max-width:840px;font:16px/1.5 system-ui,sans-serif;color:var(--text);background:var(--base);overflow-wrap:anywhere}
h1{font-size:clamp(26px,6vw,48px);line-height:1.12;margin:.3em 0 .7em}
small{font-weight:650;letter-spacing:.1em;color:var(--on-ink)}
button,input,textarea{font:inherit;min-height:44px;padding:8px 12px;border:1px solid var(--button-edge);border-radius:7px;background:var(--button);color:inherit;max-width:100%}
button{cursor:pointer}button:disabled{opacity:.6}
#play,#add{background:var(--on);color:var(--white-ink);border-color:var(--on-edge);min-width:90px}
input[type=range]{padding:0;accent-color:var(--on-ink);flex:1;min-width:80px}
input[type=text],textarea:not([hidden]){width:100%;display:block;margin-bottom:12px;background:var(--white)}
label{display:block;margin-top:10px}
.row,#parts{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
#parts{margin:12px 0}#parts button{font-size:14px}
#time{font-variant-numeric:tabular-nums}
#wave{height:116px;background:var(--field);position:relative;border-radius:8px;overflow:hidden;margin-bottom:12px}
canvas,#seek{position:absolute;inset:0;width:100%;height:100%;margin:0}
#seek{opacity:0;cursor:crosshair}
#wave:focus-within{outline:3px solid var(--on-ink)}
#groups label{justify-content:space-between}#groups input{flex:0 1 48%}
form{border-top:1px solid var(--soft-rule);margin-top:24px;padding-top:8px}
#words{font-size:clamp(20px,4.5vw,30px);line-height:1.3;min-height:4.4em;margin:16px 0;text-align:center}#words p{margin:0 0 .3em}
#words mark{background:none;color:var(--link)}#words small{font-weight:400;letter-spacing:0;color:var(--text);font-size:.7em}
#credits{margin-top:20px}#credits p{margin:2px 0}
li{margin:12px 0}li button{margin-right:10px}
</style>
<main>
<small>BLOODLINE · LISTEN</small>
<h1></h1>
<div id="wave"><canvas width="960" height="200"></canvas><input type="range" id="seek" min="0" step="0.01" value="0" aria-label="Position in seconds"></div>
<div class="row"><button id="play">Play</button><output id="time" aria-live="off"></output></div>
<section id="words" aria-label="Lyrics" hidden></section>
<nav id="parts" aria-label="Song parts"></nav><div id="groups"></div>
<section id="credits" aria-label="Credits" hidden></section>
<form>
<label>Your name<input type="text" autocomplete="name" maxlength="60" required></label>
<label>Note at <span id="at"></span><textarea id="note" rows="2" maxlength="500" required placeholder="Choose a place on the wave and write here"></textarea></label>
<div class="row"><button id="add">Add note</button><button id="copy" type="button" disabled>Copy my notes</button></div>
</form>
<p role="status"></p><textarea id="manual" aria-label="Copy this text" hidden readonly></textarea>
<ol></ol>
</main>
<script type="application/json" id="song">`, json, `</script>
<script>(${player.toString()})()</script></html>`], { type: 'text/html' })
}

function player() {
  const get = selector => document.querySelector(selector)
  const { name, tracks, mix, seconds, peaks, parts, credits, lines } = JSON.parse(get('#song').textContent)
  get('#song').remove()
  document.title = get('h1').textContent = name
  const seek = get('#seek')
  const play = get('#play')
  const status = get('[role=status]')
  const canvas = get('canvas')
  const ctx = canvas.getContext('2d')
  const note = get('#note')
  const copy = get('#copy')
  const manual = get('#manual')
  const notes = []
  const clock = t => Math.floor(t / 60) + ':' + (t % 60).toFixed(2).padStart(5, '0')
  let audio, playing = false, start, position = 0, frame
  let opening = false, wanted = false
  const all = mix ? [mix, ...tracks] : tracks
  if (mix) mix.volume = 1
  const audible = () => mix && tracks.every(track => track.volume === 1) ? [mix] : tracks.filter(track => track.volume > 0)
  seek.max = seconds

  // The line that is sung, with the words that were sung so far, and the one after it.
  let words
  function sing() {
    const now = lines.filter(({ from, to }) => from <= position && position < to)
    const rows = now.map(({ text, words }) => {
      const next = words?.find(({ from }) => from > position)
      const letters = [...text]
      const at = words ? next ? next.at : letters.length : 0
      return [letters.slice(0, at).join(''), letters.slice(at).join('')]
    })
    const after = lines.find(({ from }) => from > position)?.text ?? ''
    const key = JSON.stringify([rows, after])
    if (key === words) return
    words = key
    const part = (tag, text) => Object.assign(document.createElement(tag), { textContent: text })
    get('#words').replaceChildren(...rows.map(([sung, rest]) => {
      const p = document.createElement('p')
      p.append(part('mark', sung), rest)
      return p
    }), part('small', after))
  }

  function draw() {
    if (playing) position = Math.min(seconds, audio.currentTime - start)
    seek.value = position
    get('#time').textContent = clock(position) + ' / ' + clock(seconds)
    get('#at').textContent = clock(position)
    if (lines?.length) sing()
    const cursor = position / seconds * canvas.width
    const look = getComputedStyle(document.documentElement)
    const [played, rest, line] = ['--link', '--off-text', '--outline'].map(name => look.getPropertyValue(name))
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    for (const [x, peak] of peaks.entries()) {
      ctx.fillStyle = x <= cursor ? played : rest
      ctx.fillRect(x, 100 - peak, 1, Math.max(1, peak * 2))
    }
    ctx.fillStyle = line
    ctx.fillRect(cursor, 0, 3, 200)
    if (playing && position >= seconds) pause()
    if (playing) frame = requestAnimationFrame(draw)
  }

  function pause() {
    wanted = playing = false
    for (const track of all) {
      track.source?.stop()
      track.source = null
    }
    cancelAnimationFrame(frame)
    play.textContent = 'Play'
  }

  function begin(selected) {
    if (position >= seconds) position = 0
    playing = true
    start = audio.currentTime - position
    for (const track of selected) {
      if (position >= track.buffer.duration) continue
      const source = audio.createBufferSource()
      source.buffer = track.buffer
      source.connect(track.gain)
      source.start(start + position, position)
      track.source = source
    }
    play.textContent = 'Pause'
    draw()
  }

  function discardUnused(selected) {
    for (const track of all) {
      if (selected.includes(track)) continue
      track.buffer = null
      track.gain?.disconnect()
      track.gain = null
    }
  }

  async function listen() {
    wanted = true
    play.textContent = 'Pause'
    if (opening) return
    opening = true
    status.textContent = 'Opening audio…'
    try {
      audio ??= new AudioContext()
      await audio.resume()
      // The listener can mute a group, pause or seek while a decode is pending.
      while (wanted) {
        const selected = audible()
        discardUnused(selected)
        const track = selected.find(t => !t.buffer)
        if (!track) {
          begin(selected)
          break
        }
        const data = Uint8Array.from(atob(track.sound), c => c.charCodeAt(0))
        let buffer
        try {
          buffer = await audio.decodeAudioData(data.buffer)
        } catch (error) {
          if (!wanted || !audible().includes(track)) continue
          throw error
        }
        if (!wanted || !audible().includes(track)) continue
        track.buffer = buffer
        track.gain = audio.createGain()
        track.gain.gain.value = track.volume
        track.gain.connect(audio.destination)
      }
      if (status.textContent === 'Opening audio…') status.textContent = ''
    } catch {
      pause()
      status.textContent = 'This browser could not play the audio. Try another browser.'
    } finally {
      opening = false
    }
  }
  play.onclick = () => wanted ? pause() : listen()
  function jump(at) {
    pause()
    position = at
    draw()
  }
  seek.oninput = () => jump(+seek.value)
  note.onfocus = () => pause()
  for (const part of parts) {
    const button = document.createElement('button')
    button.textContent = part.name
    button.onclick = () => {
      const resume = wanted
      jump(part.at)
      if (resume) return listen()
    }
    get('#parts').append(button)
  }
  if (lines?.length) get('#words').hidden = false
  if (credits) {
    const { artist, people, copyright } = credits
    get('#credits').hidden = false
    for (const line of [artist, ...people.map(({ name, did }) => name + (did && ': ' + did)), copyright].filter(Boolean)) {
      const p = document.createElement('p')
      p.textContent = line
      get('#credits').append(p)
    }
  }
  for (const track of tracks) {
    track.volume = 1
    if (tracks.length === 1 && !track.slider) continue
    const label = document.createElement('label')
    label.className = 'row'
    label.textContent = track.name
    const volume = document.createElement('input')
    volume.type = 'range'
    volume.value = 100
    volume.oninput = () => {
      const before = audible()
      track.volume = volume.value / 100
      const selected = audible()
      if (before.length !== selected.length || before.some(t => !selected.includes(t))) {
        const resume = playing
        if (resume) pause()
        discardUnused(selected)
        if (resume) return listen()
      }
      if (track.gain) track.gain.gain.setTargetAtTime(track.volume, audio.currentTime, 0.01)
    }
    label.append(volume)
    get('#groups').append(label)
  }
  get('form').onsubmit = event => {
    event.preventDefault()
    const author = get('input[type=text]').value.trim()
    if (!author || !note.value.trim()) return
    if (notes.length >= 200) {
      status.textContent = 'Copy these 200 notes before adding more.'
      return
    }
    const ms = Math.round(position * 1000)
    const text = note.value.trim()
    notes.push([ms, author, text])
    const row = document.createElement('li')
    const button = document.createElement('button')
    button.textContent = clock(position)
    button.onclick = () => jump(ms / 1000)
    row.append(button, author + ' · ' + text)
    get('ol').append(row)
    note.value = ''
    manual.hidden = true
    copy.disabled = false
    status.textContent = 'Copy your notes before closing this page.'
  }
  copy.onclick = async () => {
    const text = 'Bloodline 1 ' + JSON.stringify(notes)
    try {
      await navigator.clipboard.writeText(text)
      status.textContent = 'Copied. Send the text back to the person who shared this song.'
    } catch {
      manual.hidden = false
      manual.value = text
      manual.select()
      status.textContent = 'Copy the selected text and send it back.'
    }
  }
  for (const query of ['(prefers-color-scheme:dark)', '(prefers-contrast:more)']) {
    matchMedia(query).addEventListener('change', () => { if (!playing) draw() })
  }
  draw()
}

// Read the entire reply before adding any notes. A damaged reply leaves the existing list alone.
export function readNotes(text, seconds) {
  const bad = Error('Paste the complete text from Copy my notes.')
  if (text.length > 700000) throw bad
  const header = /Bloodline 1\s+(?=\[)/.exec(text)
  if (!header) throw bad
  // Stop at the end of the outer array, even with brackets and escaped quotes in a note.
  const start = header.index + header[0].length
  let depth = 0, quoted = false, rows
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (quoted && c === '\\') i++
    else if (c === '"') quoted = !quoted
    else if (!quoted && c === '[') depth++
    else if (!quoted && c === ']' && --depth === 0) {
      try { rows = JSON.parse(text.slice(start, i + 1)) } catch { throw bad }
      break
    }
  }
  if (!Array.isArray(rows) || !rows.length || rows.length > limit) throw bad
  return rows.map(row => {
    if (!Array.isArray(row) || row.length !== 3) throw bad
    const [ms, name, note] = row
    if (!Number.isSafeInteger(ms) || ms < 0 || ms > (seconds + 300) * 1000 ||
        typeof name !== 'string' || !name.trim() || name.length > 60 ||
        typeof note !== 'string' || !note.trim() || note.length > 500) throw bad
    return { ms, name, note, done: false }
  })
}

// The list of this window for each song. The notes also go into the song, where nothing but To do changes.
const bySong = new Map()

export function openListening(info, song, start, stop, jump, keep, omissions) {
  const panel = document.createElement('dialog')
  panel.id = 'listening-page'
  panel.setAttribute('aria-labelledby', 'listening-title')
  panel.innerHTML = `
    <style>
    #listening-page { zoom:var(--size,1); box-sizing:border-box; width:min(464px,94vw); padding:18px; color:var(--text);
      background:var(--field); border:1px solid var(--detail-rule); font:14px/1.5 system-ui,sans-serif; overflow-wrap:anywhere }
    #listening-page::backdrop { background:#16161640 }
    #listening-page header,#listening-page footer { display:flex; align-items:center; justify-content:space-between; gap:10px }
    #listening-page h2 { font-size:17px; margin:0 }
    #listening-page :is(button,textarea) { font:inherit; color:inherit; border:1px solid var(--button-edge); padding:5px 9px; background:var(--button) }
    #listening-page button { cursor:pointer }
    #listening-page button:hover { background:var(--button-hover) }
    #listening-page button:disabled { opacity:.65 }
    #listening-page textarea { width:100%; box-sizing:border-box; background:var(--white); margin:6px 0 }
    #listening-page input { width:18px; height:18px; vertical-align:middle }
    #listening-page section { margin-top:16px; padding-top:12px; border-top:1px solid var(--detail-rule) }
    #listening-page li { list-style:none; margin:8px 0 }
    #listening-page ul { padding:0 }
    #listening-page li button { margin-right:8px }
    #listening-page label.credits { display:block }
    #listening-page label.credits[hidden] { display:none }
    #listening-page label:has(:checked) span { text-decoration:line-through }
    </style>
    <header><h2 id="listening-title">A page to listen</h2><button class="close">Close</button></header>
    <p class="title"></p>
    <label hidden><input type="checkbox"> Include a volume slider for each group</label>
    <label class="credits" hidden><input type="checkbox"> Show names, what they did and copyright</label>
    <label class="credits lyrics" hidden><input type="checkbox" checked> Show the lyrics while they are sung</label>
    <div class="omissions"></div>
    <p class="hint" hidden></p>
    <footer><span class="size"></span><button class="save">Save HTML</button></footer>
    <section>
      <label>Notes from listeners<textarea rows="2" placeholder="Paste the text they sent back"></textarea></label>
      <button class="read">Show notes</button>
      <ul></ul>
    </section>
    <div role="status"></div>`
  const get = selector => panel.querySelector(selector)
  const save = get('.save')
  const groups = get('input')
  const include = showOmissions(get('.omissions'), omissions)
  const names = get('.credits input')
  const lyrics = get('.lyrics input')
  const status = get('[role=status]')
  const reply = get('textarea')
  const notes = bySong.get(song) ?? []
  const format = info.formats & 1 ? 'opus' : info.formats & 2 ? 'aac' : ''
  get('.title').textContent = info.name
  groups.parentElement.hidden = !info.groups.length
  names.parentElement.hidden = !info.credits
  lyrics.parentElement.hidden = !info.lines?.length
  save.disabled = !format || !info.seconds
  const chosen = () => groups.checked ? info.groups : []
  groups.onchange = () => {
    get('.hint').hidden = !groups.checked
    const count = chosen().length
    const bytes = pageBytes(info.seconds, count > 1 ? count + 1 : 1)
    const memory = Math.ceil(info.seconds * 48000 * 2 * 4 / 1e6)
    get('.hint').textContent = 'Shared effects can sound different. ' + (count > 1
      ? `The file includes a mix for normal playback. Adjusting sliders can use about ${memory} MB per audible group.`
      : 'Each group travels as separate audio.')
    get('.size').textContent = !info.seconds ? 'There is no song to share yet.' : !format ? 'This browser cannot encode Opus or AAC.'
      : `About ${(bytes / 1e6).toFixed(2)} MB · ${format === 'opus' ? 'Opus' : 'AAC'} · about ${memory} MB to play`
  }
  groups.onchange()
  let running = false
  save.onclick = async () => {
    if (running) return stop()
    running = include.disabled = groups.disabled = names.disabled = lyrics.disabled = true
    save.textContent = 'Stop'
    status.textContent = 'Preparing…'
    try {
      const bytes = await start({ include_marked: include.checked, name: info.name, format, bitrate, listening: { ...info, groups: chosen(), credits: names.checked ? info.credits : null, lines: lyrics.checked ? info.lines : [] } },
        (p, stage) => { status.textContent = `${stage} ${Math.round(p * 100)}%` })
      status.textContent = `Saved ${(bytes / 1e6).toFixed(2)} MB. Send the HTML file to your listeners.`
    } catch (error) {
      status.textContent = error.name === 'AbortError' ? 'Stopped.' : error.message
    } finally {
      running = include.disabled = groups.disabled = names.disabled = lyrics.disabled = false
      save.textContent = 'Save HTML'
    }
  }
  function showNotes() {
    const list = get('ul')
    list.replaceChildren()
    for (const row of notes) {
      const li = document.createElement('li')
      const button = document.createElement('button')
      button.textContent = Math.floor(row.ms / 60000) + ':' + ((row.ms % 60000) / 1000).toFixed(2).padStart(5, '0')
      button.onclick = () => {
        if (running) return
        if (jump(row.ms / 1000)) panel.close()
        else status.textContent = 'Stop recording before moving the start marker.'
      }
      const label = document.createElement('label')
      const tick = document.createElement('input')
      tick.type = 'checkbox'
      tick.checked = row.done
      tick.onchange = () => { row.done = tick.checked }
      const text = document.createElement('span')
      text.textContent = row.name + ' · ' + row.note
      label.append(tick, ' ', text)
      li.append(button, label)
      list.append(li)
    }
  }
  get('.read').onclick = () => {
    try {
      const fresh = readNotes(reply.value.trim(), info.seconds)
        .filter(row => !notes.some(x => x.ms === row.ms && x.name === row.name && x.note === row.note))
      notes.push(...fresh)
      notes.sort((a, b) => a.ms - b.ms)
      bySong.set(song, notes)
      const kept = keep(fresh.map(x => ({ seconds: x.ms / 1000, text: x.name + ': ' + x.note })))
      reply.value = ''
      status.textContent = 'Choose a time to go there. ' + (kept ? 'The notes are also in To do, and stay with the song.' : 'Keep the text for when you reopen Bloodline.')
      showNotes()
    } catch (e) { status.textContent = e.message }
  }
  showNotes()
  get('.close').onclick = () => panel.close()
  panel.onclose = () => {
    if (running) stop()
    panel.remove()
  }
  panel.onkeydown = event => event.stopPropagation()
  document.body.append(panel)
  panel.showModal()
}
