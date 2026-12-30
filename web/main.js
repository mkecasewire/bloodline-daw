// Connects app.wasm to the browser. See "Host glue" in docs/architecture.md.
import { createAudio, loadEngine } from './audio.js'
import { start } from './blood-ui/host.js'
import { findInFolder, findInList, unpackSet } from './live-set.js'
import { createRecorder, startTake } from './recorder.js'
import { openStore } from './store.js'
import { breathe, chunks, drainEffects, lend, planBpm, pull } from './wasm.js'

const EFFECT = { play: 1, stop: 2, seek: 3, chooseFiles: 4, exportWav: 5, demo: 6, newProject: 7, input: 8, record: 9, chooseLiveSet: 11, chooseAudioFolder: 12, buildLiveSet: 13, preview: 20, stopPreview: 21, previewVolume: 22, dropFile: 23, chooseInput: 85, countIn: 86, measureDelay: 87 }
const DEMO_LOOPS = ['Drums', 'Bass', 'Chords', 'Lead']
// The tempo of the arrangement `app_demo` makes.
const DEMO_BPM = 112
const SAVE_DELAY_MS = 500
const LINE_PIXELS = 24

const surface = document.getElementById('surface')
const overlay = document.getElementById('drop')
const notice = document.getElementById('error')
const picker = document.getElementById('files')
const setPicker = document.getElementById('live-set')
const folderPicker = document.getElementById('audio-folder')

let ui = null
let revision = 0n
let planFrame = 0
let saveTimer = 0
let jobs = Promise.resolve()

const lines = new Set()
function show(text) {
  lines.add(text)
  drawNotice()
}
function drawNotice() {
  notice.textContent = [...lines].join('\n')
  notice.hidden = !lines.size
}
/** Shows what the host is busy with in the app's status bar; empty clears it. */
function status(text) {
  const { exports, handle } = ui
  lend(exports, [new TextEncoder().encode(text)], (ptr, length) => exports.app_notice(handle, ptr, length))
  ui.wake()
}

// The numbers of `app_host_state`.
const SAVE = { saved: 0, saving: 1, failed: 2 }
let saveState = SAVE.saved
function sendHostState(save = saveState) {
  saveState = save
  if (!ui) return
  ui.exports.app_host_state(ui.handle, save, audio.running() ? 1 : 0, audio.sampleRate())
  ui.wake()
}

document.getElementById('dismiss').addEventListener('click', () => {
  lines.clear()
  drawNotice()
})

const store = await openStore(show)
const audio = createAudio({ store, readPlan, onState, onPreview, onSound: () => sendHostState(), report: show })
// Added before the UI host's own listener, which closes the app when the page goes away.
addEventListener('pagehide', saveNow)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveNow()
  else audio.resume()
})
for (const type of ['pointerdown', 'pointerup', 'keydown']) addEventListener(type, audio.gesture, { capture: true })

const saved = await store.project().catch((error) => {
  store.protect()
  show(`The saved project could not be read: ${error.message}. Changes are not saved until you start a new project.`)
})
try {
  const opened = await start({ wasmUrl: './app.wasm', onFrame })
  if (saved && !lend(opened.exports, [saved], (ptr, length) => opened.exports.app_load(opened.handle, ptr, length))) {
    store.protect()
    show('The saved project could not be opened. It is kept, but changes are not saved until you start a new project.')
  }
  ui = opened
  sendHostState(store.writable() ? SAVE.saved : SAVE.failed)
} catch (error) {
  show(`Bloodline could not start: ${error.message}`)
}

/** Runs after every step of the interface. */
function onFrame() {
  if (!ui) return
  try {
    update()
  } catch (error) {
    show(`Something went wrong: ${error.message}`)
  }
}

function onPreview(id, seconds, playing) {
  ui.exports.app_preview_state(ui.handle, id, seconds, playing)
  ui.wake()
}

function update() {
  audio.preview.select(ui.exports.app_preview_sample(ui.handle))
  for (const [effect, argument] of drainEffects(ui.exports, ui.handle)) perform(effect, argument)
  const now = ui.exports.app_revision(ui.handle)
  if (now === revision) return
  revision = now
  // The engine crossfades from plan to plan, so it gets at most one per frame.
  planFrame ||= requestAnimationFrame(() => {
    planFrame = 0
    audio.planChanged()
  })
  clearTimeout(saveTimer)
  saveTimer = setTimeout(saveNow, SAVE_DELAY_MS)
  sendHostState(SAVE.saving)
}

