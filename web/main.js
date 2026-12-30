// Connects app.wasm to the browser. See "Host glue" in docs/architecture.md.
import { createAudio, loadEngine } from './audio.js'
import { start } from './blood-ui/host.js'
import { Engine } from './engine.js'
import { packProject, unpackProject } from './bundle.js'
import { connectClipJobs } from './clip-job.js'
import { registerEdits } from './edits-worker.js'
import { addTracks, packTracks, unpackTracks } from './exchange.js'
import { available, encode } from './encode.js'
import { createGuide } from './help.js'
import { createIdeas } from './ideas.js'
import { createLivePlay } from './live-play.js'
import { findInFolder, findInList, unpackSet } from './live-set.js'
import { createFinish } from './master.js'
import { createOutput } from './output.js'
import { createPlugins } from './plugins.js'
import { createPluginTracks } from './plugin-tracks.js'
import { createRecorder, startTake } from './recorder.js'
import { openRenders } from './render-store.js'
import { openSettings } from './settings.js'
import { openStore, savedSampleIds } from './store.js'
import { openTuner } from './tuner-panel.js'
import { breathe, chunks, drainEffects, lend, planBpm, planSamples, pull } from './wasm.js'
import { exportFilename, loadExportPrefs, saveExportPrefs } from './wav.js'

const EFFECT = {
  play: 1,
  stop: 2,
  seek: 3,
  chooseFiles: 4,
  exportAudio: 5,
  demo: 6,
  newProject: 7,
  input: 8,
  record: 9,
  chooseLiveSet: 11,
  chooseAudioFolder: 12,
  buildLiveSet: 13,
  measure: 14,
  measureFile: 15,
  cancelExport: 16,
  preview: 20,
  stopPreview: 21,
  previewVolume: 22,
  dropFile: 23,
  saveFile: 24,
  chooseFile: 25,
  openFile: 26,
  preferences: 40,
  allowOutputs: 41,
  useOutput: 42,
  keepStorage: 43,
  findCompanion: 44,
  showCode: 45,
  enterCode: 46,
  scanPlugins: 47,
  pluginWindow: 48,
  hearIdea: 55,
  stopIdea: 56,
  addIdea: 57,
  chooseInput: 85,
  countIn: 86,
  measureDelay: 87,
  tuner: 90,
  trimClip: 100,
  guide: 136,
  chooseMidi: 138,
  saveMidi: 139,
  finish: 148,
  listenFinished: 149,
  finishedFile: 150,
  trackFile: 144,
  tryTracks: 145,
  addTracks: 146,
  useKeys: 169,
  useMidi: 170,
}
// The setting that says MIDI keyboards were asked for.
const MIDI_KEY = 'midiKeyboard'
const DEMO_LOOPS = ['Drums', 'Bass', 'Chords', 'Lead']
// The tempo of the arrangement `app_demo` makes.
const DEMO_BPM = 112
const SAVE_DELAY_MS = 500
const LINE_PIXELS = 24
// The 24-bit stereo files `bounce` makes, and the most frames `bl_measure_audio` takes.
const WAV_HEADER = 44
const WAV_FRAME = 6
const MEASURE_FRAMES = 4096
// Read in larger pieces, because the page draws between them.
const READ_BYTES = 16 * MEASURE_FRAMES * WAV_FRAME
// The limit of `midi.read`.
const MAX_MIDI_BYTES = 32_000_000
const isMidi = (file) => /\.midi?$/i.test(file.name)
// What `saveMidi` is asked for: everything, one track or the selected clips.
const MIDI_NAMES = ['Bloodline song.mid', 'Bloodline track.mid', 'Bloodline clips.mid']

const surface = document.getElementById('surface')
const openGuide = createGuide(document.getElementById('guide'), surface)
const overlay = document.getElementById('drop')
const notice = document.getElementById('error')
const picker = document.getElementById('files')
const setPicker = document.getElementById('live-set')
const folderPicker = document.getElementById('audio-folder')
const projectPicker = Object.assign(document.createElement('input'), { type: 'file', accept: '.bloodline,.bloodtracks' })
const midiPicker = Object.assign(document.createElement('input'), { type: 'file', accept: '.mid,.midi', multiple: true })

