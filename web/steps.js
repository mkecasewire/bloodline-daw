// The page keeps the editable pattern. Add to song stores only the notes and their instrument.
import { loadLab } from './lab.js'
import { signatureOf } from './plugin-clock.js'
import { toEars } from './to-ears.js'
import { alloc, changesAt, instantiate, lend, mixPlan, pull } from './wasm.js'

const pads = ['Kick', 'Snare', 'Clap', 'Closed hat', 'Open hat', 'Low tom', 'High tom', 'Cymbal']

/** The signature at a beat of the song, as a plan has it. */
export function signAt(plan, beat) {
  let sign = plan[2]
  if (plan[14] <= 1) return sign
  // What the launcher does by itself would stand before the changes.
  if (plan[19]) plan = mixPlan(plan)
  const at = changesAt(plan)
  const from = at + 2 + plan[at] * 3
  for (let i = from; i < from + plan[at + 1] * 2 && plan[i] <= beat; i += 2) sign = plan[i + 1]
  return sign
}

/** The notes in each group of a bar, such as 3, 2 and 2, or none if every note of the bar is accented. */
export function groupsOf(sign) {
  const { count } = signatureOf(sign)
  const accents = Math.floor(sign / 8192)
  const starts = Array.from({ length: count }, (_, i) => i).filter((i) => !i || Math.floor(accents / 2 ** i) % 2)
  return accents && starts.length < count ? starts.map((start, i) => (starts[i + 1] ?? count) - start) : []
}

/** For each step of a bar the number of its group. Where a signature has none, four steps are one. */
export function stepGroups(sign, steps) {
  const each = steps / signatureOf(sign).count
  const groups = groupsOf(sign).flatMap((long, i) => Array(long * each).fill(i))
  return groups.length ? groups : Array.from({ length: steps }, (_, i) => Math.floor(i / 4))
}