function perform(effect, argument) {
  switch (effect) {
    case EFFECT.preview:
      return audio.preview.play()
    case EFFECT.stopPreview:
      return audio.preview.stop()
    case EFFECT.previewVolume:
      return audio.preview.volume(argument)
    case EFFECT.dropFile:
      return audio.dropSample(argument)
    case EFFECT.play:
      return audio.play(argument)
    case EFFECT.stop:
      audio.stop()
      return keepTake()
    case EFFECT.input:
      return openInput(argument)
    case EFFECT.chooseInput:
      return rememberInput({ id: inputs[argument]?.id })
    case EFFECT.countIn:
      return void (countIn = argument)
    case EFFECT.record:
      return record(argument)
    case EFFECT.measureDelay:
      return measureDelay()
    case EFFECT.seek:
      return audio.seek(argument)
    case EFFECT.chooseFiles:
      return picker.click()
    case EFFECT.exportWav: {
      const plan = readPlan()
      return enqueue(() => exportWav(plan))
    }
    case EFFECT.demo:
      return enqueue(loadDemo)
    case EFFECT.chooseLiveSet:
      return setPicker.click()
    case EFFECT.chooseAudioFolder:
      return chooseAudioFolder()
    case EFFECT.buildLiveSet:
      return enqueue(buildLiveSet)
    case EFFECT.newProject:
      audio.dropSamples()
      return store.clear()
  }
}

/** Imports, exports and the demo take a while and run one after another. */
function enqueue(job) {
  jobs = jobs.then(job).catch((error) => show(error.message))
}

function readPlan(material = 0) {
  const { exports, handle } = ui
  return pull(exports, Float64Array, (ptr, length) => exports.app_plan(handle, material, ptr, length))
}

function saveNow() {
  if (!saveTimer) return
  clearTimeout(saveTimer)
  saveTimer = 0
  const { exports, handle } = ui
  const json = pull(exports, Uint8Array, (ptr, length) => exports.app_save(handle, ptr, length))
  // Empty when the app is already closed.
  if (!json.length) return
  store.saveProject(json).then((ok) => {
    // A newer change is still waiting to be saved.
    if (!saveTimer) sendHostState(ok ? SAVE.saved : SAVE.failed)
  })
}

function onState({ position, playing, peaks }) {
  if (!ui) return
  const { exports, handle } = ui
  exports.app_transport(handle, position, playing)
  lend(exports, [peaks], (ptr, length) => exports.app_meters(handle, ptr, length))
  ui.wake()
}

/** Hands audio to the app and returns its sample id. The app keeps only the waveform. */
async function importSample(name, { rate, channels }) {
  const { exports, handle } = ui
  const id = lend(exports, [new TextEncoder().encode(name)], (ptr, length) =>
    exports.app_import_begin(handle, ptr, length, rate, channels.length, channels[0].length),
  )
  if (!id) throw Error('it is empty or too short, or the project is full')
  try {
    for (const { parts } of chunks(channels)) {
      // Mono goes in twice, so both slices always have the same length.
      const fed = lend(exports, [parts[0], parts[1] ?? parts[0]], (left, n, right, m) =>
        exports.app_import_feed(handle, id, left, n, right, m),
      )
      if (!fed) throw Error('the import was interrupted')
      await breathe()
    }
  } catch (error) {
    exports.app_import_cancel(handle, id)
    throw error
  }
  return id
}

/** Imports files and places them at a point of the surface; a negative x means at the playhead. */
async function importFiles(files, x, y) {
  for (const file of files) {
    const progress = `Importing ${file.name}…`
    status(progress)
    try {
      const sample = await audio.decode(file).catch(() => {
        throw Error('the browser cannot read this kind of file')
      })
      const name = file.name.replace(/\.[^.]+$/, '') || file.name
      const [id, bpm] = await Promise.all([importSample(name, sample), findTempo(sample)])
      if (bpm) ui.exports.app_import_tempo(ui.handle, id, bpm)
      // Before the app adds its own message about the tempo.
      status('')
      if (!ui.exports.app_import_end(ui.handle, id, x, y)) {
        ui.exports.app_import_cancel(ui.handle, id)
        throw Error('there is no room for it in the project')
      }
      store.putSample(id, sample)
      ui.wake()
    } catch (error) {
      status('')
      show(`${file.name} was not imported: ${error.message}.`)
    }
  }
}