let ui = null
let revision = 0n
let planFrame = 0
let saveTimer = 0
// The project file to open once the app agrees, and a token while its contents replace the stored project.
let projectFile = null
let opening = null
let jobs = Promise.resolve()
let activeExport = null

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
const clipJobs = connectClipJobs({ ui: () => ui, store, importSample, enqueue, report: show })
const ideas = createIdeas({
  ui: () => ui,
  rate: () => audio.sampleRate(),
  preview: () => audio.preview,
  select: selectPreview,
  importSample,
  cancel: (id) => ui.exports.app_import_cancel(ui.handle, id),
  keep: store.putSample,
  report: show,
})
// A friend's tracks while the app shows them, as `unpackTracks` gives them, and their audio by its id in the plan.
let friend = null
const trying = new Map()
// Keeps the engine from waiting for audio that was not in the file.
const SILENCE = { rate: 48000, channels: [new Float32Array(1)] }
const audioStore = { sample: (id) => trying.get(id) ?? ideas.sample(id) ?? clipJobs.audioStore.sample(id) }
const audio = createAudio({ store: audioStore, readPlan, onState, onPreview, onSound: () => sendHostState(), report: show, processed: (id) => pluginTracks.sample(id) })
registerEdits(clipJobs)
let songPosition = 0
const finish = createFinish({
  context: audio.context,
  sample: async (id) => pluginTracks.sample(id) ?? store.sample(id),
  readPlan: finishedPlan,
  send: sendFinish,
  position: () => songPosition,
  name: () => fileName(projectJson(ui.handle)),
  status,
  report: show,
  download,
})
const settings = openSettings()
const pluginTracks = createPluginTracks({ app: pluginCalls(), audio, newEngine, report: show, kept: openRenders() })
const plugins = createPlugins({ settings, onChange: sendCompanion, onEvent: pluginTracks.onEvent, onReady: useCompanion })
let companionTried = false
// Before the UI host, whose shortcuts must not see the keys that are notes.
const livePlay = createLivePlay({
  context: audio.context,
  play: audio.live,
  onNote({ type, pitch }) {
    ui.exports.app_live_note(ui.handle, pitch, type === 'on')
    ui.wake()
  },
  onKeys({ octave, velocity }) {
    ui.exports.app_live_keys(ui.handle, octave, velocity)
    ui.wake()
  },
  onDevices(names) {
    lend(ui.exports, [new TextEncoder().encode(names.map((name) => name.replaceAll('\n', ' ')).join('\n'))], (...slice) => ui.exports.app_live_midi(ui.handle, ...slice))
    ui.wake()
  },
  report: show,
})
const output = createOutput({
  media: navigator.mediaDevices,
  context: audio.context,
  settings,
  onChange: sendOutputs,
  report: show,
})
// Added before the UI host's own listener, which closes the app when the page goes away.
addEventListener('pagehide', saveBeforeLeaving)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveBeforeLeaving()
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
  } else if (saved) {
    // Only resume the view of the autosave. Opening a file starts with its own fit.
    const view = settings.get('arrangement')
    if (validView(view)) opened.exports.app_restore_view(opened.handle, view.zoom, view.left, view.top)
  }
  const savedExport = loadExportPrefs()
  if (savedExport) {
    lend(opened.exports, [new TextEncoder().encode(savedExport)], (ptr, length) =>
      opened.exports.app_export_load(opened.handle, ptr, length),
    )
  }
  ui = opened
  sendHostState(store.writable() ? SAVE.saved : SAVE.failed)
  settle(output.refresh())
  settle(resumeMidi())
  available()
    .then((formats) => {
      if (!ui) return
      const mask = (formats.includes('opus') ? 1 : 0) | (formats.includes('aac') ? 2 : 0)
      ui.exports.app_export_formats(ui.handle, mask)
      ui.wake()
    })
    .catch(() => {})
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
  if (id < 0) return playing || ideas.ended(id) // Temporary audio has no file row.
  ui.exports.app_preview_state(ui.handle, id, seconds, playing)
  ui.wake()
}

function selectPreview() {
  clipJobs.select(audio.preview, ideas.playing() || ui.exports.app_preview_sample(ui.handle))
}

function update() {
  selectPreview()
  for (const [effect, argument] of drainEffects(ui.exports, ui.handle)) perform(effect, argument)
  livePlay.setTrack(ui.exports.app_live_track(ui.handle))
  const now = ui.exports.app_revision(ui.handle)
  if (now === revision) return
  revision = now
  // The engine crossfades from plan to plan, so it gets at most one per frame.
  planFrame ||= requestAnimationFrame(() => {
    planFrame = 0
    syncPlugins()
    audio.planChanged()
  })
  clearTimeout(saveTimer)
  saveTimer = setTimeout(saveNow, SAVE_DELAY_MS)
  // Telling the app draws it again, which a drag must not pay for on every move.
  if (saveState !== SAVE.saving) sendHostState(SAVE.saving)
}

