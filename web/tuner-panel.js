import { openMicrophone, wording } from './desktop.js'
import { createTuner, nearestString, tunings } from './tuner.js'

const validReference = hz => Number.isFinite(hz) && hz >= 400 && hz <= 480

/** Labels and needle position for a stable pitch, or null for silence. */
export function displayPitch(hz, instrument, reference) {
  const tuning = tunings[instrument]
  const target = nearestString(tuning, hz, reference)
  if (!target) return null
  const { note, cents, index } = target
  const tuned = Math.abs(cents) <= 2
  const direction = tuned ? 'In tune' : cents < 0 ? 'Flat · Tune up' : 'Sharp · Tune down'
  const prefix = index === null ? '' : 'String ' + (tuning.length - index) + ' · '
  const rounded = Math.round(cents * 10) / 10
  return {
    note, index, tuned,
    message: prefix + note + ' · ' + direction,
    position: Math.max(0, Math.min(100, 50 + cents)),
    stats: hz.toFixed(2) + ' Hz · ' + (rounded > 0 ? '+' : '') + rounded.toFixed(1) + ' cents',
  }
}

/** Show one tuner. Only this dialog owns the microphone, never the song. */
export function openTuner(context, settings) {
  if (document.getElementById('tuner')) return
  const panel = document.createElement('dialog')
  panel.id = 'tuner'
  panel.setAttribute('aria-labelledby', 'tuner-title')
  panel.innerHTML = `
    <style>
      #tuner { zoom: var(--size, 1); width: min(360px, 92vw); padding: 16px; box-sizing: border-box; color: var(--text);
        background: var(--field); border: 1px solid var(--detail-rule); font: 13px/1.45 system-ui, sans-serif }
      #tuner::backdrop { background: #16161630 }
      #tuner header, #tuner .controls, #tuner .scale, #tuner-strings {
        display: flex; align-items: center; justify-content: space-between; gap: 8px }
      #tuner h2 { margin: 0; font-size: 16px }
      #tuner :is(select, input, button) { border: 1px solid var(--button-edge); border-radius: 0;
        padding: 5px 8px; color: inherit; background: var(--white); font: inherit }
      #tuner button { background: var(--button); cursor: pointer }
      #tuner button:hover { background: var(--button-hover) }
      #tuner :focus-visible { outline: 2px solid var(--on-ink); outline-offset: 2px }
      #tuner .controls { margin: 14px 0; flex-wrap: wrap }
      #tuner label { display: grid; gap: 3px }
      #tuner label:first-child { flex: 1 }
      #tuner-reference { width: 78px }
      #tuner-display { text-align: center; background: #242b31; color: white; font-variant-numeric: tabular-nums;
        padding: 12px 20px; --accent: #ffc177 }
      #tuner-display[data-tuned] { --accent: #80e4b1 }
      #tuner-note { font-size: 52px; line-height: 1.2; font-weight: 600 }
      #tuner-status { font-weight: 600; color: var(--accent) }
      #tuner .ticks { position: relative; height: 30px; margin: 18px 0 4px; border-bottom: 1px solid #bac2ca;
        background: repeating-linear-gradient(90deg, #bac2ca 0 1px, transparent 1px 5%) bottom/100% 38% no-repeat,
          repeating-linear-gradient(90deg, #bac2ca 0 1px, transparent 1px 10%) bottom/100% 72% no-repeat;
        border-right: 1px solid #bac2ca }
      #tuner .ticks::before, #tuner-needle { content: ""; position: absolute; bottom: 0; left: 50%;
        width: 2px; transform: translateX(-50%); height: 100%; background: white }
      #tuner-needle { width: 4px; height: 115%; background: var(--accent) }
      #tuner .scale, #tuner-stats { color: #c6d0d9; font-size: 12px }
      #tuner-stats { margin-top: 8px }
      #tuner-strings { list-style: none; padding: 0; gap: 4px; margin: 10px 0 0 }
      #tuner-strings li { flex: 1; padding: 4px 0; border: 1px solid var(--soft-rule); text-align: center }
      #tuner-strings [aria-current] { background: var(--on); border-color: var(--on-edge); color: var(--white-ink); font-weight: 700 }
      #tuner-error { color: var(--red-ink) }
      #tuner p { margin: 10px 0 0 }
    </style>
    <header><h2 id="tuner-title">Tuner</h2><button type="button" autofocus>Close</button></header>
    <div class="controls">
      <label>Instrument<select id="tuner-instrument"><option value="">Chromatic</option></select></label>
      <label>A4 (Hz)<input id="tuner-reference" type="number" min="400" max="480" step="any" required></label>
    </div>
    <div id="tuner-display">
      <div id="tuner-note">—</div>
      <div id="tuner-status" role="status">Waiting for microphone</div>
      <div class="ticks" aria-hidden="true"><div id="tuner-needle" hidden></div></div>
      <div class="scale"><span>−50</span><span>0 cents</span><span>+50</span></div>
      <div id="tuner-stats">No reading</div>
    </div>
    <ul id="tuner-strings" aria-label="Open strings"></ul>
    <p id="tuner-error" role="alert" hidden></p>
    <p>Play one note at a time. The microphone is only used for tuning.</p>
  `
  const get = id => panel.querySelector('#tuner-' + id)
  const instrument = get('instrument')
  const reference = get('reference')
  const strings = get('strings')
  const needle = get('needle')
  const status = get('status')
  const error = get('error')
  const saved = settings.get('tuner')
  for (const name of Object.keys(tunings)) instrument.add(new Option(name, name))
  if (typeof saved?.instrument === 'string' && Object.hasOwn(tunings, saved.instrument)) instrument.value = saved.instrument
  let a4 = validReference(saved?.reference) ? saved.reference : 440
  reference.value = a4
  let reading

  function draw(value) {
    reading = value
    const target = displayPitch(value?.hz, instrument.value, a4)
    get('display').toggleAttribute('data-tuned', !!target?.tuned)
    get('note').textContent = target?.note ?? '—'
    needle.hidden = !target
    for (const [i, item] of [...strings.children].entries()) {
      if (i === target?.index) item.setAttribute('aria-current', 'true')
      else item.removeAttribute('aria-current')
    }
    if (target) needle.style.left = target.position + '%'
    const message = target?.message ?? (error.hidden ? 'Listening for a note' : 'Microphone off')
    if (status.textContent !== message) status.textContent = message
    get('stats').textContent = target?.stats ?? 'No reading'
  }

  function showStrings() {
    strings.replaceChildren()
    for (const key of tunings[instrument.value] ?? []) {
      const item = document.createElement('li')
      item.textContent = nearestString(null, 440 * 2 ** ((key - 69) / 12)).note
      strings.append(item)
    }
  }

  function remember() {
    settings.set('tuner', { instrument: instrument.value, reference: a4 })
    draw(reading)
  }
  instrument.onchange = () => {
    showStrings()
    remember()
  }
  reference.onchange = () => {
    if (validReference(reference.valueAsNumber)) {
      a4 = reference.valueAsNumber
      remember()
    } else {
      reference.reportValidity()
      reference.value = a4
    }
  }
  showStrings()
  document.body.append(panel)
  panel.showModal()
  const stop = listen(context, draw, message => {
    error.textContent = message
    error.hidden = false
    draw(null)
  })
  function clear() {
    draw(null)
  }
  function close() {
    stop()
    removeEventListener('pagehide', close)
    document.removeEventListener('visibilitychange', clear)
    panel.close()
    panel.remove()
  }
  document.addEventListener('visibilitychange', clear)
  addEventListener('pagehide', close)
  panel.querySelector('button').onclick = close
  panel.oncancel = close
  panel.onclose = () => { if (panel.isConnected) close() }
}