// Recording. The recorder is made when a track is armed for the first time.
const INPUT = { closed: 0, open: 1, refused: 2 }
// What `EFFECT.input` asks for: nothing, one channel, or both.
const CHANNELS = [null, 1, 2, 'stereo']
const INPUT_KEY = 'bloodline.input'
let recorder = null
let inputs = []
// The name of the open input. Measured delays are kept by it.
let inputName = ''
let inputRequest = 0
let countIn = 4
let take = null

/** The input used last and the measured delays by name. They belong to this computer, not to the project. */
function inputSettings() {
  try {
    return { id: '', delays: {}, ...JSON.parse(localStorage.getItem(INPUT_KEY)) }
  } catch {
    return { id: '', delays: {} }
  }
}

function rememberInput(change) {
  try {
    localStorage.setItem(INPUT_KEY, JSON.stringify({ ...inputSettings(), ...change }))
  } catch (error) {
    console.warn('The input is not remembered.', error)
  }
}

function inputState(state) {
  ui.exports.app_input(ui.handle, state)
  ui.wake()
}

function onLevel(peaks) {
  // Empty once the input is closed.
  if (peaks.length) ui.exports.app_input_level(ui.handle, Math.max(...peaks))
  else ui.exports.app_input(ui.handle, INPUT.closed)
  ui.wake()
}

function onRecordingProblem(text, ended) {
  show(text)
  if (!ended) return
  audio.stop()
  keepTake()
}

/** Opens the chosen input, or closes it for 0. */
async function openInput(channels) {
  const mine = ++inputRequest
  if (!channels) return recorder?.close()
  let state = INPUT.refused
  try {
    recorder ??= createRecorder({ context: audio.context(), onLevel, onProblem: onRecordingProblem })
    const { label } = await recorder.open(inputSettings().id, CHANNELS[channels])
    inputName = label
    state = INPUT.open
  } catch (error) {
    // A newer request, or closing, ended this one.
    if (mine === inputRequest) show(error.message)
  }
  // Browsers tell the names only once an input has been opened.
  const found = (await recorder?.inputs().catch(() => null)) ?? []
  if (mine !== inputRequest) return
  inputs = found
  const { id } = inputSettings()
  const used = inputs.findIndex((one) => (state === INPUT.open ? one.label === inputName : one.id === id))
  const names = new TextEncoder().encode(inputs.map((one) => one.label.replaceAll('\n', ' ')).join('\n'))
  lend(ui.exports, [names], (ptr, length) => ui.exports.app_inputs(ui.handle, ptr, length, Math.max(0, used)))
  inputState(state)
}

/** Seconds from playing a sound to having it recorded: measured, or else what the browser says. */
const recordingDelay = () => inputSettings().delays[inputName] ?? recorder.latency().total

async function measureDelay() {
  status('Measuring the delay…')
  try {
    const delay = await recorder.measureLatency()
    rememberInput({ delays: { ...inputSettings().delays, [inputName]: delay } })
    status(`The delay is ${(delay * 1000).toFixed(1)} ms. New recordings are moved back by that much.`)
  } catch (error) {
    status('')
    show(error.message)
  }
}

function record(at) {
  try {
    take = startTake(recorder, audio.sampleRate(), () => audio.count(at, countIn), recordingDelay)
  } catch (error) {
    show(error.message)
    return endTake(0, 0)
  }
  take.started.catch((error) => {
    show(error.message)
    audio.stop()
    keepTake()
  })
}

function endTake(id, offset) {
  take = null
  const placed = ui.exports.app_take(ui.handle, id, offset, 0, 1)
  ui.wake()
  return placed
}

/** Hands the recording to the app. Does nothing if there is none, or if it is already on its way. */
async function keepTake() {
  if (!take || take.keeping) return
  const mine = take
  mine.keeping = true
  let recording
  try {
    recording = await mine.stop()
  } catch (error) {
    // Out of memory. The recorder still has everything, and Stop tries again.
    mine.keeping = false
    return show(error.message)
  }
  const { rate, channels, offset } = recording
  // Stopped during the count-in.
  if (channels[0].length <= offset * rate) return endTake(0, 0)
  try {
    const id = await importSample(`Recording ${new Date().toLocaleTimeString()}`, { rate, channels })
    if (!endTake(id, offset)) show('The recording did not fit on the track. You find it under Project audio.')
    store.putSample(id, { rate, channels })
  } catch (error) {
    endTake(0, 0)
    show(`The recording was not kept: ${error.message}.`)
  }
}

