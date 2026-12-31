import { createAppearance } from '../appearance.js'
import { unpackProject } from '../bundle.js'
import { openSettings } from '../settings.js'
import { instantiateLarge, lend, pull, mixPlan, planMaterial, planSeconds } from '../wasm.js'
import { address, checkAudio, checkSize, download } from './source.js'
import { output } from './sound.js'

const byId = (id) => document.getElementById(id)
const play = byId('play')
const seek = byId('position')
const picker = byId('picker')
const canvas = byId('wave')
const status = byId('status')
const text = new TextEncoder()
// The page looks as the person chose in the app, and follows a change of the computer's theme.
let redraw = () => {}
createAppearance({ settings: openSettings(), root: document.documentElement, media: (query) => matchMedia(query), onChange: () => redraw() })

function clock(seconds) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}

// Show the arrangement's source peaks, before track levels and mutes.
// Each pair is the signed minimum and maximum of 256 frames.
function overview({ project, samples }, seconds) {
  const bins = new Float32Array(300)
  const unit = seconds / bins.length
  const bySample = new Map()
  for (const { id, rate, peaks } of samples) {
    // Reduce once per sample so repeating a long clip never rescans its full waveform.
    const bytes = atob(peaks)
    const step = Math.max(1, Math.floor(unit * rate / 256))
    const levels = new Uint8Array(Math.ceil(bytes.length / (step * 2)))
    for (let i = 0; i < bytes.length; i++) {
      const byte = bytes.charCodeAt(i)
      const index = Math.floor(i / (step * 2))
      levels[index] = Math.max(levels[index], byte > 127 ? 256 - byte : byte)
    }
    bySample.set(id, { levels, scale: rate / (step * 256) })
  }
  for (const clip of project.clips) {
    const { levels, scale } = bySample.get(clip.sample)
    const start = clip.start * 60 / project.bpm
    const end = Math.min(bins.length, Math.ceil((start + clip.dur) / unit))
    for (let i = Math.floor(start / unit); i < end; i++) {
      const from = clip.offset + Math.max(0, i * unit - start)
      const to = clip.offset + Math.min(clip.dur, (i + 1) * unit - start)
      for (let j = Math.floor(from * scale); j < to * scale && j < levels.length; j++) {
        bins[i] = Math.max(bins[i], levels[j])
      }
    }
  }
  const scale = canvas.height / Math.max(1, ...bins)
  const width = canvas.width / bins.length
  const ctx = canvas.getContext('2d')
  const look = getComputedStyle(document.documentElement)
  return (fraction) => {
    const [played, rest, cursorInk] = ['--signal', '--off-text', '--outline'].map((name) => look.getPropertyValue(name))
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const cursor = fraction * canvas.width
    for (let i = 0; i < bins.length; i++) {
      const height = Math.max(3, bins[i] * scale)
      ctx.fillStyle = i * width < cursor ? played : rest
      ctx.fillRect(i * width, (canvas.height - height) / 2, width - 1, height)
    }
    ctx.fillStyle = cursorInk
    ctx.fillRect(Math.min(canvas.width - 6, cursor), 0, 6, canvas.height)
  }
}

function trackControls(track, change) {
  const row = byId('row').content.firstElementChild.cloneNode(true)
  row.setAttribute('aria-label', track.name)
  row.querySelector('bdi').textContent = track.name
  const [mute, solo] = row.querySelectorAll('button')
  solo.disabled = track.kind === 2 // Returns always receive sends unless muted.
  for (const [button, key] of [[mute, 'mute'], [solo, 'solo']]) {
    button.setAttribute('aria-pressed', track[key])
    button.onclick = () => {
      track[key] = !track[key]
      button.setAttribute('aria-pressed', track[key])
      change()
    }
  }
  const level = row.querySelector('input')
  level.value = Math.round(track.gain * 100)
  function label() {
    const value = level.value + '%'
    row.querySelector('span').textContent = value
    level.setAttribute('aria-valuetext', value)
  }
  label()
  level.oninput = () => {
    track.gain = level.valueAsNumber / 100
    label()
    change()
  }
  return row
}

