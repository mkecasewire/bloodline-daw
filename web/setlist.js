// A set uses saved songs without replacing the one in the editor. Only the current mix and
// the next are kept. The audio clock, not the page's timer, joins them.
import { clockOf, nextBeat } from './plugin-clock.js'
import { createSetView, viewOf } from './set-view.js'
import { pressOf, stayAwake } from './stage.js'
import { toEars } from './to-ears.js'
import { mixPlan, planSamples, planSeconds } from './wasm.js'
import { workerFault } from './late.js'

export const names = 'C C♯ D E♭ E F F♯ G A♭ A B♭ B'.split(' ')
export const scales = ['major', 'minor', 'harmonic minor', 'melodic minor', 'Dorian', 'Phrygian', 'Lydian',
  'Mixolydian', 'Locrian', 'major pentatonic', 'minor pentatonic', 'blues']

function details(json) {
  const { project: { name, bpm, key } } = JSON.parse(new TextDecoder().decode(json))
  const tempo = Array.isArray(bpm) ? bpm[0].bpm : bpm
  const pitch = key ? names[key.tonic] + ' ' + scales[key.scale] : 'No key set'
  return { name, description: `${tempo} BPM · ${pitch}` }
}

function render(job, signal) {
  signal.throwIfAborted()
  const worker = new Worker(new URL('./render-worker.js', import.meta.url), { type: 'module' })
  let abort
  return new Promise((resolve, reject) => {
    abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    worker.onmessage = ({ data }) => data.error ? reject(Error(data.error)) : resolve(data.channels)
    worker.onerror = event => reject(Error(workerFault(event)))
    const buffers = job.samples.flatMap(([, channels]) => channels.map(data => data.buffer))
    worker.postMessage(job, [...new Set(buffers)])
  }).finally(() => {
    worker.terminate()
    signal.removeEventListener('abort', abort)
  })
}

// Leave room for both the worker's blocks and the copy that comes to the page.
export async function prepareSong(host, id, context, playingBytes, signal) {
  const rate = context.sampleRate
  const budget = Math.min(1024, (globalThis.navigator?.deviceMemory || 4) * 128) * 1024 ** 2 - playingBytes
  const tooLarge = 'This song needs more memory. Try a stereo mix of it instead.'
  const json = await host.store.readSong(id)
  signal.throwIfAborted()
  if (!json) throw Error('This song is no longer saved in this browser.')
  const { samples: sources, renders = [] } = JSON.parse(new TextDecoder().decode(json))
  const estimate = sources.reduce((n, s) => n + 4 * s.frames * s.channels * (1 + rate / s.rate), 0)
  if (estimate + renders.reduce((sum, item) => sum + 16 * item.frames, 0) > budget) throw Error(tooLarge)
  const song = await host.store.wholeSong(id, undefined, undefined, { includeRenders: true })
  signal.throwIfAborted()
  if (!song) throw Error('This song is no longer saved in this browser.')
  if (song.missing) throw Error('A recording is missing. Find it in the song first.')
  // wholeSong reads the project and recordings together, including changes from another tab.
  let bytes = 0
  for (const { channels, rate: from } of song.samples.values()) {
    bytes += 4 * channels.length * channels[0].length * (1 + rate / from)
  }
  const { plan: words, sheet } = host.open(song.json)
  const plan = mixPlan(words)
  const end = planSeconds(plan)
  if (!end) throw Error('No clips in the arrangement. Capture the launcher performance first.')
  const maxFrames = Math.floor((budget - bytes) / 16)
  if (Math.ceil(end * rate) > maxFrames) throw Error(tooLarge)
  const samples = planSamples(plan).map(key => {
    const sample = song.samples.get(key)
    if (!sample) throw Error('A recording is missing. Freeze or bounce the track before the show.')
    return [key, sample.channels, sample.rate]
  })
  const wasm = await host.loadEngine()
  const channels = await render({ wasm, rate, plan, samples, first: 0, end, maxFrames }, signal)
  signal.throwIfAborted()
  if (channels[0].length >= maxFrames) throw Error(tooLarge)
  const buffer = context.createBuffer(2, channels[0].length, rate)
  channels.forEach((channel, i) => buffer.copyToChannel(channel, i))
  const paces = plan[14] > 1 ? clockOf(plan).paces : [{ beat: 0, second: 0, bpm: plan[1], rise: 0 }]
  return { ...details(song.json), buffer, paces, sheet }
}

