// Measures what the room does to each speaker below 500 Hz, with a rising tone and a microphone at three places around the
// head, and chooses the bands of web/room.js that turn its peaks down. The tone goes straight to the speakers: not through the
// engine, so no song, recording or meter has it. The recordings stay in memory until they are measured.
import { createRecorder, fourier } from './recorder.js'
import { LOWEST_DB, MOST_BANDS, safeBands } from './room.js'
import { MOST_NAME } from './rooms.js'
import { levelAt } from './speakers.js'

const SWEEP_SECONDS = 4
const SWEEP_HZ = [20, 600]
// The tone grows from nothing for this long.
const RISE_SECONDS = 0.5
const FALL_SECONDS = 0.1
// Quiet before the tone, which tells how noisy the room is, and what is waited for after it: its echoes and the delay.
const QUIET_SECONDS = 0.5
const TAIL_SECONDS = 1
/** Peaks of the tone, tried in this order until the microphone hears it well. Never more than the last: -20 dBFS. */
export const LEVELS = [0.01, 0.03, 0.1]
// How far the tone must stand above the noise, as power, and for how much of what is measured.
const CLEAR = 10
const CLEAR_PART = 0.8

/** The frequencies measured, twelve to an octave up to 500 Hz. */
export const POINTS = Array.from({ length: 52 }, (_, i) => 500 * 2 ** ((i - 51) / 12))
// Speakers and microphones fade out below this, so it does not count towards the usual level.
const LEVEL_FROM = 63
// What is said: this much louder or quieter than the usual level.
const TOO_LOUD = 3
const TOO_QUIET = -6
// Above 500 Hz the bands may change nothing, but no filter ends at once: so much is left of them there.
const LEFT_ABOVE = 0.5
const ABOVE = Array.from({ length: 13 }, (_, i) => 500 * 2 ** (i / 6))

/** The rising tone, with a peak of 1. */
export function risingTone(rate) {
  const data = new Float32Array(Math.round(SWEEP_SECONDS * rate))
  const [low, high] = SWEEP_HZ
  const grow = Math.log(high / low) / SWEEP_SECONDS
  for (let i = 0; i < data.length; i++) {
    const t = i / rate
    const edge = Math.min(1, t / RISE_SECONDS, (SWEEP_SECONDS - t) / FALL_SECONDS)
    data[i] = Math.sin((2 * Math.PI * low * (Math.exp(grow * t) - 1)) / grow) * Math.sin((edge * Math.PI) / 2) ** 2
  }
  return data
}

// The power around each of `POINTS`, a twelfth of an octave wide. Only a few thousand samples a second are needed for that.
function powers(data, rate, size) {
  const every = Math.floor(rate / 6000)
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  for (let i = 0; (i + 1) * every <= data.length; i++) {
    let sum = 0
    for (let k = i * every; k < (i + 1) * every; k++) sum += data[k]
    re[i] = sum / every
  }
  fourier(re, im)
  const width = rate / every / size
  return POINTS.map((hz) => {
    let sum = 0
    for (let k = Math.ceil((hz * 2 ** (-1 / 24)) / width); k <= (hz * 2 ** (1 / 24)) / width; k++) sum += re[k] ** 2 + im[k] ** 2
    return sum
  })
}

/**
 * The power that arrived of a tone with the peak `level`, for each of `POINTS`, and null where it is not clear of the noise.
 * `data` begins `QUIET_SECONDS` before the tone; how much later it is heard does not matter.
 */
export function measureTone(data, rate, level) {
  const size = 2 ** Math.ceil(Math.log2(data.length / Math.floor(rate / 6000)))
  const quiet = Math.round(QUIET_SECONDS * rate)
  const noise = powers(data.subarray(0, quiet), rate, size)
  const tone = powers(risingTone(rate), rate, size)
  return powers(data, rate, size).map((power, i) => {
    const silence = (noise[i] * data.length) / quiet
    return power > CLEAR * silence && power > 0 ? (power - silence) / (tone[i] * level ** 2) : null
  })
}