// Only session builds plans. A fresh, import-free instance has no editor storage or host effects.
async function listen({ json, samples }, signal) {
  if (json.byteLength > 8 * 1024 * 1024) throw Error('The project description exceeds 8 MiB.')
  const response = await fetch('../app.wasm', { signal })
  if (!response.ok) throw Error('Could not load the project reader.')
  const x = await instantiateLarge(await WebAssembly.compile(await response.arrayBuffer()))
  signal.throwIfAborted()
  const handle = x.open_surface(800, 600, 0)
  let sound
  let ready = false
  let frame = 0
  signal.addEventListener('abort', () => {
    cancelAnimationFrame(frame)
    sound?.close()
    x.close_surface(handle)
    play.onclick = seek.oninput = null
    byId('tracks').replaceChildren()
  }, { once: true })

  function load(bytes) {
    if (!lend(x, [bytes], (p, n) => x.app_load(handle, p, n))) throw Error('The project could not be read.')
  }
  function plan(material) {
    return mixPlan(pull(x, Float64Array, (p, n) => x.app_plan(handle, material, p, n)))
  }
  load(json)
  const saved = pull(x, Uint8Array, (p, n) => x.app_save(handle, p, n))
  const file = JSON.parse(new TextDecoder().decode(saved))
  checkAudio(file.samples, samples)
  const whole = plan(0)
  const seconds = planSeconds(whole)
  if (!seconds) throw Error('There are no audio clips to play.')
  const draw = overview(file, seconds)
  const fail = (message) => { if (!signal.aborted) report(message) }

  let material = 0
  function mix() {
    const words = plan(material)
    sound.mix(words)
    material = planMaterial(words)
  }
  function change() {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      try {
        load(text.encode(JSON.stringify(file)))
        if (ready) mix()
      } catch (error) {
        fail(error.message)
      }
    })
  }

  let at = 0
  let playing = false
  function state({ position, playing: active }) {
    at = Math.min(seconds, position)
    if (active && at >= seconds) sound.command('stop')
    playing = active && at < seconds
    play.setAttribute('aria-label', playing ? 'Pause' : 'Play')
    byId('icon').setAttribute('d', playing ? 'M5 4h5v16H5zM14 4h5v16h-5z' : 'M6 3v18l15-9z')
    seek.value = at
    seek.setAttribute('aria-valuetext', clock(at) + ' of ' + clock(seconds))
    byId('elapsed').textContent = clock(at)
    draw(at / seconds)
  }

  byId('title').textContent = file.project.name
  byId('tracks').replaceChildren(...file.project.tracks.map((track) => trackControls(track, change)))
  byId('duration').textContent = clock(seconds)
  seek.max = seconds
  seek.step = Math.min(0.1, seconds / 100)
  seek.oninput = () => {
    state({ position: seek.valueAsNumber, playing })
    if (ready) sound.command('seek', at)
  }
  play.onclick = async () => {
    try {
      if (!ready) {
        if (sound) return
        status.textContent = 'Preparing audio…'
        sound = output(state, fail)
        await sound.prepare(whole, samples)
        if (signal.aborted) return
        ready = true
        mix()
        status.textContent = ''
      }
      sound.command(playing ? 'stop' : 'play', at >= seconds ? 0 : at)
    } catch (error) {
      fail(error.message)
    }
  }
  redraw = () => draw(at / seconds)
  state({ position: 0, playing: false })
  byId('empty').hidden = true
  byId('song').hidden = false
  status.textContent = ''
}

let current
function report(message) {
  current?.abort()
  byId('song').hidden = true
  byId('empty').hidden = false
  status.textContent = message
}

async function open(source) {
  report('Opening project…')
  current = new AbortController()
  const { signal } = current
  try {
    const blob = typeof source === 'string' ? await download(address(source, location.href), signal) : source
    checkSize(blob.size)
    const archive = await unpackProject(blob)
    if (!signal.aborted) await listen(archive, signal)
  } catch (error) {
    if (!signal.aborted) report(error.message)
  }
}

byId('open').onclick = () => picker.click()
picker.onchange = () => {
  if (picker.files.length) open(picker.files[0])
  picker.value = ''
}
document.ondragover = (event) => event.preventDefault()
document.ondrop = (event) => {
  event.preventDefault()
  const file = event.dataTransfer.files[0]
  if (file) open(file)
}
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) report('')
  else if (play.getAttribute('aria-label') === 'Pause') play.click()
})
const file = new URL(location.href).searchParams.get('file')
if (file) open(file)
