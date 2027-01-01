// Sing along uses the tuner's own input. Only the guide and a practice time cross into the app.
import { pull } from './wasm.js'
import { outputDelay } from './output-time.js'
import { melody } from './listen.js'
import { listen } from './tuner-panel.js'
import { SING_WINDOW } from './tuner.js'

/** The song position heard at the centre of the microphone window, in seconds. */
export const readingTime = (position, now, at, delay) => position - (now - at) - delay

async function clipNotes(guide, { channels, rate }, signal) {
  const from = Math.round(guide.offset * rate)
  const to = Math.round((guide.offset + guide.duration) * rate)
  const rows = await melody({ rate, channels: channels.map(c => c.subarray(from, to)) }, undefined, signal)
  return rows.map(([at, duration, key, , cents]) => ({
    start: guide.start + at / guide.speed, end: guide.start + (at + duration) / guide.speed,
    pitch: key + cents / 100 + guide.shift,
  }))
}

const marks = ['▼', '●', '▲']
const colors = ['#74d7ff', '#75f6b4', '#ffbd71']

/** Keep a short trail, the current hint and at most three separate places to revisit. */
export function followPitch(notes) {
  let since, last, previousTime, first = 0
  const points = [], worst = []
  function read(time, hz) {
    if (time < previousTime) {
      points.length = 0
      first = 0
    }
    previousTime = time
    while (points.length && points[0].time < time - 3) points.shift()
    while (first < notes.length && notes[first].end <= time) first++
    if (!hz) { last = null; return null }
    const pitch = 69 + 12 * Math.log2(hz / 440)
    // When notes overlap, follow the nearest sounding part.
    let target
    for (let i = first; i < notes.length && notes[i].start <= time; i++) {
      const n = notes[i]
      if (n.end > time && (!target || Math.abs(n.pitch - pitch) < Math.abs(target.pitch - pitch))) target = n
    }
    const cents = target ? Math.round(100 * (pitch - target.pitch)) : null
    const mark = !target ? null : cents < -15 ? 0 : cents > 15 ? 2 : 1
    if (last?.mark !== mark || time < last.time || time - last.time > 0.1) since = time
    const hint = mark !== null && time - since >= 0.5 ? ['A little low', 'On pitch', 'A little high'][mark] : ''
    const point = { time, pitch, cents, mark, hint }
    points.push(point)
    // Skip attacks and keep a sustained miss from filling the list by itself.
    if (Math.abs(cents) > 15 && time - since >= 0.1) {
      const i = worst.findIndex(p => p.target === target || Math.abs(time - p.time) < 0.5)
      if (i < 0 || Math.abs(cents) > Math.abs(worst[i].cents)) {
        if (i >= 0) worst.splice(i, 1)
        worst.push({ time, cents, target })
        worst.sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents))
        if (worst.length > 3) worst.pop()
      }
    }
    last = point
    return point
  }
  return { read, points, worst }
}

function draw(canvas, notes, points, now) {
  const g = canvas.getContext('2d')
  const x = time => 240 + (time - now) * 100
  const visible = notes.filter(n => x(n.end) >= 0 && x(n.start) < canvas.width)
  let low = Infinity, high = -Infinity
  for (const n of visible.length ? visible : points) {
    low = Math.min(low, n.pitch)
    high = Math.max(high, n.pitch)
  }
  const step = Math.min(24, 156 / Math.max(1, high - low))
  const y = pitch => Math.max(8, Math.min(192, 100 + ((low + high) / 2 - pitch) * step))
  g.fillStyle = '#101826'
  g.fillRect(0, 0, canvas.width, canvas.height)
  g.fillStyle = '#495973'
  for (let key = Math.floor(low); key <= high; key++) g.fillRect(0, y(key), 600, 1)
  g.fillStyle = '#dee7fc'
  for (const n of visible) g.fillRect(x(n.start), y(n.pitch) - 3, Math.max(1, x(n.end) - x(n.start) - 1), 6)
  g.fillRect(x(now), 0, 1, 200)
  g.font = 'bold 15px sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  // The microphone updates faster than one symbol fits. Space them along a continuous trace.
  g.lineWidth = 2
  let prev
  for (const p of points) {
    if (prev && p.time - prev.time < 0.06) {
      g.strokeStyle = colors[p.mark] ?? '#b8c2d6'
      g.beginPath()
      g.moveTo(x(prev.time), y(prev.pitch))
      g.lineTo(x(p.time), y(p.pitch))
      g.stroke()
    }
    prev = p
  }
  let next = Infinity
  for (let i = points.length - 1; i >= 0; i--) {
    const p = points[i]
    if (p.time > next) continue
    g.fillStyle = colors[p.mark] ?? '#b8c2d6'
    g.fillText(marks[p.mark] ?? '·', x(p.time), y(p.pitch))
    next = p.time - 0.17
  }
}