/** Whether enough of the tone was heard to go by. */
export const heardWell = (measured) => measured.filter((power, i) => POINTS[i] >= LEVEL_FROM && power !== null).length >=
  CLEAR_PART * POINTS.filter((hz) => hz >= LEVEL_FROM).length

/** The average of several places in dB over the usual level, for each of `POINTS`, and null where a place has nothing. */
export function averageCurve(places) {
  const curve = POINTS.map((_, i) => places.some((place) => place[i] === null) ? null
    : 10 * Math.log10(places.reduce((sum, place) => sum + place[i], 0) / places.length))
  const usual = curve.filter((db, i) => db !== null && POINTS[i] >= LEVEL_FROM).sort((a, b) => a - b)
  const middle = usual[Math.floor(usual.length / 2)] ?? 0
  return curve.map((db) => db === null ? null : db - middle)
}

const RATE = 48000
const change = (bands, points) => points.map((hz) => levelAt({ filters: bands.map((band) => ['bell', ...band]) }, hz, RATE))

/** What is left of a curve of `averageCurve` with these bands. */
export function evened(curve, bands) {
  const changes = change(bands, POINTS)
  return curve.map((db, i) => db === null ? null : db + changes[i])
}

/** The bands that turn down the peaks of a curve. None raises anything, so a dip stays and nothing can clip. */
export function chooseBands(curve) {
  const points = [...POINTS, ...ABOVE]
  const goal = points.map((_, i) => -Math.max(0, curve[i] ?? 0))
  const weight = points.map((_, i) => i >= POINTS.length ? 3 : curve[i] === null ? 0.1 : 1)
  const fault = (changes) => changes.reduce((sum, db, i) => sum + weight[i] * (db - goal[i]) ** 2, 0)
  const total = (parts) => points.map((_, i) => parts.reduce((sum, part) => sum + part[i], 0))
  const bands = []
  const parts = []
  while (bands.length < MOST_BANDS) {
    const now = total(parts)
    let worst = 0
    for (let i = 0; i < POINTS.length; i++) if (now[i] - goal[i] > now[worst] - goal[worst]) worst = i
    if (now[worst] - goal[worst] < 1) break
    bands.push([Math.min(450, POINTS[worst]), Math.max(LOWEST_DB, goal[worst] - now[worst]), 3])
    parts.push(change([bands.at(-1)], points))
    // Every number of every band a little up or down, in ever smaller steps, as long as that helps.
    let best = fault(total(parts))
    for (let step = 1; step > 0.05; step /= 2) {
      for (let round = 0; round < 6; round++) {
        const before = best
        bands.forEach(([hz, db, q], b) => {
          for (const tried of [[hz * 2 ** (step / 6), db, q], [hz / 2 ** (step / 6), db, q], [hz, db + 2 * step, q], [hz, db - 2 * step, q], [hz, db, q * 2 ** step], [hz, db, q / 2 ** step]]) {
            const band = [Math.min(450, Math.max(25, tried[0])), Math.min(0, Math.max(LOWEST_DB, tried[1])), Math.min(10, Math.max(0.5, tried[2]))]
            const old = parts[b]
            parts[b] = change([band], points)
            const now = fault(total(parts))
            if (now < best) {
              best = now
              bands[b] = band
            } else parts[b] = old
          }
        })
        if (best > before * 0.999) break
      }
    }
  }
  for (;;) {
    const above = bands.map((band) => Math.max(...change([band], ABOVE).map(Math.abs)))
    if (above.reduce((sum, db) => sum + db, 0) <= LEFT_ABOVE) break
    bands[above.indexOf(Math.max(...above))][1] *= 0.9
  }
  return bands.filter(([, db]) => db < -0.5).map(([hz, db, q]) => [Math.round(hz * 10) / 10, Math.round(db * 10) / 10, Math.round(q * 100) / 100])
}