function perform(effect, argument) {
  if (effect >= 67 && effect <= 69) return clipJobs.perform(effect, argument, audio.preview)
  switch (effect) {
    case EFFECT.trimClip: {
      const { clip, after } = clipJobs
      if (after && !ui.exports.app_clip_trim(ui.handle, clip, after.offset, after.dur)) show('The clip could not be trimmed')
      return ui.wake()
    }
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
    case EFFECT.exportAudio: {
      const raw = readExportSettings()
      if (!raw.length) return
      saveExportPrefs(raw)
      const settings = JSON.parse(new TextDecoder().decode(raw))
      return startExport(settings)
    }
    case EFFECT.cancelExport:
      return cancelExport()
    case EFFECT.demo:
      return enqueue(loadDemo)
    case EFFECT.chooseLiveSet:
      return setPicker.click()
    case EFFECT.chooseAudioFolder:
      return chooseAudioFolder()
    case EFFECT.buildLiveSet:
      return enqueue(buildLiveSet)
    case EFFECT.measure:
      return audio.measure(argument)
    case EFFECT.measureFile:
      return enqueue(async () => measureFile(await finishedPlan()))
    case EFFECT.saveFile:
      return saveCopy()
    case EFFECT.chooseFile:
      return projectPicker.click()
    case EFFECT.openFile: {
      const file = projectFile
      return enqueue(() => openProjectFile(file))
    }
    case EFFECT.chooseMidi:
      return midiPicker.click()
    case EFFECT.saveMidi:
      return saveMidi(MIDI_NAMES[argument])
    case EFFECT.newProject:
      opening = null
      audio.dropSamples()
      return store.clear()
    case EFFECT.tuner: return openTuner(audio.context(), settings)
    case EFFECT.useKeys: return livePlay.useKeys(!!argument)
    case EFFECT.useMidi: return settle(useMidi())
    case EFFECT.guide: return openGuide()
    case EFFECT.hearIdea: return ideas.hear()
    case EFFECT.stopIdea: return ideas.stop()
    case EFFECT.addIdea: return ideas.add(enqueue)
    case EFFECT.finish:
      // The work needs much memory, so the project is stored first.
      saveNow()
      return finish.perform(effect, argument)
    case EFFECT.listenFinished:
    case EFFECT.finishedFile:
      return finish.perform(effect, argument)
    case EFFECT.trackFile:
      return argument ? projectPicker.click() : sendTracks()
    case EFFECT.tryTracks:
      return tryTracks(argument)
    case EFFECT.addTracks: {
      const { samples } = friend
      const json = tracksJson()
      return enqueue(() => addFriendsTracks({ json, samples }))
    }
    case EFFECT.preferences:
      settle(output.refresh())
      return settle(sendStorage())
    case EFFECT.allowOutputs:
      return settle(output.allow())
    case EFFECT.useOutput:
      return settle(output.use(argument))
    case EFFECT.keepStorage:
      return settle(keepStorage())
    case EFFECT.findCompanion:
      return settle(plugins.find())
    case EFFECT.showCode:
      return settle(plugins.showCode())
    case EFFECT.enterCode:
      return settle(plugins.enterCode(argument))
    case EFFECT.scanPlugins:
      return settle(plugins.scan())
    case EFFECT.pluginWindow:
      pluginTracks.show(argument)
      return settle(plugins.find())
  }
}

/** Reports what goes wrong in work that nothing waits for. */
function settle(work) {
  work.catch((error) => show(error.message))
}

async function useMidi() {
  if (await livePlay.useMidi()) settings.set(MIDI_KEY, true)
}

/** Uses MIDI keyboards again after a reload, if that needs no question. */
async function resumeMidi() {
  if (!settings.get(MIDI_KEY)) return
  const answer = await navigator.permissions?.query({ name: 'midi' }).catch(() => null)
  if (answer?.state === 'granted') await livePlay.useMidi()
}

function sendOutputs({ state, chosen, names }) {
  if (!ui) return
  const { exports, handle } = ui
  const text = new TextEncoder().encode(names.join('\n'))
  lend(exports, [text], (ptr, length) => exports.app_outputs(handle, state, chosen, ptr, length))
  ui.wake()
}

function sendCompanion({ state, count = 0, text = '' }) {
  if (!ui) return
  const { exports, handle } = ui
  lend(exports, [new TextEncoder().encode(text)], (ptr, length) => exports.app_companion(handle, state, count, ptr, length))
  ui.wake()
}