/** The strengths of all pads for bars of another number of steps. Each old step covers `scale` new ones. */
export function reshape(grid, rows, from, to, scale) {
  const next = new Float64Array(rows * to.bars * to.steps)
  for (let row = 0; row < rows; row++) {
    for (let bar = 0; bar < Math.min(from.bars, to.bars); bar++) {
      for (let i = 0; i < from.steps; i++) {
        const step = Math.floor(i * scale)
        if (step >= to.steps) break
        const dest = (row * to.bars + bar) * to.steps + step
        next[dest] = Math.max(next[dest], grid[(row * from.bars + bar) * from.steps + i])
      }
    }
  }
  return next
}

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
    if (data.listed) {
      const text = new TextDecoder().decode(pull(x, Uint8Array, (ptr, n) => x.lab_step_styles(...data.listed, ptr, n)))
      self.postMessage({ styles: text.trimEnd().split('\n').map((line) => line.split('\t')) })
      return
    }
    try {
      const samples = render(x, data)
      self.postMessage({ samples, audition: data.audition, grid: data.style ? data.grid : null, steps: data.steps }, [samples.buffer])
    } catch (error) {
      self.postMessage({ error: error.message, audition: data.audition })
    }
  }
  self.postMessage({ ready: true })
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
#drum-steps .grid .start {margin-left:5px}
#drum-steps .grid span.start {font-weight:700; border-left:2px solid var(--text); border-radius:0}
#drum-steps .grid .now {box-shadow:inset 0 0 0 2px var(--outline),inset 0 0 0 3px var(--field)}
#drum-steps .grid span.now {background:var(--outline); color:var(--field)}
</style>
<header><strong>Drum steps</strong><output data-tempo></output>
<button class="end" data-play>Stop loop</button><button data-close>Close</button></header>
<div class="row">
  <label>Steps per bar <select data-steps></select></label>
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
  // `sixteenths` in a bar, and whether it has twice as many steps.
  let sixteenths = 16, fine = false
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
    let groups = []
    let bpm, sign, meter, samples, active, frame, column
    // Said until something is changed.
    let dropped = ''
    let running = true, ready = false, busy = true, pending = false, fill = 0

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
      source.connect(gain).connect(toEars(ctx))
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
    function request(news = '') {
      dropped = news
      updateAdd()
      if (busy) { pending = true; return }
      busy = true
      pending = false
      worker.postMessage({ steps, bars, meter, bpm, rate, swing, grid, style: fill })
    }

    function updateAdd() {
      get('add').disabled = Boolean(fill) || !grid.some(Boolean)
    }

    // The worker answers in turn, so a list on its way only holds back what is asked next.
    function askStyles() {
      if (!ready) return
      const { count, value } = signatureOf(sign)
      worker.postMessage({ listed: [count, value] })
    }

    function listStyles(rows) {
      const { count, value } = signatureOf(sign)
      const here = count + '/' + value
      const fits = document.createElement('optgroup'), others = document.createElement('optgroup')
      fits.label = 'In ' + here
      others.label = 'In other time signatures'
      for (const [number, meter, name] of rows) {
        if (meter === here) fits.append(new Option(name, +number + 1))
        else others.append(new Option(name + ' · ' + meter, +number + 1))
      }
      get('style').replaceChildren(...[fits, others].filter((group) => group.children.length))
      const chosen = fits.querySelector('[value="' + style + '"]') ?? fits.firstChild ?? others.firstChild
      style = Number(chosen.value)
      get('style').value = style
    }

    worker.onmessage = ({ data }) => {
      if (data.audition) {
        if (!data.samples) return
        tap?.stop()
        tap = ctx.createBufferSource()
        tap.buffer = bufferOf(data.samples)
        tap.connect(toEars(ctx))
        tap.start()
        return
      }
      busy = false
      if (data.ready) {
        ready = true
        askStyles()
        return
      }
      if (data.styles) {
        listStyles(data.styles)
        get('fill').disabled = false
        return request(dropped)
      }
      // The time signature may have changed since, and with it the length of a bar.
      if (data.grid && data.steps === steps) {
        grid = data.grid
        draw()
      } else if (data.grid) dropped = 'The time signature changed, so the style was not filled in. Start from a style again.'
      if (data.grid || data.error) {
        fill = 0
        panel.querySelectorAll('.row,.scroll').forEach((part) => { part.inert = false })
      }
      if (pending) return request(dropped)
      samples = data.samples
      get('status').textContent = data.error || dropped
      if (samples) listen()
      else stop()
      updateAdd()
    }
    worker.onerror = () => { get('status').textContent = 'Could not load the drums. Close and try again.' }

    function pad(row, col) {
      const index = row * bars * steps + bar * steps + col
      const button = document.createElement('button')
      button.dataset.col = col
      button.classList.toggle('shade', groups[col] % 2 === 0)
      button.classList.toggle('start', startsGroup(col))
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

    // Only the groups of a signature that has some are marked.
    const startsGroup = (col) => col > 0 && groupsOf(sign).length > 1 && groups[col] !== groups[col - 1]

    function draw() {
      column = null
      groups = stepGroups(sign, steps)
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
        number.classList.toggle('start', startsGroup(col))
        table.append(number)
      }
      pads.forEach((name, row) => {
        const label = document.createElement('b')
        label.textContent = name
        table.append(label)
        for (let col = 0; col < steps; col++) table.append(pad(row, col))
      })
    }

    // Keeps every hit on its place in its bar; what lies behind a shorter bar goes.
    function resize(count, finer) {
      const width = sixteenths * (finer ? 2 : 1)
      const scale = finer === fine ? 1 : finer ? 2 : 0.5
      grid = reshape(grid, pads.length, { steps, bars }, { steps: width, bars: count }, scale)
      fine = finer
      steps = width
      bars = count
      bar = Math.min(bar, bars - 1)
    }

    get('bars').value = bars
    get('steps').onchange = get('bars').onchange = () => {
      resize(Number(get('bars').value), get('steps').selectedIndex === 1)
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
      const next = signAt(plan, marker)
      if (plan[1] === bpm && next === sign) return
      const turned = next !== sign
      bpm = plan[1]
      sign = next
      const { count, value, beats } = signatureOf(sign)
      meter = beats
      const parts = groupsOf(sign)
      get('tempo').textContent = +bpm.toFixed(2) + ' BPM · ' + count + '/' + value + (parts.length > 1 ? ' · ' + parts.join('+') : '')
      if (turned) {
        sixteenths = meter * 4
        resize(bars, fine)
        get('steps').replaceChildren(...[1, 2].map((times) => new Option(sixteenths * times)))
        get('steps').selectedIndex = Number(fine)
        draw()
        askStyles()
      }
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
    refresh()
    panel.show()
    tick()
  }
  return { open, changed: () => refresh?.() }
}