let dismiss
/** Non-modal so the transport and recording controls remain available. */
export function openSinging({ ui, store, track, input, context, current, transport }) {
  dismiss?.()
  const { handle, exports: app } = ui
  const song = store.song()
  const data = pull(app, Uint8Array, (p, n) => app.app_sing_guides(handle, p, n))
  const guides = JSON.parse(new TextDecoder().decode(data) || '[]')
  const panel = document.createElement('dialog')
  panel.id = 'sing-along'
  panel.setAttribute('aria-label', 'Sing along')
  panel.innerHTML = `
    <style>
      /* Left of the track headers, whose width is heads_w in app/fingers.blood. */
      #sing-along { --heads:calc(248px * var(--size,1) + 12px); position:fixed; inset:80px var(--heads) auto auto; margin:0; z-index:20; padding:14px;
        box-sizing:border-box; width:min(520px,100vw - var(--heads) - 12px); max-height:75vh; overflow:auto; background:var(--field); color:var(--text);
        font:13px/1.5 system-ui,sans-serif; border:1px solid var(--detail-rule); border-radius:10px; box-shadow:0 8px 26px #0006; }
      @media (max-width:767px) { #sing-along { --heads:calc(190px * var(--size,1) + 12px) } }
      @media (max-width:480px) { #sing-along { --heads:calc(152px * var(--size,1) + 12px) } }
      #sing-along button, #sing-along select { font:inherit; color:inherit; background:var(--button); border:1px solid var(--button-edge); cursor:pointer; padding:5px; max-width:74%; margin:2px; }
      #sing-along canvas { display:block; width:100%; margin:8px 0; border-radius:6px; }
      #sing-along output { display:block; min-height:1.6em; }
    </style>
    <button type="button" style="float:right">Close</button>
    <strong>Sing along</strong><br>
    <label>Guide <select></select></label>
    <canvas width="600" height="200" aria-label="Pitch over guide notes"></canvas>
    <div>▼ Low · ● On pitch · ▲ High</div>
    <output aria-live="off"></output><div role="alert"></div><div class="places"></div>`
  const picker = panel.querySelector('select')
  const canvas = panel.querySelector('canvas')
  const status = panel.querySelector('output')
  const places = panel.querySelector('.places')
  const error = panel.querySelector('[role=alert]')
  document.body.append(panel)
  let stop, job, frame, analysis, playing = false, delay = 0
  let notes = []
  const valid = () => current() === handle && store.song() === song
  function close() {
    dismiss = undefined
    job?.abort()
    stop?.()
    cancelAnimationFrame(frame)
    removeEventListener('pagehide', close)
    panel.remove()
  }
  dismiss = close
  addEventListener('pagehide', close)
  panel.querySelector('button').onclick = close
  panel.onkeydown = event => { if (event.key === 'Escape') close() }
  // Space must go on starting the song. A dialog takes the focus, and Space would press Close.
  const keys = document.activeElement
  panel.show()
  keys?.focus()
  if (!guides.length) {
    status.textContent = 'Add a track with notes or a clip with a melody first.'
    picker.disabled = true
    return
  }

  function report() {
    status.textContent = analysis.worst.length ? 'Furthest off · choose a place to practise' : 'Play to sing again.'
    for (const { time, cents } of analysis.worst) {
      const button = document.createElement('button')
      button.textContent = 'Practise… ' + time.toFixed(1) + ' s · ' + (cents > 0 ? '+' : '') + cents + ' cents'
      button.onclick = () => {
        if (!valid()) return close()
        if (!app.app_sing_practise(handle, time)) {
          status.textContent = 'Stop playback and recording before practising.'
          return
        }
        ui.wake()
        close()
      }
      places.append(button)
    }
  }

  function follow(state) {
    if (playing === state.playing || !analysis) return
    playing = state.playing
    if (!playing) return report()
    places.replaceChildren()
    analysis = followPitch(notes)
    status.textContent = 'Listening…'
  }
  function tick() {
    if (!valid()) return close()
    const state = transport()
    follow(state)
    if (playing) draw(canvas, notes, analysis.points, state.position - delay - SING_WINDOW / 2)
    frame = requestAnimationFrame(tick)
  }
  function hear(value, at) {
    const state = transport()
    follow(state)
    if (!playing) return
    const point = analysis.read(readingTime(state.position, context.currentTime, at, delay), value?.hz)
    status.textContent = point?.cents != null
      ? marks[point.mark] + ' ' + (point.cents > 0 ? '+' : '') + point.cents + ' cents   ' + point.hint
      : 'Listening…'
  }

  async function select() {
    job?.abort()
    job = new AbortController()
    const { signal } = job
    places.replaceChildren()
    playing = false
    analysis = null
    draw(canvas, [], [], 0)
    const guide = guides[picker.selectedIndex]
    status.textContent = 'Finding notes…'
    try {
      const next = guide.sample ? await clipNotes(guide, await store.sample(guide.sample), signal) : guide.notes
      if (signal.aborted) return
      notes = next
      if (!notes.length) {
        status.textContent = 'No melody found. Choose another guide.'
        return
      }
      notes.sort((a, b) => a.start - b.start)
      analysis = followPitch(notes)
      draw(canvas, notes, [], transport().position)
      status.textContent = 'Press Play or Record and sing along.'
    } catch (e) {
      if (!signal.aborted) status.textContent = 'Could not read this guide. ' + e.message
    }
  }
  for (const guide of guides) picker.add(new Option(guide.name))
  picker.selectedIndex = Math.max(0, guides.findIndex(g => g.track === track))
  picker.onchange = select
  select()
  stop = listen(context, hear, message => { error.textContent = message }, {
    singing: true, deviceId: input.id,
    onInput(track) {
      delay = input.delays[track.label] ?? (context.baseLatency || 0) + outputDelay(context) + (track.getSettings().latency || 0)
    },
  })
  tick()
}
