// The renderer runs in the export worker. Only player() travels with the song.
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
  const { groups, parts, name } = settings.listening
  const sources = groups.length ? groups : [{ name }]
  const tracks = []
  let seconds = 0
  for (const [i, source] of sources.entries()) {
    signal.throwIfAborted()
    let peaks
    const { files: [file], missing } = await render({
      ...options,
      plan: groups.length ? groupPlan(plan, source.id) : plan,
      onMix: mix => { peaks = wave(mix) },
      onProgress: (p, stage) => progress((i + p) / sources.length, stage),
    })
    if (missing) throw Error('Some recordings are missing. Find them before sharing the song.')
    const duration = file.frames / file.rate
    seconds = Math.max(seconds, duration)
    tracks.push({ name: source.name, slider: groups.length > 0, sound: await base64(file.blob), duration, peaks })
  }
  const peaks = new Float32Array(width)
  for (const track of tracks) {
    for (let i = 0; i < width; i++) peaks[Math.floor(i * track.duration / seconds)] += track.peaks[i]
    delete track.duration
    delete track.peaks
  }
  const scale = 100 / Math.max(0.001, ...peaks)
  return listeningFile({ name, parts, tracks, seconds, peaks: Array.from(peaks, p => Math.round(p * scale)) })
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
*{box-sizing:border-box}
body{margin:auto;padding:clamp(16px,5vw,52px);max-width:840px;font:16px/1.5 system-ui,sans-serif;color:#202c35;background:#faf9f5;overflow-wrap:anywhere}
h1{font-size:clamp(26px,6vw,48px);line-height:1.12;margin:.3em 0 .7em}
small{font-weight:650;letter-spacing:.1em;color:#326354}
button,input,textarea{font:inherit;min-height:44px;padding:8px 12px;border:1px solid #b6c1bf;border-radius:7px;background:white;color:inherit;max-width:100%}
button{cursor:pointer}button:disabled{opacity:.6}
#play,#add{background:#185c4b;color:white;border:none;min-width:90px}
input[type=range]{padding:0;accent-color:#185c4b;flex:1;min-width:80px}
input[type=text],textarea{width:100%;display:block;margin-bottom:12px}
label{display:block;margin-top:10px}
.row,#parts{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
#parts{margin:12px 0}#parts button{font-size:14px}
#time{font-variant-numeric:tabular-nums}
#wave{height:116px;background:#e4ede9;position:relative;border-radius:8px;overflow:hidden;margin-bottom:12px}
canvas,#seek{position:absolute;inset:0;width:100%;height:100%;margin:0}
#seek{opacity:0;cursor:crosshair}
#wave:focus-within{outline:3px solid #185c4b}
#groups label{justify-content:space-between}#groups input{flex:0 1 48%}
form{border-top:1px solid #c7cfcc;margin-top:24px;padding-top:8px}
li{margin:12px 0}li button{margin-right:10px}
</style>
<main>
<small>BLOODLINE · LISTEN</small>
<h1></h1>
<div id="wave"><canvas width="960" height="200"></canvas><input type="range" id="seek" min="0" step="0.01" value="0" aria-label="Position in seconds"></div>
<div class="row"><button id="play">Play</button><output id="time" aria-live="off"></output></div>
<nav id="parts" aria-label="Song parts"></nav><div id="groups"></div>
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
  const { name, tracks, seconds, peaks, parts } = JSON.parse(get('#song').textContent)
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
  seek.max = seconds

  function draw() {
    if (playing) position = Math.min(seconds, audio.currentTime - start)
    seek.value = position
    get('#time').textContent = clock(position) + ' / ' + clock(seconds)
    get('#at').textContent = clock(position)
    const cursor = position / seconds * canvas.width
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    for (const [x, peak] of peaks.entries()) {
      ctx.fillStyle = x <= cursor ? '#185c4b' : '#81a699'
      ctx.fillRect(x, 100 - peak, 1, Math.max(1, peak * 2))
    }
    ctx.fillStyle = '#182d35'
    ctx.fillRect(cursor, 0, 3, 200)
    if (playing && position >= seconds) pause()
    if (playing) frame = requestAnimationFrame(draw)
  }

  function pause() {
    if (!playing) return
    playing = false
    for (const track of tracks) track.source?.stop()
    cancelAnimationFrame(frame)
    play.textContent = 'Play'
  }

  function begin() {
    if (position >= seconds) position = 0
    playing = true
    start = audio.currentTime - position
    for (const track of tracks) {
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

  play.onclick = async () => {
    if (playing) return pause()
    play.disabled = true
    status.textContent = 'Opening audio…'
    try {
      audio ??= new AudioContext()
      await audio.resume()
      for (const track of tracks) {
        if (track.buffer) continue
        const data = Uint8Array.from(atob(track.sound), c => c.charCodeAt(0))
        track.buffer = await audio.decodeAudioData(data.buffer)
        track.sound = ''
        track.gain = audio.createGain()
        track.gain.gain.value = track.volume
        track.gain.connect(audio.destination)
      }
      status.textContent = ''
      begin()
    } catch {
      pause()
      status.textContent = 'This browser could not play the audio. Try another browser.'
    } finally {
      play.disabled = false
    }
  }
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
    button.onclick = () => jump(part.at)
    get('#parts').append(button)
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
      track.volume = volume.value / 100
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
  draw()
}

// Read the entire reply before adding any notes. A damaged reply leaves the existing list alone.
export function readNotes(text, seconds) {
  const bad = Error('Paste the complete text from Copy my notes.')
  const prefix = 'Bloodline 1 '
  if (text.length > 700000 || !text.startsWith(prefix)) throw bad
  let rows
  try { rows = JSON.parse(text.slice(prefix.length)) } catch { throw bad }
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

// Feedback belongs to the open song in this window and never changes the saved mix.
const bySong = new Map()

export function openListening(info, song, start, stop, jump) {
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
    #listening-page label:has(:checked) span { text-decoration:line-through }
    </style>
    <header><h2 id="listening-title">A page to listen</h2><button class="close">Close</button></header>
    <p class="title"></p>
    <label hidden><input type="checkbox"> Include a volume slider for each group</label>
    <p class="hint" hidden>Each group travels as separate audio. Shared effects can sound different.</p>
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
  const status = get('[role=status]')
  const reply = get('textarea')
  const notes = bySong.get(song) ?? []
  const format = info.formats & 1 ? 'opus' : info.formats & 2 ? 'aac' : ''
  get('.title').textContent = info.name
  groups.parentElement.hidden = !info.groups.length
  save.disabled = !format || !info.seconds
  const chosen = () => groups.checked ? info.groups : []
  groups.onchange = () => {
    get('.hint').hidden = !groups.checked
    const bytes = pageBytes(info.seconds, chosen().length || 1)
    get('.size').textContent = !info.seconds ? 'There is no song to share yet.' : !format ? 'This browser cannot encode Opus or AAC.'
      : `About ${(bytes / 1e6).toFixed(2)} MB · ${format === 'opus' ? 'Opus' : 'AAC'}`
  }
  groups.onchange()
  let running = false
  save.onclick = async () => {
    if (running) return stop()
    running = groups.disabled = true
    save.textContent = 'Stop'
    status.textContent = 'Preparing…'
    try {
      const bytes = await start({ name: info.name, format, bitrate, listening: { ...info, groups: chosen() } },
        (p, stage) => { status.textContent = `${stage} ${Math.round(p * 100)}%` })
      status.textContent = `Saved ${(bytes / 1e6).toFixed(2)} MB. Send the HTML file to your listeners.`
    } catch (error) {
      status.textContent = error.name === 'AbortError' ? 'Stopped.' : error.message
    } finally {
      running = groups.disabled = false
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
      for (const row of readNotes(reply.value.trim(), info.seconds)) {
        if (!notes.some(x => x.ms === row.ms && x.name === row.name && x.note === row.note)) notes.push(row)
      }
      notes.sort((a, b) => a.ms - b.ms)
      bySong.set(song, notes)
      reply.value = ''
      status.textContent = 'Choose a time to go there. Keep the text for when you reopen Bloodline.'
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