function sendFinish(state, values, text = '') {
  const { exports, handle } = ui
  lend(exports, [Float64Array.from(values), new TextEncoder().encode(text)], (...slices) => exports.app_finish(handle, state, ...slices))
  ui.wake()
}

async function newEngine() {
  return new Engine(await WebAssembly.compile(await loadEngine()), audio.sampleRate())
}

/** The functions of the app for plugins on tracks. Texts and lists are read and written whole. */
function pluginCalls() {
  const text = (bytes) => new TextDecoder().decode(bytes)
  const read = (name, Type, ...args) => pull(ui.exports, Type, (ptr, length) => ui.exports[name](ui.handle, ...args, ptr, length))
  const woken = (answer) => {
    ui.wake()
    return !!answer
  }
  return {
    list: () => JSON.parse(text(read('app_plugin_list', Uint8Array)) || '[]'),
    input: (device) => read('app_plugin_input', Float64Array, device),
    state: (device) => text(read('app_plugin_state', Uint8Array, device)),
    keep: (device, state) =>
      woken(lend(ui.exports, [new TextEncoder().encode(state)], (ptr, length) => ui.exports.app_plugin_keep(ui.handle, device, ptr, length))),
    sound: (device, sample, seconds) => woken(ui.exports.app_plugin_sound(ui.handle, device, sample, seconds)),
    status: (device, status) => woken(ui.exports.app_plugin_status(ui.handle, device, status)),
  }
}

function useCompanion(companion, list = []) {
  pluginTracks.use(companion, list)
  if (!companion || !ui) return
  const names = list.map(({ id, name, vendor, instrument }) => ({ id, name, vendor, instrument }))
  const json = new TextEncoder().encode(JSON.stringify(names))
  lend(ui.exports, [json], (ptr, length) => ui.exports.app_plugin_names(ui.handle, ptr, length))
  ui.wake()
}

function syncPlugins() {
  // A page that was paired before connects by itself when a song has plugins.
  if (!pluginTracks.sync() || companionTried || !plugins.known()) return
  companionTried = true
  settle(plugins.find())
}

/** The plan once every track with plugins is processed. */
async function finishedPlan() {
  syncPlugins()
  await pluginTracks.settled()
  const unheard = pluginTracks.unheard()
  if (unheard.length) show(`These plugins are not in the result, because they are not running: ${unheard.join(', ')}.`)
  return readPlan()
}

// The numbers of `app_storage`.
const KEPT = { no: 0, yes: 1, refused: 2, unknown: 3 }
async function sendStorage(refused = false) {
  const { storage } = navigator
  const { usage = -1, quota = -1 } = (await storage?.estimate?.()) ?? {}
  const kept = storage?.persisted ? ((await storage.persisted()) ? KEPT.yes : refused ? KEPT.refused : KEPT.no) : KEPT.unknown
  ui.exports.app_storage(ui.handle, usage, quota, kept)
  ui.wake()
}

async function keepStorage() {
  await sendStorage(!(await navigator.storage.persist()))
}

/** Imports, exports and the demo take a while and run one after another. */
function enqueue(job) {
  jobs = jobs.then(job).catch((error) => show(error.message))
}

function readPlan(material = 0) {
  const { exports, handle } = ui
  return pull(exports, Float64Array, (ptr, length) => exports.app_plan(handle, material, ptr, length))
}

/** The project of an app instance as JSON. Empty when the app is already closed. */
function projectJson(handle) {
  return pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_save(handle, ptr, length))
}

function validView(view) {
  return [view?.zoom, view?.left, view?.top].every(Number.isFinite) && view.zoom > 0 && view.left >= 0 && view.top >= 0
}

function saveBeforeLeaving() {
  saveNow()
  saveExportSettings()
  // Moving the view alone doesn't change the project revision or start the save timer.
  if (!ui || opening || !store.writable()) return
  const { exports, handle } = ui
  const view = { zoom: exports.app_view(handle, 0), left: exports.app_view(handle, 1), top: exports.app_view(handle, 2) }
  if (validView(view)) settings.set('arrangement', view)
}

function saveNow() {
  // While a file is being opened, the old project must not be written over it.
  if (!saveTimer || opening) return
  clearTimeout(saveTimer)
  saveTimer = 0
  const json = projectJson(ui.handle)
  if (!json.length) return
  store.saveProject(json).then((ok) => {
    // A newer change is still waiting to be saved.
    if (!saveTimer) sendHostState(ok ? SAVE.saved : SAVE.failed)
  })
}