/** Start capture for one panel. Only the tuner owns this stream. Playback keeps its context. */
export function listen(context, onReading, onError, { singing = false, deviceId, onInput } = {}) {
  let closed = false
  let tracks = []
  let tuner

  function close() {
    closed = true
    for (const track of tracks) {
      track.removeEventListener('ended', disconnected)
      track.stop()
    }
    tracks = []
    tuner?.close()
    tuner = null
  }

  function fail(message) {
    if (closed) return
    close()
    onError(message)
  }

  function disconnected() {
    fail('Microphone disconnected. Reconnect it and reopen the tuner.')
  }

  async function open() {
    try {
      const devices = globalThis.navigator?.mediaDevices
      if (!devices?.getUserMedia) return fail(wording('Use HTTPS or localhost in a browser with microphone support.', 'Check microphone access in your privacy settings.'))
      const stream = await openMicrophone(devices, {
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false,
          ...(deviceId && { deviceId: { exact: deviceId } }), ...(singing && { latency: { ideal: 0 } }) },
      })
      tracks = stream.getTracks()
      // A permission prompt can outlive the panel.
      if (closed) return close()
      if (!tracks.length || tracks.some(track => track.readyState === 'ended')) return disconnected()
      for (const track of tracks) track.addEventListener('ended', disconnected)
      const source = context.createMediaStreamSource(stream)
      onInput?.(tracks[0])
      tuner = createTuner({ context, source, onReading, singing })
    } catch (error) {
      fail(error?.name === 'NotAllowedError' || error?.name === 'SecurityError'
        ? 'Allow microphone access in site and system settings, then reopen the tuner.'
        : 'Check that a microphone is connected and available, then reopen the tuner.')
    }
  }

  open()
  return close
}