export function stagePlayer(context, entries, prepare, changed) {
  let current, next, pending, loading, issue = '', index = 0
  let requested = false, stopped = false

  function state() {
    return { current, next, pending, loading: !!loading, issue, index, requested }
  }
  const report = () => changed(state())

  async function preload() {
    if (index >= entries.length || loading || next || pending || stopped) return
    const job = loading = new AbortController()
    issue = ''
    report()
    try {
      const bytes = current ? current.buffer.length * 8 : 0
      const song = await prepare(entries[index].id, bytes, job.signal)
      if (!job.signal.aborted) next = { ...entries[index], ...song }
    } catch (error) {
      if (job.signal.aborted) return
      requested = false
      issue = error.message
    } finally {
      if (loading === job) loading = null
    }
    if (job.signal.aborted) return
    if (next && requested) advance()
    else report()
  }

  // The old source ends on the exact frame at which the queued one starts.
  function advance() {
    if (stopped || pending || index >= entries.length) return
    if (!next) {
      requested = true
      if (!loading) return preload()
      report()
      return
    }
    const now = context.currentTime
    let start = now
    if (current) {
      const beat = current.start + nextBeat(current.paces, Math.max(0, now + 0.025 - current.start))
      start = Math.max(now, next.beat ? Math.min(beat, current.end) : current.end)
    }
    const source = context.createBufferSource()
    const gain = context.createGain()
    source.buffer = next.buffer
    source.connect(gain)
    gain.connect(toEars(context))
    const song = { ...next, source, gain, start, end: start + source.buffer.duration }
    source.onended = () => {
      source.disconnect()
      gain.disconnect()
      if (current !== song) return
      current = pending
      pending = undefined
      report()
      if (current) preload()
    }
    try {
      source.start(start)
    } catch (error) {
      source.disconnect()
      gain.disconnect()
      requested = false
      issue = error.message
      report()
      return
    }
    if (current) {
      pending = song
      if (start < current.end) {
        current.gain.gain.setValueAtTime(1, Math.max(now, start - 0.005))
        current.gain.gain.linearRampToValueAtTime(0, start)
        current.source.stop(start)
      }
    } else current = song
    next = undefined
    index++
    requested = false
    issue = ''
    report()
    if (!pending) return preload()
  }

  return {
    state, advance, preload,
    skip() {
      if (stopped || pending || index >= entries.length) return
      loading?.abort()
      loading = next = undefined
      issue = ''
      requested = false
      index++
      report()
      return preload()
    },
    stop() {
      stopped = true
      loading?.abort()
      for (const song of [current, pending]) {
        if (!song) continue
        song.source.onended = null
        song.source.stop()
        song.source.disconnect()
        song.gain.disconnect()
      }
      current = pending = next = loading = undefined
    },
  }
}

/** What the large button on stage says. After the last song has started there is nothing to cue. */
export function nextLabel({ current, pending, issue, requested }, item) {
  if (pending || requested) return 'Queued'
  if (current && !item) return 'Last song'
  return issue ? 'Retry' : current ? 'Next' : 'Start'
}

let active = false
export const onStage = () => active

// What the open set list does with a key. It listens from the start, before the editor: that takes its shortcuts whenever the
// focus is nowhere, as after the button with it was disabled.
let stageKeys
for (const type of ['keydown', 'keyup']) {
  globalThis.addEventListener?.(type, event => {
    if (!active) return
    event.stopImmediatePropagation()
    stageKeys(event)
  }, true)
}

const markup = `
<style>
#stage {width:min(780px,94vw);max-height:92dvh;overflow:auto;box-sizing:border-box;padding:22px;background:var(--field);
  color:var(--text);border:1px solid var(--detail-rule);font:14px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}
#stage::backdrop {background:#15191e80}
#stage :is(header,footer,.line) {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
#stage header {justify-content:space-between}
#stage h2 {margin:0;font-size:20px}
#stage :is(input,select,button) {background:var(--button);color:inherit;border:1px solid var(--button-edge);padding:7px 10px;font:inherit;max-width:100%;box-sizing:border-box}
#stage input {background:var(--white);flex:1;min-width:120px}
#stage select {max-width:min(360px,70vw)}
#stage button {cursor:pointer}
#stage button:hover {background:var(--button-hover)}
#stage button:disabled {opacity:.55;cursor:default}
#stage:not(.live) .primary:disabled {background:var(--button);color:inherit;opacity:.75}
#stage :focus-visible {outline:2px solid var(--outline);outline-offset:2px}
#stage .primary {background:var(--on);color:var(--white-ink)}
#stage ol {margin:16px 0;padding-left:28px;max-height:42dvh;overflow:auto}
#stage li {padding:9px 0;border-top:1px solid var(--soft-rule)}
#stage li .line {margin-top:6px}
#stage .song {flex:1;min-width:150px}
#stage output {font-variant-numeric:tabular-nums;font-size:24px}
#stage.live {width:100vw;height:100dvh;max-width:none;max-height:none;margin:0;border:0;padding:12px 22px;background:#131d24;color:#f7f9fa;font-size:18px}
#stage.live button {background:#243541;color:#fff;border:1px solid #8fa3af}
#stage.live .primary {color:#101c21;background:#98ebcc}
#stage .status {min-height:1.5em;margin-top:12px}
#stage.live .status {margin-top:6px;font-size:22px;height:1.5em;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
#stage.live output {font-size:clamp(14px,3vw,38px)}
#stage.live header {height:58px;flex-wrap:nowrap}
#stage.live header > * {white-space:nowrap}
#stage.live header > button {flex:none}
#stage.live footer {height:58px;margin-top:4px}
</style>
<header><h2 id="set-title">Set list</h2><output aria-live="off"></output><button class="close">Close</button></header>
<section class="edit">
<p>Choose saved songs in playing order. Set how each one comes in. This plays the recorded arrangement.</p>
<div class="line"><select aria-label="Saved songs"></select><button class="add">Add song</button></div>
<ol></ol>
<footer><button class="primary enter">Stage view</button><button class="learn">Assign Next to a pad or pedal</button></footer>
</section>
<section class="show" hidden>
<div class="large"></div>
<footer>
<button class="primary go">Start</button><button class="skip">Skip</button><button class="lock" aria-pressed="false">Lock</button>
<button class="back">Stop and edit</button>
</footer>
</section>
<div class="status" role="status"></div>`