// The strongest peaks and dips of a curve as [Hz, dB].
function extremes(curve) {
  const left = curve.map((db) => db ?? 0)
  const found = []
  while (found.length < 4) {
    let at = -1
    left.forEach((db, i) => { if ((db >= TOO_LOUD || db <= TOO_QUIET) && (at < 0 || Math.abs(db) > Math.abs(left[at]))) at = i })
    if (at < 0) break
    const db = left[at]
    found.push([POINTS[at], db])
    // The slopes of a peak are not peaks of their own.
    for (const way of [-1, 1]) for (let i = at + way; i >= 0 && i < left.length && left[i] * db > 0 && Math.abs(left[i]) <= Math.abs(db); i += way) {
      if (Math.abs(curve[i + way] ?? 0) > Math.abs(curve[i] ?? 0) + 0.5) break
      left[i] = 0
    }
    left[at] = 0
  }
  return found.sort((a, b) => a[0] - b[0])
}

/** What to read about the curves of left and right. */
export function roomWords(left, right) {
  const say = (hz, db) => `at ${Math.round(hz)} Hz it is ${Math.round(Math.abs(db))} dB too ${db > 0 ? 'loud' : 'quiet'} here`
  const other = extremes(right)
  const lines = extremes(left).map(([hz, db]) => {
    const same = other.findIndex(([h, d]) => Math.abs(Math.log2(h / hz)) <= 1 / 6 && Math.abs(d - db) <= 3)
    if (same < 0) return [hz, 'Left speaker: ' + say(hz, db) + '.']
    const [[h, d]] = other.splice(same, 1)
    const text = say(Math.sqrt(h * hz), (d + db) / 2)
    return [hz, text[0].toUpperCase() + text.slice(1) + '.']
  })
  lines.push(...other.map(([hz, db]) => [hz, 'Right speaker: ' + say(hz, db) + '.']))
  if (!lines.length) return ['No strong peaks or dips. Your room is fairly even here.']
  return lines.sort((a, b) => a[0] - b[0]).map(([, text]) => text)
}

const WHERE = ['where your head is when you mix', 'about 20 cm further to the left', 'about 20 cm to the right of where your head is']

/**
 * Plays the tone from one speaker, 0 or 1, and resolves to what the microphone heard, one array for each channel. Aborting
 * the signal, or any error, silences the tone at once.
 */
export async function playTone(context, recorder, side, level, signal) {
  signal.throwIfAborted()
  const rate = context.sampleRate
  const tone = risingTone(rate)
  const buffer = context.createBuffer(2, tone.length, rate)
  buffer.copyToChannel(tone, side)
  const gain = context.createGain()
  // Whoever calls: never louder than the last of `LEVELS`.
  gain.gain.value = Math.min(LEVELS.at(-1), level)
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(gain)
  gain.connect(context.destination)
  const silence = () => {
    gain.gain.value = 0
    gain.disconnect()
    try { source.stop() } catch {}
  }
  signal.addEventListener('abort', silence)
  try {
    const from = context.currentTime + 0.1
    recorder.start(from)
    source.start(from + QUIET_SECONDS)
    const end = from + QUIET_SECONDS + SWEEP_SECONDS + TAIL_SECONDS
    const { channels } = await recorder.stop(end)
    signal.throwIfAborted()
    if (!(channels[0]?.length >= (end - from) * rate - 2)) throw Error('The measurement was interrupted. Try again.')
    return channels
  } finally {
    signal.removeEventListener('abort', silence)
    silence()
  }
}

const peakOf = (data) => data.reduce((peak, x) => Math.max(peak, Math.abs(x)), 0)

/** Measures one speaker at one place. The first time, `state.level` is unknown and found from the softest up. */
export async function measureSpeaker(context, recorder, side, state, signal) {
  for (const level of state.level ? [state.level] : LEVELS) {
    const channels = await playTone(context, recorder, side, level, signal)
    // An interface with several inputs has the microphone at one of them.
    const loudest = channels.reduce((a, b) => (peakOf(b) > peakOf(a) ? b : a))
    if (peakOf(loudest) > 0.98) throw Error('The microphone is too loud. Turn down its input gain, then try again.')
    const measured = measureTone(loudest, context.sampleRate, level)
    if (!heardWell(measured)) continue
    state.level = level
    return measured
  }
  throw Error('The tone was not heard clearly. Turn the speakers or the input gain up a little, make sure it is quiet, and try again.')
}