function onState({ position, playing, peaks, measured }) {
  if (!ui) return
  songPosition = position
  const { exports, handle } = ui
  exports.app_transport(handle, position, playing)
  lend(exports, [peaks], (ptr, length) => exports.app_meters(handle, ptr, length))
  if (measured) showMeasured(0, measured)
  ui.wake()
}

/** `kind` is 0 for what plays and 1 for the exported file. */
function showMeasured(kind, values) {
  lend(ui.exports, [values], (ptr, length) => ui.exports.app_measured(ui.handle, kind, ptr, length))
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
      if (isMidi(file)) {
        await importMidi(file, x, y)
        continue
      }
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

/** Hands a MIDI file to the app, which says in the status bar what came of it. */
async function importMidi(file, x, y) {
  if (file.size > MAX_MIDI_BYTES) throw Error('it is too large')
  const { exports, handle } = ui
  const name = new TextEncoder().encode(file.name.replace(/\.[^.]+$/, '') || file.name)
  const bytes = new Uint8Array(await file.arrayBuffer())
  status('')
  lend(exports, [name, bytes], (...slices) => exports.app_midi_import(handle, ...slices, x, y))
  ui.wake()
}

function saveMidi(name) {
  const { exports, handle } = ui
  const bytes = pull(exports, Uint8Array, (ptr, length) => exports.app_midi_file(handle, ptr, length))
  download(new Blob([bytes], { type: 'audio/midi' }), name)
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

function readExportSettings() {
  if (!ui) return new Uint8Array(0)
  const { exports, handle } = ui
  return pull(exports, Uint8Array, (ptr, length) => exports.app_export_settings(handle, ptr, length))
}

function saveExportSettings() {
  const bytes = readExportSettings()
  if (bytes.length) saveExportPrefs(bytes)
}

function sendExportState(state, progress, peakDb, lufs, bytes, note = '') {
  if (!ui) return
  const { exports, handle } = ui
  const pDb = Number.isFinite(peakDb) ? peakDb : -200
  const l = Number.isFinite(lufs) ? lufs : -200
  lend(exports, [new TextEncoder().encode(note)], (ptr, length) =>
    exports.app_export_state(handle, state, progress, pDb, l, Math.min(bytes, 0xffffffff) >>> 0, ptr, length),
  )
  ui.wake()
}

function cancelExport() {
  if (!activeExport) {
    sendExportState(0, 0, -200, -200, 0, 'Export stopped.')
    return
  }
  activeExport.controller.abort()
}

function download(blob, name) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

/** Runs `use` with a second, hidden instance of the app, to work on a project without touching the open one. */
function withHiddenApp(use) {
  const app = ui.exports.open_surface(1, 1, 0)
  try {
    return use(app)
  } finally {
    ui.exports.close_surface(app)
  }
}

function loadInto(handle, json) {
  return !!lend(ui.exports, [json], (ptr, length) => ui.exports.app_load(handle, ptr, length))
}

/** A name without what file systems refuse. */
const fileTitle = (name) => name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')

/** The project's name, fit for a file. */
function fileName(json) {
  return fileTitle(JSON.parse(new TextDecoder().decode(json)).project.name)
}

function saveCopy() {
  const json = projectJson(ui.handle)
  const saved = ui.exports.app_revision(ui.handle)
  if (json.length) enqueue(() => saveProjectFile(json, saved))
}

const files = (count) => `${count} audio ${count === 1 ? 'file' : 'files'}`

async function saveProjectFile(whole, saved) {
  let done = ''
  status('Saving a copy…')
  try {
    let unused = 0
    const json = withHiddenApp((app) => {
      if (!loadInto(app, whole)) throw Error('The project could not be saved to a file.')
      // The app forgets only audio that no clip uses.
      for (const id of savedSampleIds(whole)) unused += ui.exports.app_import_cancel(app, id)
      return projectJson(app)
    })
    const ids = [...savedSampleIds(json)]
    const samples = new Map()
    for (const [i, id] of ids.entries()) {
      status(`Reading audio file ${i + 1} of ${ids.length}…`)
      const sample = await store.sample(id)
      if (sample) samples.set(id, sample)
    }
    status('Writing the project file…')
    const file = await packProject(json, samples)
    const name = `${fileName(json)}.bloodline`
    download(file, name)
    const missing = ids.length - samples.size
    if (missing) show(`${files(missing)} missing from storage could not be put into ${name}.`)
    // Opening another project may skip its question only if this file holds everything.
    if (!missing && !unused) ui.exports.app_file_saved(ui.handle, saved)
    done = unused ? `Saved ${name} without ${files(unused)} that no clip uses.` : `Saved ${name}.`
  } finally {
    status(done)
  }
}

/** Opens a file made by this app: a whole project, or tracks to add. */
function openOurFile(file) {
  if (/\.bloodtracks$/i.test(file.name)) enqueue(() => openTracks(file))
  else offerProjectFile(file)
}

/** Lets the app ask before the file replaces the project. It answers with an effect. */
function offerProjectFile(file) {
  projectFile = file
  ui.exports.app_file_ready(ui.handle)
  ui.wake()
}

async function openProjectFile(file) {
  status(`Reading ${file.name}…`)
  try {
    const unpacked = await unpackProject(file).catch((error) => {
      throw Error(`${file.name} was not opened. ${error.message}`)
    })
    const json = withHiddenApp((app) => loadInto(app, unpacked.json) && projectJson(app))
    if (!json) throw Error(`${file.name} was not opened. It is damaged, or made by a different version of Bloodline.`)
    const ids = [...savedSampleIds(json)]
    const samples = new Map(ids.filter((id) => unpacked.samples.has(id)).map((id) => [id, unpacked.samples.get(id)]))
    saveNow()
    const mine = (opening = {})
    const stored = await store.openProject(json, samples, (count, total) => {
      status(`Storing the audio of ${file.name}: ${count} of ${total}…`)
    })
    // The user started a new project in the meantime.
    if (opening !== mine) return
    opening = null
    if (!stored) return saveNow()
    audio.stop()
    audio.seek(0)
    audio.dropSamples()
    // Without the empty project in between, opening the same arrangement again would look like no change, and the
    // engine would not get its audio back.
    loadInto(ui.handle, withHiddenApp(projectJson))
    loadInto(ui.handle, json)
    ui.exports.app_file_saved(ui.handle, ui.exports.app_revision(ui.handle))
    const missing = ids.length - samples.size
    if (missing) show(`${file.name} lacks ${files(missing)}, so the clips that use them are silent.`)
  } finally {
    status('')
  }
}

/** The tracks the app wants in a file, or added. */
function tracksJson() {
  return pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_tracks_json(ui.handle, ptr, length))
}

function sendTracks() {
  const json = tracksJson()
  enqueue(async () => {
    let done = ''
    status('Saving the tracks…')
    try {
      const { file, missing } = await packTracks(json, (id) => store.sample(id))
      const { name: song, tracks } = JSON.parse(new TextDecoder().decode(json)).project
      const name = `${fileTitle(tracks.length === 1 ? tracks[0].name : `${song} tracks`)}.bloodtracks`
      download(file, name)
      if (missing.length) show(`${files(missing.length)} missing from storage could not be put into ${name}.`)
      done = `Saved ${tracks.length === 1 ? '1 track' : `${tracks.length} tracks`} to ${name}. Your friend can add it with “Add tracks from a file…”.`
    } finally {
      status(done)
    }
  })
}

/** Reads a friend's tracks and has the app show them. */
async function openTracks(file) {
  const { exports, handle } = ui
  let tracks
  status(`Reading ${file.name}…`)
  try {
    tracks = await unpackTracks(file)
  } catch (error) {
    throw Error(`${file.name} was not opened. ${error.message}`)
  } finally {
    status('')
  }
  const slices = [new TextEncoder().encode(file.name), tracks.json, Uint32Array.from(tracks.samples.keys())]
  // The app says what is wrong with tracks it refuses.
  if (lend(exports, slices, (...args) => exports.app_tracks_open(handle, ...args))) friend = tracks
  ui.wake()
}

/** The plan has become that of the song with a friend's tracks (1), or that of the song again (0). */
function tryTracks(on) {
  const ids = on ? pull(ui.exports, Uint32Array, (ptr, length) => ui.exports.app_tracks_audio(ui.handle, ptr, length)) : []
  const wanted = new Map()
  for (let i = 0; i < ids.length; i += 2) wanted.set(ids[i], friend.samples.get(ids[i + 1]) ?? SILENCE)
  if (wanted.size !== trying.size || [...wanted].some(([id, sample]) => trying.get(id) !== sample)) {
    // The song may give these ids to recordings of its own later.
    for (const id of [...trying.keys(), ...wanted.keys()]) audio.dropSample(id)
    trying.clear()
    for (const [id, sample] of wanted) trying.set(id, sample)
  }
  if (!on) friend = null
  audio.planChanged()
}

async function addFriendsTracks(tracks) {
  const { exports, handle } = ui
  const mine = JSON.parse(new TextDecoder().decode(projectJson(handle))).samples
  status('Adding the tracks…')
  try {
    await addTracks(tracks, {
      samples: () => mine,
      read: (id) => store.sample(id),
      begin({ name, bpm, rate, channels, frames }) {
        const id = lend(exports, [new TextEncoder().encode(name)], (ptr, length) =>
          exports.app_import_begin(handle, ptr, length, rate, channels, frames),
        )
        if (id && bpm) exports.app_import_tempo(handle, id, bpm)
        return id
      },
      feed: (id, left, right) => lend(exports, [left, right], (...args) => exports.app_import_feed(handle, id, ...args)),
      drop: (id) => exports.app_import_cancel(handle, id),
      add: (json, pairs) => lend(exports, [json, Uint32Array.from(pairs.flat())], (...args) => exports.app_tracks_add(handle, ...args)),
      store: (id, sample) => store.putSample(id, sample),
    })
    ui.wake()
  } catch (error) {
    status('')
    throw error
  }
}

function exportNote(clippedDb, missing) {
  const notes = []
  if (clippedDb > 0) notes.push(`Turned down ${clippedDb.toFixed(1)} dB to avoid clipping.`)
  if (missing) notes.push(`${missing} missing audio ${missing === 1 ? 'file was' : 'files were'} silent.`)
  return notes.join(' ')
}

/** What to know about a ZIP of tracks. `baked` says that plugins are in, although effects were to stay out. */
function stemsNote({ count, gain, missing, uneven }, baked) {
  const notes = [`${count} ${count === 1 ? 'file' : 'files'} in one ZIP.`]
  if (uneven.length) notes.push(`Not exactly the mix, because of the effects on ${uneven.join(', ')}.`)
  if (baked) notes.push('Plugins stay in.')
  return `${notes.join(' ')} ${exportNote(gain < 1 ? -20 * Math.log10(gain) : 0, missing)}`.trim()
}

async function startExport(settings) {
  activeExport?.controller.abort()
  const controller = new AbortController()
  const job = { controller, worker: null }
  activeExport = job
  try {
    sendExportState(1, 0.02, -200, -200, 0, 'Preparing…')
    const plan = await finishedPlan()
    controller.signal.throwIfAborted()
    const projectRate = audio.sampleRate()
    const wasm = await loadEngine()
    controller.signal.throwIfAborted()
    const { stems } = settings
    const saved = stems ? projectJson(ui.handle) : null
    // Copied, so that audio the store still holds is never detached by the transfer.
    const copy = async (id) => {
      const sample = pluginTracks.sample(id) ?? (await store.sample(id))
      return sample && { id, rate: sample.rate, channels: sample.channels.map((data) => data.slice()) }
    }
    const buffers = (sample) => sample?.channels.map((data) => data.buffer) ?? []
    const samples = []
    // Every track on its own asks for its audio when its turn comes.
    for (const id of stems ? [] : planSamples(plan)) {
      controller.signal.throwIfAborted()
      const sample = await copy(id)
      if (sample) samples.push(sample)
    }
    controller.signal.throwIfAborted()

    const worker = new Worker(new URL('./export-worker.js', import.meta.url), { type: 'module' })
    job.worker = worker
    const onAbort = () => {
      try {
        worker.postMessage({ type: 'cancel' })
      } finally {
        worker.terminate()
      }
    }
    controller.signal.addEventListener('abort', onAbort, { once: true })

    const answer = await new Promise((resolve, reject) => {
      const stop = () => reject(new DOMException('Export stopped.', 'AbortError'))
      controller.signal.addEventListener('abort', stop, { once: true })
      worker.onmessage = ({ data }) => {
        if (data.type === 'progress') {
          sendExportState(1, data.value, -200, -200, 0, data.stage || 'Exporting…')
        } else if (data.type === 'need') {
          copy(data.id).then((sample) => worker.postMessage({ type: 'sample', id: data.id, sample }, buffers(sample)), reject)
        } else if (data.type === 'done' || data.type === 'encode-main' || data.type === 'stems') {
          resolve(data)
        } else if (data.type === 'cancelled') {
          reject(new DOMException('Export stopped.', 'AbortError'))
        } else if (data.type === 'error') {
          reject(Error(data.message || 'Export failed'))
        }
      }
      worker.onerror = (event) => {
        if (controller.signal.aborted) stop()
        else reject(Error(event.message?.replace(/^Uncaught Error: /, '') || 'Export failed'))
      }
      worker.postMessage({ wasm, plan, samples, saved, projectRate, settings }, samples.flatMap(buffers))
    })

    worker.terminate()
    job.worker = null
    controller.signal.throwIfAborted()

    if (answer.type === 'stems') {
      const { file, name } = answer
      download(file, name)
      const baked = !settings.effects && planSamples(plan).some((id) => pluginTracks.sample(id))
      return sendExportState(2, 1, -200, -200, file.size, stemsNote(answer, baked))
    }

    let blob, peakDb, lufs, clippedDb, missing
    if (answer.type === 'encode-main') {
      const { result } = answer
      const stage = result.format === 'opus' ? 'Encoding Opus…' : 'Encoding AAC…'
      sendExportState(1, 0.65, -200, -200, 0, stage)
      blob = await encode(
        result.mix,
        result.rate,
        { format: result.format, bitrate: result.bitrate, title: result.title },
        (p) => sendExportState(1, 0.65 + p * 0.35, -200, -200, 0, stage),
        controller.signal,
      )
      ;({ peakDb, lufs, clippedDb, missing } = result)
    } else {
      blob = new Blob(answer.buffers, { type: answer.mime })
      ;({ peakDb, lufs, clippedDb, missing } = answer)
    }

    controller.signal.throwIfAborted()
    download(blob, exportFilename(settings.name, settings.format))
    const note = exportNote(clippedDb, missing)
    sendExportState(2, 1, peakDb, lufs, blob.size, note)
    if (missing) show(`${missing} audio files are missing from storage and are silent in the export.`)
  } catch (error) {
    if (error?.name === 'AbortError' || controller.signal.aborted) {
      sendExportState(0, 0, -200, -200, 0, 'Export stopped.')
    } else {
      sendExportState(3, 0, -200, -200, 0, error?.message || 'Export failed.')
    }
  } finally {
    job.worker?.terminate()
    if (activeExport === job) activeExport = null
  }
}

/** Measures the very bytes an export would write. */
async function measureFile(plan) {
  let measured = new Float32Array(0)
  status('Measuring the song…')
  try {
    const { wav, missing } = await audio.bounce(plan)
    const rate = new DataView(await wav.slice(0, WAV_HEADER).arrayBuffer()).getUint32(24, true)
    const engine = new Engine(await WebAssembly.compile(await loadEngine()), rate)
    const { x, handle } = engine
    x.bl_measure(handle, 1)
    for (let at = WAV_HEADER; at < wav.size; at += READ_BYTES) {
      const bytes = new DataView(await wav.slice(at, at + READ_BYTES).arrayBuffer())
      const frames = bytes.byteLength / WAV_FRAME
      const sides = [new Float32Array(frames), new Float32Array(frames)]
      for (let i = 0; i < frames; i++) {
        for (const [side, data] of sides.entries()) {
          const from = i * WAV_FRAME + side * 3
          data[i] = (bytes.getUint16(from, true) | (bytes.getInt8(from + 2) << 16)) / 0x800000
        }
      }
      for (let from = 0; from < frames; from += MEASURE_FRAMES) {
        const parts = sides.map((data) => data.subarray(from, from + MEASURE_FRAMES))
        if (!lend(x, parts, (...slices) => x.bl_measure_audio(handle, ...slices))) throw Error('The song could not be measured.')
      }
    }
    measured = pull(x, Float32Array, (ptr, length) => x.bl_measured(handle, ptr, length))
    if (missing) show(`${missing} audio files are missing from storage and are silent in the measurement.`)
  } finally {
    status('')
    showMeasured(1, measured)
  }
}

for (const input of [picker, midiPicker]) {
  input.addEventListener('change', () => {
    const files = [...input.files]
    input.value = ''
    enqueue(() => importFiles(files, -1, -1))
  })
}

setPicker.addEventListener('change', () => {
  const [file] = setPicker.files
  setPicker.value = ''
  if (file) enqueue(() => openLiveSet(file))
})

projectPicker.addEventListener('change', () => {
  const [file] = projectPicker.files
  projectPicker.value = ''
  if (file) openOurFile(file)
})

// Taken here, before the browser's own save and open dialogs, so that they also work while typing.
addEventListener(
  'keydown',
  (event) => {
    const key = event.key.toLowerCase()
    if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || (key !== 's' && key !== 'o')) return
    event.preventDefault()
    if (!ui || event.repeat) return
    if (key === 's') saveCopy()
    else projectPicker.click()
  },
  { capture: true },
)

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
  const ours = files.find((file) => /\.(bloodline|bloodtracks)$/i.test(file.name))
  if (ours) return openOurFile(ours)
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
