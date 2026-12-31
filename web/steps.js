// The page keeps the editable pattern. Add to song stores only the notes and their instrument.
import { loadLab, styleNames } from './lab.js'
import { signatureOf } from './plugin-clock.js'
import { alloc, instantiate, lend } from './wasm.js'

const pads = ['Kick', 'Snare', 'Clap', 'Closed hat', 'Open hat', 'Low tom', 'High tom', 'Cymbal']

// A dedicated worker keeps lab.wasm warm between edits. All pads are centred.
function render(x, { steps, bars, meter, swing, bpm, rate, style, grid }) {
  const handle = lend(x, [grid], (ptr, n) => {
    const h = x.lab_steps(steps, bars, meter, swing, bpm, rate, style, 1, ptr, n)
    if (h && style) grid.set(new Float64Array(x.memory.buffer, ptr, n))
    return h
  })
  if (!handle) throw Error('Cannot render this length or tempo.')
  try {
    const n = x.lab_read(handle, 0, 0, 0, 0) >>> 0
    if (x.lab_run(handle, n + rate * 11) !== 1) throw Error('Could not finish the drum loop.')
    const ptr = alloc(x, n * 8)
    try {
      x.lab_read(handle, ptr, n, ptr + n * 4, n)
      return new Float32Array(x.memory.buffer, ptr, n).slice()
    } finally {
      x.blood_free(ptr, n * 8)
    }
  } finally {
    x.lab_close(handle)
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  const x = instantiate(await WebAssembly.compile(await loadLab()))
  self.onmessage = ({ data }) => {
    try {
      const samples = render(x, data)
      self.postMessage({ samples, audition: data.audition, grid: data.style ? data.grid : null }, [samples.buffer])
    } catch (error) {
      self.postMessage({ error: error.message, audition: data.audition })
    }
  }
  self.postMessage({ names: styleNames(x) })
}

const markup = `
<style>
#drum-steps {
  box-sizing:border-box; position:fixed; inset:60px 0 0; zoom:var(--size,1);
  width:min(950px,calc(96vw / var(--size,1))); max-height:calc(100dvh / var(--size,1) - 76px);
  padding:0; border:1px solid var(--rule); border-radius:5px; background:var(--field); color:var(--text);
  font:13px system-ui,sans-serif; box-shadow:0 8px 36px #0004; z-index:10; user-select:none; accent-color:var(--on-ink)
}
#drum-steps header,#drum-steps footer,#drum-steps .row {display:flex; flex-wrap:wrap; gap:10px; align-items:center; padding:9px 14px}
#drum-steps header {background:var(--base); border-bottom:1px solid var(--soft-rule); font-size:14px}
#drum-steps footer {border-top:1px solid var(--soft-rule); margin-top:14px}
#drum-steps label {display:flex; align-items:center; gap:5px}
#drum-steps [data-swing] {width:108px; height:18px}
#drum-steps output {font-variant-numeric:tabular-nums; min-width:33px}
#drum-steps small {font-size:12px; color:var(--dim-text-ink)}
#drum-steps button,#drum-steps select {font:inherit; color:inherit; padding:4px 9px; background:var(--button); border:1px solid var(--button-edge); border-radius:3px}
#drum-steps button:enabled {cursor:pointer}
#drum-steps button:enabled:hover {background:var(--button-hover)}
#drum-steps .end {margin-left:auto}
#drum-steps [data-add]:enabled,#drum-steps [aria-pressed=true] {background:var(--on); border-color:var(--on-edge); color:var(--white-ink)}
#drum-steps button:disabled {color:var(--off-text)}
#drum-steps .scroll {overflow:auto; margin:0 14px}
#drum-steps .grid {display:grid; gap:3px; align-items:center}
#drum-steps .grid b {font-size:12px; font-weight:600; position:sticky; left:0; background:var(--field); line-height:28px; z-index:1}
#drum-steps .grid span {font:12px/22px system-ui; text-align:center; border-radius:2px}
#drum-steps .grid button {padding:0; height:30px; cursor:ns-resize; touch-action:none; background:var(--button)}
#drum-steps .grid button.shade {background:var(--base)}
#drum-steps .grid button[aria-pressed=true] {background:linear-gradient(to top,var(--on-ink) var(--level),color-mix(in srgb,var(--on-ink) 40%,var(--field)) var(--level))}
#drum-steps .grid .now {box-shadow:inset 0 0 0 2px var(--outline),inset 0 0 0 3px var(--field)}
#drum-steps .grid span.now {background:var(--outline); color:var(--field)}
</style>
<header><strong>Drum steps</strong><output data-tempo></output>
<button class="end" data-play>Stop loop</button><button data-close>Close</button></header>
<div class="row">
  <label>Steps per bar <select data-steps><option>16</option><option>32</option></select></label>
  <label>Bars <select data-bars><option>1</option><option>2</option><option>3</option><option>4</option></select></label>
  <label>Swing <input data-swing type="range" min="0" max="50"><output data-percent></output></label>
  <label class="end">Style <select data-style></select></label><button data-fill>Start from a style</button>
</div>
<div class="row"><strong>Edit bar</strong><div data-tabs></div><output data-current></output>
  <button data-clear class="end">Clear bar</button></div>
<div class="scroll"><div class="grid" data-grid></div></div>
<footer><small>Click to set · Drag up or down for strength · Right-click to clear</small>
  <output data-status class="end" role="status"></output><button data-add disabled>Add to song</button></footer>`

/** Opens a non-modal panel so the transport and tempo remain available. */
export function createSteps({ audio, readPlan, add }) {
  let steps = 16, bars = 1, bar = 0, swing = 0, style = 1
  let grid = new Float64Array(pads.length * steps)
  let refresh

  function open(marker) {
    if (refresh) return
    const ctx = audio.context()
    const rate = Math.min(48000, ctx.sampleRate)
    const panel = document.createElement('dialog')
    panel.id = 'drum-steps'
    panel.setAttribute('aria-label', 'Drum steps')
    panel.innerHTML = markup
    document.body.append(panel)
    const get = (name) => panel.querySelector('[data-' + name + ']')
    const worker = new Worker(new URL('./steps.js', import.meta.url), { type: 'module' })
    let bpm, sign, meter, samples, active, frame, column
    let running = true, busy = true, pending = false, fill = 0

    function stop() {
      if (!active) return
      const { source, gain } = active
      gain.gain.setTargetAtTime(0, ctx.currentTime, 0.002)
      source.stop(ctx.currentTime + 0.012)
      active = null
      highlight(-1)
    }

    function phase() {
      return active ? ((ctx.currentTime - active.start) / active.source.buffer.duration) % 1 : 0
    }

    function songPhase(position, duration) {
      const loops = (position - marker * 60 / bpm) / duration
      return loops - Math.floor(loops)
    }

    // Retain the transport position when swapping in the edited loop, even between song starts.
    function play(buffer) {
      const { playing, position } = audio.playhead()
      const offset = buffer.duration * (playing ? songPhase(position, buffer.duration) : phase())
      stop()
      const source = ctx.createBufferSource()
      const gain = ctx.createGain()
      source.buffer = buffer
      source.loop = true
      source.connect(gain).connect(ctx.destination)
      source.onended = () => gain.disconnect()
      const now = ctx.currentTime
      gain.gain.setValueAtTime(0, now).linearRampToValueAtTime(0.72, now + 0.004)
      source.start(now, offset)
      active = { source, gain, start: now - offset }
    }

    function highlight(index) {
      if (column === index) return
      column = index
      for (const cell of panel.querySelectorAll('.now')) cell.classList.remove('now')
      const at = Math.floor(index / steps)
      get('current').textContent = index < 0 ? '' : 'Playing bar ' + (at + 1)
      if (at === bar && document.documentElement.dataset.motion !== 'less') for (const cell of panel.querySelectorAll('[data-col="' + (index % steps) + '"]')) cell.classList.add('now')
    }

    function tick() {
      if (active) {
        const { playing, position } = audio.playhead()
        const buffer = active.source.buffer
        const delta = Math.abs(songPhase(position, buffer.duration) - phase())
        if (playing && Math.min(delta, 1 - delta) * buffer.duration > 0.04) play(buffer)
        const step = phase() * bars * steps
        const even = 2 * Math.floor(step / 2)
        highlight(even + Number(step >= even + 1 + swing))
      }
      frame = requestAnimationFrame(tick)
    }

    function bufferOf(data) {
      const buffer = ctx.createBuffer(1, data.length, rate)
      buffer.copyToChannel(data, 0)
      return buffer
    }

    function listen() {
      if (running && samples) play(bufferOf(samples))
    }

    // Hear a newly placed hit immediately, even near the end of a long loop.
    let tap
    function audition(row, velocity) {
      const single = new Float64Array(pads.length * 16)
      single[row * 16] = velocity
      worker.postMessage({ audition: true, steps: 16, bars: 1, meter: 4, bpm: 120, rate, swing: 0, grid: single, style: 0 })
    }

    // During a drag keep at most one outstanding render and one pending change.
    function request() {
      updateAdd()
      if (busy) { pending = true; return }
      busy = true
      pending = false
      worker.postMessage({ steps, bars, meter, bpm, rate, swing, grid, style: fill })
    }

    function updateAdd() {
      get('add').disabled = Boolean(fill) || !grid.some(Boolean)
    }

    worker.onmessage = ({ data }) => {
      if (data.audition) {
        if (!data.samples) return
        tap?.stop()
        tap = ctx.createBufferSource()
        tap.buffer = bufferOf(data.samples)
        tap.connect(ctx.destination)
        tap.start()
        return
      }
      busy = false
      if (data.names) {
        data.names.forEach((name, i) => get('style').add(new Option(name, i + 1)))
        get('style').value = style
        get('fill').disabled = false
        return request()
      }
      if (data.grid) {
        grid = data.grid
        draw()
      }
      if (data.grid || data.error) {
        fill = 0
        panel.querySelectorAll('.row,.scroll').forEach((part) => { part.inert = false })
      }
      if (pending) return request()
      samples = data.samples
      get('status').textContent = data.error || ''
      if (samples) listen()
      else stop()
      updateAdd()
    }
    worker.onerror = () => { get('status').textContent = 'Could not load the drums. Close and try again.' }

    function pad(row, col) {
      const index = row * bars * steps + bar * steps + col
      const button = document.createElement('button')
      button.dataset.col = col
      button.classList.toggle('shade', Math.floor(col / 4) % 2 === 0)
      function paint() {
        const level = Math.round(grid[index] * 100) + '%'
        button.style.setProperty('--level', level)
        button.setAttribute('aria-pressed', grid[index] > 0)
        button.title = pads[row] + ' step ' + (col + 1) + ' · ' + level
        button.setAttribute('aria-label', button.title)
      }
      function set(value) {
        if (grid[index] === value) return
        grid[index] = value
        paint()
        request()
      }
      button.onpointerdown = (event) => {
        if (event.button !== 0) return
        button.setPointerCapture(event.pointerId)
        const start = grid[index] || 0.8
        audition(row, start)
        set(start)
        button.onpointerup = () => { if (grid[index] !== start) audition(row, grid[index]) }
        button.onpointermove = (e) => {
          if (button.hasPointerCapture(e.pointerId)) set(Math.min(1, Math.max(0.05, start + (event.clientY - e.clientY) / 100)))
        }
      }
      button.oncontextmenu = (e) => { e.preventDefault(); set(0) }
      button.onclick = (e) => { if (e.detail === 0) set(grid[index] ? 0 : 0.8) }
      button.onkeydown = (e) => {
        if (e.key === 'Delete' || e.key === 'Backspace') set(0)
        else if (e.key === 'ArrowUp') set(Math.min(1, grid[index] + 0.05))
        else if (e.key === 'ArrowDown') set(Math.max(0, grid[index] - 0.05))
        else return
        e.preventDefault()
      }
      paint()
      return button
    }

    function draw() {
      column = null
      const tabs = get('tabs')
      tabs.replaceChildren()
      for (let i = 0; i < bars; i++) {
        const tab = document.createElement('button')
        tab.textContent = i + 1
        tab.setAttribute('aria-pressed', i === bar)
        tab.onclick = () => { bar = i; draw() }
        tabs.append(tab)
      }
      const table = get('grid')
      table.style.gridTemplateColumns = '80px repeat(' + steps + ',minmax(22px,1fr))'
      table.replaceChildren(document.createElement('b'))
      for (let col = 0; col < steps; col++) {
        const number = document.createElement('span')
        number.textContent = col + 1
        number.dataset.col = col
        table.append(number)
      }
      pads.forEach((name, row) => {
        const label = document.createElement('b')
        label.textContent = name
        table.append(label)
        for (let col = 0; col < steps; col++) table.append(pad(row, col))
      })
    }

    get('steps').value = steps
    get('bars').value = bars
    get('steps').onchange = get('bars').onchange = () => {
      const width = Number(get('steps').value), count = Number(get('bars').value)
      const next = new Float64Array(pads.length * width * count)
      for (let row = 0; row < pads.length; row++) {
        for (let i = 0; i < Math.min(bars, count) * steps; i++) {
          const dest = row * count * width + Math.floor(i * width / steps)
          next[dest] = Math.max(next[dest], grid[row * bars * steps + i])
        }
      }
      grid = next
      steps = width
      bars = count
      bar = Math.min(bar, bars - 1)
      draw()
      request()
    }
    get('swing').value = Math.round(swing * 100)
    get('percent').textContent = get('swing').value + '%'
    get('swing').oninput = (e) => {
      swing = Number(e.target.value) / 100
      get('percent').textContent = e.target.value + '%'
      request()
    }
    get('clear').onclick = () => {
      for (let row = 0; row < pads.length; row++) {
        const start = (row * bars + bar) * steps
        grid.fill(0, start, start + steps)
      }
      draw()
      request()
    }
    get('fill').disabled = true
    get('fill').onclick = () => {
      style = fill = Number(get('style').value)
      panel.querySelectorAll('.row,.scroll').forEach((part) => { part.inert = true })
      request()
    }
    get('play').onclick = () => {
      running = !running
      get('play').textContent = running ? 'Stop loop' : 'Play loop'
      if (running) listen()
      else stop()
    }
    get('add').onclick = () => {
      try {
        add({ steps, bars, meter, swing, grid })
        get('status').textContent = 'Added a note clip'
      } catch (error) {
        get('status').textContent = error.message
      }
    }
    refresh = () => {
      const plan = readPlan()
      if (plan[1] === bpm && plan[2] === sign) return
      bpm = plan[1]
      sign = plan[2]
      const { count, value, beats } = signatureOf(sign)
      meter = beats
      get('tempo').textContent = +bpm.toFixed(2) + ' BPM · ' + count + '/' + value
      request()
    }
    get('close').onclick = () => panel.close()
    panel.onkeydown = (e) => { if (e.key === 'Escape') panel.close() }
    panel.onclose = () => {
      refresh = null
      worker.terminate()
      tap?.stop()
      cancelAnimationFrame(frame)
      stop()
      panel.remove()
    }
    draw()
    panel.show()
    refresh()
    tick()
  }
  return { open, changed: () => refresh?.() }
}