// The curves, 0 dB in the middle. What is heard with the bands is a full line, what the room does without them a thin one.
function picture(room, on) {
  const [w, h, left, bottom] = [560, 170, 34, 18]
  const x = (hz) => left + ((w - left - 6) * Math.log2(hz / POINTS[0])) / Math.log2(500 / POINTS[0])
  const y = (db) => 6 + ((h - bottom - 6) * (18 - Math.max(-18, Math.min(18, db)))) / 36
  const line = (curve, name) => {
    let pen = 'M'
    const path = curve.map((db, i) => {
      if (db === null) { pen = 'M'; return '' }
      const at = `${pen}${x(POINTS[i]).toFixed(1)} ${y(db).toFixed(1)}`
      pen = 'L'
      return at
    }).join('')
    return `<path class="${name}" d="${path}"/>`
  }
  const rows = [-12, -6, 0, 6, 12].map((db) => `<line x1="${left}" x2="${w - 6}" y1="${y(db)}" y2="${y(db)}"${db ? '' : ' class="zero"'}/><text x="${left - 5}" y="${y(db) + 4}" text-anchor="end">${db > 0 ? '+' : ''}${db}</text>`)
  const marks = [30, 60, 125, 250, 500].map((hz) => `<line x1="${x(hz)}" x2="${x(hz)}" y1="6" y2="${h - bottom}"/><text x="${Math.min(x(hz), w - 26)}" y="${h - 4}" text-anchor="middle">${hz} Hz</text>`)
  const sides = [['left', 0], ['right', 1]].map(([name, i]) => {
    const bands = safeBands(room[name])
    return (on ? line(room.curves[i], name + ' before') : '') + line(on ? evened(room.curves[i], bands) : room.curves[i], name)
  })
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Loudness in dB from ${Math.round(POINTS[0])} to 500 Hz">${rows.join('')}${marks.join('')}${sides.join('')}</svg>`
}

/** What to read about the output that a room belongs to. `output` is where the sound goes, null if that is not known. */
export function whereWords(room, output, here) {
  if (here) return output ? `Measured with ${output.name}. With another output it is off.`
    : 'The browser does not say which output you hear, so switch this off yourself for headphones. “Show my devices” in Preferences: Audio can change that.'
  return (room.output ? `Measured with ${room.output.name}.` : 'It is not known with which output this was measured.') +
    (output ? ` The sound goes to ${output.name} now.` : ' The browser does not say where the sound goes now.')
}

const goodCurves = (curves) => Array.isArray(curves) && curves.length === 2 &&
  curves.every((curve) => Array.isArray(curve) && curve.length === POINTS.length && curve.every((db) => db === null || Number.isFinite(db)))

/**
 * Shows the panel. `rooms` keeps what was measured, see `web/rooms.js`. `findOutput()` asks the browser again where the sound
 * goes. `inputId` is the microphone to use, empty for the computer's own choice.
 */