async function loadDemo() {
  const progress = 'Making the demo song…'
  status(progress)
  const { exports, handle } = ui
  const ids = []
  try {
    const rate = audio.sampleRate()
    const loops = await synthesise(rate)
    for (const [i, channels] of loops.entries()) ids.push(await importSample(DEMO_LOOPS[i], { rate, channels }))
    if (!lend(exports, [Uint32Array.from(ids)], (ptr, length) => exports.app_demo(handle, ptr, length))) {
      throw Error('the app refused it')
    }
    loops.forEach((channels, i) => store.putSample(ids[i], { rate, channels }))
    const bpm = planBpm(readPlan())
    if (bpm !== DEMO_BPM) show(`The demo song is at ${bpm} bpm but its loops are made for ${DEMO_BPM}.`)
    ui.wake()
  } catch (error) {
    for (const id of ids) exports.app_import_cancel(handle, id)
    throw Error(`The demo song did not load: ${error.message}.`)
  } finally {
    status('')
  }
}

// The Live set being imported: `needs` is what `app_live_needs` says, `found` maps the number of a file to the file.
let liveSet = null

async function openLiveSet(file) {
  status(`Reading ${file.name}…`)
  const { exports, handle } = ui
  let opened = false
  try {
    const xml = await unpackSet(file)
    const name = new TextEncoder().encode(file.name.replace(/\.als$/i, ''))
    status('')
    opened = !!lend(exports, [name, xml], (...slices) => exports.app_live_open(handle, ...slices))
  } catch (error) {
    status('')
    throw Error(`${file.name} was not imported: ${error.message}.`)
  }
  // The app says what is wrong with a set it refuses.
  if (opened) {
    const json = pull(exports, Uint8Array, (ptr, length) => exports.app_live_needs(handle, ptr, length))
    liveSet = { needs: JSON.parse(new TextDecoder().decode(json)), found: new Map() }
  }
  ui.wake()
}

/** Asks for the folder with the set's audio. A page cannot open the paths in the set by itself. */
async function chooseAudioFolder() {
  if (!window.showDirectoryPicker) return folderPicker.click()
  try {
    const folder = await window.showDirectoryPicker({ id: 'live-audio' })
    enqueue(() => findAudio((files) => findInFolder(folder, files)))
  } catch (error) {
    // Closing the browser's dialog is not a problem.
    if (error.name !== 'AbortError') show(`The folder could not be opened: ${error.message}.`)
  }
}

/** Looks for the files still missing. `search` takes them and returns a file or undefined for each. */
async function findAudio(search) {
  const { needs, found } = liveSet
  const missing = needs.files.map((_, i) => i).filter((i) => !found.has(i))
  status('Looking for the audio files…')
  try {
    const files = await search(missing.map((i) => needs.files[i]))
    files.forEach((file, n) => file && found.set(missing[n], file))
    if (!files.some(Boolean)) show('None of the missing audio files are in that folder.')
  } finally {
    status('')
  }
  const flags = Uint8Array.from(needs.files, (_, i) => (found.has(i) ? 1 : 0))
  lend(ui.exports, [flags], (ptr, length) => ui.exports.app_live_found(ui.handle, ptr, length))
  ui.wake()
}

/** Decodes and converts the audio that was found, then replaces the project with the set. */
async function buildLiveSet() {
  const { exports, handle } = ui
  const { needs, found } = liveSet
  const ids = new Uint32Array(needs.sources.length)
  const samples = new Map()
  const worker = new URL('./warp-worker.js', import.meta.url)
  try {
    const wasm = await loadEngine()
    let count = 0
    for (const [index, file] of found) {
      status(`Importing ${file.name} (${++count} of ${found.size})…`)
      try {
        // The file may have moved since it was found.
        const bytes = await file.arrayBuffer().catch(() => {
          throw Error('it can no longer be opened')
        })
        const sample = await audio.decode(new Blob([bytes])).catch(() => {
          throw Error('the browser cannot read this kind of file')
        })
        for (const [i, source] of needs.sources.entries()) {
          if (source.file !== index) continue
          const played = source.map.length ? { rate: sample.rate, channels: await ask(worker, { wasm, source, sample }) } : sample
          ids[i] = await importSample(file.name.replace(/\.[^.]+$/, '') || file.name, played)
          samples.set(ids[i], played)
        }
      } catch (error) {
        show(`${file.name} was not imported: ${error.message}.`)
      }
    }
    if (!lend(exports, [ids], (ptr, length) => exports.app_live_build(handle, ptr, length))) {
      throw Error('The Live set was not imported: it does not fit in a project.')
    }
    for (const [id, sample] of samples) store.putSample(id, sample)
    ui.wake()
  } catch (error) {
    for (const id of samples.keys()) exports.app_import_cancel(handle, id)
    throw error
  } finally {
    status('')
  }
}