const time = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0')

export async function openSetList(host) {
  if (active) return
  const panel = document.createElement('dialog')
  panel.id = 'stage'
  panel.innerHTML = markup
  panel.setAttribute('aria-labelledby', 'set-title')
  const get = selector => panel.querySelector(selector)
  const status = get('.status')
  const picker = get('select')
  const saved = host.settings.get('setList')
  const entries = Array.isArray(saved) ? saved.filter(x => Number.isSafeInteger(x?.id) && typeof x.note === 'string')
    .map(({ id, note, beat }) => ({ id, note, beat: !!beat })) : []
  const remember = () => host.settings.set('setList', entries.map(({ id, note, beat }) => ({ id, note, beat })))
  let player, timer, context, locked = false, midi, learning = false
  let pad = host.settings.get('setListPad')
  const inputs = new Set(), down = new Set()
  const awake = stayAwake()
  const large = createSetView(get('.large'))
  const resize = () => large.resize()
  const say = (element, text) => { if (element.textContent !== text) element.textContent = text }

  function add(parent, tag, text, options = {}) {
    const element = Object.assign(document.createElement(tag), { textContent: text, ...options })
    parent.append(element)
    return element
  }

  async function describe(entry) {
    try {
      const json = await host.store.readSong(entry.id)
      if (json) Object.assign(entry, details(json))
      else entry.description = 'No longer saved here'
    } catch { entry.description = 'Could not read the song' }
  }

  function edit(focus) {
    const list = get('ol')
    list.replaceChildren()
    get('.enter').disabled = !entries.length
    function change(from, to) {
      const [item] = entries.splice(from, 1)
      if (to >= 0) entries.splice(to, 0, item)
      remember()
      edit(to < 0 ? Math.min(from, entries.length - 1) : to)
    }
    entries.forEach((item, i) => {
      const li = add(list, 'li', '')
      const line = add(li, 'div', '', { className: 'line' })
      const label = add(line, 'div', '', { className: 'song' })
      add(label, 'strong', item.name || 'Missing song')
      add(label, 'div', item.description)
      add(line, 'button', 'Up', { disabled: i === 0, onclick: () => change(i, i - 1) })
      add(line, 'button', 'Down', { disabled: i === entries.length - 1, onclick: () => change(i, i + 1) })
      add(line, 'button', 'Remove', { onclick: () => change(i, -1) })
      const fields = add(li, 'div', '', { className: 'line' })
      const note = add(fields, 'input', '', { value: item.note, maxLength: 240, placeholder: 'Stage note', ariaLabel: `Stage note for song ${i + 1}` })
      note.onchange = () => { item.note = note.value; remember() }
      const mode = add(fields, 'select', '', { ariaLabel: `When song ${i + 1} starts` })
      add(mode, 'option', 'After the last sound')
      add(mode, 'option', 'On the next beat')
      mode.selectedIndex = Number(item.beat)
      mode.disabled = i === 0
      mode.onchange = () => { item.beat = mode.selectedIndex === 1; remember() }
      if (focus === i) note.focus()
    })
    if (focus === -1) picker.focus()
  }

  get('.add').onclick = async () => {
    const entry = { id: Number(picker.value), note: '', beat: false }
    get('.add').disabled = true
    await describe(entry)
    get('.add').disabled = false
    if (!entry.name || player) {
      status.textContent = 'Could not add the song. Check that it is still saved here.'
      return
    }
    entries.push(entry)
    remember()
    edit(entries.length - 1)
  }

  // The song that plays, at the second that is heard now.
  function draw() {
    const state = player.state()
    const song = state.current
    const played = song ? Math.min(song.buffer.duration, Math.max(0, context.currentTime - song.start)) : 0
    const view = viewOf(state, entries, played)
    say(get('#set-title'), view.state || 'Set list')
    say(get('output'), song ? time(played) + ' played · ' + time(Math.ceil(song.buffer.duration) - Math.floor(played)) + ' left' : '')
    large.show(view)
  }

  function show(state) {
    const { current, next, pending, loading, issue, index, requested } = state
    const item = pending || next || entries[index]
    draw()
    get('.go').textContent = nextLabel(state, item)
    get('.go').disabled = !item || !!pending || requested
    // It was lost while the button could not be used.
    if (!get('.go').disabled && document.activeElement === document.body) get('.go').focus()
    get('.skip').disabled = !item || !!pending || (locked && !issue)
    status.textContent = issue || (loading ? 'Preparing the next song…' : pending ? 'Next song queued.' :
      item ? 'Press Space' + (midi && pad ? ' or your pad or pedal' : '') + (current ? ' to cue the next song.' : ' to start.') : '')
  }

  function lock(value) {
    locked = value
    get('.lock').textContent = value ? 'Unlock' : 'Lock'
    get('.lock').setAttribute('aria-pressed', String(value))
    get('.back').disabled = get('.close').disabled = value
    show(player.state())
  }

  function advance() {
    if (!player || get('.go').disabled) return
    context.resume().catch(() => { status.textContent = 'Could not start sound. Check the audio output.' })
    player.advance()
  }
  get('.go').onclick = advance
  get('.skip').onclick = () => player.skip()
  get('.lock').onclick = () => lock(!locked)
  get('.enter').onclick = () => {
    learning = false
    context = host.context()
    player = stagePlayer(context, entries, (id, used, signal) => prepareSong(host, id, context, used, signal), show)
    panel.classList.add('live')
    get('.edit').hidden = true
    get('.show').hidden = false
    lock(false)
    player.preload()
    get('.go').focus()
    awake.on()
    addEventListener('resize', resize)
    timer = setInterval(draw, 40)
    draw()
  }
  function leave() {
    clearInterval(timer)
    awake.off()
    player?.stop()
    player = null
    removeEventListener('resize', resize)
    get('#set-title').textContent = 'Set list'
    get('output').textContent = status.textContent = ''
  }
  get('.back').onclick = () => {
    leave()
    panel.classList.remove('live')
    get('.edit').hidden = false
    get('.show').hidden = true
    get('.enter').focus()
  }
  function press(event) {
    const key = pressOf(event.currentTarget.id, event.data, down)
    if (!key) return
    if (learning) {
      learning = false
      pad = key
      host.settings.set('setListPad', pad)
      status.textContent = 'Pad or pedal assigned to Next.'
    } else if (pad === key) advance()
  }
  function connect() {
    if (!panel.open) return
    for (const port of midi.inputs.values()) {
      inputs.add(port)
      port.addEventListener('midimessage', press)
    }
  }
  async function listen(learn) {
    try {
      const access = midi || await navigator.requestMIDIAccess()
      if (!panel.open) return
      midi = access
      connect()
      midi.addEventListener('statechange', connect)
      learning = learn
      if (learn) status.textContent = 'Press the pad or pedal to use for Next.'
    } catch { status.textContent = 'MIDI is unavailable. Use Space on stage.' }
  }
  get('.learn').onclick = () => listen(true)
  get('.close').onclick = () => panel.close()
  panel.oncancel = event => { if (locked) event.preventDefault() }
  stageKeys = event => {
    if (player && event.code === 'Space') {
      // Firefox clicks the button that has the focus when Space is released.
      event.preventDefault()
      if (event.type === 'keydown' && !event.repeat) advance()
    }
    // Chrome lets `oncancel` refuse only the first of several.
    if (locked && event.key === 'Escape') event.preventDefault()
  }
  panel.onclose = () => {
    leave()
    midi?.removeEventListener('statechange', connect)
    for (const port of inputs) port.removeEventListener('midimessage', press)
    active = false
    panel.remove()
    host.closed()
  }
  active = true
  document.body.append(panel)
  panel.showModal()
  picker.disabled = get('.add').disabled = get('.enter').disabled = true
  status.textContent = 'Reading saved songs…'
  try {
    await host.save()
    const songs = await host.store.songs()
    for (const song of songs) add(picker, 'option', song.name, { value: song.id })
    for (const entry of entries) {
      if (!panel.open) return
      await describe(entry)
    }
    picker.disabled = get('.add').disabled = !songs.length
    edit()
    status.textContent = songs.length ? '' : 'Save a song in this browser first.'
    if (pad && panel.open) listen(false)
  } catch (error) { status.textContent = error.message }
}