export function openRoomCheck({ context, rooms, findOutput = async () => {}, inputId = '' }) {
  if (document.getElementById('room-check')) return
  const panel = document.createElement('dialog')
  panel.id = 'room-check'
  panel.setAttribute('aria-labelledby', 'room-heading')
  panel.innerHTML = `
    <style>
      #room-check { zoom: var(--size, 1); width: min(610px, 94vw); max-height: 94vh; overflow: auto; box-sizing: border-box; padding: 16px;
        background: var(--field); color: var(--text); border: 1px solid var(--detail-rule); font: 13px/1.45 system-ui, sans-serif }
      #room-check::backdrop { background: #16161630 }
      #room-check header, #room-check footer { display: flex; gap: 8px; align-items: center; flex-wrap: wrap }
      #room-check h2 { margin: 0 auto 0 0; font-size: 17px }
      #room-check p { margin: 10px 0 }
      #room-check [role=status] { font-weight: 600; margin: 10px 0 }
      #room-check ul { margin: 8px 0; padding-left: 18px }
      #room-check button { color: inherit; background: var(--button); font: inherit; cursor: pointer; border: 1px solid var(--button-edge); padding: 5px 9px }
      #room-check button:hover { background: var(--button-hover) }
      #room-check :focus-visible { outline: 2px solid var(--on-ink); outline-offset: 2px }
      #room-check button.primary { background: var(--on); color: var(--white-ink) }
      #room-check .which { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; margin: 10px 0 }
      #room-check select, #room-check .name { color: inherit; background: var(--button); font: inherit; border: 1px solid var(--button-edge); padding: 4px 6px; max-width: 200px }
      #room-check .use { margin-bottom: 10px }
      #room-check .result > label { display: flex; gap: 6px; align-items: center; margin: 10px 0 }
      #room-check .curve { background: #242b31; color: #fff }
      #room-check svg { display: block; width: 100% }
      #room-check svg line { stroke: #46515b } #room-check svg line.zero { stroke: #9aa5af }
      #room-check svg text { fill: #c6d0d9; font-size: 11px }
      #room-check path { fill: none; stroke-width: 2.5 }
      #room-check path.left { stroke: #ffc177 } #room-check path.right { stroke: #7cc7ff; stroke-dasharray: 7 3 }
      #room-check path.before { stroke-width: 1; opacity: .7 }
      #room-check .key { padding: 0 8px 6px; font-size: 12px } #room-check .key b { font-weight: 400; margin-right: 14px }
    </style>
    <header><h2 id="room-heading">Check your room</h2><button type="button">Close</button></header>
    <p class="intro"></p>
    <div role="status"></div>
    <div class="result" hidden>
      <div class="which"><label>Room <select></select></label> <label>Name <input class="name" maxlength="${MOST_NAME}"></label> <button type="button" class="remove">Remove</button></div>
      <p class="where"></p>
      <button type="button" class="use">These are its speakers: use it here</button>
      <div class="curve"><div class="picture"></div><div class="key"><b style="color:#ffc177">— Left speaker</b><b style="color:#7cc7ff">- - Right speaker</b><span></span></div></div>
      <ul></ul>
      <label class="even"><input type="checkbox"> Even it out while listening</label>
    </div>
    <footer></footer>
    <p><small>A cheap microphone is good enough below 500 Hz. This turns peaks down but does not replace a treated room.
      The measurement stays on this computer, and exports and recordings never change.</small></p>
  `
  const get = (what) => panel.querySelector(what)
  const status = get('[role=status]')
  const box = get('.even input')
  const list = get('select')
  const name = get('.name')
  const remove = get('.remove')
  const buttons = get('footer')
  let measuring = null
  // The room shown, and whether Remove was pressed once.
  let room = rooms.here() ?? rooms.list()[0]
  let sure = false

  function show() {
    const all = rooms.list()
    if (!all.includes(room)) room = rooms.here() ?? all[0]
    get('.result').hidden = !room
    if (!room) return
    const known = goodCurves(room.curves)
    const here = room === rooms.here()
    list.replaceChildren(...all.map((one, i) => Object.assign(document.createElement('option'), { value: i, textContent: one.name })))
    list.value = all.indexOf(room)
    name.value = room.name
    remove.textContent = sure ? 'Remove for good' : 'Remove'
    get('.where').textContent = whereWords(room, rooms.output(), here)
    get('.use').hidden = here
    get('.even').hidden = !here
    get('.curve').hidden = !known
    box.checked = room.on === true
    if (!known) return get('ul').replaceChildren()
    const on = here && box.checked
    get('.picture').innerHTML = picture(room, on)
    get('.key span').textContent = on ? 'Thin: without evening out' : ''
    get('ul').replaceChildren(...roomWords(...room.curves).map((text) => Object.assign(document.createElement('li'), { textContent: text })))
  }

  function action(label, onclick, primary) {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label, onclick })
    if (primary) button.className = 'primary'
    buttons.append(button)
    return button
  }

  function ready(focus = true) {
    buttons.replaceChildren()
    const here = rooms.here()
    if (here) action('Measure again', () => measure(here))
    action(here ? 'Measure another room' : room ? 'Measure here' : 'Start', () => measure(), !room)
    if (focus) buttons.children[0].focus()
  }

  // Something about the rooms or the output changed. The keyboard stays where it is.
  function refresh() {
    show()
    ready(buttons.contains(document.activeElement))
  }

  // Waits until the person has moved the microphone.
  const next = (signal) => new Promise((resolve, reject) => {
    const button = action('Continue', () => { button.remove(); resolve() }, true)
    button.focus()
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })

  /** Measures `again`, or else a new room. */
  async function measure(again) {
    const mine = (measuring = new AbortController())
    const { signal } = mine
    let recorder
    sure = false
    get('.result').hidden = true
    buttons.replaceChildren()
    action('Stop', () => mine.abort(Error('Stopped.')))
    status.textContent = 'Opening the microphone…'
    const halt = () => { if (context.state !== 'running') mine.abort(Error('The sound was paused, so the measurement stopped.')) }
    try {
      await context.resume()
      signal.throwIfAborted()
      recorder = createRecorder({
        context,
        // The microphone is only measured, never heard.
        listen() {},
        onLevel() {},
        onProblem(text, ended, passing) { if (!passing) mine.abort(Error(text)) },
        onLost() { mine.abort(Error('The microphone went away. Connect it, then try again.')) },
      })
      signal.addEventListener('abort', () => recorder.close())
      context.addEventListener('statechange', halt)
      await recorder.open(inputId).catch((error) => {
        // The one chosen for recording is not there now.
        if (!inputId || signal.aborted || error.cause?.name !== 'OverconstrainedError') throw error
        return recorder.open('')
      })
      signal.throwIfAborted()
      // Many browsers only name the outputs while a microphone is allowed.
      const unseen = !rooms.output()
      await findOutput()
      signal.throwIfAborted()
      const from = JSON.stringify(rooms.output())
      rooms.watch(() => { if (JSON.stringify(rooms.output()) !== from) mine.abort(Error('The sound goes to another output now, so the measurement stopped.')) })
      const state = { level: 0 }
      const places = [[], []]
      for (const [i, where] of WHERE.entries()) {
        if (i) {
          status.textContent = `Now hold the microphone ${where}, and click Continue.`
          await next(signal)
        }
        for (const side of [0, 1]) {
          status.textContent = `Place ${i + 1} of 3, ${side ? 'right' : 'left'} speaker. Keep still and quiet.`
          places[side].push(await measureSpeaker(context, recorder, side, state, signal))
        }
      }
      const curves = places.map((list) => averageCurve(list).map((db) => db === null ? null : Math.round(db * 10) / 10))
      room = rooms.measured({ left: chooseBands(curves[0]), right: chooseBands(curves[1]), curves }, again, unseen)
      status.textContent = 'This is what your room does at your place.'
    } catch (error) {
      status.textContent = (signal.aborted ? signal.reason : error).message
    } finally {
      mine.abort()
      recorder?.close()
      context.removeEventListener('statechange', halt)
      if (measuring === mine) {
        measuring = null
        rooms.watch(refresh)
        show()
        ready()
      }
    }
  }

  function close() {
    const mine = measuring
    measuring = null
    rooms.watch(null)
    mine?.abort(Error('Closed.'))
    panel.close()
    panel.remove()
    removeEventListener('pagehide', close)
  }

  box.onchange = () => rooms.change(room, { on: box.checked })
  name.onchange = () => rooms.change(room, { name: name.value })
  list.onchange = () => {
    room = rooms.list()[list.value]
    sure = false
    show()
  }
  get('.use').onclick = () => {
    rooms.use(room)
    // The button is gone now.
    box.focus()
  }
  remove.onclick = () => {
    if (sure) rooms.remove(room)
    sure = !sure
    show()
  }
  get('.intro').textContent = `Hold a microphone ${WHERE[0]}. Set the speakers as loud as you usually do, and take off headphones. ` +
    'A rising tone comes from each speaker, first very softly, at three places. It takes about a minute.'
  rooms.watch(refresh)
  show()
  get('header button').onclick = close
  panel.oncancel = close
  panel.onclose = () => { if (panel.isConnected) close() }
  addEventListener('pagehide', close)
  document.body.append(panel)
  panel.showModal()
  ready()
}