async function synthesise(rate) {
  const wasm = await loadEngine()
  const url = new URL('./demo-worker.js', import.meta.url)
  return ask(url, { wasm, count: DEMO_LOOPS.length, bpm: DEMO_BPM, rate })
}

/** The tempo of decoded audio, or 0. An import never fails for lack of one. */
async function findTempo({ rate, channels }) {
  try {
    // Two minutes from the middle tell as much as a whole recording, and are quicker to copy.
    const most = 120 * rate
    const from = Math.max(0, Math.floor((channels[0].length - most) / 2))
    const parts = channels.map((data) => data.slice(from, from + most))
    const wasm = await loadEngine()
    const url = new URL('./tempo-worker.js', import.meta.url)
    return await ask(url, { wasm, channels: parts, rate }, parts.map((data) => data.buffer))
  } catch (error) {
    console.warn('The tempo was not recognised.', error)
    return 0
  }
}

/** Starts a worker for one question and returns its answer. */
async function ask(url, question, transfer = []) {
  const worker = new Worker(url, { type: 'module' })
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => resolve(data)
      worker.onerror = (event) => reject(Error(event.message?.replace(/^Uncaught Error: /, '') || 'a background task failed'))
      worker.postMessage(question, transfer)
    })
  } finally {
    worker.terminate()
  }
}

async function exportWav(plan) {
  const progress = 'Exporting the mix…'
  status(progress)
  try {
    const { wav, peak, missing } = await audio.bounce(plan)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(wav)
    link.download = 'Bloodline mix.wav'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
    if (peak > 1) {
      const over = (20 * Math.log10(peak)).toFixed(1)
      show(`The mix was ${over} dB too loud, so the exported file was turned down by that much to avoid distortion.`)
    }
    if (missing) show(`${missing} audio files are missing from storage and are silent in the export.`)
  } finally {
    status('')
  }
}

picker.addEventListener('change', () => {
  const files = [...picker.files]
  picker.value = ''
  enqueue(() => importFiles(files, -1, -1))
})

setPicker.addEventListener('change', () => {
  const [file] = setPicker.files
  setPicker.value = ''
  if (file) enqueue(() => openLiveSet(file))
})

folderPicker.addEventListener('change', () => {
  const files = [...folderPicker.files]
  folderPicker.value = ''
  enqueue(() => findAudio((wanted) => findInList(files, wanted)))
})

/** A pointer position in the surface's own coordinates. */
function surfacePoint(event) {
  const box = surface.getBoundingClientRect()
  return [event.clientX - box.left, event.clientY - box.top]
}

const bringsFiles = (event) => event.dataTransfer?.types.includes('Files')
addEventListener('dragover', (event) => {
  if (!bringsFiles(event)) return
  event.preventDefault()
  event.dataTransfer.dropEffect = ui ? 'copy' : 'none'
  overlay.hidden = !ui
})
addEventListener('dragleave', (event) => {
  // Null only when the pointer leaves the window, not when it crosses elements.
  if (!event.relatedTarget) overlay.hidden = true
})
addEventListener('drop', (event) => {
  if (!bringsFiles(event)) return
  event.preventDefault()
  overlay.hidden = true
  const files = [...event.dataTransfer.files]
  const point = surfacePoint(event)
  if (!ui) return
  const set = files.find((file) => /\.als$/i.test(file.name))
  enqueue(() => (set ? openLiveSet(set) : importFiles(files, ...point)))
})

// Captured on the window, so the app decides before the UI host scrolls or the browser zooms.
addEventListener(
  'wheel',
  (event) => {
    if (!ui || !surface.contains(event.target)) return
    const unit = event.deltaMode === 1 ? LINE_PIXELS : event.deltaMode === 2 ? surface.clientHeight : 1
    // The bits of `ui.engine.mac_mods`.
    const mods = event.metaKey | (event.shiftKey << 1) | (event.altKey << 2) | (event.ctrlKey << 3)
    const [x, y] = surfacePoint(event)
    if (!ui.exports.app_wheel(ui.handle, x, y, event.deltaX * unit, event.deltaY * unit, mods)) return
    event.preventDefault()
    event.stopPropagation()
    ui.wake()
  },
  { capture: true, passive: false },
)
