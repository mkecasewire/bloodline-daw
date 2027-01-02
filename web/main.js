// Connects app.wasm to the browser. See "Host glue" in docs/architecture.md.
import { acceptFiles, besideProject, coverOverlays, desktop, desktopCopies, desktopUpdates, download as appDownload, followMenu, followWindow, inputProblem, pathOf, safeForUpdate, windowProgress, windowSong, wording, desktopGuide, desktopNews } from './desktop.js'
import { createScrub } from './scrub.js'
import { appModule } from './app-module.js'
import { copyChapters, copyDetails } from './chapters.js'
import { albumApp, createAlbumPanel } from './album.js'
import { convertApp, createConvertFiles } from './convert-files.js'
import { createChordSound } from './chord-sound.js'
import { toEars } from './to-ears.js'
import { liveStems } from './stems.js'
import { readScore } from './score.js'
import { available, encode } from './encode.js'
import { createAtRest } from './at-rest.js'
import { pluginCopies } from './plugin-sounds.js'
import { convert, createAudio, exportEngine, familiesForNotes, LAUNCH_GRIDS, LAUNCHES, loadEngine, loadFamilies, needed, SHED } from './audio.js'
import { createGapLog } from './load.js'
import { createComparison } from './load-worker.js'
import { connectBeats } from './beats.js'
import { createPhrasePlayer } from './phrases.js'
import { keyText, start } from './blood-ui/host.js'
import { Engine } from './engine.js'
import { packProject, unpackProject } from './bundle.js'
import { connectListening } from './clip-listen.js'
import { createUnmix } from './desktop-unmix.js'
import { harmony } from './listen.js'
import { createBuiltin, createMaker, makeUnfinished, noteUnfinished, unfinishedSounds } from './builtin.js'
import { createFolderKits } from './kit-from-folder.js'
import { createSampleFolders } from './sample-folders.js'
import { connectClipJobs } from './clip-job.js'
import { createSpeechMusic } from './speech-music.js'
import { resolveImportTempo } from './decode.js'
import { createControls } from './controls.js'
import { createGamepad, createGamepadChoices, GAMEPAD } from './gamepad.js'
import { createCopied } from './copied.js'
import { collection as webEffects } from './effects/collection.js'
import { registerEdits } from './edits-worker.js'
import { givePencil } from './pencil.js'
import { clipSpectrum } from './clip-spectrum.js'
import { paintView } from './paint-view.js'
import { addTracks, packTracks, uncovered, unpackTracks } from './exchange.js'
import { connectFolders } from './folders.js'
import { decodeToStore, partsOf } from './long-import.js'
import { createFlacStorage, idleUnless } from './flac-storage.js'
import { createFreezer } from './freeze.js'
import { chooseReturn } from './hardware-record.js'
import { createGuide, listNews, newsLine } from './help.js'
import { createOwnTables } from './own-table.js'
import { createAmpCaptures } from './amp-capture.js'
import { matchReaper, reaperDrop, reaperProject, turned } from './reaper.js'
import { trySteps } from './kept-steps.js'
import { clicksNote, findClicks, makeClick, withoutClicks } from './click-track.js'
import { createLayerKeys, layerChains } from './layers.js'
import { createLivePlay } from './live-play.js'
import { toAudioTime } from './note-input.js'
import { convertPluginSettings, decodeSetFile, findOnComputer, unpackSet } from './live-set.js'
import { canCopy, COPIES, createCopyReminder, createFolderCopies } from './folder-copies.js'
import { createLiveSets, indexOf, listed, walk } from './live-sets.js'
import { createHandStyles } from './hand-styles.js'
import { chooseProject, createHold } from './hold.js'
import { createLoading } from './loading.js'
import { apart as layersApart } from './loop-layers.js'
import { createSongLoading } from './song-loading.js'
import { createMySounds, openSoundStore } from './my-sounds.js'
import { createOwnTemplates, openTemplateStore, TEMPLATE_FILE } from './own-templates.js'
import { createCellTake } from './cell-take.js'
import { createLastPlayed, createPlayedTrack } from './last-played.js'
import { createPractised } from './practised.js'
import { createStrays } from './strays.js'
import { createSoundWait, stackTakes } from './wait-sound.js'
import { createLiveTakes, REPEATED } from './live-take.js'
import { createPlayers, createSharedKeys, PADS } from './players.js'
import { createFilm, importSound } from './film.js'
import { TRIAL_S, trialAt } from './finer.js'
import { videoStrip } from './video.js'
import { startOffline } from './offline.js'
import { load } from './blood-ui/render.js'
import { createProblems, createSession } from './problems.js'
import { createFaults } from './fault-report.js'
import { watchSound } from './devices.js'
import { createAdvice } from './no-sound.js'
import { openVideos } from './video-store.js'
import { createOutput } from './output.js'
import { createSecondOutput } from './second-output.js'
import { createListenFirst, exportMix } from './listen-first.js'
import { heardPosition, outputDelay } from './output-time.js'
import { openPluginList } from './plugin-list.js'
import { talkControls } from './talkback.js'
import { COMPANION, COMPANION_PAGE, createPlugins, detectSystem, startCompanion } from './plugins.js'
import { createSoundDriver } from './sound-driver.js'
import { acceptedState, presetPlugin, readPreset, soundOf, writePreset } from './plugin-presets.js'
import { createPluginTracks, fromBase64, toBase64 } from './plugin-tracks.js'
import { handOver, ideaName } from './idea.js'
import { SONG, createRecorder, findTakes, gapsText, startTake } from './recorder.js'
import { openRenders, openSongs } from './render-store.js'
import { clearExportFiles, exportFilesSize } from './export-files.js'
import { library } from './references.js'
import { guardNotice } from './guard-notice.js'
import { createAppearance, editColours, MOTION, ownColours, SIZES, THEMES, TRACK_SETS } from './appearance.js'
import { pluginNames as pickerNames, pluginTags } from './plugin-tags.js'
import { createRooms } from './rooms.js'
import { zipSamples } from './save-files.js'
import { openSettings } from './settings.js'
import { createWayBack, dayOf, timeOf } from './settings-before.js'
import { collectSettings, compare, lostKeys, readSettings, SETTINGS_FILE, writeSettings } from './settings-file.js'
import { openSettingsFile } from './settings-panel.js'
import { askToKeep, warnAboutSpace, total, weighLibrary } from './song-space.js'
import { createThrowKey } from './throw-key.js'
import { openTrackViews } from './track-views.js'
import { openLanguage } from './i18n.js'
import { readNoteNames, setNoteNames } from './note-names.js'
import { SOUNDS_FILE } from './sound-file.js'
import { openStore, savedAudioIds, savedSampleIds, whyRefused } from './store.js'
import { createStretches, stretchRows, workersFor } from './stretches.js'
import { createSyncPanel } from './sync-panel.js'
import { createStageView } from './stage.js'
import { listenForTunes } from './abc.js'
import { GUITAR_PRO, readGuitarPro } from './guitar-pro.js'
import { createMidiIn } from './midi-in.js'
import { createMidiOut } from './midi-out.js'
import { breathe, chunks, drainEffects, lend, mixPlan, planBpm, planSamples, pull, samplesSoon, instantiate } from './wasm.js'
import { pieceName, zipFiles } from './export-zip.js'
import { melody } from './listen.js'
import { createZones } from './zones.js'
import { makeFolder, placeOf, putInFolder, removeFolder, renameFolder, setState, STATES } from './song-folders.js'
import { arrive, fetchPart, late, tool, workerFault } from './late.js'
import { createKeptExports, LONGEST_S, shrink, tempoOf } from './kept-exports.js'
import { isLong, readInPieces } from './render-pieces.js'
import { exportFilename, loadExportPrefs, saveExportPrefs, songSpan, tagsOf } from './wav.js'

// These scripts are loaded when they are first used, so their functions answer with a promise.
const { abletonArchive } = late(() => import('./ableton-export.js'))
const { openSongMix } = late(() => import('./song-mix.js'))
const { openCredits, pageCredits, readCredits } = late(() => import('./credits.js'))
const { openGiveAway, onlyParts } = late(() => import('./give-away.js'))
const { openListening } = late(() => import('./listening-page.js'))
const { openMixSheet } = late(() => import('./mix-sheet.js'))
const { openSongSheet } = late(() => import('./song-sheet.js'))
const { openKeyNames } = late(() => import('./key-names.js'))
const { openPlayingStyles } = late(() => import('./playing-styles.js'))
const { openFace } = late(() => import('./face-window.js'))
const { savePack } = late(() => import('./loop-pack.js'))
const { backupSongs, fitVariant, openVariants, readBackupSong } = late(() => import('./song-variants.js'))
const { runSongFilesJob } = late(() => import('./song-files.js'))
const { runTidyJob } = late(() => import('./tidy.js'))
const { broughtSummary, personalBackup, readBackups } = late(() => import('./move-songs.js'))
const { chooseFile, downloads, isDue, readSong, writeBackup } = late(() => import('./backup.js'))
const { checkBackup, createOpener } = late(() => import('./backup-check.js'))
const { lastBackup, openBackup } = late(() => import('./backup-panel.js'))
const { openAudacity } = late(() => import('./audacity.js'))
const { joined, readArdour, withMidi } = late(() => import('./ardour.js'))
const { openAaf } = late(() => import('./aaf.js'))
const { lmmsProject } = late(() => import('./lmms.js'))
const { loadSampled, openZip, readInstrument } = late(() => import('./sampled.js'))
const { readSet } = late(() => import('./set-reader.js'))
const { makePart } = late(() => import('./lab.js'))
// Nobody is on stage before this has been loaded.
let setList
const onStage = () => setList?.onStage() ?? false
let sheetView


const EFFECT = {
  play: 1,
  stop: 2,
  seek: 3,
  chooseFiles: 4,
  exportAudio: 5,
  listeningPage: 258,
  mixSheet: 1046,
  songVideo: 350,
  pencilWave: 829,
  demo: 6,
  newProject: 7,
  input: 8,
  record: 9,
  cellTake: 219,
  chooseLiveSet: 11,
  chooseAudioFolder: 12,
  buildLiveSet: 13,
  lookForSets: 200,
  stopSets: 201,
  openFoundSet: 202,
  readSetCopies: 203,
  chooseReaper: 151,
  addReaperAudio: 152,
  buildReaper: 153,
  saveReaper: 287,
  saveAaf: 335,
  audacity: 290,
  aaf: 402,
  ardour: 403,
  creditPage: 300,
  sixFile: 375,
  chooseDawproject: 222,
  buildDawproject: 223,
  exportDawproject: 224,
  exportAbleton: 264,
  chooseLmms: 284,
  addLmmsAudio: 285,
  buildLmms: 286,
  tracker: 278,
  hydrogen: 338,
  chooseSampled: 177,
  chooseScala: 188,
  loadSampled: 178,
  measure: 14,
  showLoad: 293,
  measureFile: 15,
  mixJob: 250,
  tidyJob: 296,
  songFilesJob: 304,
  keepEars: 385,
  keepEarRounds: 386,
  watch: 227,
  watchHeld: 486,
  letHeldGo: 487,
  lendSound: 280,
  viewMix: 232,
  listenAs: 233,
  cancelExport: 16,
  preview: 20,
  stopPreview: 21,
  previewVolume: 22,
  dropFile: 23,
  saveFile: 24,
  chooseFile: 25,
  openFile: 26,
  preferences: 40,
  useTheme: 88,
  useSize: 89,
  useMotion: 91,
  useLanguage: 231,
  useNotes: 981,
  keepHues: 1031,
  keepOwnColour: 1458,
  hearTemplate: 238,
  hearSong: 986,
  allowOutputs: 41,
  useOutput: 42,
  useSecond: 301,
  secondHas: 302,
  talkback: 303,
  useDriver: 460,
  setDriver: 461,
  driverWindow: 462,
  driverTone: 463,
  keepStorage: 43,
  folderCopies: 299,
  showCopy: 468,
  settingsFile: 372,
  controllers: 92,
  controllerLearn: 93,
  controllerPair: 94,
  findCompanion: 44,
  showCode: 45,
  enterCode: 46,
  scanPlugins: 47,
  pluginWindow: 48,
  pluginPreset: 256,
  alignStart: 109,
  alignCancel: 110,
  alignDone: 111,
  ride: 276,
  stopRide: 277,
  speakers: 480,
  stopSpeakers: 481,
  alike: 312,
  findBeats: 112,
  hearBeats: 113,
  adaptBeats: 114,
  pluginSettings: 195,
  pluginTexts: 196,
  backup: 197,
  moveSongs: 464,
  bringSongs: 465,
  ownTemplate: 255,
  findOutputs: 213,
  endNotes: 214,
  sendAgain: 320,
  choosePrograms: 321,
  syncOff: 95,
  syncOn: 96,
  syncApply: 97,
  hearNotes: 163,
  stopHearing: 164,
  clipPitch: 192,
  findLoop: 265,
  takeApart: 337,
  keepKeys: 230,
  copyImport: 228,
  hearSlice: 976,
  findHits: 133,
  copySound: 268,
  stopHits: 134,
  supportListen: 291,
  supportSound: 292,
  findSimilar: 400,
  beatboxListen: 390,
  beatboxHear: 391,
  speechListen: 475,
  speechStop: 476,
  ownTable: 297,
  ownTableFile: 298,
  ampCapture: 333,
  findPauses: 262,
  stopPauses: 263,
  findParts: 365,
  stopParts: 366,
  makeVoices: 241,
  stopVoices: 242,
  makeSwells: 346,
  stopSwells: 347,
  twoSongs: 395,
  swapSound: 979,
  hearIdea: 55,
  stopIdea: 56,
  addIdea: 57,
  hearBuiltin: 75,
  hushBuiltin: 76,
  placeBuiltin: 77,
  openSamples: 216,
  forgetSamples: 217,
  keepMarks: 218,
  chooseInput: 85,
  countIn: 86,
  measureDelay: 87,
  hear: 190,
  songSources: 211,
  takeSound: 212,
  leaveLate: 191,
  clicks: 194,
  hearClick: 198,
  soundNote: 193,
  playKey: 234,
  hearPhrase: 236,
  keepSoundMarks: 237,
  hearChord: 245,
  hearTuning: 189,
  hearGrip: 331,
  midiIn: 332,
  groove: 279,
  keyNames: 306,
  playingStyles: 473,
  face: 470,
  keepLoop: 354,
  usePads: 294,
  playPad: 295,
  chooseRecordings: 240,
  zoneJob: 243,
  saveZones: 244,
  tuner: 90,
  tellFault: 398,
  album: 261,
  credits: 383,
  giveAway: 946,
  songMix: 360,
  micCheck: 271,
  waitMark: 450,
  waitQuiet: 451,
  stackTakes: 452,
  room: 378,
  loudGuard: 933,
  catchIdea: 309,
  video: 80,
  drumSteps: 121,
  trimClip: 100,
  checkMix: 130,
  stopCheck: 131,
  listenLevels: 281,
  stopLevels: 282,
  ringDrums: 370,
  blendRelatives: 410,
  guide: 136,
  news: 206,
  exportFilm: 225,
  exportPicture: 226,
  keepStandIns: 220,
  keepViews: 251,
  saveFiles: 430,
  keepFolded: 431,
  launch: 154,
  setList: 272,
  stageView: 330,
  chooseMidi: 138,
  saveMidi: 139,
  loopPack: 283,
  clickTrack: 314,
  convertFiles: 310,
  fitLength: 308,
  saveSheet: 168,
  chooseLyrics: 288,
  saveLyrics: 289,
  showSongSheet: 340,
  showSheet: 252,
  finish: 148,
  listenFinished: 149,
  finishedFile: 150,
  references: 259,
  match: 165,
  listenMatch: 166,
  matchControl: 167,
  trackFile: 144,
  tryTracks: 145,
  addTracks: 146,
  compareFile: 423,
  bringTrack: 424,
  render: 181,
  reload: 147,
  checkUpdate: 466,
  autoUpdate: 467,
  takeNotes: 171,
  lastPlayed: 215,
  keepTies: 922,
  takeLoop: 172,
  practiceCount: 1045,
  takeFrom: 246,
  takeTo: 247,
  useKeys: 169,
  repeat: 253,
  useMidi: 170,
  fingers: 260,
  storeSounds: 175,
  soundFile: 176,
  space: 254,
  folderKit: 305,
  takeBack: 446,
}
const SONGS = { list: 158, open: 159, copy: 160, rename: 161, remove: 162, take: 269 }
const FILING = { file: 983, mark: 984, folder: 985 }
const VERSIONS = { list: 50, keep: 51, restore: 52, remove: 53, compare: 54, name: 58 }
// The setting that says MIDI keyboards were asked for.
const MIDI_KEY = 'midiKeyboard'
// How the fingers of MIDI keyboards are told apart, and what `setFingers` calls it.
const FINGERS_KEY = 'midiFingers'
const FINGER_MODES = ['auto', 'on', 'off']
const DEMO_LOOPS = ['Drums', 'Bass', 'Chords', 'Lead']
// The tempo of the arrangement `app_demo` makes.
const DEMO_BPM = 112
const SAVE_DELAY_MS = 500
const FOLDERS = { importFolder: 65, stopImport: 66 }
// Edits that never pause for that long, such as a drag, are saved this long after the first.
const SAVE_WITHIN_MS = 1500
const LINE_PIXELS = 24
// The 24-bit stereo files `bounce` makes, and the most frames `bl_measure_audio` takes.
const WAV_HEADER = 44
const WAV_FRAME = 6
const MEASURE_FRAMES = 4096
// Read in larger pieces, because the page draws between them.
const READ_BYTES = 16 * MEASURE_FRAMES * WAV_FRAME
// The limit of `midi.read`.
const MAX_MIDI_BYTES = 32_000_000
// A page that was paired before finds a running companion sooner than this.
const FIND_MS = 2000
// What `saveMidi` is asked for: everything, one track or the selected clips.
const MIDI_NAMES = ['Bloodline song.mid', 'Bloodline track.mid', 'Bloodline clips.mid']
// Fallback names for `saveSheet` when the project has none.
// The limit of `Session.read_lyrics`.
const MAX_LYRICS_BYTES = 1 << 20
// What `saveLyrics` is asked for, with its type.
const LYRICS_FILES = [['.lrc', 'text/plain'], ['.srt', 'application/x-subrip'], ['.txt', 'text/plain'], ['.vtt', 'text/vtt']]
const SHEET_NAMES = ['Bloodline song', 'Bloodline track', 'Bloodline clips']

const surface = document.getElementById('surface')
const settings = openSettings(undefined, () => show('Your last change to the settings was not stored, because there is no storage space left for it. It lasts until you close this window.'))
const trackViews = openTrackViews(settings)
// Which tracks are folded, and the gaps in the recordings: three numbers each, as `app_use_gaps` takes them.
const foldedTracks = openTrackViews(settings, 'foldedTracks')
const recordingGaps = openTrackViews(settings, 'recordingGaps')
const keptWithSong = [trackViews, foldedTracks, recordingGaps]
const appearance = createAppearance({ settings, root: document.documentElement, media: (query) => matchMedia(query), onChange: sendAppearance })
const language = openLanguage(settings)
document.documentElement.lang = language.tag()
const guide = document.getElementById('guide')
desktopNews(guide)
// Keep the news line available at startup. Only build the search index when it is used.
let guideReady
/** Shows the text about a fault. The guide tells which words of a message are no names. */
async function tellFault() {
  const [{ faultText, guideWords, openFault, textsOf }, html] = await Promise.all([
    arrive(() => import('./fault-report.js')),
    fetch('./guide.html').then((response) => (response.ok ? response.text() : ''), () => ''),
  ])
  const project = await Promise.resolve(ui && !appFailed ? projectJson(ui.handle) : store.project()).catch(() => null)
  const texts = project ? textsOf(JSON.parse(new TextDecoder().decode(project))) : []
  const songs = await store.songs().catch(() => [])
  const [load, count] = gaps.current
  openFault(faultText({
    build, agent: navigator.userAgent, system: detectSystem(), rate: audio.sampleRate(), load, gaps: count,
    output: settings.get('output') ? 'an output that was chosen' : 'the output of the computer',
  }, faults.now(), faults.last, { names: [...texts, ...songs.map(({ name }) => name).filter(Boolean)], words: guideWords(html) }))
}
function openGuide(page, heading) {
  guideReady ??= loadGuide().catch(error => {
    guideReady = null
    throw error
  })
  return settle(guideReady.then(open => open(page, heading)))
}

async function loadGuide() {
  const link = document.getElementById('guide-link')
  let html
  try {
    const response = await fetch('./guide.html', { integrity: link.dataset.integrity })
    if (!response.ok) throw Error(`HTTP ${response.status}`)
    html = await response.text()
  } catch (cause) {
    throw Error('Could not load the guide. Please try again.', { cause })
  }
  link.insertAdjacentHTML('beforebegin', html)
  desktopGuide(guide)
  return createGuide(guide, surface, runCommand, { seen: () => settings.get('newsRead'), see: (entries) => settings.set('newsRead', entries) })
}
const overlay = document.getElementById('drop')
const notice = document.getElementById('error')
// Whatever ends in another song goes through it.
const hold = createHold({
  enqueue,
  leave() {
    if (appFailed || !ui?.exports.app_loop_at_risk(ui.handle)) return true
    if (!confirm('The loop of the Looper is not in the song and will be lost. Go on without it?')) return false
    // The app left that to the answer, so that the song and the loop go on after a no.
    perform(EFFECT.stop)
    ui.exports.app_transport(ui.handle, 0, false)
    ui.wake()
    return true
  },
})
const trackCard = createLoading(document.getElementById('loading'), document.getElementById('loading-detail'), document.getElementById('loading-cancel'))
const picker = document.getElementById('files')
const setPicker = document.getElementById('live-set')
const folderPicker = document.getElementById('audio-folder')
const projectPicker = Object.assign(document.createElement('input'), { type: 'file', accept: '.bloodline,.bloodtracks,.bloodbackup,.bloodtemplate,.bloodsettings' })
const settingsPicker = Object.assign(document.createElement('input'), { type: 'file', accept: '.bloodsettings' })
const comparePicker = Object.assign(document.createElement('input'), { type: 'file', accept: '.bloodline' })
const picturePicker = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' })
const midiPicker = Object.assign(document.createElement('input'), { type: 'file', accept: '.mid,.midi,.kar', multiple: true })
const programPicker = Object.assign(document.createElement('input'), { type: 'file', accept: '.txt,.csv,.nam,text/plain' })
const lyricsPicker = Object.assign(document.createElement('input'), { type: 'file', accept: '.lrc,.srt,.vtt,.cho,.crd,.chopro,.chordpro,.chord,.pro' })
const vitalPicker = Object.assign(document.createElement('input'), { type: 'file', accept: '.vital', multiple: true })
const scorePicker = Object.assign(document.createElement('input'), { type: 'file', accept: '.musicxml,.mxl,.xml,.mscz,.mscx,.abc' })

let ui = null
let revision = 0n
let planFrame = 0
let saveTimer = 0
let saveBy = 0
// The revision of the project that is stored, and how much other work has begun and is not yet stored.
let storedRevision = 0n
let working = 0
// The project file to open once the app agrees, and a token while its contents replace the stored project.
let projectFile = null
let jobs = Promise.resolve()
// How much audio the tracks that are exported at once may hold. Only Chrome tells how much memory there is.
const STEMS_BYTES = Math.min(2, (navigator.deviceMemory ?? 4) / 4) * 2 ** 30
let activeExport = null
let trialWorker = null
// The controller of the pack of loops that is being made.
let packing = null
let clicking = null
// Then an export takes time from the sound of a song that plays. With more there is room for both.
const fewCores = navigator.hardwareConcurrency <= 4
let restoring = false
let forceWhole = false

// Keep one update offer in the existing notice, without stealing keyboard focus.
let installedUpdates
let updateText = ''
let switchVersion
let songPlaying = false
// The recording that runs. Declared here because timers ask for it while the editor still starts.
let take = null
let recorder = null
// Copies in a folder of the computer, or the reminder where the browser cannot write to one.
let folderCopies
let copyReminder
let previewPlaying = false
// Recordings on their way into storage.
let storing = 0
let pendingSaves = 0
const reload = document.createElement('button')
reload.type = 'button'
reload.textContent = 'Reload'
reload.hidden = true
reload.onclick = () => perform(EFFECT.reload)
notice.after(reload)
// Beside the warning that little space is left.
const seeSpace = document.createElement('button')
seeSpace.id = 'make-space'
seeSpace.type = 'button'
seeSpace.textContent = 'Make space…'
seeSpace.hidden = true
seeSpace.onclick = () => {
  takeBack(LITTLE_SPACE)
  runCommand('Space: what the songs take…')
  surface.focus({ preventScroll: true })
}
reload.after(seeSpace)

function canReload() {
  return !onStage() && !songPlaying && !previewPlaying && !take && !storing && !saveTimer && !pendingSaves && saveState === SAVE.saved
}

function refreshReload() {
  if (!updateText) return
  const disabled = !canReload()
  if (reload.disabled !== disabled) reload.disabled = disabled
}

function updateNotice(text) {
  updateText = text
  if (!text) switchVersion = undefined
  reload.hidden = !text
  refreshReload()
  drawNotice()
}

function offerUpdate(update) {
  switchVersion = update
  updateNotice('A new version of Bloodline is ready.')
}

const stoppedPlugins = new Map()
function pluginFault(device, name, repeated) {
  if (name === undefined) stoppedPlugins.delete(device)
  else stoppedPlugins.set(device, repeated ? `${name} stopped twice. It will stay off until you ask.` : `${name} stopped. The song plays without it.`)
  drawNotice()
}

const LITTLE_SPACE = 'Bloodline soon has no more space in this browser. Make some now, so that your next recording can be saved.'
const SAVE_COPY = 'You have worked on this song for an hour without saving a copy to a file.'
// Sentences with a button behind them: its name, and what it does.
const CLOSED = 'Bloodline closed unexpectedly the last time. A short text about it helps whoever repairs it. Nothing is sent.'
const offers = new Map([[SAVE_COPY, ['Save a copy', () => saveCopy()]], [CLOSED, ['Read the text', () => settle(tellFault())]]])
let warned = false
const lines = new Set()
const faults = createFaults({
  app: () => (ui && !appFailed ? JSON.parse(new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, n) => ui.exports.app_fault(ui.handle, ptr, n)))) : undefined),
  song: () => store.song(),
})
// The timers of those that go away by themselves.
const brief = new Map()
function show(text) {
  if (!offers.has(text)) faults.message(text)
  clearTimeout(brief.get(text))
  brief.delete(text)
  lines.add(text)
  drawNotice()
}
/** Shows a message that only informs and goes away by itself. */
function inform(text) {
  if (lines.has(text) && !brief.has(text)) return
  show(text)
  brief.set(text, setTimeout(() => {
    brief.delete(text)
    lines.delete(text)
    drawNotice()
  }, 15_000))
}
// What is wrong with the devices, one sentence for each `part`. An empty one takes it back.
const troubles = new Map()
function trouble(part, text, passing = false) {
  takeBack(troubles.get(part))
  troubles.set(part, text)
  if (text) (passing ? inform : show)(text)
}
/** Says that the sound was far too loud and has faded out, with a button to bring it back, or takes that back. */
const heldSound = guardNotice(offers, drawNotice, () => audio.goOn())
function onTooLoud(on) {
  if (!on) return heldSound.clear()
  const name = ui && !appFailed ? new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_loudest(ui.handle, ptr, length))) : ''
  const text = `The sound was far too loud, so it was faded out. ${name ? `The loudest track is “${name}”` : 'The loudest is Main'}. Turn it down or look at its effects first.`
  heldSound.show(text)
}
function takeBack(text) {
  if (!lines.delete(text)) return
  clearTimeout(brief.get(text))
  brief.delete(text)
  drawNotice()
}
function drawNotice() {
  notice.setAttribute('role', heldSound.text || lines.size ? 'alert' : 'status')
  notice.replaceChildren()
  for (const text of heldSound.visible(lines, updateText)) {
    if (notice.childNodes.length) notice.append('\n')
    if (offers.has(text)) {
      const [label, act] = offers.get(text)
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label, onclick: () => { takeBack(text); act() } })
      notice.append(text + ' ', button)
    } else if (!Object.values(SHED).includes(text)) notice.append(text)
    else {
      const button = document.createElement('button')
      button.textContent = text + ' What is heavy?'
      button.onclick = () => { takeBack(text); runCommand('What is heavy?') }
      notice.append(button)
    }
  }
  if (stoppedPlugins.size) {
    const [device, text] = stoppedPlugins.entries().next().value
    notice.setAttribute('role', 'alert')
    notice.append((notice.childNodes.length ? '\n' : '') + text + ' ')
    for (const label of ['Try again', 'Leave it off']) {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = label
      button.onclick = () => {
        if (label === 'Leave it off') return pluginFault(device)
        if (!liveCompanion) startCompanion()
        pluginTracks.show(device)
      }
      notice.append(button)
    }
  }
  notice.hidden = !notice.textContent
  // Not every browser says how full the disk is. Then the first word comes from the store.
  seeSpace.hidden = ![...lines].some((text) => text === LITTLE_SPACE || /no storage space left|Storage is running low/.test(text))
}
/** Shows a sentence in the app's status bar until something else is done. */
function say(text) {
  if (!ui || appFailed) return
  lend(ui.exports, [new TextEncoder().encode(text)], (ptr, length) => ui.exports.app_notice(ui.handle, ptr, length))
  ui.wake()
}
/** Shows what the host is busy with in the app's status bar; empty clears it. */
function status(text) {
  if (appFailed) return
  trackCard.tell(text.replace('\x1f', ''))
  hold.tell(text.replace('\x1f', ''))
  const { exports, handle } = ui
  lend(exports, [new TextEncoder().encode(text)], (ptr, length) => exports.app_notice(handle, ptr, length))
  ui.wake()
}
/** Says what follows and waits until that can be read, because the page then stands still. Hidden pages draw nothing, so not for long. */
async function sayFirst(text) {
  // The line about looking through what was dropped would hide it.
  status('\x1f')
  status(text)
  await new Promise((done) => { requestAnimationFrame(() => setTimeout(done)); setTimeout(done, 200) })
}
/** Tells what an update added. On the first visit everything is new, so nothing is told. */
function tellNews(returning) {
  const entries = listNews(guide)
  const seen = settings.get('news')
  // What is marked on the page itself. Nothing is on the first visit, nor for somebody who comes from a version without marks and news.
  if (!Array.isArray(settings.get('newsRead'))) settings.set('newsRead', Array.isArray(seen) ? seen : entries)
  // Versions before this one stored nothing, so a stored song tells who was here before.
  if (!Array.isArray(seen) && !returning) return settings.set('news', entries)
  const line = newsLine(entries, Array.isArray(seen) ? seen : [])
  lend(ui.exports, [new TextEncoder().encode(line)], (ptr, length) => ui.exports.app_news(ui.handle, ptr, length))
  ui.wake()
}
/** Runs a command of the app that the guide names. */
function runCommand(name) {
  if (!ui || appFailed) return
  if (hold.active()) return void hold.defer(() => runCommand(name))
  lend(ui.exports, [new TextEncoder().encode(name)], (ptr, length) => ui.exports.app_run(ui.handle, ptr, length))
  ui.wake()
}

// The numbers of `app_host_state`.
const SAVE = { saved: 0, saving: 1, failed: 2 }
let saveState = SAVE.saved
function sendHostState(save = saveState) {
  saveState = save
  refreshReload()
  if (!ui || appFailed) return
  ui.exports.app_host_state(ui.handle, save, audio.running() ? 1 : 0, audio.sampleRate())
  ui.wake()
}

// Without this, the right button would leave the keyboard here, where no shortcut reaches the app.
document.getElementById('dismiss').addEventListener('mousedown', (event) => event.preventDefault())
document.getElementById('dismiss').addEventListener('click', () => {
  lines.clear()
  stoppedPlugins.clear()
  updateNotice('')
})

// Identifies the exact files of the app in reports. `tools/build.mjs` writes it into the page.
const build = document.querySelector('meta[name="build"]')?.content

let appFailed = false
let openingError
// This tab goes back to its own song after a reload, whatever other tabs opened since.
const tab = {
  get song() {
    try {
      return Number(sessionStorage.getItem('song')) || undefined
    } catch {
      return undefined
    }
  },
  set song(id) {
    try {
      sessionStorage.setItem('song', id)
    } catch (error) {
      console.warn('Could not remember the open song.', error)
    }
  },
}
// Nothing is compressed while a song opens: both read the recordings from storage. `arriving` asks the engine once there is one.
let arriving = () => true
const flac = createFlacStorage(loadEngine, { idle: idleUnless(() => restoring || arriving()) })
const renders = openRenders({
  // While the page starts, the lock of its song may not be there yet.
  open: async () => [...await openSongs(), Number(tab.song)],
  settings,
  removed: (owners) => settle(tellRemoved(owners)),
})
const videos = openVideos()
let storeOpened
const whenStoreOpened = new Promise((resolve) => (storeOpened = resolve))
const store = await openStore((text, error) => {
  show(text)
  if (error) {
    if (ui) storageProblem(error)
    else openingError = error
  }
}, Date.now, tab.song, {
  flac, askToKeep: () => askToKeep({ storage: navigator.storage, settings, tell: say }),
  dropSounds: renders.makeRoom, dropVideos: () => videos.clear().catch(() => false),
})
storeOpened()
tab.song = store.song()
/** A small storage beside the songs, of which these functions make room on a full disk as the songs do. */
const squeezed = (storage, ...names) => ({ ...storage, ...Object.fromEntries(names.map((name) => [name, (...args) => store.squeeze(() => storage[name](...args))])) })
// Audio that waits in the app for the song it will belong to, which is not the open one.
const strays = createStrays({
  store,
  importSample,
  // An app that has stopped keeps nothing.
  cancel: (id) => appFailed || ui.exports.app_import_cancel(ui.handle, id),
  changed: () => ui.wake(),
})
const unmix = createUnmix({
  onState({ state, bytes, have, room }) {
    if (!ui || appFailed) return
    ui.exports.app_unmix_state(ui.handle, state === 'ready', bytes, have, room)
    ui.wake()
  },
})
const listening = connectListening({ ui: () => ui, store, enqueue, report: show, preview: () => audio.preview, unmix })
const spectrum = clipSpectrum(surface, store, show)
const hearNotes = tool(show, async () => (await import('./hear-notes.js')).createHearNotes({ ui: () => ui, store, report: show }), 'stop')
const findPitch = tool(show, async () => (await import('./clip-pitch.js')).createClipPitch({ ui: () => ui, store }))
const findLoop = tool(show, async () => (await import('./find-loop.js')).createFindLoop({ ui: () => ui, store }))
const takeApart = tool(show, async () => (await import('./note-tones.js')).createNoteTones({ ui: () => ui, store, context: () => audio.context() }))
const lendSound = tool(show, async () => (await import('./sample-lend.js')).createSampleLend({ ui: () => ui, store }))
// A new preview or closing the panel cancels a read still in flight.
let sliceVoice, sliceRequest = 0
async function hearSlice(play) {
  const request = ++sliceRequest
  sliceVoice?.stop()
  sliceVoice = undefined
  if (!play) return
  const { exports: x, handle } = ui
  const [sample, offset, duration, speed, gain] = pull(x, Float64Array, (p, n) => x.app_slice_preview(handle, p, n))
  if (!sample || !(duration > 0)) return
  const ctx = audio.context()
  audio.resume()
  const recording = await store.sample(sample)
  if (request !== sliceRequest || handle !== ui?.handle) return
  if (!recording) throw Error('The recording is missing.')
  const { rate, channels } = recording
  const start = Math.max(0, Math.round(offset * rate))
  const frames = Math.min(channels[0].length - start, Math.max(1, Math.round(duration * rate)))
  if (frames <= 0) return
  const buffer = ctx.createBuffer(channels.length, frames, rate)
  channels.forEach((channel, i) => buffer.copyToChannel(channel.subarray(start, start + frames), i))
  const voice = ctx.createBufferSource()
  voice.buffer = buffer
  voice.playbackRate.value = speed
  const level = ctx.createGain()
  level.gain.value = gain
  voice.connect(level).connect(ctx.destination)
  voice.onended = () => {
    level.disconnect()
    if (sliceVoice === voice) sliceVoice = undefined
  }
  sliceVoice = voice
  voice.start()
}

const slicing = tool(show, async () => (await import('./slice-worker.js')).createSlicing({ ui: () => ui, store, report: show }), 'stop')
// Not loaded late: what is dropped on the panel is gone after the event.
const convertFiles = createConvertFiles({ app: convertApp(() => (appFailed ? null : ui)), loadEngine, download })
const ownTables = createOwnTables({
  ui: () => ui,
  pick: () => new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'audio/*' })
    input.onchange = () => resolve(input.files[0] ?? null)
    input.oncancel = () => resolve(null)
    input.click()
  }),
  decode: (file) => audio.decode(file),
  decodeAt: (file, rate) => audio.decodeAt(file, rate),
  read: (id) => store.sample(id),
  keep: (id, sample) => store.putSample(id, sample),
  download,
  report: show,
  preview: () => audio.preview,
  select: selectPreview,
})
const ampCaptures = createAmpCaptures({
  ui: () => ui,
  pick: () => new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.nam' })
    input.onchange = () => resolve(input.files[0] ?? null)
    input.oncancel = () => resolve(null)
    input.click()
  }),
  keep: (id, sample) => store.putSample(id, sample),
  report: show,
})
const support = tool(show, async () => (await import('./support.js')).createSupport({ ui: () => ui, read: (id) => store.sample(id), report: show }), 'stop')
const beatbox = tool(show, async () => (await import('./beatbox.js')).createBeatbox({ ui: () => ui, read: (id) => store.sample(id), report: show, preview: () => audio.preview, select: selectPreview }), 'stop', 'sample', 'playing')
const cutPauses = tool(show, async () => (await import('./cut-pauses.js')).createCutPauses({ ui: () => ui, store }), 'stop')
const findParts = tool(show, async () => (await import('./find-parts.js')).createFindParts({ ui: () => ui, store, report: show }), 'stop')
const clipJobs = connectClipJobs({ ui: () => ui, store, importSample, enqueue, report: show, forget: takeBack })
const speechMusic = createSpeechMusic({ ui: () => ui, store, report: show })
const painting = paintView(surface, store, () => clipJobs.after, show)
for (const effect of webEffects) clipJobs.register(effect.name, new URL('./effects/worker.js', import.meta.url))
const ideas = tool(show, async () => (await import('./ideas.js')).createIdeas({
  ui: () => ui,
  rate: () => audio.sampleRate(),
  now: () => audio.context().currentTime,
  preview: () => audio.preview,
  select: selectPreview,
  importSample,
  cancel: (id) => ui.exports.app_import_cancel(ui.handle, id),
  keep: store.putSample,
  report: show,
}), 'stop', 'sample', 'playing', 'ended')
const templateSound = tool(show, async () => (await import('./template-sound.js')).createTemplateSound({
  ui: () => ui,
  hidden: withHiddenApp,
  context: () => audio.context(),
  loadEngine,
  ended() {
    ui.exports.app_template_heard(ui.handle)
    ui.wake()
  },
  report: show,
}))
const zones = createZones({
  ui: () => ui,
  read: (id) => store.sample(id),
  add: importSample,
  cancel: (id) => ui.exports.app_import_cancel(ui.handle, id),
  keep: store.putSample,
  decode: (file) => audio.decode(file),
  melody,
  zip: zipFiles,
  engine: async () => instantiate(await WebAssembly.compile(await loadEngine())),
  download,
  status,
})
const makeBuiltin = createMaker(loadEngine)
// The beat of the playing song, 0 at rest.
function songBeat() {
  const { position, playing } = audio.playhead()
  return playing ? ui.exports.app_samples_beat(ui.handle, position) : 0
}
const phrases = createPhrasePlayer({ play: playNote, beat: songBeat })
// Without a track to play it, a phrase is made as a loop.
async function makePhrase(request, rate) {
  const sample = await makePart({ ...request, rate })
  return { ...sample, phase: () => ((songBeat() % request.beats) * 60) / request.bpm }
}
const builtin = createBuiltin({
  phrases,
  ui: () => ui,
  rate: () => audio.sampleRate(),
  preview: () => audio.preview,
  select: selectPreview,
  importSample,
  cancel: (id) => ui.exports.app_import_cancel(ui.handle, id),
  keep: store.putSample,
  samples: () => JSON.parse(new TextDecoder().decode(projectJson(ui.handle))).samples,
  read: (id) => store.sample(id),
  report: show,
  status,
  make: (request, rate) => (request.file === undefined ? makeRequested(request, rate) : sampleFolders.make(request)),
})
const makeRequested = (request, rate) => (request.phrase ? makePhrase(request, rate) : makeBuiltin(request, rate))
const sampleFolders = createSampleFolders({
  app: {
    news(news) {
      const taken = lend(ui.exports, [new TextEncoder().encode(JSON.stringify(news))], (ptr, length) => ui.exports.app_samples(ui.handle, ptr, length))
      ui.wake()
      return !!taken
    },
    marks: () => pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_samples_marks(ui.handle, ptr, length)),
    loadMarks: (json) => lend(ui.exports, [json], (ptr, length) => ui.exports.app_samples_marks_load(ui.handle, ptr, length)),
    strip(file, peaks) {
      lend(ui.exports, [peaks], (ptr, length) => ui.exports.app_sample_strip(ui.handle, file, ptr, length))
      ui.wake()
    },
    heard: (file, bpm, seconds) => ui.exports.app_samples_heard(ui.handle, file, bpm, seconds),
    beat: (seconds) => ui.exports.app_samples_beat(ui.handle, seconds),
    unkeyed: (file, seconds) => ui.exports.app_samples_unkeyed(ui.handle, file, seconds),
    key: (file, tonic, minor, clear, next) => ui.exports.app_samples_key(ui.handle, file, tonic, minor ? 1 : 0, clear, next),
    shift: (file) => ui.exports.app_samples_shift(ui.handle, file),
  },
  pickFolder: window.showDirectoryPicker && (() => window.showDirectoryPicker({ id: 'samples' }).catch((error) => {
    if (error.name !== 'AbortError') throw error
  })),
  pickFiles: () => new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', webkitdirectory: true })
    input.onchange = () => resolve([...input.files])
    input.oncancel = () => resolve(null)
    input.click()
  }),
  companion: () => liveCompanion,
  connect: async () => plugins.known() && plugins.find(),
  decode: (file) => audio.decode(file),
  findTempo,
  findKey: harmony,
  playhead: () => audio.playhead(),
  report: show,
  inform,
  takeBack,
})
const similar = tool(show, async () => (await import('./similar.js')).createSimilar({ ui: () => ui, folders: sampleFolders, read: (id) => store.sample(id), decode: (file) => audio.decode(file), report: show }), 'stop')
const folderKits = createFolderKits({
  ui: () => ui,
  recordings: (id) => sampleFolders.recordings(id),
  decode: (file) => audio.decode(file),
  importSample,
  cancel: (id) => ui.exports.app_import_cancel(ui.handle, id),
  keep: store.putSample,
  samples: () => JSON.parse(new TextDecoder().decode(projectJson(ui.handle))).samples,
  read: (id) => store.sample(id),
  song: () => store.song(),
  queue: (job) => new Promise((resolve) => enqueue(() => job().finally(resolve), 0)),
  report: show,
  status,
})
// A friend's tracks while the app shows them, as `unpackTracks` gives them, and their audio by its id in the plan.
let friend = null
const trying = new Map()
// Keeps the engine from waiting for audio that was not in the file.
const SILENCE = { rate: 48000, channels: [new Float32Array(1)] }
// What panels let the person hear, which is not in the song.
const tried = (id) => listening.sample(id) ?? beatbox.sample(id) ?? ownTables.sample(id) ?? trying.get(id) ?? ideas.sample(id) ?? builtin.sample(id) ?? beats.sample(id) ?? mySounds.sample(id)
const audioStore = {
  sampleInfo: store.sampleInfo,
  sampleRange: store.sampleRange,
  sample: (id) => tried(id) ?? clipJobs.audioStore.sample(id),
  // Without a part, the engine asks for the whole sample.
  samplePart: async (id, ...part) => id > 0 && !tried(id) ? store.samplePart(id, ...part) : undefined,
}
const audio = createAudio({
  onMidiKey(track, pitch, velocity, on) {
    midiOut.play(track, pitch, velocity, on)
    for (const note of layerKeys.key(pitch, velocity, on)) playLayer(note)
  },
  onLayerKey: (...note) => midiOut.play(...note),
  store: audioStore, readPlan: enginePlan, onState, onPreview, report: show, processed: (id) => cellTake.sample(id) ?? stretches.sample(id) ?? pluginTracks.sample(id),
  onHits: heardHits,
  onHeld(place, values) {
    if (!ui || appFailed) return
    lend(ui.exports, [values], (ptr, length) => ui.exports.app_held_notes(ui.handle, place, ptr, length))
    ui.wake()
  },
  onPlayed: (track) => pluginTracks.played(track),
  onLate: (device, times) => pluginTracks.late(device, times),
  onCells: (any) => pluginTracks.launcher(any),
  onSound() {
    if (!audio.running()) problems.playing(false)
    else secondOutput.resume()
    sendHostState()
  },
  onEngineError(error) {
    faults.error(error)
    matcher.resetReferences()
    problems.notice('engine', error)
  },
  onRenew: renewed,
  onLoading: () => songLoading.check(),
  onMissingFamilies(ids) {
    const names = ids.length && ui && !appFailed && trackNames(projectJson(ui.handle), ids)
    const text = ids.length ? `Missing instruments keep ${names || 'the blood-sound tracks'} silent. Retrying the download automatically.` : ''
    if (troubles.get('instruments') !== text) trouble('instruments', text)
  },
  onTooLoud,
})
const scrub = createScrub({
  context: audio.context, readPlan, store, load: audio.load, report: show,
  recording: () => !!take || cellTake.active() || liveTake.active() || !!recorder?.recording(),
})
addEventListener('blur', scrub.stop)
arriving = audio.arriving
audio.guard(settings.get('loudGuard') !== false)
const harmonies = tool(show, async () => (await import('./harmonies.js')).createHarmonies({
  ui: () => ui, store, importSample, engine: loadEngine, readPlan: finishedPlan, report: show,
  load: (id) => audio.load(id), rate: () => audio.sampleRate(),
}), 'stop')
const whatChanged = tool(show, async () => (await import('./what-changed.js')).createWhatChanged({ ui: () => ui, store, readSong: readSongFile, offer: offerTracks }))
const lineUpWords = tool(show, async () => (await import('./line-up-words.js')).createLineUpWords({ ui: () => ui, store, importSample, report: show }), 'stop')
const swells = tool(show, async () => (await import('./swell-before.js')).createSwells({ ui: () => ui, store, strays, report: show }), 'stop')
const pickSound = () => new Promise((resolve) => {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'audio/*' })
  input.onchange = () => resolve(input.files[0] ?? null)
  input.oncancel = () => resolve(null)
  input.click()
})
const twoSongs = tool(show, async () => {
  const perform = (await import('./two-songs.js')).createTwoSongs({
    ui: () => ui, store, strays, report: show, decode: (file) => audio.decode(file),
    pick: pickSound,
  })
  return { perform, stop: () => perform(0) }
}, 'stop')
const swapSound = tool(show, async () => {
  const perform = (await import('./swap-recording.js')).createSwapRecording({
    ui: () => ui, store, strays, report: show, pick: pickSound, decode: (file) => audio.decode(file),
    tempo: async (file, sample) => resolveImportTempo(file, sample, { readTags: (await import('./tags.js')).readTags, findTempo }),
  })
  return { perform, stop: () => perform(0) }
}, 'stop')
let stretchModule
const stretches = createStretches({
  app: stretchCalls(), store, audio, cache: renders, report: show, room: () => workersFor(songPlaying),
  wasm: () => (stretchModule ??= loadStretch()),
})

/** Compiled once, for all workers. */
async function loadStretch() {
  try {
    const response = await fetchPart(new URL('./stretch.wasm', import.meta.url))
    if (!response.ok) throw Error(`stretch.wasm could not be loaded (${response.status})`)
    return await WebAssembly.compile(await response.arrayBuffer())
  } catch (error) {
    stretchModule = undefined
    throw error
  }
}

// A trap outside the frame callback (wheel, transport, etc.) can also reach the window.
function markTrap(event) {
  const error = event.error ?? event.reason
  if (error instanceof WebAssembly.RuntimeError && !error.stack?.includes('engine.wasm')) disableApp()
}
addEventListener('error', markTrap)
addEventListener('unhandledrejection', markTrap)
const problems = createProblems({
  build,
  project() {
    if (ui && !appFailed) {
      try {
        return projectJson(ui.handle)
      } catch (error) {
        onAppError(error)
      }
    }
    return store.project()
  },
  // Never write an older copy over newer work or claim it contains the lost changes.
  save: bytes => !!ui && !appFailed && store.saveProject(bytes),
  rate: () => audio.sampleRate(),
  // If the main thread was busy, let queued worklet messages arrive before declaring a stall.
  clock: {
    clearTimeout: timer => clearTimeout(timer?.id),
    setTimeout(callback, delay) {
      const timer = {}
      timer.id = setTimeout(() => {
        if (document.hidden || !audio.running()) problems.playing(false)
        else timer.id = setTimeout(callback, 100)
      }, delay)
      return timer
    },
  },
})

function disableApp() {
  appFailed = true
  window.faceLink?.close('Bloodline stopped. Reopen the song before using this instrument.')
  secondGamepad.want(false)
  gamepad.want(false)
  players.each((hand) => hand.close())
  livePlay.close()
  phrases.stop()
  ui?.close()
  clearTimeout(saveTimer)
  cancelAnimationFrame(planFrame)
  problems.playing(false)
}

function onAppError(error) {
  faults.error(error)
  notice.parentElement.hidden = false
  disableApp()
  problems.notice('app', error)
}

function storageProblem(error) {
  faults.error(error)
  if (error.name === 'QuotaExceededError') problems.notice('full', error)
  else if (error.name === 'SecurityError' || error.name === 'NotAllowedError') problems.notice('denied', error)
  else problems.notice('page', error)
}

const steps = tool(show, async () => (await import('./steps.js')).createSteps({ audio, readPlan, add: addSteps }), 'changed')
registerEdits(clipJobs)
const film = createFilm({
  app: {
    read: () => JSON.parse(new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_video(ui.handle, ptr, length))) || 'null'),
    put: (name, size) => changeVideo('app_video_put', name, size),
    start: (place) => changeVideo('app_video_start', place),
    sound: (id) => ui.exports.app_video_sound(ui.handle, id),
    rate(fps) {
      ui.exports.app_video_rate(ui.handle, fps)
      ui.wake()
    },
  },
  files: videos,
  onFile: () => ui.wake(),
  settings,
  enqueue,
  async importSound(name, sample, place) {
    const { exports, handle } = ui
    const song = { add: importSample, twin: storedTwin, drop: (id) => exports.app_import_cancel(handle, id), keep: store.putSample }
    try {
      return await importSound(song, name, sample, place)
    } finally {
      ui.wake()
    }
  },
  report: show,
  status,
  onDone: () => surface.focus({ preventScroll: true }),
})

const pictures = videoStrip(surface, (cuts) => {
  lend(ui.exports, [cuts], (ptr, n) => ui.exports.app_video_cuts(ui.handle, ptr, n))
  ui.wake()
}, show)

function updatePictures() {
  const file = film.file()
  const words = file ? pull(ui.exports, Float64Array, (ptr, n) => ui.exports.app_video_strip(ui.handle, ptr, n)) : []
  pictures(file, words)
  if (words.length) film.rate(words[4])
  if (words.length && !songPlaying) film.follow({ position: words[5], fps: words[4], playing: false, at: performance.now() }, () => 0)
}

function changeVideo(name, text, ...rest) {
  const changed = lend(ui.exports, [new TextEncoder().encode(text)], (ptr, length) => ui.exports[name](ui.handle, ptr, length, ...rest))
  ui.wake()
  return !!changed
}
clipJobs.register('effect', new URL('./process-worker.js', import.meta.url))
const beats = connectBeats({ ui: () => ui, store, jobs: clipJobs, report: show, preview: () => audio.preview, select: selectPreview })
const lineUp = tool(show, async () => (await import('./line-up.js')).createLineUp({ ui: () => ui, store, report: show }), 'cancel')
const alike = tool(show, async () => (await import('./alike.js')).createAlike({ ui: () => ui, read: (clip) => lineUp.clip(clip), show }), 'stop')
let ride = null
function stopRide() {
  ride?.worker?.terminate()
  ride = null
}
/** Measures the clips of "Even out…", or with `whole` its track and the rest of the song. */
async function startRide(whole) {
  stopRide()
  const { exports: x, handle, wake } = ui
  const mine = (ride = {})
  function fail(error) {
    if (ride !== mine) return
    stopRide()
    show(error.message || 'Could not listen to the clips.')
    x.app_ride_progress(handle, -1)
    wake()
  }
  try {
    const [track, ...clips] = pull(x, Float64Array, (ptr, n) => x.app_ride_clips(handle, ptr, n))
    // One after the other, because the plan tells what the engine needs.
    const plan = whole ? await finishedPlan() : undefined
    const wasm = plan && await loadEngine(plan)
    if (ride !== mine) return
    const worker = new Worker(new URL('./ride-worker.js', import.meta.url), { type: 'module' })
    mine.worker = worker
    worker.onerror = fail
    worker.onmessage = async ({ data }) => {
      if (ride !== mine) return
      try {
        if (data.error) throw Error(data.error)
        if (data.id !== undefined) {
          const sample = await audio.load(data.id)
          if (ride === mine) worker.postMessage({ sample })
        } else if (data.levels) {
          lend(x, [data.levels], (...args) => x.app_ride_levels(handle, data.clip, ...args))
          if (data.clip === clips.at(-1)) stopRide()
        } else if (data.clip) {
          const sample = await lineUp.clip(data.clip)
          if (ride === mine) worker.postMessage({ sample }, sample.channels.map((channel) => channel.buffer))
        } else if (data.song) {
          stopRide()
          lend(x, [data.song.heard, data.song.others], (...args) => x.app_ride_song(handle, ...args))
        } else x.app_ride_progress(handle, data.progress)
        wake()
      } catch (error) {
        fail(error)
      }
    }
    worker.postMessage(whole ? { song: { plan, wasm, track, rate: audio.sampleRate() } } : { clips })
  } catch (error) {
    fail(error)
  }
}
let speakersJob = null
function stopSpeakers() {
  speakersJob?.worker?.terminate()
  speakersJob = null
}
/** Measures the clips of "Even out the speakers…" in `web/speakers-level-worker.js`. */
async function startSpeakers() {
  stopSpeakers()
  const { exports: x, handle, wake } = ui
  const mine = (speakersJob = {})
  function fail(error) {
    if (speakersJob !== mine) return
    stopSpeakers()
    show(error.message || 'Could not listen to the clips.')
    x.app_speakers_progress(handle, -1)
    wake()
  }
  try {
    const clips = [...pull(x, Float64Array, (ptr, n) => x.app_speakers_clips(handle, ptr, n))]
    const worker = new Worker(new URL('./speakers-level-worker.js', import.meta.url), { type: 'module' })
    mine.worker = worker
    worker.onerror = fail
    worker.onmessage = async ({ data }) => {
      if (speakersJob !== mine) return
      try {
        if (data.error) throw Error(data.error)
        if (data.levels) {
          lend(x, [data.levels, data.speech], (...args) => x.app_speakers_levels(handle, data.clip, ...args))
          if (data.clip === clips.at(-1)) stopSpeakers()
        } else if (data.clip) {
          const sample = await lineUp.clip(data.clip)
          if (speakersJob === mine) worker.postMessage({ sample }, sample.channels.map((channel) => channel.buffer))
        }
        wake()
      } catch (error) {
        fail(error)
      }
    }
    worker.postMessage({ clips })
  } catch (error) {
    fail(error)
  }
}
clipJobs.register('Delete takes', new URL('./takes-worker.js', import.meta.url))
clipJobs.register('Repair gaps', new URL('./gap-repair.js', import.meta.url))
clipJobs.register('cleanup', new URL('./repair-worker.js', import.meta.url))
clipJobs.register('voice', new URL('./voice-worker.js', import.meta.url))
clipJobs.register('paint', new URL('./paint-worker.js', import.meta.url))
clipJobs.register('pencil', new URL('./pencil-worker.js', import.meta.url), true)
clipJobs.register('cover', new URL('./cover-worker.js', import.meta.url))
clipJobs.register('stretch', new URL('./stretch-job.js', import.meta.url))
clipJobs.register('Correct pitch', new URL('./tune-worker.js', import.meta.url), true)
let songPosition = 0
// When it was there, on the audio clock.
let songSeen = 0
const practised = createPractised()
const finish = tool(show, async () => (await import('./master.js')).createFinish({
  context: audio.context,
  sample: async (id) => pluginTracks.sample(id) ?? store.sample(id),
  readPlan: (options) => exportPlan(options, exportChoices().finish_marked),
  readSpan: exportSpan,
  send: sendFinish,
  position: () => songPosition,
  name: () => fileName(projectJson(ui.handle)),
  settings: () => JSON.parse(new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_finish_file(ui.handle, ptr, length)))),
  picture: () => exportPicture,
  loadEngine,
  status,
  report: show,
  download,
}))
const keptExports = createKeptExports()
const songListen = tool(show, async () => (await import('./song-listen.js')).createSongListen({
  context: audio.context,
  exports: keptExports.list,
  decode: (file) => audio.decode(file),
  read: (id) => store.wholeSong(id, undefined, undefined, { includeRenders: true }),
  x: () => ui.exports,
  hidden: withHiddenApp,
  load: loadInto,
  engine: async () => WebAssembly.compile(await loadEngine()),
  heard(id, on) {
    const goesOn = ui.exports.app_song_heard(ui.handle, id, on)
    if (!goesOn) ui.wake()
    return !!goesOn
  },
  report: show,
}), 'stop')
const matcher = tool(show, async () => (await import('./match.js')).createMatch({
  context: audio.context,
  sample: async (id) => pluginTracks.sample(id) ?? store.sample(id),
  readPlan: () => songReady(false).then(() => planNow(false, 'app_match_plan')),
  readSpan: exportSpan,
  send: sendMatch,
  monitor: audio.reference,
  store: (songs) => songs ? store.squeeze(() => library(songs)) : library(),
  references(state) {
    const data = new TextEncoder().encode(JSON.stringify(state))
    lend(ui.exports, [data], (...slice) => ui.exports.app_references(ui.handle, ...slice))
    ui.wake()
  },
  exports: { list: () => keptExports.list(store.song()), remove: keptExports.remove, tempo: () => tempoOf(readPlan()) },
  position: () => songPosition,
  pickFile: (multiple = false) => new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'audio/*', multiple })
    input.onchange = () => resolve(multiple ? input.files : input.files?.[0] ?? null)
    input.oncancel = () => resolve(null)
    input.click()
  }),
  decodeAudio: audio.decode,
  report: show,
}), 'resetReferences')
const ownTemplates = createOwnTemplates({
  request: () => JSON.parse(new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, n) => ui.exports.app_own_request(ui.handle, ptr, n)))),
  list(rows) {
    lend(ui.exports, [new TextEncoder().encode(JSON.stringify(rows))], (ptr, n) => ui.exports.app_own_templates(ui.handle, ptr, n))
    ui.wake()
  },
  song: store.song,
  json: () => projectJson(ui.handle),
  sample: (id) => store.sample(id),
  make: (whole, name, clips) => withHiddenApp((app) => {
    if (!loadInto(app, whole) || !lend(ui.exports, [new TextEncoder().encode(name)], (ptr, n) => ui.exports.app_own_make(app, ptr, n, clips ? 1 : 0))) return null
    const json = projectJson(app)
    return { json, ids: [...savedSampleIds(json)] }
  }),
  check: checkProject,
  open: openTemplate,
  empty: emptySong,
  leave() {
    media.stop(true)
    cancelDemo()
  },
  replace: (job) => hold.replace('Making a new song…', job),
  enqueue, status, download,
  report: show,
  title: (name) => fileTitle(name),
  storage: squeezed(openTemplateStore(), 'keep', 'every'),
})
const mySounds = createMySounds({
  app: {
    json: () => pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_sounds(ui.handle, ptr, length)),
    fresh: () => pull(ui.exports, Uint32Array, (ptr, length) => ui.exports.app_sounds_audio(ui.handle, ptr, length)),
    load: (json) => giveSounds('app_sounds_load', json),
    open: (json) => giveSounds('app_sounds_open', json),
    add() {
      const added = ui.exports.app_settings_sounds(ui.handle)
      // At once, so that they are being stored when this returns.
      for (const [effect, argument] of drainEffects(ui.exports, ui.handle)) perform(effect, argument)
      ui.wake()
      return added
    },
    chosen: () => pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_sounds_chosen(ui.handle, ptr, length)),
    plan: () => pull(ui.exports, Float64Array, (ptr, length) => ui.exports.app_sounds_hear(ui.handle, ptr, length)),
    heard() {
      ui.exports.app_sounds_heard(ui.handle)
      ui.wake()
    },
    same: (id, known) => ui.exports.app_sounds_same(ui.handle, id, known),
  },
  recording: (id) => store.sample(id),
  song: (id) => songRecordings((json, pairs) => lend(ui.exports, [Uint32Array.from(pairs.flat())], (...args) => ui.exports.app_sound_place(ui.handle, id, ...args))),
  enqueue,
  status,
  report: show,
  download,
  make: renderPart,
  rate: () => audio.sampleRate(),
  engine: async () => instantiate(await WebAssembly.compile(await loadEngine())),
  preview: () => audio.preview,
  select: selectPreview,
  storage: squeezed(openSoundStore(), 'write'),
})
const wayBack = createWayBack({
  host: settingsHost, templates: ownTemplates, sounds: mySounds,
  changed(kept) {
    ui.exports.app_settings_kept(ui.handle, kept ? 1 : 0)
    ui.wake()
  },
})
const copied = createCopied({
  app: {
    json: () => pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_copied(ui.handle, ptr, length)),
    place: (pairs) => lend(ui.exports, [Uint32Array.from(pairs.flat())], (...args) => ui.exports.app_copied_place(ui.handle, ...args)),
  },
  later: (ids) => store.later(ids),
  song: songRecordings,
  enqueue,
  status,
})
const portable = pluginCopies({ store, renders, flac, convert, show })
const pluginTracks = createPluginTracks({ app: pluginCalls(), audio, newEngine, settings, fault: pluginFault, report: show, kept: renders, song: store.song, lacking: tellLacking, portable })
const songLoading = createSongLoading({ parts: loadingParts, tell: tellLoading, recordings: () => (!ui || appFailed || restoring ? { coming: [], gone: [] } : audio.recordings()), mark: markRecordings, report: show })
const freezer = createFreezer({
  app: renderCalls(),
  audio,
  make: renderPart,
  prepareHardware: rows => chooseReturn(rows, {
    recorder, context: audio.context(), midiOut, delay: recorder?.opened() ? recordingDelay() : 0,
    settings: inputSettings(), inputName, remember: rememberInput,
  }),
  ready: async () => {
    syncPlugins()
    await pluginTracks.settled()
  },
  importSample,
  store,
  status,
  report: show,
})
const drumRing = tool(show, async () => (await import('./drum-ring.js')).createDrumRing({ ui: () => ui, audio, store, wasm: loadEngine }), 'stop')
const blendRelatives = tool(show, async () => (await import('./between-sounds.js')).createBlendRelatives({ ui: () => ui, audio, wasm: loadEngine }), 'stop')
const capture = tool(show, async () => (await import('./capture-instrument.js')).createCapture({
  app: captureCalls(),
  audio,
  wasm: loadEngine,
  newEngine,
  companion: () => liveCompanion && { companion: liveCompanion, plugins: livePlugins },
  desk: {
    problem(track) {
      if (songPlaying) return 'the song began to play'
      if (take || !recorder?.opened()) return 'the input is in use or closed'
      return midiOut.ready(track) ? '' : 'the synth is not connected, or its track is muted'
    },
    play: (...note) => midiOut.play(...note),
    start: (channels) => recorder.start(undefined, null, channels),
    stop: (at) => recorder.stop(at),
    time: () => audio.clock().currentTime,
    wait: (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000)),
  },
  importSample,
  store,
  inTurn: (run) => new Promise((resolve) => enqueue(() => run().finally(resolve))),
  report: show,
}), 'stop', 'onEvent', 'problem')
// The driver and the pair of outputs that the second output knows of. `sendDriver` may run while the page still starts.
let driverSeen = ''
const soundDriver = createSoundDriver({
  audio, settings, system: detectSystem(), onChange: sendDriver,
  trouble: (text) => trouble('driver', text), busy: () => songPlaying || !!take,
})
const plugins = createPlugins({ settings, onChange: sendCompanion, onEvent: onPluginEvent, onReady: useCompanion })
const gamepadChoices = createGamepadChoices({
  settings,
  read: (player) => ui.exports.app_gamepad_choices(ui.handle, player),
  use: (player, choices) => ui.exports.app_gamepad_choose(ui.handle, player, choices),
})
/** What the first (0) and the second (1) game controller have in common. */
const gamepadPlayer = (player, place) => ({
  hear: (bytes, at) => players.play(player, bytes, at),
  gone: () => players.release(PADS[player]),
  button(index, down) {
    if (!ui || appFailed || (down && hold.active())) return 0
    const played = ui.exports.app_gamepad_button(ui.handle, player, index, down)
    ui.wake()
    return played
  },
  takes: (bytes) => controls.takes(GAMEPAD, bytes),
  found(kind) {
    gamepadChoices.found(player, kind)
    players.pad(player, place(), kind)
  },
  moved(connected, ...places) {
    if (!ui || appFailed) return
    if (!connected) players.pad(player, null)
    ui.exports.app_gamepad_moved(ui.handle, player, connected, ...places)
    ui.wake()
  },
})
const gamepad = createGamepad({
  ...gamepadPlayer(0, () => gamepad.place()),
  stick: (bytes) => controls.stick(bytes),
  // Its learned buttons need it as an input.
  ready() {
    const work = controls.useGamepad()
    return work && settle(work)
  },
})
// The settings of the open instrument belong to the stick of the first.
const secondGamepad = createGamepad({ ...gamepadPlayer(1, () => secondGamepad.place()), stick() {}, first: gamepad })
const controls = createControls({
  navigator: gamepad.midi,
  settings,
  readSnapshot: () => {
    if (!ui || appFailed) return ''
    const bytes = pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_control_snapshot(ui.handle, ptr, length))
    return bytes.length ? new TextDecoder().decode(bytes) : ''
  },
  gesture: (op, kind, trackId, value) => {
    if (!ui || appFailed || onStage() || hold.active()) return false
    const ok = Boolean(ui.exports.app_control_gesture(ui.handle, op, kind, trackId, value))
    // A launch goes to the engine now, before anything is drawn.
    for (const [effect, argument] of drainEffects(ui.exports, ui.handle)) perform(effect, argument)
    ui.wake()
    return ok
  },
  report: sendControllers,
  activity: (row, text) => sendControllers(100 + row, text),
})
addEventListener('keyup', (event) => {
  if (event.code === 'KeyL' && ui && !appFailed && ui.exports.app_control_gesture(ui.handle, 4, 14, 0, 0)) {
    for (const [effect, argument] of drainEffects(ui.exports, ui.handle)) perform(effect, argument)
    ui.wake()
  }
}, { capture: true })
let companionTried = false
// Until when, in the time of `performance.now`, a song with plugins waits for the companion to be found.
let companionBy = 0
let liveCompanion
let livePlugins = []
let notesKept = 0
const liveTake = createLiveTakes({
  tracks: () => pull(ui.exports, Uint32Array, (ptr, length) => ui.exports.app_note_tracks(ui.handle, ptr, length)),
  rate: audio.sampleRate,
  send: (track, at, pitch, velocity, on, repeats) => ui.exports[repeats ? 'app_take_repeat' : 'app_take_note'](ui.handle, at, pitch, velocity, on, track),
  turn: (track, ...wheels) => ui.exports.app_take_wheels(ui.handle, ...wheels, track),
  touch: (track, ...finger) => ui.exports.app_take_finger(ui.handle, ...finger, track),
  lift: (track, ...key) => ui.exports.app_take_lift(ui.handle, ...key, track) && ui.wake(),
  now: () => audio.clock().currentTime,
  keep: (events, seconds, track) => store.rescue.notes(++notesKept, { events, seconds, track }),
})
const lastPlayed = createLastPlayed({
  now: () => audio.clock().currentTime,
  place(second) {
    const [beat, bpm, from, to, start, end] = pull(ui.exports, Float64Array, (...out) => ui.exports.app_song_place(ui.handle, second, ...out))
    return { beat, bpm, loop: from === undefined ? null : { from, to, start, end } }
  },
  changed: (some) => ui.exports.app_last_played(ui.handle, some),
})
const midiOut = createMidiOut({
  read: () => (appFailed ? '' : new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_hardware(ui.handle, ptr, length)))),
  context: () => audio.opened() && audio.clock(),
  tempo() {
    const [, bpm, , , , from] = pull(ui.exports, Float64Array, (ptr, length) => ui.exports.app_transport_state(ui.handle, ptr, length))
    return { bpm, from }
  },
  onOutputs(access, names) {
    lend(ui.exports, [new TextEncoder().encode(JSON.stringify(names))], (...slice) => ui.exports.app_midi_outputs(ui.handle, access, ...slice))
    ui.wake()
  },
  missing: (text) => trouble('hardware', text),
})
const layerKeys = createLayerKeys()
// All tracks that sound with the keys, and those of them whose own effects change the notes first. The audio thread does that.
let layerTracks = []
let effected = new Set()

/** A note of a layer: on a hardware synth, or else in the engine if the track that is played is `outside`. */
function playLayer(note, outside = false, time) {
  const [layerTrack, layerPitch, layerVelocity, layerOn] = note
  if (effected.has(layerTrack) || !midiOut.play(layerTrack, handStyles.place(layerTrack, layerPitch, layerOn), layerVelocity, layerOn, time)) outside && audio.live(...note)
}
const playedTrack = createPlayedTrack(settings)

/** A note that was played by hand was heard. */
function heard(note) {
  window.faceLink?.note(note)
  liveTake.note(note)
  lastPlayed.note(note, liveTake.active(note.track))
  // Whoever has a track of their own plays it after a reload anyway.
  if (note.by === undefined) playedTrack.note(tab.song, note)
  const place = note.type === 'on' && practised.place(note.time)
  if (place) ui.exports.app_practice_key(ui.handle, note.track, place.at, place.ahead, note.pitch)
  if (songPlaying) ui.exports.app_capture_key(ui.handle, note.track, songPosition, note.time - songSeen, note.pitch + (note.repeats ? REPEATED : 0), note.velocity ?? 0, note.type === 'on')
}

/** Keys that repeat played these. Synths outside the computer play them from here. */
function heardHits(track, hits) {
  if (!ui || appFailed) return
  for (const { pitch, velocity, time } of hits) {
    midiOut.play(track, pitch, velocity, velocity > 0, time)
    for (const note of layerKeys.key(pitch, velocity, velocity > 0)) playLayer(note, false, time)
    heard({ type: velocity > 0 ? 'on' : 'off', pitch, velocity, time, track, repeats: true })
  }
  ui.wake()
}

const handStyles = createHandStyles({
  read: (track) => !ui || appFailed ? '' : new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_hand_style(ui.handle, track, ptr, length))),
  playing: () => songPlaying,
  key: (...note) => midiOut.play(...note) || pluginTracks.play(...note) || audio.live(...note),
  moves(track, list) {
    if (midiOut.style(track, list)) return
    for (let i = 0; i < list.length; i += 2) pluginTracks.control(track, 2 ** 31 + list[i] - 128, list[i + 1] / 127)
  },
})

/** Starts or ends a note on a track, wherever its instrument is. `past` sends it past the effects on notes. */
function playNote(track, pitch, velocity, on, past = false) {
  if (on) pluginTracks.join(layerTracks)
  if (on) for (const id of [track, ...layerTracks]) handStyles.before(id)
  if (!past && noteEffects && midiOut.has(track)) return audio.live(track, pitch, velocity, on, true)
  const outside = midiOut.play(track, handStyles.place(track, pitch, on), velocity, on)
  // The engine plays the layers of what it plays. Hardware synths are not in it.
  for (const note of layerKeys.key(pitch, velocity, on)) playLayer(note, outside)
  if (outside) audio.lead(track, pitch, velocity, on)
  else pluginTracks.play(track, pitch, velocity, on) || audio.live(track, pitch, velocity, on, false, past)
}

function releaseHardware() {
  players.each((hand, track) => midiOut.has(track) && hand.releaseAll())
  const track = ui && !appFailed ? ui.exports.app_live_track(ui.handle) : 0
  if (midiOut.has(track)) livePlay.releaseAll()
  audio.clearMidi(midiOut.has(track) ? track : 0)
  midiOut.releaseHands()
}

addEventListener('blur', releaseHardware)
document.addEventListener('visibilitychange', () => { if (document.hidden) releaseHardware() })

const phrase = tool(show, async () => (await import('./phrase.js')).createPhrase({
  read: () => pull(ui.exports, Float64Array, (ptr, length) => ui.exports.app_sound_phrase(ui.handle, ptr, length)),
  play: (track, pitch, velocity, on) => playNote(Math.abs(track), pitch, velocity, on, track < 0),
}), 'stop')
// Before the UI host, whose shortcuts must not see the keys that are notes.
const playChord = createChordSound(audio.context)
/** The keys of request 189: the first, then one more than the second when two play. −1 is none. */
function unpackTuning(number) {
  if (!(number >= 0)) return []
  const first = number % 128
  const rest = Math.floor(number / 128)
  return rest > 0 ? [first, rest - 1] : [first]
}
const playGrip = tool(show, async () => (await import('./grip-sound.js')).createGripSound({
  context: audio.context,
  plan: () => pull(ui.exports, Float64Array, (ptr, length) => ui.exports.app_grip_plan(ui.handle, ptr, length)),
  make: renderPart,
  report: show,
}))
const grooves = tool(show, async () => (await import('./grooves.js')).createGrooves(audio, download, status))
const stageView = createStageView({ settings, go: () => runCommand('Large view for the stage: Start, or go on to the next part') })
const midiIn = createMidiIn({
  settings,
  release(id) {
    livePlay.releaseDevice(id)
    players.release(id)
  },
  devices(lines) {
    lend(ui.exports, [new TextEncoder().encode(lines.join('\n'))], (...slice) => ui.exports.app_midi_in(ui.handle, ...slice))
    ui.wake()
  },
  came(words) {
    lend(ui.exports, [Float64Array.from(words)], (...slice) => ui.exports.app_midi_came(ui.handle, ...slice))
    ui.wake()
  },
})
const keysHeld = createSharedKeys()
/** Whether a press on a keyboard is for something else than a note. */
const takenKey = (device, data) => onStage() || stageView.takes(device, data) || controls.takes(device, data)
const livePlay = createLivePlay({
  context: audio.clock,
  play: (track, pitch, ...how) => keysHeld.turn('hand', track, pitch, how[1]) && playNote(track, pitch, ...how),
  repeat: {
    step: audio.repeat,
    key(...key) {
      if (key.at(-1)) {
        pluginTracks.join(layerTracks)
        for (const id of [key[0], ...layerTracks]) handStyles.before(id)
      }
      pluginTracks.play(...key, audio.repeatKey) || audio.repeatKey(...key)
    },
    press: audio.repeatPress,
  },
  hardwarePedal(track, down) {
    midiOut.pedal(track, down)
    for (const layer of layerTracks) midiOut.pedal(layer, down)
  },
  wheels(track, ...turn) {
    const outside = midiOut.wheels(track, ...turn)
    for (const layer of layerTracks) midiOut.wheels(layer, ...turn) || (outside && audio.wheels(layer, ...turn))
    outside || audio.wheels(track, ...turn)
  },
  pedal(track, value) {
    audio.pedal(track, value)
    ui.exports.app_live_pedal(ui.handle, value)
    ui.wake()
  },
  express: audio.express,
  onNote(note) {
    ui.exports.app_live_note(ui.handle, note.pitch, note.velocity ?? 0, note.type === 'on')
    ui.exports.app_step_note?.(ui.handle, note.pitch, note.velocity ?? 0, note.type === 'on')
    ui.wake()
  },
  onHeard: (note) => (note.type === 'on' || keysHeld.ends('hand', note.track, note.pitch)) && heard(note),
  onLift: (key, track) => liveTake.lift({ ...key, track }),
  onErase(on) {
    const used = Boolean(ui && !appFailed && ui.exports.app_erase_keys(ui.handle, on))
    if (used) ui.wake()
    return used
  },
  onWheels(turned, track) {
    liveTake.wheels({ ...turned, track })
    lastPlayed.wheels(turned)
  },
  onFinger(finger, track) {
    liveTake.finger({ ...finger, track })
    lastPlayed.finger(finger)
  },
  chord(pad, on) {
    const packed = ui.exports.app_chord_pad(ui.handle, pad, on)
    ui.wake()
    return packed
  },
  song() {
    // What is heard now, on the clock of the notes, so that a recording has the chords on the beat.
    const second = Math.max(0, songPosition + (songPlaying ? toAudioTime(audio.clock) - songSeen : 0))
    const [beat = 0, bpm = 120] = pull(ui.exports, Float64Array, (...out) => ui.exports.app_song_place(ui.handle, second, ...out))
    return { playing: songPlaying, beat, bpm }
  },
  surface: {
    element: surface,
    at(event, row) {
      if (!ui || appFailed) return null
      const [x, y] = surfacePoint(event)
      const [pitch, place, velocity, snap, modulation] = pull(ui.exports, Float64Array, (...out) => ui.exports.app_surface_at(ui.handle, x, y, row ?? y, ...out), 5)
      return pitch === undefined ? null : { pitch, place, velocity, snap: !!snap, modulation: !!modulation, x, y }
    },
  },
  taken: takenKey,
  onKeys({ octave, velocity }) {
    ui.exports.app_live_keys(ui.handle, octave, velocity)
    ui.wake()
  },
  onGone: (names) => trouble('keyboard', names.length ? `${names.join(' and ')} was disconnected. Plug it in again to go on playing.` : '', true),
  tame: midiIn.hear,
  elsewhere: { hear: (id, event) => players.hear(id, event), gone: (id) => players.release(id) },
  onDevices(names, devices) {
    midiIn.connected(devices)
    players.devices(devices)
    lend(ui.exports, [new TextEncoder().encode(names.map((name) => name.replaceAll('\n', ' ')).join('\n'))], (...slice) => ui.exports.app_live_midi(ui.handle, ...slice))
    ui.wake()
  },
  report: show,
})
let fingerMode = 'auto'
function setFingers(mode) {
  fingerMode = mode
  livePlay.setFingers(mode)
  players.each((hand) => hand.setFingers(mode))
}

/** Plays a note on a track that is not the selected one. */
function playAside(track, ...key) {
  if (midiOut.play(track, ...key)) audio.lead(track, ...key)
  else pluginTracks.play(track, ...key) || audio.live(track, ...key)
}

/** Plays a track beside the selected one, for whoever has it for themselves. */
function makePlayer(own) {
  // A key ends the way it began, whichever track is selected by then.
  const ways = new Map()
  const hand = createLivePlay({
    context: audio.clock,
    play(track, pitch, velocity, on) {
      const way = (!on && ways.get(pitch)) || (track === ui.exports.app_live_track(ui.handle) ? playNote : playAside)
      if (on) ways.set(pitch, way)
      if (keysHeld.turn(own, track, pitch, on)) way(track, pitch, velocity, on)
    },
    wheels: (track, ...turn) => midiOut.wheels(track, ...turn) || audio.wheels(track, ...turn),
    pedal: audio.pedal,
    express: audio.express,
    hardwarePedal: (track, down) => midiOut.pedal(track, down),
    onNote() {}, onKeys() {}, onDevices() {},
    onHeard: (note) => (note.type === 'on' || keysHeld.ends(own, note.track, note.pitch)) && heard({ ...note, by: own }),
    onLift: (key, track) => liveTake.lift({ ...key, track }),
    onWheels(turned, track) {
      liveTake.wheels({ ...turned, track })
      lastPlayed.wheels({ ...turned, by: own })
    },
    onFinger(finger, track) {
      liveTake.finger({ ...finger, track })
      lastPlayed.finger({ ...finger, by: own })
    },
    taken: takenKey,
    tame: midiIn.hear,
    report: show,
  })
  hand.setFingers(fingerMode)
  return hand
}
const players = createPlayers({
  settings,
  song: () => tab.song,
  make: makePlayer,
  main: () => livePlay,
  tell(lines) {
    if (!ui || appFailed) return
    lend(ui.exports, [new TextEncoder().encode(lines)], (...slice) => ui.exports.app_players(ui.handle, ...slice))
    ui.wake()
  },
  ties: () => new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_player_ties(ui.handle, ptr, length))),
  tracks: () => (ui && !appFailed ? pull(ui.exports, Uint32Array, (ptr, length) => ui.exports.app_player_tracks(ui.handle, ptr, length)) : []),
})
// Made before `watchSound`, whose timer asks it while a slow computer still starts the editor.
function feedCell(id, channels) {
  for (const { parts } of chunks(channels)) {
    if (!lend(ui.exports, [parts[0], parts[1] ?? parts[0]], (...args) => ui.exports.app_import_feed(ui.handle, id, ...args))) throw Error('The recording was interrupted.')
  }
}

const cellTake = createCellTake({
  now: () => audio.clock().currentTime,
  audio,
  recorder: () => recorder,
  delay: () => recordingDelay(),
  liveTake,
  app: {
    request: () => pull(ui.exports, Float64Array, (ptr, length) => ui.exports.app_cell_take(ui.handle, ptr, length)),
    routes: inputRoutes,
    began: (joined) => ui.exports.app_cell_began(ui.handle, joined),
    loop(ids, seconds) {
      const made = lend(ui.exports, [Uint32Array.from(ids)], (ptr, length) => ui.exports.app_cell_loop(ui.handle, ptr, length, seconds))
      ui.wake()
      return made ? [...pull(ui.exports, Uint32Array, (ptr, length) => ui.exports.app_cell_ids(ui.handle, ptr, length))] : []
    },
    done() {
      ui.exports.app_cell_done(ui.handle)
      refreshReload()
      ui.wake()
      settle(reopenInput())
    },
    accepted: (action, id, { frame, asked, beat }) => ui.exports.app_capture(ui.handle, LAUNCHES[action], id, frame, asked, beat),
  },
  importSample, keepGaps,
  stream: {
    begin: (name, rate, count, frames) => lend(ui.exports, [new TextEncoder().encode(name)], (ptr, n) => ui.exports.app_import_begin(ui.handle, ptr, n, rate, count, frames)),
    resize: (id, frames) => ui.exports.app_cell_frames(ui.handle, id, frames),
    cancel: (id) => ui.exports.app_import_cancel(ui.handle, id),
    feed: feedCell,
  },
  again(id, { channels }) {
    if (ui.exports.app_import_again(ui.handle, id)) feedCell(id, channels)
  },
  // Not at the next frame of the page, which may be hidden.
  plan() {
    stretches.sync()
    syncPlugins()
    audio.planChanged()
  },
  stop: () => audio.stop(),
  keep: store.rescue,
  store: keepRecordings,
  report: show,
})
const soundWait = createSoundWait({
  recorder: () => recorder,
  heard(on) {
    ui.exports.app_wait_heard(ui.handle, on)
    ui.wake()
  },
  keep: store.rescue,
  place: placePiece,
})
const rooms = createRooms({ settings, say: (text) => trouble('room', text, true), onChange: useRoom })
const output = createOutput({
  media: navigator.mediaDevices,
  context: audio.context,
  settings,
  onChange(outputs) {
    sendOutputs(outputs)
    settle(secondOutput.refresh())
  },
  onOutput: rooms.follow,
  report: show,
  missing: (text) => trouble('output', text),
  leaving: () => secondOutput.leave(),
  elsewhere: () => !!audio.driver(),
})
const secondOutput = createSecondOutput({
  audio, driver: soundDriver, settings, media: navigator.mediaDevices, onChange: sendSecond, missing: (text) => trouble('second output', text),
  onLeave: () => talkback.stop(),
})
const talkback = talkControls({
  media: navigator.mediaDevices, second: secondOutput, allowDevices: output.allow, gesture: audio.gesture, report: show,
  input: () => recorder?.inputDevice() ?? (inputWanted ? {} : null),
  recording: () => !!take || cellTake.active() || liveTake.active() || !!recorder?.recording(),
})
const listenFirst = createListenFirst({
  song: store.song, settings, trouble: (text) => trouble('listen first', text),
  app: {
    marks: () => [...pull(ui.exports, Uint32Array, (ptr, length) => ui.exports.app_marks(ui.handle, ptr, length))],
    use: (ids) => !!lend(ui.exports, [Uint32Array.from(ids)], (ptr, length) => ui.exports.app_use_marks(ui.handle, ptr, length)),
  },
})
const albumPanel = createAlbumPanel({
  app: albumApp(() => (appFailed ? null : ui)), store, marks: listenFirst.forExport,
  get context() { return audio.context() },
  withHiddenApp, loadInto, get x() { return ui.exports }, loadEngine, download,
})
/** What only the second output has, and whether it has the whole mix too. */
function readSecond() {
  const [whole, ...marks] = pull(ui.exports, Uint32Array, (ptr, length) => ui.exports.app_second(ui.handle, ptr, length))
  return { whole: !!whole, marks }
}
// Set when the app closes with the page. Browsers report the page as hidden once more after that.
let pageClosed = false
const session = createSession({ song: store.song })
const syncPanel = createSyncPanel({
  settings,
  // Another device starts the song without anybody here, so it has to be known what the room may not hear.
  audio: { ...audio, play: (at) => listenFirst.mayStart() && audio.play(at) },
  getUi: () => ui,
  report: show,
})
// Added before the UI host's own listener, which closes the app when the page goes away.
addEventListener('pagehide', (event) => {
  window.faceLink?.close()
  if (event.persisted) controls.dark()
  else controls.close()
  syncPanel.dispose()
  midiOut.close()
  problems.playing(false)
  saveBeforeLeaving()
  if (store.writable()) { session.close(); faults.clear() }
  if (event.persisted) return
  if (desktop && ui && !appFailed && safeForUpdate({
    idle: canReload(), recording: cellTake.active() || liveTake.active() || recorder?.recording() || ui.exports.app_loop_at_risk(ui.handle),
    exporting: activeExport || working, saving: restoring || ui.exports.app_revision(ui.handle) !== storedRevision,
  })) desktop.updateOnClose()
  store.close()
  pageClosed = true
  problems.close()
  faults.close()
  removeEventListener('error', markTrap)
  removeEventListener('unhandledrejection', markTrap)
})
navigator.mediaDevices?.addEventListener('devicechange', () => {
  problems.playing(false)
  audio.resume()
  if (ui) settle(reopenInput())
})
const advice = createAdvice({
  outputs: output.count,
  say: (text) => trouble('silence', text),
  busy: () => !!take,
  renew(rate) {
    const going = songPlaying
    audio.renew(rate)
    // The person has just plugged something in or pressed Play, so nothing has to be explained.
    trouble('sound', '')
    if (going) playSong(songPosition)
  },
})
watchSound({
  context: () => audio.opened() && audio.clock(),
  active: () => songPlaying || !!take || cellTake.active(),
  onQuiet() {
    // `advice` says why, in one sentence and without a dialog.
    problems.playing(false)
    // The playhead waits too. A take ends only if it goes on like this.
    if (!take) ui?.exports.app_transport(ui.handle, songPosition, false)
    ui?.wake()
  },
  onStuck: () => recorder?.interrupt('Recording stopped because the audio device stopped.'),
  renew: audio.renew,
  onSlept() {
    livePlay.releaseAll()
    players.each((hand) => hand.releaseAll())
    if (!songPlaying && !take) return
    // Sound that never ran did not stop because of sleep, and `advice` says what is missing.
    if (audio.clock().currentTime > 0) trouble('sound', SLEPT, true)
    recorder?.interrupt('Recording stopped because the computer slept.')
    audio.stop()
    ui?.exports.app_transport(ui.handle, songPosition, false)
    ui?.wake()
  },
  onCheck(check) {
    if (check.context === audio.opened()) advice.check(check)
    else if (troubles.get('silence')) trouble('silence', '')
  },
  onBack: (again) => troubles.get('sound') !== SLEPT && trouble('sound', again ? AGAIN : '', true),
})
// The browser asks only when the page says so.
addEventListener('beforeunload', (event) => {
  if (appFailed || !ui) return
  const lost = take || cellTake.active() || liveTake.active() || storing || working || ui.exports.app_loop_at_risk(ui.handle) || ui.exports.app_revision(ui.handle) !== storedRevision
  if (!lost) return
  saveNow()
  event.preventDefault()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    problems.playing(false)
    if (!pageClosed) saveBeforeLeaving()
  } else audio.resume()
})
for (const type of ['pointerdown', 'pointerup', 'keydown']) addEventListener(type, audio.gesture, { capture: true })
// Before the listeners of the interface and the piano: the preferences may be waiting for the new keys of a command.
addEventListener('keydown', (event) => {
  if (!ui || appFailed || !ui.exports.app_press_keys(ui.handle, 0, 0)) return
  // These still go through the page and press what has the focus, such as "Remove".
  if (event.key === 'Tab' || event.key === 'Enter') return
  event.preventDefault()
  event.stopImmediatePropagation()
  const text = event.repeat ? '' : keyText(event)
  if (!text) return
  lend(ui.exports, [new TextEncoder().encode(text)], (ptr, length) => ui.exports.app_press_keys(ui.handle, ptr, length))
  ui.wake()
}, { capture: true })

listenForTunes(() => (ui && !appFailed ? ui : null), globalThis, familiesForNotes)

problems.step('open')
const saved = await store.project().catch((error) => {
  store.protect()
  openingError = error
  show(`The saved project could not be read: ${error.message}. Changes are not saved until you start a new project.`)
})
try {
  // Before the song is opened, because the engine then asks for all of its audio.
  const kits = saved && store.writable() ? await makeUnfinished(store.song(), { samples: samplesOf(saved), has: store.has, make: makeRequested, keep: store.putSample }) : []
  const coming = saved && store.writable() ? unfinishedSounds(store.song()) : null
  const reading = saved && store.steps()
  const opened = await start({
    wasmModule: appModule, onFrame, problems, onAppError, deferShortcut: hold.shortcut,
    // The button for the companion depends on the system, and the whole bar moves with it. The keys of another program are not the same on a Mac.
    beforeFirst: ({ exports, handle }) => exports.app_system(handle, detectSystem()),
  })
  const steps = await reading
  if (appFailed) throw Error('The editor stopped during startup.')
  document.getElementById('opening')?.remove()
  ui = opened
  // An unpaired browser does not start a search, so there is no list to wait for.
  if (!plugins.known()) sendCompanion({ state: COMPANION.missing })
  settle(unmix.start())
  // After the interface has its listeners, so that it sees what a key did.
  createThrowKey({
    held: () => !appFailed && ui.exports.app_control_gesture(ui.handle, 4, 17, 0, 0),
    lift() {
      ui.exports.app_control_gesture(ui.handle, 4, 16, 1, 0)
      for (const [effect, argument] of drainEffects(ui.exports, ui.handle)) perform(effect, argument)
      ui.wake()
    },
  })
  if (saved && !lend(opened.exports, [saved], (ptr, length) => opened.exports.app_load(opened.handle, ptr, length))) {
    store.protect()
    show(`The saved project could not be opened. ${whyRefused(saved, projectJson(opened.handle))} It is kept, but changes are not saved until you start a new project.`)
  } else if (saved) {
    useSteps(steps)
    if (kits.length) lend(opened.exports, [Uint32Array.from(kits)], (ptr, length) => opened.exports.app_kits_finish(opened.handle, ptr, length))
    if (coming) lend(opened.exports, [coming], (ptr, length) => opened.exports.app_sounds_finish(opened.handle, ptr, length))
    // Only resume the view of the autosave. Opening a file starts with its own fit.
    const view = settings.get('arrangement')
    if (validView(view)) opened.exports.app_restore_view(opened.handle, view.zoom, view.left, view.top)
    // Without a chosen track the keys of a MIDI keyboard would be silent.
    opened.exports.app_restore_track(opened.handle, playedTrack.of(tab.song))
  }
  const savedExport = loadExportPrefs()
  if (savedExport) {
    lend(opened.exports, [new TextEncoder().encode(savedExport)], (ptr, length) =>
      opened.exports.app_export_load(opened.handle, ptr, length),
    )
  }
  // Taken up. A page that closes notes what is left then.
  if (saved && store.writable()) noteUnfinished(store.song(), { sounds: {}, kits: [], coming: [] })
  sendTrackViews()
  listenFirst.open()
  sendRecorded()
  if (settings.get('carryLanes') === false) opened.exports.app_carry(opened.handle, 0)
  if (settings.get('loopStays')) opened.exports.app_loop_stays(opened.handle, 1)
  usePluginTags(opened, settings.get('pluginTags'))
  // Controls are explained until somebody turns that off.
  opened.exports.app_explain(opened.handle, settings.get('explain') === false ? 0 : 1)
  opened.exports.app_explain_beside(opened.handle, settings.get('explainBeside') === false ? 0 : 1)
  opened.exports.app_room(opened.handle, rooms.state())
  opened.exports.app_loud_guard(opened.handle, settings.get('loudGuard') === false ? 0 : 1)
  const standIns = settings.get('standIns')
  if (standIns) lend(opened.exports, [new TextEncoder().encode(JSON.stringify(standIns))], (ptr, length) => opened.exports.app_use_stand_ins(opened.handle, ptr, length))
  const clicks = settings.get('clicks')
  if (clicks) opened.exports.app_use_clicks(opened.handle, clicks.level, clicks.sound, clicks.parts, clicks.time)
  const stripParts = settings.get('stripPartsOpen')
  if (Number.isInteger(stripParts) && stripParts >= 0 && stripParts <= 63) opened.exports.app_strip_parts_open(opened.handle, stripParts)
  const notesHeight = settings.get('notesHeight')
  if (Number.isFinite(notesHeight)) opened.exports.app_notes_height(opened.handle, notesHeight)
  if (settings.get('stylesPlayed') === true) opened.exports.app_styles_played(opened.handle, true)
  const instrumentHeight = settings.get('instrumentHeight')
  if (Number.isFinite(instrumentHeight)) opened.exports.app_instrument_height(opened.handle, instrumentHeight)
  opened.exports.app_panel_keys(opened.handle, settings.get('panelKeys') === false ? 0 : 1)
  opened.exports.app_auto_windows(opened.handle, settings.get('autoWindows') === false ? 0 : 1)
  const ruler = settings.get('ruler')
  if (ruler === 0 || ruler === 1 || ruler === 2) opened.exports.app_ruler_mode(opened.handle, ruler)
  const tours = settings.get('tours')
  if (Number.isInteger(tours) && tours >= 0) opened.exports.app_tours(opened.handle, tours)
  opened.exports.app_move_songs(opened.handle, desktop ? 2 : appDownload ? 1 : 0)
  if (/\bFirefox\//.test(navigator.userAgent)) opened.exports.app_firefox(opened.handle)
  const ears = settings.get('ears')
  if (Number.isSafeInteger(ears)) opened.exports.app_ear_best(opened.handle, ears)
  const earRounds = settings.get('earRounds')
  if (typeof earRounds === 'string') lend(opened.exports, [new TextEncoder().encode(earRounds)], (ptr, length) => opened.exports.app_ear_rounds_load(opened.handle, ptr, length))
  const keys = settings.get('shortcuts')
  if (typeof keys === 'string') lend(opened.exports, [new TextEncoder().encode(keys)], (ptr, length) => opened.exports.app_set_key_changes(opened.handle, ptr, length))
  const marks = settings.get('sounds')
  if (typeof marks === 'string') lend(opened.exports, [new TextEncoder().encode(marks)], (ptr, length) => opened.exports.app_sound_marks_load(opened.handle, ptr, length))
  listenForKeys()
  // The host gives a control the keyboard only while the page's focus is inside the surface.
  if (document.activeElement === document.body) surface.focus({ preventScroll: true })
  if (matchMedia('(pointer: coarse)').matches) ui.exports.app_touch(ui.handle, 1)
  sendAppearance()
  sendHostState(store.writable() ? SAVE.saved : SAVE.failed)
  settle(output.refresh())
  soundDriver.tell()
  // The first visit stores all files for use without a network. Play needs the engine before the others.
  if (desktop) installedUpdates = desktopUpdates({
    settings, inform,
    offer(text, label, act) { offers.set(text, [label, act]); show(text) },
    withdraw: (text) => { offers.delete(text); takeBack(text) },
    preferences(version, automatic, missing) {
      lend(ui.exports, [new TextEncoder().encode(version + '\n' + missing)], (ptr, n) => ui.exports.app_desktop_updates(ui.handle, ptr, n, automatic ? 1 : 0))
      ui.wake()
    },
  })
  else if (navigator.serviceWorker && !navigator.serviceWorker.controller) settle(loadEngine().catch(() => {}).then(() => startOffline(offerUpdate, updateNotice, loadFamilies)))
  else startOffline(offerUpdate, updateNotice, loadFamilies)
  tellNews(!!saved)
  settle(resumeMidi())
  settle(controls.resume().then(ok => {
    if (!ok) inform('To use your pads, open Preferences, choose Controllers and click Connect or Try again.')
  }))
  settle(syncPanel.resume())
  settle(mySounds.start())
  settle(ownTemplates.start())
  settle(wayBack.tell())
  settle(tellBackup(true))
  settle(startCopies())
  settle(watchSpace())
  setInterval(() => settle(watchSpace()), 60_000)
  available()
    .then((formats) => {
      if (!ui) return
      const mask = (formats.includes('opus') ? 1 : 0) | (formats.includes('aac') ? 2 : 0)
      ui.exports.app_export_formats(ui.handle, mask)
      ui.wake()
    })
    .catch(() => {})
  storedRevision = opened.exports.app_revision(opened.handle)
  if (session.lost && store.writable()) {
    faults.recall()
    if (saved) show(CLOSED)
  }
  if (store.writable()) session.open()
  // What was cut off stays in storage until it is in the song.
  enqueue(() => recover(true), 0)
  windowSong(saved)
  followWindow(closing => ({
    playing: songPlaying || previewPlaying, exporting: !!activeExport,
    recording: !!(take || cellTake.active() || liveTake.active() || recorder?.recording()),
    saving: !!(saveTimer || pendingSaves || storing || restoring), failed: saveState === SAVE.failed,
    busy: !!(working || (closing && !appFailed && (ui.exports.app_loop_at_risk(ui.handle) || ui.exports.app_revision(ui.handle) !== storedRevision))),
  }), saveNow)
} catch (error) {
  if (error instanceof WebAssembly.RuntimeError) onAppError(error)
  document.getElementById('opening')?.remove()
  const text = `Bloodline could not start: ${error.message}`
  offers.set(text, ['Reload', () => location.reload()])
  show(text)
}

if (openingError) storageProblem(openingError)

// The effects on notes that the audio engine knows, as text.
let noteEffects = ''
let layers = ''
let notesSeen = ''

/** Runs after every step of the interface. */
function onFrame() {
  if (!ui || appFailed) return
  try {
    announce()
    update()
    updatePictures()
    window.faceLink?.wake()
  } catch (error) {
    if (error instanceof WebAssembly.RuntimeError) onAppError(error)
    else show(`Something went wrong: ${error.message}`)
  }
}

function onPreview(id, seconds, playing) {
  if (appFailed) return
  if (mySounds.onPreview(id, playing) || ownTables.onPreview(id, playing)) return
  if (beats.onPreview(id, seconds, playing) || builtin.onPreview(id, seconds, playing)) return
  if (id < 0) return playing || ideas.ended(id) // Temporary audio has no file row.
  previewPlaying = playing
  refreshReload()
  ui.exports.app_preview_state(ui.handle, id, seconds, playing)
  ui.wake()
}

function selectPreview() {
  clipJobs.select(audio.preview, listening.playing() || beatbox.playing() || ownTables.playing() || ideas.playing() || builtin.playing() || beats.playing() || mySounds.playing() || ui.exports.app_preview_sample(ui.handle))
}

/** Tells the keys which track they play, and returns the revision of the song. */
function aimKeys() {
  const track = ui.exports.app_live_track(ui.handle)
  // The notes on the track before end first, through its own effects.
  livePlay.useSurface(ui.exports.app_surface_keys(ui.handle))
  livePlay.setTrack(onStage() ? 0 : track, ui.exports.app_live_fingers(ui.handle), ui.exports.app_live_octave(ui.handle))
  const second = onStage() ? 0 : ui.exports.app_gamepad_track(ui.handle)
  players.aim()
  const wanted = !onStage() && !!ui.exports.app_gamepad_wanted(ui.handle)
  gamepad.want(wanted)
  secondGamepad.want(wanted && second !== 0)
  gamepadChoices.keep()
  const now = ui.exports.app_revision(ui.handle)
  // Their lanes can be long, so they are read only when they may have changed.
  if (notesSeen !== `${track}:${now}`) changeNotes(track)
  notesSeen = `${track}:${now}`
  return now
}

function update(fromWindow = false) {
  if (restoring) return
  if (!songPlaying) controls.sync()
  selectPreview()
  spectrum(ui)
  painting(ui)
  for (const [effect, argument] of drainEffects(ui.exports, ui.handle)) perform(effect, argument)
  coverOverlays(!!ui.exports.app_page_waits(ui.handle), notice.parentElement, film)
  const now = aimKeys()
  if (now === revision) return
  problems.step('edit')
  revision = now
  steps.changed()
  film.changed()
  // The engine crossfades from plan to plan, so it gets at most one per frame.
  const sendPlan = () => {
    planFrame = 0
    stretches.sync()
    syncPlugins()
    audio.planChanged()
    midiOut.changed()
  }
  if (fromWindow) {
    cancelAnimationFrame(planFrame)
    sendPlan()
  } else planFrame ||= requestAnimationFrame(sendPlan)
  if (!saveTimer) saveBy = performance.now() + SAVE_WITHIN_MS
  clearTimeout(saveTimer)
  saveTimer = setTimeout(saveNow, Math.max(0, Math.min(SAVE_DELAY_MS, saveBy - performance.now())))
  // Telling the app draws it again, which a drag must not pay for on every move.
  if (saveState !== SAVE.saving) sendHostState(SAVE.saving)
}

/** Tells the host which keys the app wants instead of the browser. */
function listenForKeys() {
  ui.listenFor(new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_shortcuts(ui.handle, ptr, length))))
}

/** Reads out what the app wants to tell those who do not see it. */
function announce() {
  const text = pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_spoken(ui.handle, ptr, length))
  if (text.length) ui.announce(new TextDecoder().decode(text))
}

/** Tells the audio engine which effects change the notes that are played by hand, and which tracks play them too, if that is new. */
function changeNotes(track) {
  const others = pull(ui.exports, Float64Array, (ptr, length) => ui.exports.app_layers(ui.handle, ptr, length))
  const chains = layerChains(others, (id) => pull(ui.exports, Float64Array, (ptr, length) => ui.exports.app_layer_chain(ui.handle, id, ptr, length)))
  const list = others.length ? `${track}:${others}|${chains.map((chain) => Object.values(chain).join(';')).join('|')}` : ''
  if (list !== layers) {
    layers = list
    layerKeys.set(others)
    effected = new Set(chains.map((chain) => chain.track))
    layerTracks = [others, ...chains.map((chain) => chain.layers)].flatMap((words) => [...words].filter((_, i) => i % 6 === 0))
    audio.layers(track, others, chains)
  }
  const words = pull(ui.exports, Float64Array, (ptr, length) => ui.exports.app_note_effects(ui.handle, ptr, length))
  const key = words.length ? `${track}:${words}` : ''
  if (key === noteEffects) return
  if (!!key !== !!noteEffects && midiOut.has(track)) releaseHardware()
  noteEffects = key
  audio.noteEffects(track, words)
}

function perform(effect, argument) {
  if (effect >= 13690 && effect <= 13695) return scrub.request(effect, argument)
  if ([EFFECT.play, EFFECT.stop, EFFECT.record, EFFECT.cellTake, EFFECT.preview, EFFECT.newProject].includes(effect)) scrub.stop()
  // Both lists wait for an answer, also after Cancel.
  if (effect === SONGS.open) return hold.replace('Opening the song…', (wanted) => songs(effect, argument, wanted), () => enqueue(() => songs(SONGS.list)))
  if (Object.values(SONGS).includes(effect)) return enqueue(() => songs(effect, argument))
  if (Object.values(FILING).includes(effect)) {
    // Read now, because the person may go on before its turn comes.
    const text = new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, n) => ui.exports.app_song_folder(ui.handle, ptr, n)))
    return enqueue(() => fileSongs(effect, argument, text))
  }
  if (effect === 472 && !argument) return settle(unmix.remove())
  if ((effect >= 60 && effect <= 64) || effect === 471 || effect === 472) return listening(effect, argument)
  if (effect === 266) return enqueue(() => openVariants({ store, save: saveCurrent, change: changeVariant, tracks: variantTracks, inform }), 0)
  if (effect === EFFECT.fitLength) return enqueue(() => fitVariant({ store, save: saveCurrent, app: fitting, inform }), 0)
  if (effect === VERSIONS.restore) return hold.replace('Bringing the version back…', (wanted) => versions(effect, argument, wanted), () => enqueue(() => versions()))
  if (Object.values(VERSIONS).includes(effect)) return enqueue(() => versions(effect, argument))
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
      listenFirst.started()
      problems.step('play')
      if (audio.opened() && audio.clock() === audio.opened()) advice.retry(audio.opened())
      if (stretches.busy()) stretches.sync()
      return playSong(argument)
    case EFFECT.stop:
      // Only the waiting for sound ends. The song stood still, and a loop of the Looper plays on.
      if (take?.waits && !songPlaying) return soundWait.stop()
      releaseHardware()
      problems.step('stop')
      problems.playing(false)
      songAsked++
      audio.stop()
      // While the sound stands still, the engine does not say so.
      songPlaying = false
      refreshReload()
      if (cellTake.active()) return cellTake.halt()
      if (liveTake.active() && !take) {
        // The app has placed the notes already.
        saveNow(true).then((ok) => ok && store.rescue.end())
      }
      liveTake.end()
      return keepTake()
    case EFFECT.input:
      return openInput(argument > 0)
    case EFFECT.chooseInput:
      if (recorder?.driver) return
      return rememberInput({ id: inputs[argument]?.id })
    case EFFECT.countIn:
      return void (countIn = argument)
    case EFFECT.lastPlayed:
      return keepPlayed(argument)
    case EFFECT.takeNotes:
      return void (takeNotes = argument)
    case EFFECT.practiceCount:
      return practiceCount(argument)
    case EFFECT.takeLoop:
      return void (loopEnd = argument)
    case EFFECT.takeFrom:
      return void (takeMarks = { start: argument, end: argument })
    case EFFECT.takeTo:
      return void (takeMarks.end = argument)
    case EFFECT.waitMark:
      waitMark = argument
      return soundWait.mark(argument)
    case EFFECT.waitQuiet:
      return void (waitQuiet = argument)
    case EFFECT.stackTakes:
      return enqueue(stackPieces, 0)
    case EFFECT.takeSound:
      return void (takeSound = true)
    case EFFECT.songSources:
      return songSources()
    case EFFECT.cellTake:
      if (argument === 0) talkback.record()
      return argument === 0 ? cellTake.begin() : argument === 1 ? cellTake.finish() : cellTake.cancel()
    case EFFECT.record:
      return record(argument)
    case EFFECT.measureDelay:
      return measureDelay()
    case EFFECT.hear:
      delayTold = 0
      recorder?.monitor(argument > 0)
      return audio.hear(argument > 0
        ? inputRoutes().filter(({ song }) => !song).map(({ track, channels }) => ({ track, left: channels[0], right: channels.at(-1) }))
        : [])
    case EFFECT.clicks:
      return useClicks()
    case EFFECT.hearClick:
      return hearClickSound(argument)
    case EFFECT.leaveLate:
      audio.skipLate(argument > 0)
      forceWhole = true
      return audio.planChanged()
    case EFFECT.seek:
      if (stretches.busy()) stretches.sync()
      return audio.seek(argument)
    case FOLDERS.importFolder: return media.choose()
    case FOLDERS.stopImport: return media.stop()
    case EFFECT.chooseFiles:
      return picker.click()
    case EFFECT.mixSheet: return settle(openMixSheet(ui, store.has, download))
    case EFFECT.listeningPage: {
      const { exports, handle } = ui
      const bytes = pull(exports, Uint8Array, (...out) => exports.app_listening_info(handle, ...out))
      return settle(readCredits(ui).then(({ credits }) => pageCredits(credits)).then((credits) => openListening(
        { ...JSON.parse(new TextDecoder().decode(bytes)), credits }, store.song(), startExport, cancelExport, (seconds) => {
          const ok = exports.app_listening_jump(handle, seconds)
          ui.wake()
          return ok
        }, (notes) => {
        const ok = lend(exports, [new TextEncoder().encode(JSON.stringify(notes))], (...slices) => exports.app_listening_notes(handle, ...slices))
        ui.wake()
        return ok
      }, exportChoices().omissions)))
    }
    case EFFECT.pencilWave:
      return settle(givePencil(ui, store))
    case EFFECT.songVideo: {
      const { exports, handle } = ui
      const info = JSON.parse(new TextDecoder().decode(pull(exports, Uint8Array, (...out) => exports.app_song_video(handle, ...out))))
      return settle(arrive(() => import('./song-video.js')).then(({ openSongVideo }) => openSongVideo({
        info, omissions: exportChoices().omissions, start: startExport, stop: cancelExport, playhead: audio.playhead, settings, download,
        fileName: (name) => exportFilename(name, 'wav').slice(0, -4),
      })))
    }
    case EFFECT.exportAudio: {
      const raw = readExportSettings()
      if (!raw.length) return
      const settings = JSON.parse(new TextDecoder().decode(raw))
      if (argument === 1) return copyChapters(settings.parts, download, inform)
      if (argument === 2) return finerTrial(settings)
      if (argument === 3) return startVersions(settings)
      if (argument === 4) return copyDetails(settings.sheet, download, inform)
      saveExportPrefs(raw)
      return startExport(settings)
    }
    case EFFECT.exportFilm:
      film.exporting(argument >= 0)
      if (argument >= 0) return checkFilm()
      return
    case EFFECT.exportPicture:
      return argument ? setExportPicture(null) : picturePicker.click()
    case EFFECT.cancelExport:
      return cancelExport()
    case EFFECT.demo: {
      cancelDemo()
      const turn = demoTurn
      return hold.replace('Making the demo song…', () => loadDemo(turn), cancelDemo)
    }
    case EFFECT.chooseReaper:
      return chooseReaperFiles(false, false)
    case EFFECT.addReaperAudio:
      if (argument < 0) {
        reaperSet = null
        return
      }
      return chooseReaperFiles(true, !!argument)
    case EFFECT.buildReaper: {
      const pending = reaperSet
      return importSong(() => buildReaper(pending), () => (reaperSet = null))
    }
    case EFFECT.ardour:
      return chooseReaperFiles(false, true, openArdour)
    case EFFECT.audacity:
      if (argument < 0) {
        audacityProject = null
        return
      }
      if (argument < 2) return chooseAudacityFiles(!!argument)
      {
        const pending = audacityProject
        return importSong(() => importAudacity(pending), () => (audacityProject = null))
      }
    case EFFECT.aaf:
      if (argument < 0) {
        aafSession = null
        return
      }
      if (argument < 2) return chooseAafFiles(!!argument)
      {
        const pending = aafSession
        return importSong(() => importAaf(pending), () => (aafSession = null))
      }
    case EFFECT.chooseLmms:
      if (argument < 0) {
        lmmsSet = null
        return
      }
      return chooseLmmsFiles(false, false)
    case EFFECT.addLmmsAudio:
      return chooseLmmsFiles(true, !!argument)
    case EFFECT.buildLmms: {
      const pending = lmmsSet
      return importSong(() => buildLmms(pending), () => (lmmsSet = null))
    }
    case EFFECT.hydrogen: return hydrogen.ask(argument)
    case EFFECT.saveReaper:
      return argument < 0 ? reaperSave?.abort() : saveReaperProject()
    case EFFECT.saveAaf:
      return argument < 0 ? aafSave?.abort() : saveAafSession()
    case EFFECT.chooseDawproject:
      if (argument < 0) {
        dawprojectSet?.abort?.abort()
        dawprojectSet = null
        return
      }
      return chooseDawprojectFile(argument === 1)
    case EFFECT.buildDawproject: {
      const pending = dawprojectSet
      return importSong(() => buildDawproject(pending), () => {
        pending?.abort.abort()
        dawprojectSet = null
      })
    }
    case EFFECT.exportAbleton: return exportAbleton(!!argument)
    case EFFECT.tracker: {
      if (argument < 0) {
        trackerFile = null
        return
      }
      if (!argument) return chooseTracker()
      const file = trackerFile
      return importSong(() => buildTracker(file), () => (trackerFile = null))
    }
    case EFFECT.exportDawproject:
      return exportDawproject(argument)
    case EFFECT.chooseSampled:
      if (argument >= 2) return enqueue(async () => openInstrument(await sampleFolders.instrument(argument - 2)))
      return chooseInstrument(!!argument)
    case EFFECT.chooseRecordings:
      return chooseRecordings()
    case EFFECT.zoneJob:
      return enqueue(() => zones.work(argument))
    case EFFECT.saveZones:
      return enqueue(() => zones.save(argument))
    case EFFECT.chooseScala:
      return chooseScala()
    case EFFECT.loadSampled:
      return enqueue(loadInstrument)
    case EFFECT.chooseLiveSet:
      return setPicker.click()
    case EFFECT.chooseAudioFolder:
      return argument === 1 ? enqueue(takeUnsure) : chooseAudioFolder(argument === 2 ? findLost : findInFolder)
    case EFFECT.lookForSets:
      if (argument === 2) return plugins.known() && !liveCompanion ? settle(plugins.find()) : undefined
      if (!argument) return chooseSetsFolder()
      if (!liveCompanion?.sets) return show('This needs a newer version of the Bloodline Companion app. Choose a folder instead.')
      return settle(liveSets.lookOnComputer())
    case EFFECT.stopSets:
      return settle(liveSets.stop(!!argument))
    case EFFECT.openFoundSet:
      return enqueue(trackCard.around(async () => {
        const { exports, handle } = ui
        try {
          const found = await liveSets.open(argument)
          if (found) await openLiveSet(found.file, found.search)
        } catch (error) {
          // The app goes on with the next ticked set.
          exports.app_live_missed(handle, false)
          ui.wake()
          throw error
        }
      }))
    case EFFECT.readSetCopies:
      return liveSets.readCopies()
    case EFFECT.buildLiveSet:
      // Clips and presets are added to the open song.
      if (argument || liveSet?.preset) return enqueue(trackCard.around(() => buildLiveSet(!!argument)))
      return importSong(() => buildLiveSet(false), () => (liveSet = null))
    case EFFECT.measure:
      return audio.measure(argument)
    case EFFECT.showLoad:
      audio.showLoad(!!argument)
      compareEffects(!!argument)
      if (argument) showMeasured(2, songPlaying ? gaps.read(audio.opened(), null, -1) : gaps.current)
      return
    case EFFECT.lendSound:
      return lendSound(argument)
    case EFFECT.watch:
      return audio.watch(argument)
    case EFFECT.watchHeld:
      return audio.watchHeld(argument)
    case EFFECT.letHeldGo:
      return audio.letHeldGo(argument)
    case EFFECT.viewMix:
      return audio.view([...pull(ui.exports, Uint32Array, (ptr, length) => ui.exports.app_view_sources(ui.handle, ptr, length))], argument === 1)
    case EFFECT.listenAs:
      return audio.listenAs(argument)
    case EFFECT.measureFile:
      return enqueue(async () => measureFile(await exportPlan()))
    case EFFECT.mixJob:
      return enqueue(async () => (await arrive(() => import('./mixes.js'))).runMixJob(mixHost))
    case EFFECT.creditPage:
      return window.open(['https://github.com/LordEmonad/bloodsynth', 'bloodsynth/LICENSE.txt', 'https://github.com/jondot/dripsynth',
        'drip/LICENSE.txt', 'drip/NOTICE.txt', 'drip/LICENSE-Apache-2.0.txt', 'https://github.com/binpas/synthin',
        'synthin/NOTICE.txt', 'bloodsound/NOTICE.txt'][argument], '_blank', 'noopener')
    case EFFECT.sixFile:
      return chooseSixVoices()
    case EFFECT.tidyJob:
      return enqueue(() => runTidyJob(tidyHost))
    case EFFECT.songFilesJob:
      return enqueue(() => runSongFilesJob(songFilesHost))
    case EFFECT.keepKeys:
      if (argument === 2) return chooseKeys()
      if (argument) return download(new Blob([pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_key_file(ui.handle, ptr, length))], { type: 'text/plain' }), 'Bloodline keys.txt')
      settings.set('shortcuts', new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_key_changes(ui.handle, ptr, length))))
      return listenForKeys()
    case EFFECT.takeBack:
      return liveTake.back(argument)
    case EFFECT.copyImport: {
      const list = new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_import_text(ui.handle, ptr, length)))
      return navigator.clipboard.writeText(list).then(
        () => status('The list is copied. Paste it into a message.'),
        () => { download(new Blob([list], { type: 'text/plain' }), 'Import.txt'); status('Copying failed, so the list is in your downloads.') },
      )
    }
    case EFFECT.saveFile:
      return saveCopy()
    case EFFECT.catchIdea:
      return argument === 3 ? saveCopy(shareFile) : argument === 1 ? enqueue(() => catchIdea(argument)) : hold.replace('Making a new song…', () => catchIdea(argument), () => tellCaught(''))
    case EFFECT.chooseFile: {
      const text = 'The browser needs another click to open a file.'
      takeBack(text)
      return chooseProject(projectPicker, (label, act) => {
        offers.set(text, [label, act])
        show(text)
      })
    }
    case EFFECT.openFile: {
      cancelDemo()
      const file = projectFile
      return hold.replace(`Opening ${file.name}…`, (wanted) => openProjectFile(file, wanted))
    }
    case EFFECT.chooseMidi:
      if (argument === 2) return vitalPicker.click()
      midiPicker.accept = argument ? GUITAR_PRO : '.mid,.midi,.kar'
      return (argument ? scorePicker : midiPicker).click()
    case EFFECT.convertFiles: return settle(convertFiles.perform(argument))
    case EFFECT.loopPack:
      return argument < 0 ? packing?.abort() : saveLoopPack(argument > 0)
    case EFFECT.clickTrack:
      return argument < 0 ? clicking?.abort() : saveClickTrack()
    case EFFECT.saveMidi:
      return saveMidi(MIDI_NAMES[argument])
    case EFFECT.showSheet: {
      const { exports, handle } = ui
      const bytes = pull(exports, Uint8Array, (ptr, length) => exports.app_sheet_file(handle, ptr, length))
      return bytes.length && settle(arrive(() => import('./sheet-view.js')).then((script) => {
        sheetView = script
        script.showSheet(JSON.parse(new TextDecoder().decode(bytes)), (letter) => {
          exports.app_sheet_paper(handle, letter)
          ui.wake()
        })
      }))
    }
    case EFFECT.saveSheet:
      return saveSheet(argument)
    case EFFECT.chooseLyrics:
      return lyricsPicker.click()
    case EFFECT.saveLyrics:
      return saveLyrics(argument)
    case EFFECT.showSongSheet:
      return settle(openSongSheet(ui, { save: (bytes) => download(new Blob([bytes], { type: 'text/plain' }), `${songTitle(ui.handle) || 'Song'}.cho`) }))
    case EFFECT.newProject:
      media.stop(true)
      cancelDemo()
      return hold.replace('Making a new song…', (wanted) => newSong(argument, wanted))
    case EFFECT.video: return film.toggle()
    case EFFECT.drumSteps: return steps.open(argument)
    case EFFECT.micCheck: return settle(arrive(() => import('./mic-check.js')).then(({ openMicCheck }) =>
      openMicCheck(audio.context(), recorder, argument, inputRoutes().find(route => route.track === argument), inputName, runCommand)))
    case EFFECT.loudGuard:
      return void useGuard(argument === 1)
    case EFFECT.room: return argument ? rooms.here() && rooms.change(rooms.here(), { on: argument === 2 }) : settle(arrive(() => import('./room-check.js')).then(({ openRoomCheck }) =>
      openRoomCheck({ context: audio.context(), rooms, findOutput: output.refresh, inputId: inputSettings().id })))
    case EFFECT.tellFault: return settle(tellFault())
    case EFFECT.tuner:
      if (!argument) return settle(arrive(() => import('./tuner-panel.js')).then(({ openTuner }) => openTuner(audio.context(), settings)))
      return settle(arrive(() => import('./sing-pitch.js')).then(({ openSinging }) => openSinging({
        ui, store, track: argument - 1, input: inputSettings(), context: audio.context(),
        current: () => ui?.handle,
        transport: () => ({ playing: heardPlaying, position: songPosition + (heardPlaying ? audio.clock().currentTime - songSeen : 0) }),
      })))
    case EFFECT.album: return settle(albumPanel.perform(argument))
    case EFFECT.credits: return settle(openCredits(ui, download))
    case EFFECT.giveAway: return giveAway()
    case EFFECT.songMix: return settle(openSongMix({
      store, context: audio.context(), withHiddenApp, loadInto, x: ui.exports, loadEngine, download, loadStretch: () => (stretchModule ??= loadStretch()),
      open: (name, json, samples) => new Promise((resolve) => {
        // It is made already, so there is nothing to cancel.
        const end = hold.start('Opening the song…')
        enqueue(async () => {
          let opened = false
          try { opened = await openChecked(name, checkProject(name, { json, samples })) } finally { end(); status(''); resolve(opened) }
        })
      }),
    }))
    case EFFECT.checkMix: return mixCheck.start()
    case EFFECT.stopCheck: return mixCheck.stop()
    case EFFECT.listenLevels: return levelCheck.start()
    case EFFECT.stopLevels: return levelCheck.stop()
    case EFFECT.ringDrums: return argument ? drumRing.start() : drumRing.stop()
    case EFFECT.blendRelatives: return argument ? blendRelatives.start(argument) : blendRelatives.stop()
    case EFFECT.soundNote: return livePlay.sound(argument < 0 ? null : argument >> 7, (argument & 127) / 127)
    case EFFECT.playKey:
      aimKeys()
      return livePlay.press(argument < 0 ? null : argument >> 7, (argument & 127) / 127)
    case EFFECT.repeat: return livePlay.repeat(argument)
    case EFFECT.groove: return grooves(ui, argument)
    case EFFECT.keyNames: return settle(openKeyNames(ui, download, () => runCommand('Playing styles…')))
    case EFFECT.playingStyles: return settle(openPlayingStyles(ui, (on) => settings.set('stylesPlayed', on)))
    case EFFECT.face: return settle(openFace(ui, Math.abs(argument), { automatic: argument < 0, reduced: appearance.motion()[1],
      onAppError, say, update: () => update(true), listen: livePlay.listen,
      press(pitch) {
        if (appFailed) return
        if (pitch !== null) { audio.gesture(); aimKeys() }
        livePlay.press(pitch, 0.8)
        if (pitch === null) aimKeys()
      },
    }))
    case EFFECT.hearPhrase: return argument ? phrase.start() : phrase.stop()
    case EFFECT.keepSoundMarks: return settings.set('sounds', new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_sound_marks(ui.handle, ptr, length))))
    case EFFECT.keepEars: return settings.set('ears', argument)
    case EFFECT.keepEarRounds: return settings.set('earRounds', new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_ear_rounds(ui.handle, ptr, length))))
    case EFFECT.hearChord:
      audio.resume()
      return playChord(argument)
    case EFFECT.hearTuning:
      aimKeys()
      return livePlay.hearTuning(unpackTuning(argument))
    case EFFECT.hearGrip:
      audio.resume()
      return settle(playGrip())
    case EFFECT.usePads: return livePlay.usePads(!!argument)
    case EFFECT.playPad:
      audio.resume()
      return livePlay.playPad(argument)
    case EFFECT.useKeys: return livePlay.useKeys(!!argument)
    case EFFECT.useMidi: return settle(useMidi())
    case EFFECT.midiIn:
      midiIn.perform(argument)
      return argument === 1 ? settle(useMidi()) : undefined
    case EFFECT.fingers:
      settings.set(FINGERS_KEY, argument)
      return setFingers(FINGER_MODES[argument])
    case EFFECT.keepTies:
      return players.keep()
    case EFFECT.guide: return argument ? openGuide(argument < 0 ? 'words' : 'questions', Math.abs(argument)) : openGuide()
    case EFFECT.backup: return settle(backUp())
    case EFFECT.moveSongs: return appDownload && settle(backUp(null, { moveTo: appDownload }))
    case EFFECT.bringSongs: return desktop && settle(backUp(null, { fromBrowser: desktop }))
    case EFFECT.settingsFile: return argument === 1 ? settingsPicker.click() : enqueue(argument ? openWayBack : saveSettings, 0)
    case EFFECT.ownTemplate: return ownTemplates.perform()
    case EFFECT.news:
      settings.set('news', listNews(guide))
      return argument ? openGuide('new') : undefined
    case EFFECT.keepStandIns:
      if (argument === 1) return settings.set('pluginTags', JSON.parse(new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_plugin_tags(ui.handle, ptr, length)))))
      return settings.set('standIns', JSON.parse(new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_stand_ins(ui.handle, ptr, length)))))
    case EFFECT.keepViews:
      return trackViews.keep(store.song(), JSON.parse(new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_track_views(ui.handle, ptr, length)))))
    case EFFECT.keepFolded: return foldedTracks.keep(store.song(), [...pull(ui.exports, Uint32Array, (ptr, length) => ui.exports.app_folded(ui.handle, ptr, length))])
    case EFFECT.saveFiles: return enqueue(savePickedFiles)
    case EFFECT.storeSounds: return argument < 0 ? copied.paste() : argument ? mySounds.use(argument) : mySounds.keep()
    case EFFECT.soundFile: return [mySounds.save, mySounds.choose, mySounds.keepChosen, mySounds.hear, mySounds.hush, mySounds.forget][argument]?.()
    case EFFECT.stageView:
      return settle(stageView.show(argument === 1))
    case EFFECT.setList:
      return settle(arrive(() => import('./setlist.js')).then((script) => {
        setList = script
        return script.openSetList({
          settings, store, context: audio.context, loadEngine,
          closed() { refreshReload(); ui.wake() },
          save: () => store.writable() && saveCurrent(),
          open: json => withHiddenApp(handle => {
            if (!loadInto(handle, json)) throw Error('This song cannot be opened.')
            const plugins = pull(ui.exports, Uint8Array, (...out) => ui.exports.app_plugin_list(handle, ...out))
            if (JSON.parse(new TextDecoder().decode(plugins) || '[]').some(x => !x.frozen)) throw Error('Freeze tracks with plugins or export a stereo mix first.')
            if (ui.exports.app_hardware(handle, 0, 0)) throw Error('Record the hardware synths as audio first.')
            return {
              plan: pull(ui.exports, Float64Array, (...out) => ui.exports.app_plan(handle, 0, ...out)),
              sheet: JSON.parse(new TextDecoder().decode(pull(ui.exports, Uint8Array, (...out) => ui.exports.app_stage_sheet(handle, ...out)))),
            }
          }),
        })
      }))
    case EFFECT.launch:
      listenFirst.started()
      return settle(launch())
    case EFFECT.alignStart: return argument < 0 ? lineUpWords.start() : lineUp.start()
    case EFFECT.ride: return startRide(argument === 1)
    case EFFECT.stopRide: return stopRide()
    case EFFECT.speakers: return startSpeakers()
    case EFFECT.stopSpeakers: return stopSpeakers()
    case EFFECT.alike: return argument === 1 ? alike.start() : alike.stop()
    case EFFECT.alignCancel: return argument < 0 ? lineUpWords.stop() : lineUp.cancel()
    case EFFECT.alignDone: return
    case EFFECT.findBeats: return beats.find(argument)
    case EFFECT.hearBeats: return beats.hear(argument)
    case EFFECT.adaptBeats: return beats.adapt(argument)
    case EFFECT.keepLoop: return keepLoop(argument).catch((error) => show(`The loop was not kept: ${error.message}.`))
    case EFFECT.hearNotes: return hearNotes.start(argument)
    case EFFECT.stopHearing: return hearNotes.stop()
    case EFFECT.clipPitch: return findPitch(argument)
    case EFFECT.findLoop: return findLoop(argument)
    case EFFECT.takeApart: return takeApart(argument)
    case EFFECT.hearSlice: return settle(hearSlice(argument))
    case EFFECT.findHits: return slicing.start(argument)
    case EFFECT.stopHits: return slicing.stop()
    case EFFECT.hearSong: return argument ? songListen.hear(argument) : songListen.stop()
    case EFFECT.hearTemplate: return templateSound.hear(argument)
    case EFFECT.supportListen: return argument ? support.listen() : support.stop()
    case EFFECT.supportSound: return support.compare(argument)
    case EFFECT.findSimilar: return similar.search(argument)
    case EFFECT.beatboxListen: return beatbox.listen(argument)
    case EFFECT.beatboxHear: return beatbox.hear(argument)
    case EFFECT.speechListen: return speechMusic.listen(argument)
    case EFFECT.speechStop: return speechMusic.stop()
    case EFFECT.ownTable: return ownTables.perform(argument)
    case EFFECT.ownTableFile: return ownTables.save(argument)
    case EFFECT.ampCapture: return ampCaptures.perform(argument)
    case EFFECT.findPauses: return cutPauses.start(argument)
    case EFFECT.stopPauses: return cutPauses.stop()
    case EFFECT.findParts: return findParts.start(argument)
    case EFFECT.stopParts: return findParts.stop()
    case EFFECT.makeVoices: return harmonies.start()
    case EFFECT.stopVoices: return harmonies.stop()
    case EFFECT.makeSwells: return swells.start()
    case EFFECT.stopSwells: return swells.stop()
    case EFFECT.twoSongs: return settle(Promise.resolve(twoSongs.perform(argument)))
    case EFFECT.swapSound: return settle(Promise.resolve(swapSound.perform(argument)))
    case EFFECT.hearIdea: return ideas.hear()
    case EFFECT.stopIdea: return ideas.stop()
    case EFFECT.hearBuiltin: return builtin.hear()
    case EFFECT.hushBuiltin: return builtin.hush()
    case EFFECT.placeBuiltin: return enqueue(() => builtin.place(argument).finally(() => {
      // Placed now, so a page that was only hidden must not leave it to the next one as well.
      if (!appFailed && store.writable()) noteUnfinished(store.song(), builtin.unfinished())
    }))
    case EFFECT.openSamples: return settle(sampleFolders.open(argument))
    case EFFECT.forgetSamples: return settle(sampleFolders.forget(argument))
    case EFFECT.folderKit: return settle(folderKits.open(argument))
    case EFFECT.keepMarks: return settle(sampleFolders.keepMarks())
    case EFFECT.addIdea: return ideas.add(enqueue)
    case EFFECT.finish:
      // The work needs much memory, so the project is stored first.
      saveNow()
      return finish.perform(effect, argument)
    case EFFECT.listenFinished:
    case EFFECT.finishedFile:
      return finish.perform(effect, argument)
    case EFFECT.references:
      return matcher.references(argument)
    case EFFECT.match:
      saveNow()
      return matcher.perform(effect, argument)
    case EFFECT.listenMatch:
    case EFFECT.matchControl:
      return matcher.perform(effect, argument)
    case EFFECT.trackFile:
      return argument ? projectPicker.click() : sendTracks()
    case EFFECT.tryTracks:
      return tryTracks(argument)
    case EFFECT.addTracks: {
      const { samples } = friend
      const json = tracksJson()
      return enqueue(() => addFriendsTracks({ json, samples }))
    }
    case EFFECT.compareFile:
      return comparePicker.click()
    case EFFECT.bringTrack: {
      const json = tracksJson()
      return enqueue(() => whatChanged.bring(argument, json))
    }
    case EFFECT.copySound:
      return argument ? settle(capture.start()) : capture.stop()
    case EFFECT.render:
      return enqueue(freezer.run)
    case EFFECT.preferences:
      settle(output.refresh())
      controls.refresh()
      return settle(sendStorage())
    case EFFECT.controllers:
      if (argument === 0) {
        gamepad.askMidi()
        return settle(controls.connect())
      }
      if (argument === 1) return controls.disconnect()
      if (argument === 2) return controls.refresh()
      if (argument === 3) return controls.cancelLearn()
      if (argument === 4) return settle(controls.learnKnobs())
      if (argument === 5) return controls.endKnobs()
      if (argument === 6) return controls.forgetKnobs()
      if (argument === 7 || argument === 8) return controls.chooseKnobs({ here: argument === 8 })
      if (argument === 9 || argument === 10) return controls.chooseKnobs({ macros: argument === 10 })
      if (argument === 11) return settle(Promise.resolve(controls.undoRemove()))
      if (argument >= 100) return settle(Promise.resolve(controls.remove(Math.floor(argument - 100))))
      return
    case EFFECT.controllerLearn: {
      const bytes = pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_controller_learn(ui.handle, ptr, length))
      const key = bytes.length ? new TextDecoder().decode(bytes) : ''
      return settle(controls.learn(key || null))
    }
    case EFFECT.controllerPair: {
      const inIndex = Math.floor(argument % 1024)
      const outIndex = Math.floor(argument / 1024)
      return settle(Promise.resolve(controls.pair(inIndex, outIndex)))
    }
    case EFFECT.useTheme:
      if (argument === 8) {
        const bytes = pull(ui.exports, Uint8Array, (p, n) => ui.exports.app_theme_text(ui.handle, appearance.now()[1], p, n))
        return editColours(new TextDecoder().decode(bytes), appearance)
      }
      if (argument === 11) {
        const bytes = pull(ui.exports, Uint8Array, (p, n) => ui.exports.app_theme_text(ui.handle, appearance.now()[1], p, n))
        return appearance.setOwnTheme(new TextDecoder().decode(bytes))
      }
      // While a person tries colours, the page follows their brightness. 12 goes back to the look as it is kept.
      if (argument > 11) document.documentElement.dataset.theme = THEMES[argument === 12 ? appearance.now()[1] : argument - 13]
      if (argument === 12) return sendAppearance()
      if (argument > 12) return
      if (argument > 8) return appearance.useTrackColours(argument - 9)
      return appearance.useTheme(argument)
    case EFFECT.useMotion:
      return appearance.useMotion(argument)
    case EFFECT.useSize:
      return appearance.useSize(argument)
    case EFFECT.useLanguage:
      useLanguage(argument)
      return
    case EFFECT.keepHues:
      return settings.set('trackHues', argument)
    case EFFECT.keepOwnColour:
      return settings.set('ownColours', [argument, ...ownColours(settings).filter((c) => c !== argument)].slice(0, 8))
    case EFFECT.useNotes:
      useNotes(argument)
      return
    case EFFECT.allowOutputs:
      return settle(output.allow())
    case EFFECT.useOutput:
      return settle(output.use(argument))
    case EFFECT.talkback:
      return settle(talkback.show())
    case EFFECT.useSecond:
      return settle(secondOutput.use(argument).then(listenFirst.keep))
    case EFFECT.secondHas: {
      const { marks, whole } = readSecond()
      secondOutput.hold(marks, whole)
      return listenFirst.keep()
    }
    case EFFECT.useDriver:
      return settle(soundDriver.choose(argument))
    case EFFECT.setDriver:
      return settle(soundDriver.change(argument))
    case EFFECT.driverWindow:
      return soundDriver.window()
    case EFFECT.driverTone:
      return soundDriver.tone()
    case EFFECT.space:
      return argument ? enqueue(() => makeRoom(argument), 0) : settle(saveNow().then(() => tellSpace()))
    case EFFECT.keepStorage:
      return settle(keepStorage())
    case EFFECT.showCopy:
      return settle(folderCopies.show(argument || store.song()))
    case EFFECT.folderCopies:
      return settle([() => folderCopies?.choose(), () => folderCopies?.again(), () => folderCopies?.stop(), async () => saveCopy()][argument]())
    case EFFECT.findCompanion:
      if (argument === 1) return startCompanion()
      if (argument === 2) return window.open(COMPANION_PAGE, '_blank', 'noopener')
      return settle(plugins.find())
    case EFFECT.showCode:
      return settle(plugins.showCode())
    case EFFECT.enterCode:
      return settle(plugins.enterCode(argument))
    case EFFECT.scanPlugins:
      if (argument) return settle(openPluginList(liveCompanion, settings))
      return settle(plugins.scan())
    case EFFECT.pluginPreset:
      if (argument < 0) return settle(savePluginPreset(-argument))
      return settle(plugins.preset(argument, mySounds, pluginTracks))
    case EFFECT.pluginWindow:
      pluginTracks.show(argument)
      return settle(plugins.find())
    case EFFECT.pluginSettings:
      return pluginTracks.list(argument)
    case EFFECT.pluginTexts:
      // The device, and above it the place of the setting in the list.
      return pluginTracks.word(argument % 2 ** 31, Math.floor(argument / 2 ** 31))
    case EFFECT.syncOff:
      return syncPanel.disable()
    case EFFECT.findOutputs:
      return settle(Promise.resolve(midiOut.find()))
    case EFFECT.endNotes:
      releaseHardware()
      return midiOut.endNotes()
    case EFFECT.sendAgain:
      return midiOut.sendAgain(argument)
    case EFFECT.choosePrograms:
      return programPicker.click()
    case EFFECT.syncOn:
      return settle(syncPanel.enable())
    case EFFECT.syncApply:
      return syncPanel.applyConfig()
    case EFFECT.checkUpdate: return installedUpdates?.check()
    case EFFECT.autoUpdate: return installedUpdates?.toggle()
    case EFFECT.reload:
      // Playback or an autosave can start between the click and worker activation.
      if (canReload()) switchVersion?.(canReload)
      return
  }
}

/** Passes the launches that the app asks for to the engine, all together, and the engine's answers to the app. */
async function launch() {
  const { exports, handle } = ui
  // A frozen track plays live for its cells, and the engine has to know before they start.
  audio.planChanged()
  const requests = []
  for (;;) {
    const request = pull(exports, Float64Array, (ptr, length) => exports.app_launch(handle, ptr, length))
    if (!request.length) break
    requests.push(request)
  }
  if (!requests.length) return
  const name = (names, number) => Object.keys(names).find((key) => names[key] === number)
  const answers = await audio.launchAll(requests.map(([action, id, grid, expected, at]) => ({ action: name(LAUNCHES, action), id, grid: name(LAUNCH_GRIDS, grid), expected, at })))
  answers.forEach(({ code, frame, asked, beat }, i) => {
    exports.app_launched(handle, code)
    if (!code) exports.app_capture(handle, requests[i][0], requests[i][1], frame, asked, beat)
  })
  ui.wake()
}

/** Reports what goes wrong in work that nothing waits for. */
function settle(work) {
  return work.catch((error) => {
    if (error instanceof WebAssembly.RuntimeError) onAppError(error)
    else show(error.message)
  })
}

async function useMidi() {
  if (await livePlay.useMidi()) settings.set(MIDI_KEY, true)
}

/** Uses MIDI keyboards again after a reload, if that needs no question. */
async function resumeMidi() {
  const fingers = settings.get(FINGERS_KEY)
  if (fingers && ui.exports.app_finger_mode(ui.handle, fingers)) setFingers(FINGER_MODES[fingers])
  if (!settings.get(MIDI_KEY)) return
  const answer = await navigator.permissions?.query({ name: 'midi' }).catch(() => null)
  if (answer?.state === 'granted') await livePlay.useMidi()
}

const SLEPT = 'The computer slept or paused the sound, so the song stopped where it was. Press Shift+Space to go on from there, or Play to start at the marker.'
const AGAIN = 'The audio device stopped, so Bloodline opened it again. Press Shift+Space to go on from there, or Play to start at the marker.'

/** There is a new output. The recorder belongs to the old one. */
function renewed(switching) {
  matcher.resetReferences()
  // Switching away from the driver must not silently open a browser microphone.
  const leftDriver = recorder?.driver && !audio.driver?.()
  recorder?.interrupt('Recording stopped because the audio device stopped.')
  recorder?.song(0)
  recorder?.close()
  recorder = null
  songPlaying = false
  if (!switching) trouble('sound', AGAIN, true)
  settle(output.refresh())
  if (inputWanted && !leftDriver) settle(openInput(inputWanted))
  songSources()
}

// The number of the last request to play or stop the song.
let songAsked = 0

function playSong(at) {
  songAsked++
  songPlaying = true
  refreshReload()
  audio.play(at)
}

/** Counts in and plays from `at` seconds, up to the end of the loop if one was named. */
function practiceCount(at) {
  const until = loopEnd ?? undefined
  loopEnd = null
  songPlaying = true
  refreshReload()
  const mine = ++songAsked
  audio.count(at, countIn, until).then(({ frame }) => {
    if (frame < 0 && mine === songAsked && ui && !appFailed) ui.exports.app_transport(ui.handle, at, false)
  }, (error) => show(error.message))
}

function sendOutputs({ state, chosen, names }) {
  if (!ui || appFailed) return
  const { exports, handle } = ui
  const text = new TextEncoder().encode(names.join('\n'))
  lend(exports, [text], (ptr, length) => exports.app_outputs(handle, state, chosen, ptr, length))
  ui.wake()
}

function sendSecond({ names, chosen, whole }) {
  if (!ui || appFailed) return
  const { exports, handle } = ui
  const text = new TextEncoder().encode(names.join('\n'))
  lend(exports, [text], (ptr, length) => exports.app_seconds(handle, chosen, whole ? 1 : 0, ptr, length))
  ui.wake()
}

function sendDriver({ names, chosen, words, runs }) {
  const seen = runs ? `${chosen} ${runs.numbers[6]}` : ''
  if (seen !== driverSeen) {
    driverSeen = seen
    settle(secondOutput.refresh())
  }
  if (!ui || appFailed) return
  const { exports, handle } = ui
  const encode = (text) => new TextEncoder().encode(text)
  lend(exports, [encode(names.join('\n')), encode(words)], (...slices) => exports.app_drivers(handle, chosen, ...slices))
  if (runs) lend(exports, [Uint32Array.from(runs.numbers), encode(runs.pairs.join('\n'))], (...slices) => exports.app_driver_runs(handle, ...slices))
  ui.wake()
}

function sendCompanion({ state, count = 0, text = '' }) {
  soundDriver.heard(state)
  if (!ui) return
  const { exports, handle } = ui
  lend(exports, [new TextEncoder().encode(text)], (ptr, length) => exports.app_companion(handle, state, count, ptr, length))
  ui.wake()
}

function sendControllers(state, text = '') {
  if (!ui || appFailed) return
  const { exports, handle } = ui
  lend(exports, [new TextEncoder().encode(text)], (ptr, length) => exports.app_controllers(handle, state, ptr, length))
  ui.wake()
}

function sendFinish(state, values, text = '') {
  const { exports, handle } = ui
  lend(exports, [Float64Array.from(values), new TextEncoder().encode(text)], (...slices) => exports.app_finish(handle, state, ...slices))
  ui.wake()
}

function sendMatch(state, values, text = '') {
  const { exports, handle } = ui
  lend(exports, [Float64Array.from(values), new TextEncoder().encode(text)], (...slices) => exports.app_match(handle, state, ...slices))
  ui.wake()
}

async function newEngine() {
  return new Engine(await WebAssembly.compile(await loadEngine()), audio.sampleRate())
}

async function openPluginPreset(file, track, song) {
  if (track === 0xffffffff) throw Error('Drop a plugin sound on a track.')
  if (file.size > 32 * 1024 * 1024) throw Error('This preset file is larger than 32 MB.')
  const preset = readPreset(new Uint8Array(await file.arrayBuffer()), file.name)
  const app = pluginCalls()
  const sound = soundOf(preset, app.list().map(({ plugin, name }) => ({ id: plugin, name })))
  const companion = liveCompanion
  if (!companion) throw Error('Start Bloodline Companion to load the sound ' + sound + '.')
  const plugin = presetPlugin(preset.id, pickerNames(livePlugins), sound)
  const { id, name } = plugin
  const existing = app.list().find(row => row.track === track && row.plugin === id)
  const revision = ui.exports.app_revision(ui.handle)
  if (song !== store.song()) throw Error('The song changed. Drop the file again.')
  if (!existing) {
    const action = plugin.instrument ? 'Use ' + name + ' in place of any instrument on this track' : 'Add ' + name + ' to this track'
    if (!confirm(action + ' and load “' + preset.name + '”?')) return
  }
  const bytes = existing && preset.id.length === 32 ? preset.state : await acceptedState(companion, plugin, preset, audio.sampleRate())
  if (companion !== liveCompanion || song !== store.song() || revision !== ui.exports.app_revision(ui.handle)) {
    throw Error('The project or companion changed. Drop the file again.')
  }
  const state = toBase64(bytes)
  if (existing) await pluginTracks.preset(existing.device, { id, name, state })
  else {
    const encode = new TextEncoder()
    const ok = lend(ui.exports, [encode.encode(id), encode.encode(state)], (...args) =>
      ui.exports.app_add_plugin_preset(ui.handle, track, ...args))
    if (!ok) throw Error('This track cannot take ' + name + '. Try an empty, unfrozen track.')
    ui.wake()
  }
}

async function savePluginPreset(device) {
  const app = pluginCalls()
  const row = app.list().find(item => item.device === device)
  if (!row || !liveCompanion) throw Error('Open the VST3 plugin in Bloodline Companion before saving its sound.')
  const song = store.song()
  await pluginTracks.preset(device, null)
  if (store.song() !== song || !app.list().some(item => item.device === device && item.plugin === row.plugin)) return
  const bytes = writePreset(row.plugin, fromBase64(app.state(device)))
  download(new Blob([bytes]), fileTitle(row.name) + '.vstpreset')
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
    keyInput: (device) => read('app_plugin_key_input', Float64Array, device),
    state: (device) => text(read('app_plugin_state', Uint8Array, device)),
    keep: (device, state) =>
      woken(lend(ui.exports, [new TextEncoder().encode(state)], (ptr, length) => ui.exports.app_plugin_keep(ui.handle, device, ptr, length))),
    sound: (device, sample, seconds) => woken(ui.exports.app_plugin_sound(ui.handle, device, sample, seconds)),
    settings: (device, all) =>
      woken(lend(ui.exports, [new TextEncoder().encode(JSON.stringify(all))], (ptr, length) => ui.exports.app_plugin_settings(ui.handle, device, ptr, length))),
    texts: (device, setting, all) =>
      woken(lend(ui.exports, [new TextEncoder().encode(JSON.stringify(all))], (ptr, length) => ui.exports.app_plugin_texts(ui.handle, device, setting, ptr, length))),
    writes: () => !!ui.exports.app_plugin_writes(ui.handle),
    stays: (device, setting) => !!ui.exports.app_plugin_stays(ui.handle, device, setting),
    turned: (device, setting, phase, value) => woken(ui.exports.app_plugin_turned(ui.handle, device, setting, phase, value)),
    moved: (device, setting) => woken(ui.exports.app_plugin_moved(ui.handle, device, setting)),
    outputs: (device, names) => woken(lend(ui.exports, [new TextEncoder().encode(JSON.stringify(names))], (ptr, n) => ui.exports.app_plugin_outputs(ui.handle, device, ptr, n))),
    listens: (device, has) => woken(ui.exports.app_plugin_listens(ui.handle, device, has ? 1 : 0)),
    status: (device, status) => woken(ui.exports.app_plugin_status(ui.handle, device, status)),
    cells: () => JSON.parse(text(read('app_plugin_cells', Uint8Array)) || '[]'),
    cellInput: (cell, device, bpm) => read('app_plugin_cell_input', Float64Array, cell, device, bpm),
    cellSound: (cell, device, sample, seconds, ready, bpm) => woken(ui.exports.app_plugin_cell_sound(ui.handle, cell, device, sample, seconds, ready ? 1 : 0, bpm)),
  }
}

/** The functions of the app for freezing and bouncing. */
function renderCalls() {
  const read = (name, Type, ...args) => pull(ui.exports, Type, (ptr, length) => ui.exports[name](ui.handle, ...args, ptr, length))
  return {
    request: () => JSON.parse(new TextDecoder().decode(read('app_render_request', Uint8Array)) || '[]'),
    input: (place) => read('app_render_input', Float64Array, place),
    done(ids) {
      const answer = lend(ui.exports, [Uint32Array.from(ids)], (ptr, length) => ui.exports.app_render_done(ui.handle, ptr, length))
      ui.wake()
      return answer
    },
    cancel: (id) => ui.exports.app_import_cancel(ui.handle, id),
  }
}

/** The functions of the app for sampled copies of instruments. */
function captureCalls() {
  const text = (bytes) => new TextDecoder().decode(bytes)
  const read = (name, Type, ...args) => pull(ui.exports, Type, (ptr, length) => ui.exports[name](ui.handle, ...args, ptr, length))
  const woken = (answer) => {
    ui.wake()
    return answer
  }
  return {
    request: () => JSON.parse(text(read('app_copy_request', Uint8Array)) || 'null'),
    notes: (rows, seconds) => !!lend(ui.exports, [Float64Array.from(rows)], (ptr, length) => ui.exports.app_copy_notes(ui.handle, ptr, length, seconds)),
    input: (device) => read('app_copy_input', Float64Array, device),
    plugins: () => JSON.parse(text(read('app_copy_plugins', Uint8Array)) || '[]'),
    state: (device) => text(read('app_copy_state', Uint8Array, device)),
    sound: (device, sample, seconds) => !!ui.exports.app_copy_sound(ui.handle, device, sample, seconds),
    progress: (done, left) => woken(!!ui.exports.app_copy_progress(ui.handle, done, left)),
    done: (ids, rows) => woken(lend(ui.exports, [Uint32Array.from(ids), Float64Array.from(rows)], (...slices) => ui.exports.app_copy_done(ui.handle, ...slices))),
    cancel: (id) => ui.exports.app_import_cancel(ui.handle, id),
  }
}

/** The functions of the app for clips that follow the tempo. */
function stretchCalls() {
  const read = (name, Type) => pull(ui.exports, Type, (ptr, length) => ui.exports[name](ui.handle, ptr, length))
  const woken = (answer) => {
    ui.wake()
    return !!answer
  }
  return {
    ready: () => read('app_stretches', Uint32Array),
    next: () => stretchRows(read('app_stretch_next', Float64Array)),
    map: (id) => pull(ui.exports, Float64Array, (ptr, length) => ui.exports.app_stretch_map(ui.handle, id, ptr, length)),
    started: (id, frames) => woken(ui.exports.app_stretch_started(ui.handle, id, frames)),
    done: (id, frames) => woken(ui.exports.app_stretch_done(ui.handle, id, frames)),
    drop: (id) => woken(ui.exports.app_stretch_drop(ui.handle, id)),
  }
}

function onPluginEvent(message) {
  // The space bar in the window of a plugin plays the song as it does here.
  if (message.event === 'space') return runCommand(message.shift ? 'Continue from where playback stopped' : 'Play or stop')
  pluginTracks.onEvent(message)
  capture.onEvent(message)
}

function usePluginTags(opened, data) {
  const tags = pluginTags(data)
  return tags && lend(opened.exports, [new TextEncoder().encode(JSON.stringify(tags))], (ptr, length) => opened.exports.app_use_plugin_tags(opened.handle, ptr, length))
}

/** The names of tracks in the JSON of a song, for a sentence. */
function trackNames(json, ids) {
  const { tracks = [] } = JSON.parse(new TextDecoder().decode(json)).project ?? {}
  const names = tracks.filter(({ id }) => ids.includes(id)).map(({ name }) => `“${name}”`)
  return inWords(names.length > 5 ? [...names.slice(0, 4), `${names.length - 4} more tracks`] : names)
}
const inWords = (parts) => (parts.length < 2 ? parts.join() : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`)

/** Says which tracks of other songs lost the finished sound of their plugins to a full disk. */
async function tellRemoved(owners) {
  // The store asked for the room, so it answers only after this.
  await whenStoreOpened
  const rows = (await store.songs()).filter(({ id }) => owners.some(({ song }) => song === id))
  const parts = []
  for (const { id, name } of rows.slice(0, 3)) {
    const tracks = trackNames(await store.readSong(id), owners.filter(({ song }) => song === id).map(({ track }) => track))
    if (tracks) parts.push(`${tracks} in the song “${name}”`)
  }
  if (rows.length > 3) parts.push('tracks in other songs')
  if (parts.length) show(`Storage is running low. Removed the finished sound of the plugins on ${inWords(parts)}. Without the companion app they play without their plugins.`)
}

// The tracks whose finished sound went, and those whose sound found no room.
let lacking = [[], []]
let lackText = ''
let lackTimer = 0
function tellLacking(silent, loose) {
  lacking = [silent, loose]
  clearTimeout(lackTimer)
  // The companion may be about to answer, and then the sound is made again without a word.
  lackTimer = setTimeout(showLacking, silent.length ? Math.max(0, companionBy - performance.now()) : 0)
}

function showLacking() {
  if (!ui || appFailed) return
  offers.delete(lackText)
  const json = lacking.flat().length ? projectJson(ui.handle) : null
  const [silent, loose] = lacking.map((ids) => (ids.length ? trackNames(json, ids) : ''))
  lackText = silent
    ? `The finished sound of the plugins on ${silent} was removed to make room. Until it is made again, you hear ${lacking[0].length > 1 ? 'these tracks' : 'this track'} without plugins.`
    : loose && `Bloodline has no storage space left for the finished sound of the plugins on ${loose}. It is gone when you close the song.`
  if (lackText) offers.set(lackText, silent ? ['Make it again', makeAgain] : ['Try again', makeAgain])
  trouble('plugin sound', lackText)
}

/** Makes and keeps the sound of plugins that is not there, once there is room for it and the companion runs. */
async function makeAgain() {
  if (warnAboutSpace(await navigator.storage?.estimate?.())) show(LITTLE_SPACE)
  else if (liveCompanion) return pluginTracks.keepAgain()
  // Pairing starts there, and the message would cover it.
  else if (!plugins.known()) return runCommand('Preferences: Plugins')
  else {
    startCompanion()
    settle(plugins.find())
    say('Looking for the Bloodline Companion. The sound is made as soon as it runs.')
  }
  // Nothing is made yet, so the message stays.
  showLacking()
}

function useCompanion(companion, list = []) {
  const had = liveCompanion
  liveCompanion = companion
  livePlugins = list
  pluginTracks.use(companion, list)
  songLoading.check()
  settle(soundDriver.use(companion))
  if (!ui) return
  if (companion) trouble('companion', '')
  if (companion?.folders) settle(sampleFolders.connected())
  else if (!companion && had && pluginTracks.sync()) trouble('companion', 'The Bloodline Companion app has stopped. Plugins go on when you start it again.')
  const names = pickerNames(list)
  const json = new TextEncoder().encode(JSON.stringify(names))
  pluginNames = list.length ? json : new Uint8Array(0)
  lend(ui.exports, [json], (ptr, length) => ui.exports.app_plugin_names(ui.handle, ptr, length))
  ui.wake()
}

/** What the song still loads; see `createSongLoading`. `going` says that something was loading just before. */
function loadingParts(from, going) {
  // Another song is on its way.
  if (!ui || appFailed || restoring) return []
  const parts = [...pluginTracks.loading(from), ...audio.loading(from, going)]
  if (!liveCompanion && performance.now() < companionBy && pluginTracks.used()) parts.push({ key: 'companion' })
  // What has just become ready is heard with the next plan, which a hidden page does not make.
  if (going && !document.hidden && (planFrame || ui.exports.app_revision(ui.handle) !== revision)) parts.push({ key: 'plan' })
  return parts
}

function tellLoading(left, total, slow, name) {
  if (!ui || appFailed) return 0
  const start = lend(ui.exports, [new TextEncoder().encode(name)], (ptr, length) => ui.exports.app_loading(ui.handle, left, total, slow ? 1 : 0, ptr, length))
  // A song that has waited starts now, also in a hidden page.
  if (!left) for (const [effect, argument] of drainEffects(ui.exports, ui.handle)) perform(effect, argument)
  ui.wake()
  return start
}

function markRecordings(coming, gone) {
  if (!ui || appFailed) return
  lend(ui.exports, [Uint32Array.from(coming), Uint32Array.from(gone)], (...lists) => ui.exports.app_loading_recordings(ui.handle, ...lists))
  ui.wake()
}

function syncPlugins() {
  pluginTracks.sync()
  // Once the engine has the plan that belongs to this.
  queueMicrotask(songLoading.check)
  // A page that was paired before connects by itself, so that the bar tells whether the companion runs.
  if (companionTried || !plugins.known()) return
  companionTried = true
  companionBy = performance.now() + FIND_MS
  settle(plugins.find()).finally(() => (companionBy = 0))
  songLoading.check()
}

/**
 * The plan once every clip that is heard, or with `silent` every clip, is stretched and every track with plugins is processed. Only
 * the first is a mix, which leaves out the click for the band.
 */
async function finishedPlan({ silent = false } = {}) {
  await songReady(silent)
  return planNow(silent)
}

/** The same plan as the song is now, for one who has waited with `songReady`. */
function planNow(silent, name) {
  const unheard = pluginTracks.unheard()
  if (unheard.length) show(`These plugins are not in the result, because they are not running: ${unheard.join(', ')}.`)
  return silent ? readPlan() : withoutClicks(readPlan(0, name), clicks())
}

/** Resolves once all that `finishedPlan` waits for is there. What is read of the song before anything else is awaited belongs together. */
async function songReady(silent) {
  const what = silent ? 'clips' : 'heard'
  stretches.sync()
  do {
    if (stretches.busy(what)) {
      status('Stretching clips to the tempo…')
      await stretches.settled(what)
      status('')
    }
    syncPlugins()
    await pluginTracks.settled()
    // The song may have changed while the plugins were at work.
  } while (stretches.busy(what))
}

/** The audio of the open song as it is now: `sample(id)` reads it later, whatever happens to the song, until `done()`. */
function songAudio(json = projectJson(ui.handle)) {
  const stored = store.borrow(savedAudioIds(json))
  const made = pluginTracks.borrow()
  return {
    sample: async (id) => made.sample(id) ?? stored.sample(id),
    info: async (id) => made.sample(id) ? undefined : stored.info(id),
    range: stored.range,
    done() {
      made.done()
      stored.done()
    },
  }
}

/** All that an export of sound needs of the song. It never waits, so it is the song at one moment. End it with `audio.done()`. */
function takeSong(silent = false, include = false) {
  const saved = projectJson(ui.handle)
  return { saved, plan: exportMix(planNow(silent), secondOutput.only(), include), clicks: clicks(), picture: exportPicture, audio: songAudio(saved) }
}

/** The clicks for the band in the song. */
function clicks() {
  return findClicks((what) => pull(ui.exports, Uint32Array, (ptr, length) => ui.exports.app_click_tracks(ui.handle, what, ptr, length)))
}

/** Where the song ends in a file of all of it, for `renderMix`. */
const exportChoices = () => JSON.parse(new TextDecoder().decode(readExportSettings()))
const exportSpan = () => songSpan(exportChoices())

/** The same for a file that others get: without the tracks that only the second output has. */
const exportPlan = async (options, include = false) => exportMix(await finishedPlan(options), secondOutput.only(), include)

// Analysis never borrows the playback engine. A replacement or Stop invalidates pending sample reads.
// `answer` is the function of the app that takes progress and the result, `calls` what the analyser is asked.
function createCheck(answer, calls) {
  let running = null
  function stop() {
    running?.worker?.terminate()
    running = null
  }
  async function start() {
    stop()
    const check = {}
    running = check
    function update(progress, bytes = new Uint8Array()) {
      if (running !== check) return
      const { exports, handle } = ui
      const accepted = lend(exports, [bytes], (p, n) => exports[answer](handle, progress, p, n))
      if (!accepted && progress >= 0) return fail(Error('The mix report could not be displayed.'))
      if (progress === 1 || progress < 0) stop()
      ui.wake()
    }
    function fail(error) {
      update(-1, new TextEncoder().encode(error.message?.slice(0, 512) || 'The mix check failed.'))
    }
    try {
      // One after the other, because the plan tells what the engine needs.
      const plan = await finishedPlan()
      const wasm = await loadEngine(plan)
      if (running !== check) return
      const worker = new Worker(new URL('./advice-worker.js', import.meta.url), { type: 'module' })
      check.worker = worker
      worker.onerror = fail
      worker.onmessage = async ({ data }) => {
        if (running !== check) return
        try {
          if (data.id !== undefined) {
            const sample = await audio.load(data.id)
            // The sample may also be in use by the file player or a plugin. Never detach it.
            if (running === check) worker.postMessage({ sample })
          } else if (data.error) fail(Error(data.error))
          else if (data.result) {
            const { exports, handle } = ui
            if (calls === 'advice' && data.clashes) {
              const cb = typeof data.clashes === 'string' ? new TextEncoder().encode(data.clashes) : data.clashes
              lend(exports, [cb], (p, n) => exports.app_clashes(handle, p, n))
            }
            update(1, data.result)
          }
          else update(data.progress)
        } catch (error) {
          fail(error)
        }
      }
      worker.postMessage({ plan, wasm, calls, rate: audio.sampleRate() }, [plan.buffer])
    } catch (error) {
      fail(error)
    }
  }
  return { start, stop }
}
const mixCheck = createCheck('app_mix_check', 'advice')
const levelCheck = createCheck('app_start_levels', 'advice_balance')

// The numbers of `app_storage`.
const KEPT = { no: 0, yes: 1, refused: 2, unknown: 3 }
async function sendStorage(refused = false) {
  const { storage } = navigator
  const { usage = -1, quota = -1 } = (await storage?.estimate?.()) ?? {}
  const kept = desktop ? KEPT.yes : storage?.persisted ? ((await storage.persisted()) ? KEPT.yes : refused ? KEPT.refused : KEPT.no) : KEPT.unknown
  if (appFailed) return
  ui.exports.app_storage(ui.handle, usage, quota, kept)
  ui.wake()
}

/** Shows in the open panel "Space" what everything takes, the largest song first. `note` may be made from all bytes counted. */
async function tellSpace(note = '') {
  await sendStorage()
  const [found, plugins, films, library, temporary] = await Promise.all([store.space(), renders.size(), videos.size(), weighLibrary(), exportFilesSize()])
  const size = (x) => total({ songs: [x], shared: 0, other: 0 })
  found.songs.sort((a, b) => size(b) - size(a))
  const bytes = total(found) + plugins + films + temporary
  const text = typeof note === 'function' ? note(bytes) : note
  const json = new TextEncoder().encode(JSON.stringify({ ...found, writable: store.writable(), note: text, plugins, videos: films, library, temporary }))
  if (appFailed) return
  lend(ui.exports, [json], (ptr, n) => ui.exports.app_space(ui.handle, ptr, n))
  ui.wake()
}

/** Deletes what the panel "Space" asks for: 1 is the sound from plugins, 5 the videos, 7 the files of large exports, and else a song times 8 with 2, 3, 4 or 6. */
async function makeRoom(argument) {
  const [id, what] = [Math.floor(argument / 8), argument % 8]
  try {
    const before = total(await store.space()) + (await renders.size()) + (await videos.size()) + (await exportFilesSize())
    if (what === 1) await renders.clear()
    else if (what === 5) await videos.clear()
    else if (what === 7) await clearExportFiles()
    else if (what === 2) {
      if (id !== store.song()) throw Error('Another song is open now. Nothing was removed.')
      await store.alone(async () => {
        if (!ui.exports.app_space_unused(ui.handle)) throw Error('Stop recording first. Nothing was removed.')
        // The recordings go together with the song that does not name them any more.
        if (!(await saveNow(true))) throw Error('The song could not be saved, so its unused files still take space.')
      })
    } else await store.makeRoom(id, { 3: 'versions', 4: 'stretched', 6: 'doubles' }[what])
    await tellSpace((after) => what === 6 && after >= before ? 'No two of these recordings are the same.' : `Freed ${Math.max(0, (before - after) / 1e6).toFixed(1)} MB. Bloodline may need a moment to count it.`)
  } catch (error) {
    await tellSpace(error?.name === 'QuotaExceededError' ? 'There is no space left even for this. Nothing was deleted. Delete a song, or free space on your disk.' : error.message)
  }
  await watchSpace()
}

/** Warns before the space runs out, once until there is enough again. */
async function watchSpace() {
  const little = warnAboutSpace(await navigator.storage?.estimate?.())
  if (little && !warned) show(LITTLE_SPACE)
  if (!little) takeBack(LITTLE_SPACE)
  warned = little
}

async function keepStorage() {
  await sendStorage(!(await navigator.storage.persist()))
}

/** Imports, exports and the demo take a while and run one after another. Closing the page asks first, unless nothing is `lost` then. */
function enqueue(job, lost = 1) {
  working += lost
  jobs = settle(jobs.then(job)).then(() => (working -= lost))
}

/** Queues an import that becomes a song of its own. For Cancel, `forget` lets go of its files, which ends it, and the preview closes. */
function importSong(job, forget) {
  hold.replace('Importing the song…', job, () => {
    forget()
    if (appFailed) return
    ui.exports.app_escape(ui.handle)
    ui.wake()
  })
}

function readPlan(material = 0, name = 'app_plan') {
  if (appFailed) return new Float64Array(0)
  const { exports, handle } = ui
  try {
    return needed(pull(exports, Float64Array, (ptr, length) => exports[name](handle, material, ptr, length)))
  } catch (error) {
    if (error instanceof WebAssembly.RuntimeError) onAppError(error)
    throw error
  }
}

/** The project of an app instance as JSON. Empty when the app is already closed. */
function projectJson(handle) {
  return pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_save(handle, ptr, length))
}

// Bytes of the last save, so that the next one is asked for in one call, which writes the whole song.
let savedBytes = 0

/** The open song for the store: its JSON with keys for very long settings, and what reads them. Take both at once. */
function songParts() {
  const { exports, handle } = ui
  const json = pull(exports, Uint8Array, (ptr, length) => exports.app_save_apart(handle, ptr, length), savedBytes)
  // Room for a few more clips.
  savedBytes = json.length + 65536
  const read = (key) => lend(exports, [new TextEncoder().encode(key)], (at, n) =>
    pull(exports, Uint8Array, (ptr, length) => exports.app_setting(handle, at, n, ptr, length)))
  return [json, read]
}

// The same for the undo steps.
let stepBytes = 65536

/** The undo steps of the open song, for the store. Take them together with the song. */
function undoSteps() {
  const { exports, handle } = ui
  const steps = pull(exports, Uint8Array, (ptr, length) => exports.app_steps_save(handle, ptr, length), stepBytes)
  stepBytes = steps.length + 65536
  return steps
}

/** Gives the song that was just opened its undo steps back. Whatever is wrong with them, it stays open as it is. */
function useSteps(kept) {
  if (!kept) return
  const done = trySteps(store.song())
  lend(ui.exports, [kept.json, kept.there], (...slices) => ui.exports.app_steps_load(ui.handle, ...slices))
  done()
}

/** The whole open song, without the audio that waits for another one. */
function withoutStrays() {
  const json = projectJson(ui.handle)
  if (!strays.ids.size || !json.length) return json
  return withHiddenApp((app) => {
    loadInto(app, json)
    for (const id of strays.ids) ui.exports.app_import_cancel(app, id)
    return projectJson(app)
  })
}

function validView(view) {
  return [view?.zoom, view?.left, view?.top].every(Number.isFinite) && view.zoom > 0 && view.left >= 0 && view.top >= 0
}

function saveBeforeLeaving() {
  saveNow()
  saveExportSettings()
  // Moving the view alone doesn't change the project revision or start the save timer.
  if (!ui || appFailed || restoring || !store.writable()) return
  const { exports, handle } = ui
  const [json, read] = strays.ids.size ? [withoutStrays()] : songParts()
  if (json.length) store.leave(json, read, undoSteps())
  noteUnfinished(store.song(), builtin.unfinished())
  keepChoices()
  const view = { zoom: exports.app_view(handle, 0), left: exports.app_view(handle, 1), top: exports.app_view(handle, 2) }
  if (validView(view)) settings.set('arrangement', view)
}

/** Stores the choices that only the app knows. */
function keepChoices() {
  const { exports, handle } = ui
  // Under the name `carry`, earlier versions could store false without being asked.
  settings.set('carryLanes', !!exports.app_carry(handle, 2))
  settings.set('explain', !!exports.app_explain(handle, 2))
  settings.set('explainBeside', !!exports.app_explain_beside(handle, 2))
  settings.set('loopStays', !!exports.app_loop_stays(handle, 2))
  settings.set('notesHeight', exports.app_notes_height(handle, -1))
  settings.set('stripPartsOpen', exports.app_strip_parts_open(handle, -1))
  settings.set('instrumentHeight', exports.app_instrument_height(handle, -1))
  settings.set('panelKeys', !!exports.app_panel_keys(handle, 2))
  settings.set('autoWindows', !!exports.app_auto_windows(handle, 2))
  settings.set('ruler', exports.app_ruler_mode(handle, 3))
  settings.set('tours', exports.app_tours(handle, 32))
}

async function saveNow(force = false) {
  // While another song is being opened, only the switch itself saves: the app and the store may be at different songs.
  if ((force !== true && (!saveTimer || restoring)) || appFailed) return false
  clearTimeout(saveTimer)
  saveTimer = 0
  problems.step('save')
  let stored
  const saving = ui.exports.app_revision(ui.handle)
  try {
    const [json, read] = strays.ids.size ? [withoutStrays()] : songParts()
    // Empty when the app is already closed.
    if (!json.length) return false
    windowSong(json)
    stored = store.saveProject(json, read, undoSteps())
  } catch (error) {
    onAppError(error)
    return false
  }
  pendingSaves++
  const ok = await stored
  // A newer save can be queued in the store even after its timer fired.
  pendingSaves--
  if (saving !== storedRevision && store.writable()) {
    folderCopies?.changed()
    copyReminder?.changed(store.song())
  }
  if (ok) {
    storedRevision = saving
    if (!pageClosed) { session.open(); faults.keep() }
  }
  if (!saveTimer && !pendingSaves) sendHostState(ok ? SAVE.saved : SAVE.failed)
  return ok
}

// Whether the song played at the last report.
let heardPlaying = false
const hasNews = createAtRest()
const gaps = createGapLog()
const compareEffects = createComparison(readPlan, () => audio.opened()?.sampleRate, values => showMeasured(3, values))

function onState(state) {
  const { position, time, playing, ringing = false, mixing, peaks, measured, effect, views = [], cuts = new Float64Array(0), loops = new Float64Array(0), latency, launches = new Float64Array(0), switches } = state
  if (!ui || appFailed) return
  if (state.comparison && ui.exports.app_reference_takes(ui.handle)) matcher.compare(state.comparison)
  if (playing !== songPlaying) activeExport?.worker?.postMessage({ type: 'playing', playing: playing && fewCores })
  songPlaying = playing
  refreshReload()
  songPosition = position
  songSeen = time
  // The sound is heard a little after it is made.
  if (playing || heardPlaying || !film.file()) film.follow({ position, playing, at: performance.now() }, () => (audio.opened() ? outputDelay(audio.clock()) : 0))
  lastPlayed.song({ time, position, playing })
  practised.song(state)
  const { exports, handle } = ui
  // Wait for real playback. Starting the worklet and loading samples can take seconds.
  problems.playing(playing && audio.running() && !document.hidden && !activeExport)
  problems.pulse()
  // Before the transport, which may end what is being captured.
  if (switches) lend(exports, [switches], (ptr, length) => exports.app_switches(handle, ptr, length))
  // Keep capture and MIDI on the render timeline. Only the display follows the speakers.
  const shown = playing && audio.clock() !== audio.opened() ? heardPosition(audio.clock(), position, time) : position
  exports.app_transport(handle, shown, playing)
  sheetView?.markSheet(shown, playing)
  lend(exports, [peaks], (ptr, length) => exports.app_meters(handle, ptr, length))
  exports.app_ringing(handle, ringing)
  controls.sync()
  lend(exports, [launches], (ptr, length) => exports.app_launches(handle, ptr, length))
  if (playing) cellTake.heard(state)
  else if (heardPlaying) cellTake.halt()
  if (playing && !heardPlaying) gaps.begin(audio.opened())
  if (state.load !== undefined && (playing || heardPlaying)) {
    showMeasured(2, gaps.read(audio.opened(), position, playing ? state.load : -1))
  } else if (!playing && heardPlaying) gaps.read(audio.opened(), null, -1)
  heardPlaying = playing
  // Six numbers for each track. The second is what it plays and the fifth what comes next.
  if (playing) pluginTracks.watch()
  midiOut.update({ position, time, playing, launches })
  pluginTracks.mix(mixing)
  pluginTracks.playCells([...launches].filter((id, i) => i % 6 === 1 && id > 0), [...launches].filter((id, i) => i % 6 === 4 && id > 0))
  if (measured) showMeasured(0, measured)
  lend(exports, [effect?.values ?? new Float32Array(0)], (ptr, length) => exports.app_effect_meters(handle, length ? effect.device : 0, ptr, length))
  views.forEach((values, i) => lend(exports, [values], (ptr, length) => exports.app_viewed(handle, i, ptr, length)))
  lend(exports, [cuts], (ptr, length) => exports.app_effect_cuts(handle, ptr, length))
  lend(exports, [loops], (ptr, length) => exports.app_loops(handle, ptr, length))
  if (latency !== undefined) sendDelay(latency)
  if (hasNews(state)) ui.wake()
}

/** `kind` is 0 for what plays, 1 for the exported file, 2 for engine load and gaps, 3 for effect timings. */
function showMeasured(kind, values) {
  lend(ui.exports, [values], (ptr, length) => ui.exports.app_measured(ui.handle, kind, ptr, length))
  ui.wake()
}

/** Hands audio to the app and returns its sample id, which `begun` gets before the app shows it. The app keeps only the waveform. */
async function importSample(name, sample, begun = () => {}) {
  const { rate, channels } = sample
  // A long one is in storage already; see `web/long-import.js`.
  const [sides, frames] = channels ? [channels.length, channels[0].length] : [sample.count, sample.frames]
  return importParts(name, { rate, sides, frames, parts: partsOf(sample) }, begun)
}

/** The same from `parts`, which gives `{ parts }` one after the other, each with the next frames of all sides. */
async function importParts(name, { rate, sides, frames, parts: all }, begun = () => {}) {
  const { exports, handle } = ui
  const id = lend(exports, [new TextEncoder().encode(name)], (ptr, length) =>
    exports.app_import_begin(handle, ptr, length, rate, sides, frames),
  )
  if (!id) throw Error('it is empty or too short, or the project is full')
  begun(id)
  try {
    for await (const { parts } of all) {
      // Mono goes in twice, so both slices always have the same length.
      const fed = lend(exports, [parts[0], parts[1] ?? parts[0]], (left, n, right, m) =>
        exports.app_import_feed(handle, id, left, n, right, m),
      )
      if (!fed) throw Error('the import was interrupted')
      await breathe()
    }
  } catch (error) {
    if (!(error instanceof WebAssembly.RuntimeError)) exports.app_import_cancel(handle, id)
    throw error
  }
  return id
}

/** Does what request 354 asks: puts what a looper plays into the song, as one clip or each layer by itself, or presses it. For 0 it only gets the sound ready. */
async function keepLoop(argument) {
  const what = Math.floor(argument / 2 ** 32)
  const device = argument % 2 ** 32
  if (what > 1) return audio.pressLoop(device, what - 2)
  const read = await (what ? audio.readLayers(device) : audio.readLoop(device))
  if (!device) return
  if (!read) throw Error('it is gone or changed meanwhile. Try again')
  const sounds = (what ? layersApart(read) : [read.channels]).map((channels) => ({ rate: read.rate, channels }))
  const ids = []
  storing++
  try {
    for (const [i, sample] of sounds.entries()) {
      // The app shows each one while the others are on their way.
      await importSample(what ? `Layer ${i + 1}` : 'Loop', sample, (id) => (ids.push(id), store.hold(id, sample)))
    }
    const kept = lend(ui.exports, [Uint32Array.from(ids)], (ptr, length) => ui.exports.app_loop_kept(ui.handle, device, ptr, length))
    if (!kept) throw Error('there is no room for it, or a recording is running')
  } catch (error) {
    for (const id of ids.splice(0)) {
      if (!(error instanceof WebAssembly.RuntimeError)) ui.exports.app_import_cancel(ui.handle, id)
      store.letGo(id)
    }
    throw error
  } finally {
    await Promise.all(ids.map((id, i) => store.putSample(id, sounds[i])))
    for (const id of ids) store.letGo(id)
    storing--
  }
  ui.wake()
}

function addSteps({ steps, bars, meter, swing, grid }) {
  const placed = lend(ui.exports, [grid], (ptr, n) =>
    ui.exports.app_steps_add(ui.handle, steps, bars, meter, swing, ptr, n))
  if (!placed) throw Error('Check the recording and the available tracks. If the start marker is in another time signature now, open Drum steps again.')
  ui.wake()
}

const media = connectFolders({
  picker: document.getElementById('import-folder'),
  enqueue: (job) => enqueue(() => { problems.step('import'); return job() }),
  show, status, decode: (file, signal) => decodeToStore(file, signal, { decode: audio.decode, store, status }), loading: trackCard, openOurFile, openLiveSet, openPresets, openFmBanks, openVital, openTracker, openVideo: (file) => film.open(file), openTuning, importMidi, importScore, importGuitarPro, importLyrics, importFile,
  offerSong(files) {
    lend(ui.exports, [new TextEncoder().encode(JSON.stringify(files))], (ptr, length) => ui.exports.app_song_files(ui.handle, ptr, length))
    ui.wake()
  },
})

/** The id of a recording of the song that is stored with the same sound as the new one, or undefined. The app knows which look the same. */
async function storedTwin(id, sample) {
  for (let other = 0; (other = ui.exports.app_sampled_twin(ui.handle, id, other)); ) {
    if (await store.isSame(other, sample)) return other
  }
}

/** Feeding the last frame already fills Project audio. A point also places the sample on the lanes. */
async function importFile({ file, tags, sample }, point, previous, signal, onShared = () => {}) {
  const { exports, handle } = ui
  let id = previous
  let like
  let fresh = 0
  try {
    if (!id) {
      const name = tags.title || file.name.replace(/\.[^.]+$/, '') || file.name
      const bpm = tags.oneShot ? 0 : tags.bpm || await resolveImportTempo(file, sample, { findTempo })
      const measured = tags.loopBpm ? await findTempo(sample) : 0
      if (signal.aborted) return
      // The song lists it from the last piece on. A save before it is stored takes it from here.
      id = await importSample(name, sample, (made) => store.hold(fresh = made, sample))
      if (tags.loopBpm) exports.app_import_loop(handle, id, bpm, tags.key?.tonic ?? -1, tags.key?.minor == null ? -1 : Number(tags.key.minor), measured)
      else if (bpm) exports.app_import_tempo(handle, id, bpm)
      if (sample.recorded >= 0) exports.app_import_recorded(handle, id, sample.recorded, 1)
      like = await storedTwin(id, sample)
    }
    if (point && !exports.app_import_end(handle, id, ...point)) {
      if (!previous) exports.app_import_cancel(handle, id)
      throw Error('there is no room for it in the project')
    }
    if (!previous && await store.putSample(id, sample, like)) onShared()
  } finally {
    if (fresh) store.letGo(fresh)
  }
  ui.wake()
  return id
}

// Recording. The recorder is made when a track is armed for the first time.
const INPUT = { closed: 0, open: 1, refused: 2 }
const INPUT_KEY = 'bloodline.input'
let lastProblem = ''
let inputs = []
// The name of the open input. Measured delays are kept by it.
let inputName = ''
let inputRequest = 0
// Whether the app wants an input, and what was said when it went away by itself, with `cut` if that ended a recording.
let inputWanted = false
let inputLost = null
let countIn = 4
// What the next take has of played notes: 0 none, 1 beside audio, 2 nothing else, and 2 more if they join the clips that are there.
let takeNotes = 0
// Where the loop ends that the next take goes round, in seconds; null if it does not.
let loopEnd = null
// Whether the next take leaves the song alone and starts with its first sound.
let takeSound = false
// How loud the input must be for a take that waits for sound, and after how many seconds of quiet the next one ends, 0 for
// never; null if it does not wait.
let waitMark = 1
let waitQuiet = null
// The two marks, in seconds of the song, if the next take is only what lies between them.
let takeMarks = null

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

function inputState(state, channels = 0) {
  ui.exports.app_input(ui.handle, state, channels)
  ui.wake()
}

function onLevel(device, song = []) {
  // Empty once the input is closed.
  if (!device.length && !song.length) return inputState(INPUT.closed)
  let peaks = device
  if (song.length) {
    peaks = new Float32Array(SONG + song.length)
    peaks.set(device)
    peaks.set(song, SONG)
  }
  lend(ui.exports, [peaks], (ptr, length) => ui.exports.app_input_levels(ui.handle, ptr, length))
  ui.wake()
}

/**
 * What each armed track records: `{ track, channels }`, with one or two channels of the input, from 0. For the sound of the
 * song these begin at `SONG`, and `song` is its source for `audio.outlets`.
 */
function inputRoutes() {
  const words = pull(ui.exports, Uint32Array, (ptr, length) => ui.exports.app_input_routes(ui.handle, ptr, length))
  let songs = 0
  return Array.from({ length: words.length / 4 }, (_, i) => {
    const [track, first, count, after] = words.slice(4 * i)
    if (!first) {
      const at = SONG + 2 * songs++
      return { track, channels: [at, at + 1], song: { track: count, after: !!after } }
    }
    return { track, channels: Array.from({ length: count }, (_, k) => first - 1 + k) }
  })
}

function onRecordingProblem(text, ended, passing) {
  lastProblem = text
  if (capture.problem(text, ended)) return
  if (passing) inform(text)
  else show(text)
  if (!ended) return
  // The song goes on, with what there is as a loop.
  if (cellTake.active()) return cellTake.finish()
  audio.stop()
  keepTake()
}

function makeRecorder() {
  recorder ??= createRecorder({
    context: audio.context(), driver: audio.driver?.(), onLevel, onProblem: onRecordingProblem, listen: audio.connectInput, listenToSong: audio.connectSong,
    beforeRecord: talkback.record,
    onSolved: takeBack,
    onLost: (cut) => (inputLost = { text: lastProblem, cut }),
  })
}

/** Has the engine give what armed tracks record of the song. */
function songSources() {
  const sources = inputRoutes().flatMap(({ song }) => song ?? [])
  if (!sources.length && !recorder) return
  makeRecorder()
  audio.outlets(sources)
  recorder.song(2 * sources.length).catch((error) => show(error.message))
}

/** Opens the chosen input, or closes it. */
async function openInput(wanted) {
  inputWanted = wanted
  inputLost = null
  const mine = ++inputRequest
  if (!wanted) return recorder?.close()
  let state = INPUT.refused
  let channels = 0
  try {
    talkback.stop()
    makeRecorder()
    const opened = await recorder.open(inputSettings().id)
    inputName = opened.label
    channels = opened.channels
    state = INPUT.open
  } catch (error) {
    // A newer request, or closing, ended this one.
    if (mine === inputRequest) show(inputProblem(error))
  }
  // Browsers tell the names only once an input has been opened.
  const found = (await recorder?.inputs().catch(() => null)) ?? []
  if (mine !== inputRequest) return
  inputs = found
  const { id } = inputSettings()
  const used = inputs.findIndex((one) => (state === INPUT.open ? one.label === inputName : one.id === id))
  const labels = inputs.map((one) => one.label)
  if (recorder?.driver) labels.push(...recorder.channelNames)
  const names = new TextEncoder().encode(labels.map((name) => name.replaceAll('\n', ' ')).join('\n'))
  lend(ui.exports, [names], (ptr, length) => ui.exports.app_inputs(ui.handle, ptr, length, recorder?.channelNames.length ? 0xffffffff : Math.max(0, used)))
  inputState(state, channels)
}

/** Evens out the room for the ears with the bands of `web/rooms.js`, or not for null, and tells the app. */
function useRoom(state, bands) {
  audio.evenOut(bands)
  if (!ui || appFailed) return
  ui.exports.app_room(ui.handle, state)
  ui.wake()
}

/** Hands the choices for the metronome to the engine and keeps them. */
function useClicks() {
  const [level, sound, parts, time, song] = pull(ui.exports, Float64Array, (ptr, length) => ui.exports.app_clicks(ui.handle, ptr, length))
  settings.set('clicks', { level, sound, parts, time })
  audio.clicks({ level, sound, parts, song })
}

/** One click of the sound under the pointer, without changing the metronome. */
function hearClickSound(sound) {
  const context = audio.context()
  // Clicks asked for while the output still waits would all sound at once later.
  if (context.state !== 'running') return void context.resume().catch(() => {})
  const ears = toEars(context)
  const from = context.currentTime
  const osc = context.createOscillator()
  const gain = context.createGain()
  const wood = sound === 1
  const beep = sound === 2
  osc.frequency.value = wood ? 1150 : beep ? 1318.5 : 1600
  gain.gain.setValueAtTime(0.0001, from)
  gain.gain.exponentialRampToValueAtTime(0.2, from + 0.004)
  gain.gain.exponentialRampToValueAtTime(0.0001, from + (beep ? 0.08 : 0.05))
  osc.connect(gain).connect(ears)
  osc.start(from)
  osc.stop(from + 0.1)
  if (wood) {
    const over = context.createOscillator()
    const overGain = context.createGain()
    over.frequency.value = 1150 * 2.57
    overGain.gain.setValueAtTime(0.08, from)
    overGain.gain.exponentialRampToValueAtTime(0.0001, from + 0.04)
    over.connect(overGain).connect(ears)
    over.start(from)
    over.stop(from + 0.05)
  }
}

/** Opens the input again that went away by itself, once it is back. */
async function reopenInput() {
  const said = inputLost
  if (!said || take) return
  const found = (await recorder.inputs()).map((one) => one.id)
  const { id } = inputSettings()
  if (inputLost !== said || take || !(id ? found.includes(id) : found.length)) return
  await openInput(inputWanted)
  // Who was recording must still read that it ended.
  if (recorder?.opened() && !said.cut) takeBack(said.text)
}

/** The driver reports the trip in frames. A saved browser measurement belongs only to the browser input. */
const recordingDelay = () => recorder.driver ? recorder.latency().total : inputSettings().delays[inputName] ?? recorder.latency().total

/**
 * Tells the app how late you hear yourself: a sound takes as long from the input to the output as from the output to the
 * input, plus the `latency` of the effects in frames. Twice a second at most, as browsers correct their estimates.
 */
let delayTold = 0
function sendDelay(latency) {
  if (!recorder || performance.now() - delayTold < 500) return
  delayTold = performance.now()
  ui.exports.app_input_delay(ui.handle, recordingDelay(), latency / audio.sampleRate(), !!recorder.driver || inputName in inputSettings().delays)
}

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

/** Hands over the notes that were played last (0), or forgets those (1) or all (2). */
function keepPlayed(what) {
  if (what) return what === 1 ? lastPlayed.forget() : lastPlayed.clear()
  const { track, run, events, others } = lastPlayed.offer() ?? {}
  if (!track) return
  const { beat, end, bpm } = run ?? { beat: 0, end: 0, bpm: 0 }
  const beside = others.flatMap((other) => [other.track, other.events.length, ...other.events.flat()])
  lend(ui.exports, [Float64Array.from(events.flat()), Float64Array.from(beside)], (...slices) => ui.exports.app_keep_played(ui.handle, track, run !== null, beat, end, bpm, ...slices))
  ui.wake()
}

function record(at) {
  talkback.record()
  const adds = takeNotes > 2
  const notes = adds ? takeNotes - 2 : takeNotes
  const loop = loopEnd === null ? null : { start: at, end: loopEnd }
  const sound = takeSound
  const marks = takeMarks && { start: takeMarks.start - at, end: takeMarks.end - at }
  takeNotes = 0
  loopEnd = null
  takeSound = false
  takeMarks = null
  const quiet = waitQuiet
  waitQuiet = null
  const count = () => audio.count(at, countIn)
  const track = notes ? ui.exports.app_live_track(ui.handle) : 0
  if (notes === 2) {
    const counted = count()
    counted.then(({ frame }) => frame >= 0 && store.rescue.begin({ at, track, loop, adds }), () => {})
    liveTake.begin(counted).catch((error) => {
      show(error.message)
      audio.stop()
      liveTake.end()
      endTake([])
    })
    return
  }
  const both = () => {
    const counted = count()
    // A song that does not start is reported once, by the recording.
    if (notes) liveTake.begin(counted).catch(() => {})
    return counted
  }
  try {
    // Two tracks can record the same channel, which is kept once.
    const routes = inputRoutes()
    const use = [...new Set(routes.flatMap(({ channels }) => channels))]
    const parts = routes.map(({ channels }) => channels.map((channel) => use.indexOf(channel)))
    const rate = audio.sampleRate()
    const idea = ui.exports.app_idea_track(ui.handle)
    const songs = routes.flatMap(({ song }) => song ?? [])
    let delay = recordingDelay
    if (songs.length) {
      // The song is recorded without a way through the computer. Beside an input it waits for as long as that takes.
      const later = songs.length < routes.length ? Math.min(Math.round(recordingDelay() * rate), rate) : 0
      audio.outlets(songs, later)
      delay = () => later / rate
    }
    const names = routes.map(({ channels, song }) => (routes.length === 1 ? '' : song ? `, ${song.track ? 'a track' : 'Main'}` : `, ${channels.length === 1 ? 'input' : 'inputs'} ${channels.map((channel) => channel + 1).join(' + ')}`))
    if (quiet !== null) {
      soundWait.begin({ use, mark: waitMark, quiet, rate, info: { at, track: 0, parts } })
      take = { waits: true, parts, names, heard: false }
      return refreshReload()
    }
    take = startTake(recorder, rate, both, delay, {
      loop,
      marks,
      use,
      sound,
      keep: { begin: (info) => store.rescue.begin({ ...info, at, track, parts, adds, idea }), piece: store.rescue.piece },
    })
    take.parts = parts
    take.sound = sound
    take.names = names
    refreshReload()
  } catch (error) {
    show(error.message)
    return endTake([])
  }
  take.started.catch((error) => {
    show(error.message)
    audio.stop()
    keepTake()
  })
}

/** Ends the take in the app, with a sample for each track that records sound. */
function endTake(ids, { offset, pass, takes, take: chosen } = { offset: 0, pass: 0, takes: 1, take: 0 }) {
  take = null
  refreshReload()
  const placed = lend(ui.exports, [Uint32Array.from(ids)], (ptr, length) =>
    ui.exports.app_take(ui.handle, ptr, length, offset, pass, takes, chosen))
  ui.wake()
  settle(reopenInput())
  return placed
}

/** Hands the recording to the app. Does nothing if there is none, or if it is already on its way. */
async function keepTake() {
  if (take?.waits) return soundWait.stop()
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
  if (channels[0].length <= offset * rate) {
    store.rescue.end()
    const placed = endTake([])
    status(mine.sound
      ? 'No sound reached the track. Check its input or turn off Start with the first sound.'
      : 'Stopped during the count-in. Wait for it to finish, or choose Off to record straight away.')
    return placed
  }
  const made = []
  try {
    await importTake(mine, rate, channels, made)
    if (!endTake(made.map(([id]) => id), recording)) show('Not every recording fitted on its track. You find them under Project audio.')
    keepGaps(made.map(([id]) => id), recording)
    await keepRecordings(made)
  } catch (error) {
    if (error instanceof WebAssembly.RuntimeError) return onAppError(error)
    if (take === mine) {
      for (const [id] of made) ui.exports.app_import_cancel(ui.handle, id)
      endTake([])
    }
    store.rescue.hold()
    show(`The recording was not kept: ${error.message}.${store.writable() ? ' Restart Bloodline to try once more.' : ''}`)
  }
}

/** Remembers where sound is missing in new recordings, and has their clips show it. The recorder has said how much is missing. */
function keepGaps(ids, { rate, gaps }) {
  if (!gaps.length) return
  const rows = ids.flatMap((id) => gaps.flatMap(({ at, frames }) => [id, at / rate, frames / rate]))
  if (!lend(ui.exports, [Float64Array.from(rows)], (ptr, length) => ui.exports.app_use_gaps(ui.handle, ptr, length))) return
  status('Sound is missing where the clip is marked red. “Next gap in the recording” in the clip menu, under Takes, goes from one to the next.')
  ui.wake()
}

/** Imports the sound of each track of a take, and adds `[id, sample]` of it to `made`. */
async function importTake({ parts, names }, rate, channels, made) {
  const name = `Recording ${new Date().toLocaleTimeString()}`
  for (const [i, part] of parts.entries()) {
    const sample = { rate, channels: part.map((k) => channels[k]) }
    made.push([await importSample(`${name}${names[i]}`, sample), sample])
  }
}

/** Hands a piece to the app that waited for sound, and stores it with the song. After the `last` one the app waits no longer. */
async function placePiece({ rate, channels, gaps = [], error }, last) {
  const mine = take
  const made = []
  let handed = false
  try {
    if (error) throw error
    if (channels[0].length) {
      mine.heard = true
      await importTake(mine, rate, channels, made)
      const ids = Uint32Array.from(made, ([id]) => id)
      handed = true
      const placed = last ? endTake(ids) : lend(ui.exports, [ids], (ptr, length) => ui.exports.app_wait_piece(ui.handle, ptr, length))
      keepGaps(made.map(([id]) => id), { rate, gaps })
      if (!placed) show('Not every recording fitted on its track. You find them under Project audio.')
    } else if (last) {
      endTake([])
      if (!mine.heard) status('Nothing was louder than the mark. Drag the mark on the meter to the left, then try again.')
    }
    ui.wake()
    return await keepRecordings(made, false)
  } catch (problem) {
    if (problem instanceof WebAssembly.RuntimeError) onAppError(problem)
    else {
      if (!handed) for (const [id] of made) ui.exports.app_import_cancel(ui.handle, id)
      if (last && take === mine) endTake([])
      store.rescue.hold()
      show(`The recording was not kept: ${problem.message}.${store.writable() ? ' Restart Bloodline to try once more.' : ''}`)
    }
    throw problem
  }
}

/** Makes takes of one place out of the pieces that were recorded one after the other. If that fails, their sound stays in the project. */
async function stackPieces() {
  const [tracks, ...ids] = pull(ui.exports, Uint32Array, (ptr, length) => ui.exports.app_wait_pieces(ui.handle, ptr, length))
  if (!tracks) return
  const made = []
  try {
    const all = []
    for (const id of ids) {
      const info = await store.sampleInfo(id)
      if (!info) throw Error('a piece is missing from storage')
      all.push({ ...info, id })
    }
    let pass = 0
    for (let i = 0; i < tracks; i++) {
      const takes = stackTakes(all.filter((_, k) => k % tracks === i))
      const { rate, sides, frames, chunkFrames } = takes
      pass = takes.pass / rate
      const parts = async function* () {
        for (let at = 0; at * chunkFrames < frames; at++) yield { parts: (await takes.readChunk(at, store.sample)).map((data) => data.subarray(0, frames - at * chunkFrames)) }
      }
      made.push([await importParts(`Takes ${new Date().toLocaleTimeString()}`, { rate, sides, frames, parts: parts() }), takes])
    }
    if (!lend(ui.exports, [Uint32Array.from(made, ([id]) => id)], (ptr, length) => ui.exports.app_wait_stack(ui.handle, ptr, length, pass))) throw Error('there is no room for them')
    const marks = []
    for (const [index, id] of ids.entries()) {
      const rows = pull(ui.exports, Float64Array, (ptr, n) => ui.exports.app_sample_gaps(ui.handle, id, ptr, n))
      const start = Math.floor(index / tracks) * pass
      for (let i = 0; i < rows.length; i += 2) marks.push(made[index % tracks][0], start + rows[i], rows[i + 1])
    }
    if (marks.length) lend(ui.exports, [Float64Array.from(marks)], (ptr, n) => ui.exports.app_use_gaps(ui.handle, ptr, n))
    ui.wake()
  } catch (error) {
    if (error instanceof WebAssembly.RuntimeError) return onAppError(error)
    for (const [id] of made) ui.exports.app_import_cancel(ui.handle, id)
    return show(`The pieces could not become takes: ${error.message}. You find each under Project audio.`)
  }
  await keepRecordings(made, false)
}

/** Stores recordings, `[id, sample]` each, with their project. A sample is whole or has a `readChunk`, as `stackTakes` makes it. Only then is the copy for a crash no longer needed, which `ends` forgets. Resolves to whether the song was saved. */
async function keepRecordings(made, ends = true) {
  storing++
  try {
    // Asked for all at once, so that the engine and the preview, which read them now, find every one. They are written in turn.
    await Promise.all(made.map(([id, sample]) => sample.readChunk ? store.putSampleChunks(id, sample) : store.putSample(id, sample)))
  } finally {
    storing--
  }
  refreshReload()
  const saved = await saveNow(true)
  if (!saved && made.length && store.writable()) store.rescue.hold(made.map(([id]) => id), ends)
  else if (saved && ends) store.rescue.end()
  return saved
}

/** The list of audio in a saved song, empty for a damaged one. */
function samplesOf(json) {
  try {
    return JSON.parse(new TextDecoder().decode(json)).samples ?? []
  } catch {
    return []
  }
}

/** Says what the page before did not finish, which the song cannot show by itself. */
function tellCutOff() {
  const { name, lost: gone } = store.cutOff()
  // Built-in sounds were made again.
  const lost = gone.filter((id) => !store.has(id))
  if (name) show(`Bloodline closed while ${name} was being imported, so its song was not made. Import it again.`)
  if (!lost.length) return
  const names = JSON.parse(new TextDecoder().decode(saved)).samples.filter(({ id }) => lost.includes(id)).map((sample) => sample.name)
  const more = names.length > 5 ? ` and ${names.length - 5} more` : ''
  show(`Bloodline closed before ${files(lost.length)} could be stored: ${names.slice(0, 5).join(', ')}${more}. Clips that use ${lost.length === 1 ? 'it' : 'them'} are silent. Import ${lost.length === 1 ? 'it' : 'them'} again.`)
}

/** Brings back what a crash or a reload cut off: sound on a track of its own, and notes on theirs. Or says how old the song is. */
async function recover(starting = false) {
  if (starting) tellCutOff()
  const { rate, waits, played: began, loop, at, from, end, channels, parts, track, adds, idea = 0, notes = [], gaps = [] } = (await store.rescue.read()) ?? {}
  // Pieces that waited for sound begin with the first one that is not stored.
  const played = waits ? from : began
  const last = channels ? end : 0
  const sounds = channels && played < last
  if (!sounds && !notes.length) {
    if (at !== undefined) store.rescue.end()
    if (starting && saved && session.lost && store.writable()) {
      const time = new Date(session.lost).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
      inform(`Bloodline closed unexpectedly, and your song is back as it was at ${time}.`)
    }
    return
  }
  const back = []
  try {
    const made = []
    if (sounds) {
      const found = findTakes({ from, end: last, played, loop, rate })
      const all = Array.from({ length: channels }, (_, i) => i)
      for (const part of parts ?? [all]) {
        const sound = []
        for (const channel of part) {
          // The last round of a loop is filled up with silence.
          const whole = new Float32Array(found.end - from)
          whole.set((await store.rescue.sound(channel)).subarray(0, whole.length))
          sound.push(whole)
        }
        const name = made.length ? `Rescued recording ${made.length + 1}` : 'Rescued recording'
        made.push([await importSample(name, { rate, channels: sound }), { rate, channels: sound }])
      }
      const placed = lend(ui.exports, [Uint32Array.from(made, ([id]) => id)], (ptr, length) =>
        ui.exports.app_rescue(ui.handle, ptr, length, at, found.offset, found.pass, found.takes, found.take, idea))
      if (!placed) {
        for (const [id] of made) ui.exports.app_import_cancel(ui.handle, id)
        throw Error('there is no room for it in the project')
      }
      keepGaps(made.map(([id]) => id), { rate, gaps })
      if (gaps.length) show(gapsText(gaps, rate))
      back.push(`${Math.round((last - Math.max(from, played)) / rate)} seconds of sound${made.length > 1 ? ` from ${made.length} tracks` : ''}`)
    }
    if (notes.length) {
      const whole = Math.max(sounds ? (last - played) / rate : 0, ...notes.map((part) => part.seconds))
      let placed = false
      // Several players each have their own.
      for (const on of new Set(notes.map((part) => part.track ?? track))) {
        const events = Float64Array.from(notes.filter((part) => (part.track ?? track) === on).flatMap((part) => part.events.flat()))
        placed = !!lend(ui.exports, [events], (ptr, length) =>
          ui.exports[adds ? 'app_rescue_added' : 'app_rescue_notes'](ui.handle, on, at, whole, loop?.end ?? 0, ptr, length)) || placed
      }
      if (placed) back.push('the notes you played')
      else if (!sounds) return store.rescue.end()
    }
    ui.wake()
    inform(`Your recording was cut off, and ${back.join(' and ')} are back in the song.`)
    if (made.length) await keepRecordings(made)
    else if (await saveNow(true)) store.rescue.end()
  } catch (error) {
    if (error instanceof WebAssembly.RuntimeError) return onAppError(error)
    store.rescue.hold()
    show(`A recording that was cut off could not be brought back: ${error.message}.`)
  }
}

/** Hands a MIDI file to the app, which says in the status bar what came of it. */
async function importMidi(file, x, y) {
  if (file.size > MAX_MIDI_BYTES) throw Error('it is too large')
  await importNotes('app_midi_import', file, new Uint8Array(await file.arrayBuffer()), x, y)
}

/** Does the same with a Guitar Pro file. */
async function importGuitarPro(file, x, y) {
  await importNotes('app_guitarpro_import', file, await readGuitarPro(file), x, y)
}

async function importNotes(call, file, bytes, x, y) {
  const { exports, handle } = ui
  const available = await familiesForNotes()
  if (handle !== ui.handle) return
  const name = new TextEncoder().encode(file.name.replace(/\.[^.]+$/, '') || file.name)
  status('')
  lend(exports, [name, bytes], (...slices) => exports[call](handle, ...slices, x, y, !available))
  ui.wake()
}

/** Hands sheet music to the app, which shows what is in it, or says in the status bar why it cannot. */
async function importScore(file, x, y) {
  const bytes = await readScore(file)
  await sayFirst(`Reading ${file.name}…`)
  await importNotes(/\.abc$/i.test(file.name) ? 'app_abc_open' : 'app_score_open', file, bytes, x, y)
}

/** Has a worker read sounds made for Vital. The app then shows what comes in and what does not. */
async function openVital(found, [x, y], signal) {
  const { exports, handle } = ui
  status(found.length === 1 ? `Reading ${found[0].path}…` : `Reading ${found.length} sounds…`)
  try {
    const { MAX_SOUNDS } = await arrive(() => import('./vital.js'))
    const { sounds, waves } = await ask(new URL('./vital-worker.js', import.meta.url), { files: found.slice(0, MAX_SOUNDS).map(({ file }) => file) })
    if (signal.aborted || handle !== ui.handle) return
    lend(exports, [new TextEncoder().encode(JSON.stringify(sounds)), waves], (...slices) => exports.app_vital_open(handle, ...slices, x, y))
    if (found.length > MAX_SOUNDS) show(`Only the first ${MAX_SOUNDS} of ${found.length} sounds were read. Drop the others after these.`)
  } finally {
    status('')
    ui.wake()
  }
}

/** Voices for Six operators. The app lists them, or says in the status bar why it cannot. */
function chooseSixVoices() {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.syx' })
  input.onchange = () => enqueue(async () => {
    const [file] = input.files
    if (!file) return
    // The largest bank has 4,104 bytes, but some files hold other messages too.
    if (file.size > 4 * 2 ** 20) return status('Could not open ' + file.name + ': it is too large for a file of voices.')
    const name = new TextEncoder().encode(file.name.replace(/\.syx$/i, ''))
    const bytes = new Uint8Array(await file.arrayBuffer())
    status('')
    lend(ui.exports, [name, bytes], (...slices) => ui.exports.app_six_open(ui.handle, ...slices))
    ui.wake()
  })
  input.click()
}

function saveMidi(name) {
  const { exports, handle } = ui
  const bytes = pull(exports, Uint8Array, (ptr, length) => exports.app_midi_file(handle, ptr, length))
  download(new Blob([bytes], { type: 'audio/midi' }), name)
}

/** Hands a lyrics file to the app, which says in the status bar what came of it. */
async function importLyrics(file) {
  if (file.size > MAX_LYRICS_BYTES) throw Error('it is larger than 1 MB, too large for lyrics')
  const { exports, handle } = ui
  const bytes = new Uint8Array(await file.arrayBuffer())
  status('')
  lend(exports, [new TextEncoder().encode(file.name), bytes], (...slices) => exports.app_lyrics_open(handle, ...slices))
  ui.wake()
}

function saveLyrics(kind) {
  const { exports, handle } = ui
  const bytes = pull(exports, Uint8Array, (ptr, length) => exports.app_lyrics_file(handle, ptr, length))
  if (!bytes.length) return
  const [ending, type] = LYRICS_FILES[kind]
  download(new Blob([bytes], { type }), `${songTitle(handle) || 'Bloodline lyrics'}${ending}`)
}

/** The song's own name as the name of a file, or nothing. */
function songTitle(handle) {
  try {
    const raw = JSON.parse(new TextDecoder().decode(projectJson(handle))).project.name.trim()
    if (raw && raw !== 'Untitled') return fileTitle(raw).trim()
  } catch {}
  return ''
}

function saveSheet(kind) {
  const { exports, handle } = ui
  const bytes = pull(exports, Uint8Array, (ptr, length) => exports.app_sheet_file(handle, ptr, length))
  if (!bytes.length) return
  const fallback = SHEET_NAMES[kind] ?? SHEET_NAMES[0]
  const base = songTitle(handle)
  const suffix = kind === 1 ? ' track' : kind === 2 ? ' clips' : ''
  const name = `${base ? `${base}${suffix}` : fallback}.musicxml`
  download(new Blob([bytes], { type: 'application/vnd.recordare.musicxml+xml' }), name)
}

// Active demo generation: incremented on every Demo press, New Project or Open Project.
let demoTurn = 0
let activeDemo = null

function cancelDemo() {
  demoTurn++
  const current = activeDemo
  activeDemo = null
  if (!current) return
  current.cancelled = true
  current.cancelPool?.()
  strays.drop(current.samples)
}

async function loadDemo(turn = demoTurn) {
  if (turn !== demoTurn) return
  const progress = 'Making the demo song…'
  status(progress)
  const { exports, handle } = ui
  const run = { turn, cancelled: false, samples: new Map(), cancelPool: null }
  activeDemo = run
  const isCurrent = () => !run.cancelled && turn === demoTurn
  const imports = []
  const ids = new Array(DEMO_LOOPS.length).fill(0)
  let importError = null
  try {
    const rate = audio.sampleRate()
    const [wasm, { startDemoPool, DEMO_ORDER }] = await Promise.all([loadEngine(), arrive(() => import('./demo-worker.js'))])
    if (!isCurrent()) return
    const url = new URL('./demo-worker.js', import.meta.url)
    const pool = startDemoPool({
      createWorker: () => {
        const worker = new Worker(url, { type: 'module' })
        const detach = problems.worker(worker)
        return { worker, detach }
      },
      wasm,
      count: DEMO_LOOPS.length,
      bpm: DEMO_BPM,
      rate,
      concurrency: navigator.hardwareConcurrency,
      order: DEMO_ORDER,
      onStem: (index, channels) => {
        if (!isCurrent()) return
        // Feed each stem to the app as soon as its worker finishes so there is no extra copy wait at the end.
        const job = strays.add(run.samples, DEMO_LOOPS[index], { rate, channels }).then((id) => {
          if (!isCurrent()) return strays.drop(run.samples)
          ids[index] = id
        }).catch((error) => {
          if (isCurrent() && !importError) importError = error
        })
        imports.push(job)
      },
    })
    run.cancelPool = pool.cancel
    await pool.promise
    if (!isCurrent()) return
    await Promise.all(imports)
    if (!isCurrent()) return
    if (importError) throw importError
    // Leaves the open song as it is by now, so that changes made meanwhile stay in it.
    const placed = await buildSong(new Map(ids.map((id, i) => [id, run.samples.get(id)])), () => lend(exports, [Uint32Array.from(ids)], (ptr, length) => exports.app_demo(handle, ptr, length)))
    if (!placed) throw Error('the app refused it')
    const bpm = planBpm(readPlan())
    if (bpm !== DEMO_BPM) inform(`The demo song is at ${bpm} bpm but its loops are made for ${DEMO_BPM}.`)
    ui.wake()
  } catch (error) {
    if (!isCurrent() || error?.name === 'AbortError') return
    if (error instanceof WebAssembly.RuntimeError) return onAppError(error)
    throw Error(`The demo song did not load: ${error.message.replace(/\.$/, '')}.`)
  } finally {
    strays.drop(run.samples)
    if (activeDemo === run) activeDemo = null
    if (turn === demoTurn) status('')
  }
}

// The files of the SF2 or SFZ instrument whose sounds the app shows.
let instrument = null

function chooseInstrument(folder) {
  const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, webkitdirectory: folder })
  // Meanwhile another instrument can be opened, in the page or in a window, which this file is not for.
  const place = () => ui.exports.app_sampled_place(ui.handle)
  const wanted = place()
  input.onchange = () => {
    const files = [...input.files]
    if (files.length) enqueue(async () => openInstrument(await openZip(files), () => place() === wanted))
  }
  input.click()
}

function chooseRecordings() {
  const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: 'audio/*' })
  input.onchange = () => enqueue(() => openRecordings(zones.wanted([...input.files])))
  input.click()
}

// The app then asks for the loading, as for a sound of a file.
async function openRecordings(files) {
  const source = files.length && await zones.open(files)
  if (source) instrument = source
}

function chooseKeys() {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.txt' })
  input.onchange = () => {
    const [file] = input.files
    if (file) enqueue(async () => {
      // The app refuses more than 64 KB, so there is no need to read more.
      const bytes = new Uint8Array(await file.slice(0, 2 ** 16 + 1).arrayBuffer())
      if (!lend(ui.exports, [bytes], (ptr, length) => ui.exports.app_open_key_file(ui.handle, ptr, length))) status('This is not a file of keys that Bloodline saved.')
      ui.wake()
    })
  }
  input.click()
}

// A tuning is a Scala scale, and may have a keyboard map in a file of its own.
function chooseScala() {
  const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: '.scl,.kbm' })
  input.onchange = () => input.files.length && enqueue(() => openTuning([...input.files]))
  input.click()
}

async function openTuning(files) {
  const file = (ending) => files.find(({ name }) => name.toLowerCase().endsWith(ending))
  const [scale, map] = [file('.scl'), file('.kbm')]
  if (!scale) return status('Choose the .scl file of the tuning. Its .kbm file can be chosen together with it.')
  // The app refuses more than a megabyte, so there is no need to read more.
  const [scl, kbm] = await Promise.all([scale, map].map(async (blob) => new Uint8Array(blob ? await blob.slice(0, 2 ** 20 + 1).arrayBuffer() : 0)))
  const name = new TextEncoder().encode(scale.name.slice(0, -4))
  lend(ui.exports, [name, scl, kbm], (...slices) => ui.exports.app_tuning_file(ui.handle, ...slices))
  ui.wake()
}

async function openInstrument(files, stillWanted = () => true) {
  status('Reading the instrument…')
  try {
    const { name, kind, data, frames, source } = await readInstrument(files)
    const { exports, handle } = ui
    if (!stillWanted()) throw new Error('Another instrument was opened while the file was read. Choose the file again.')
    if (lend(exports, [new TextEncoder().encode(name), data], (...slices) => exports.app_sampled_open(handle, kind, ...slices, frames))) {
      instrument = source
    }
    ui.wake()
  } finally {
    status('')
  }
}

async function loadInstrument() {
  const { exports, handle } = ui
  const wanted = () => new TextDecoder().decode(pull(exports, Uint8Array, (ptr, length) => exports.app_sampled_needs(handle, ptr, length)))
  const asked = wanted()
  if (!asked) return
  const needs = JSON.parse(asked)
  problems.step('import')
  let finished = false
  try {
    await loadSampled(instrument, {
      // The user can cancel, and even choose another sound, while this one loads.
      needs: () => (wanted() === asked ? needs : null),
      rate: audio.sampleRate(),
      decode: (file) => audio.decode(file),
      add: importSample,
      cancel: (id) => exports.app_import_cancel(handle, id),
      store: (id, sample) => store.putSample(id, sample),
      twin: (id, after) => exports.app_sampled_twin(handle, id, after),
      read: (id) => store.sample(id),
      finish(ids, about) {
        // The app then says how it went, which must stay.
        status('')
        finished = true
        return lend(exports, [ids, about], (...slices) => exports.app_sampled_add(handle, ...slices))
      },
      progress: (done, total) => status(`Reading recording ${done + 1} of ${total}…`),
    })
  } catch (error) {
    // Ends the loading in the app, which would otherwise wait.
    if (!(error instanceof WebAssembly.RuntimeError)) lend(exports, [], () => exports.app_sampled_add(handle, 0, 0, 0, 0))
    throw error
  } finally {
    if (!finished) status('')
    if (!appFailed) ui.wake()
  }
}

// A local selection is the only source of media. Project paths never become URLs or filesystem requests.
let reaperSet = null

function chooseReaperFiles(add, folder, open = openReaper) {
  const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, webkitdirectory: folder })
  input.onchange = () => {
    const files = [...input.files]
    if (files.length) enqueue(() => add ? addReaperFiles(files) : open(files))
  }
  input.click()
}

async function openReaper(selection) {
  status('Reading REAPER project…')
  const { exports, handle } = ui
  try {
    const { name, bytes, files } = await reaperProject(selection)
    await sayFirst('Reading REAPER project…')
    status('')
    if (!lend(exports, [new TextEncoder().encode(name), bytes], (...slices) => exports.app_reaper_open(handle, ...slices))) {
      ui.wake()
      return
    }
    showReaper(name, files)
    const project = selection.find(file => /\.rpp$/i.test(file.name))
    const pending = reaperSet
    if (pathOf(project) && !liveCompanion && plugins.known()) await plugins.find().catch(() => {})
    if (project && liveCompanion?.files) {
      const missing = pending.needs.files.filter((_, i) => !pending.found.has(i))
      const audio = await besideProject(project, liveCompanion, [...new Set(missing)])
      if (pending === reaperSet && audio.some(Boolean)) addReaperAudio(audio.filter(Boolean))
    }
  } catch (error) {
    status('')
    throw error
  }
}

/** Finds the recordings of the preview that the app has opened. In `rights` an Ardour session names those with a right channel. */
function showReaper(name, files, rights = []) {
  const { exports, handle } = ui
  const json = pull(exports, Uint8Array, (ptr, size) => exports.app_reaper_needs(handle, ptr, size))
  const paths = JSON.parse(new TextDecoder().decode(json))
  // An item that plays backwards has the same path once more.
  const backwards = pull(exports, Uint8Array, (ptr, size) => exports.app_reaper_backwards(handle, ptr, size))
  const sources = paths.map((_, file) => ({ file, map: [], backwards: backwards[file] === 1 }))
  reaperSet = { name, needs: { files: paths, sources }, found: new Map(), rights, seconds: new Map() }
  addReaperAudio(files)
}

async function openArdour(selection) {
  status('Reading Ardour session…')
  const { exports, handle } = ui
  try {
    const { files, ...session } = await readArdour(selection)
    status('')
    if (previewArdour(session)) {
      const rights = pull(exports, Uint8Array, (ptr, size) => exports.app_ardour_rights(handle, ptr, size))
      showReaper(session.name, files, JSON.parse(new TextDecoder().decode(rights)))
      reaperSet.session = session
    } else ui.wake()
  } finally {
    status('')
  }
}

function previewArdour({ name, bytes, midi }) {
  const { exports, handle } = ui
  const encode = (text) => new TextEncoder().encode(text)
  return lend(exports, [encode(name), bytes, encode(midi.names.join('\n')), midi.sizes, midi.bytes], (...slices) => exports.app_ardour_open(handle, ...slices))
}

/** Files that the user adds to the preview. New MIDI files belong to the session itself, so the app reads that once more. */
async function addReaperFiles(files) {
  const set = reaperSet
  if (set?.session) {
    const midi = await withMidi(set.session.midi, files)
    if (set !== reaperSet) return
    if (midi !== set.session.midi && previewArdour({ ...set.session, midi })) set.session.midi = midi
  }
  addReaperAudio(files)
}

function addReaperAudio(files) {
  if (!reaperSet) return
  const { needs, found, rights, seconds } = reaperSet
  const missing = needs.files.map((_, i) => i).filter((i) => !found.has(i))
  const wanted = missing.flatMap((i) => rights[i] ? [needs.files[i], rights[i]] : [needs.files[i]])
  const matches = matchReaper(files, wanted)
  for (const i of missing) {
    const file = matches.shift()
    const right = rights[i] && matches.shift()
    // Half of a stereo recording is still missing.
    if (!file || (rights[i] && !right)) continue
    found.set(i, file)
    if (right) seconds.set(i, right)
  }
  const flags = Uint8Array.from(needs.files, (_, i) => found.has(i) ? 1 : 0)
  lend(ui.exports, [flags], (p, n) => ui.exports.app_reaper_found(ui.handle, p, n))
  ui.wake()
}

async function buildReaper(pending) {
  if (!pending || pending !== reaperSet) return
  try {
    await buildSet(pending, ui.exports.app_reaper_build, 'The project did not fit.', {
      cancelled: () => pending !== reaperSet,
      requireFound: true,
    })
    if (pending === reaperSet) reaperSet = null
  } catch (error) {
    // A failed decode or full sample pool must leave the old song and the preview intact.
    if (pending === reaperSet) addReaperAudio([])
    throw error
  }
}

// An Audacity project whose preview is open. Its audio is read only after Import.
let audacityProject = null

function chooseAudacityFiles(folder) {
  const input = Object.assign(document.createElement('input'), { type: 'file', webkitdirectory: folder, accept: folder ? '' : '.aup3,.aup4,.aup' })
  input.onchange = () => {
    const files = [...input.files]
    if (files.length) enqueue(() => folder ? findAudacityAudio(files) : openAudacityProject(files))
  }
  input.click()
}

async function openAudacityProject(files) {
  const { exports, handle } = ui
  status('Reading Audacity project…')
  try {
    const project = await openAudacity(files)
    const { name, packed, data } = project
    if (lend(exports, [new TextEncoder().encode(name), data], (...slices) => exports.app_audacity_open(handle, packed, ...slices))) {
      project.needs = JSON.parse(new TextDecoder().decode(pull(exports, Uint8Array, (ptr, size) => exports.app_audacity_needs(handle, ptr, size))))
      audacityProject = project
      findAudacityAudio([])
    }
  } finally {
    status('')
    ui.wake()
  }
}

function findAudacityAudio(files) {
  if (!audacityProject) return
  audacityProject.add(files)
  const { pieces, missing } = audacityProject.count(audacityProject.needs)
  ui.exports.app_audacity_found(ui.handle, pieces, missing)
  ui.wake()
}

async function importAudacity(project) {
  if (!project || project !== audacityProject) return
  problems.step('import')
  const { exports, handle } = ui
  const { sounds } = project.needs
  const ids = new Uint32Array(sounds.length)
  const lost = new Uint32Array(sounds.length)
  const samples = new Map()
  const cancelled = () => project !== audacityProject || handle !== ui.handle
  const done = store.importing(project.name)
  try {
    for (const [i, sound] of sounds.entries()) {
      const part = (share) => status(`Reading ${sound.name}: ${Math.floor((100 * (i + share)) / sounds.length)}% of the audio…`)
      const read = await project.read(sound, { cancelled, progress: part })
      if (cancelled()) return
      lost[i] = read.lost
      ids[i] = await strays.add(samples, sound.name, read.sample).catch((error) => {
        if (error instanceof WebAssembly.RuntimeError || error instanceof RangeError) throw error
        return 0
      })
    }
    if (cancelled()) return
    const build = () => lend(exports, [ids, lost], (...slices) => exports.app_audacity_build(handle, ...slices))
    if (!(await buildSong(samples, build))) throw Error('The Audacity project did not fit.')
    audacityProject = null
  } catch (error) {
    if (error instanceof WebAssembly.RuntimeError) return onAppError(error)
    // The app goes back to the preview.
    if (!cancelled()) lend(exports, [], () => exports.app_audacity_build(handle, 0, 0, 0, 0))
    throw error instanceof RangeError ? Error('There is not enough memory for the audio of this project.') : error
  } finally {
    done()
    strays.drop(samples)
    status('')
    if (!appFailed) ui.wake()
  }
}

// An AAF session whose preview is open. Its audio is read only after Import.
let aafSession = null

function chooseAafFiles(more) {
  const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: more ? '' : '.aaf,audio/*' })
  input.onchange = () => {
    const files = [...input.files]
    if (files.length) enqueue(() => more ? findAafAudio(files) : openAafSession(files))
  }
  input.click()
}

async function openAafSession(files) {
  const { exports, handle } = ui
  status('Reading AAF session…')
  try {
    const session = await openAaf(files)
    if (!lend(exports, [new TextEncoder().encode(session.name)], (...slice) => exports.app_aaf_begin(handle, session.size, ...slice))) return
    // The app reads the lists of the file and says each time which parts it needs next.
    for (let state = 1; state !== 2;) {
      const data = await session.parts(pull(exports, Float64Array, (ptr, length) => exports.app_aaf_wants(handle, ptr, length)))
      if (handle !== ui.handle) return
      state = lend(exports, [data], (...slice) => exports.app_aaf_feed(handle, ...slice))
      if (!state) return
    }
    aafSession = session
    findAafAudio([])
  } finally {
    status('')
    ui.wake()
  }
}

const aafSounds = () => JSON.parse(new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, size) => ui.exports.app_aaf_needs(ui.handle, ptr, size))))

function findAafAudio(files) {
  if (!aafSession) return
  aafSession.add(files)
  const { count, missing } = aafSession.count(aafSounds())
  ui.exports.app_aaf_found(ui.handle, count, missing)
  ui.wake()
}

async function importAaf(session) {
  if (!session || session !== aafSession) return
  problems.step('import')
  const { exports, handle } = ui
  // Tracks for single channels have recordings of their own.
  const sounds = aafSounds()
  const ids = new Uint32Array(sounds.length)
  const lost = new Uint32Array(sounds.length)
  const samples = new Map()
  const cancelled = () => session !== aafSession || handle !== ui.handle
  const done = store.importing(session.name)
  try {
    for (const [i, sound] of sounds.entries()) {
      status(`Reading ${sound.name}: ${Math.floor((100 * i) / sounds.length)}% of the audio…`)
      const read = await session.read(sound, audio.decode)
      if (cancelled()) return
      if (!read) continue
      lost[i] = read.lost
      ids[i] = await strays.add(samples, sound.name, read.sample).catch((error) => {
        if (error instanceof WebAssembly.RuntimeError || error instanceof RangeError) throw error
        return 0
      })
    }
    if (cancelled()) return
    const build = () => lend(exports, [ids, lost], (...slices) => exports.app_aaf_build(handle, ...slices))
    if (!(await buildSong(samples, build))) throw Error('The AAF session did not fit.')
    aafSession = null
  } catch (error) {
    if (error instanceof WebAssembly.RuntimeError) return onAppError(error)
    // The app goes back to the preview.
    if (!cancelled()) lend(exports, [], () => exports.app_aaf_build(handle, 0, 0, 0, 0))
    throw error instanceof RangeError ? Error('There is not enough memory for the audio of this session.') : error
  } finally {
    done()
    strays.drop(samples)
    status('')
    if (!appFailed) ui.wake()
  }
}

// An LMMS project asks for its recordings as a REAPER project does.
let lmmsSet = null

function chooseLmmsFiles(add, folder) {
  const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, webkitdirectory: folder })
  input.onchange = () => {
    const files = [...input.files]
    if (files.length) enqueue(() => add ? addLmmsAudio(files) : openLmms(files))
  }
  input.click()
}

async function openLmms(selection) {
  status('Reading LMMS project…')
  const { exports, handle } = ui
  try {
    const { name, bytes, files } = await lmmsProject(selection)
    if (!lend(exports, [new TextEncoder().encode(name), bytes], (...slices) => exports.app_lmms_open(handle, ...slices))) return
    const paths = JSON.parse(new TextDecoder().decode(pull(exports, Uint8Array, (ptr, size) => exports.app_lmms_needs(handle, ptr, size))))
    lmmsSet = { name, needs: { files: paths, sources: paths.map((_, file) => ({ file, map: [] })) }, found: new Map() }
    addLmmsAudio(files)
  } finally {
    status('')
    ui.wake()
  }
}

function addLmmsAudio(files) {
  if (!lmmsSet) return
  const { needs, found } = lmmsSet
  const missing = needs.files.map((_, i) => i).filter((i) => !found.has(i))
  matchReaper(files, missing.map((i) => needs.files[i])).forEach((file, i) => {
    if (file) found.set(missing[i], file)
  })
  const flags = Uint8Array.from(needs.files, (_, i) => found.has(i) ? 1 : 0)
  lend(ui.exports, [flags], (p, n) => ui.exports.app_lmms_found(ui.handle, p, n))
  ui.wake()
}

async function buildLmms(pending) {
  if (!pending || pending !== lmmsSet) return
  try {
    await buildSet(pending, ui.exports.app_lmms_build, 'The LMMS project did not fit.', {
      cancelled: () => pending !== lmmsSet,
      requireFound: true,
    })
    if (pending === lmmsSet) lmmsSet = null
  } catch (error) {
    // The old song and the preview stay as they are.
    if (pending === lmmsSet) addLmmsAudio([])
    throw error
  }
}

const hydrogen = tool(show, async () => (await import('./hydrogen.js')).connectHydrogen({ app: () => ui, lend, pull, status, enqueue, importSong, buildSet }))

// The controller of the REAPER project that is being saved.
let reaperSave = null

/** Saves the files selected in Project audio, as WAV files in one ZIP. */
async function savePickedFiles() {
  const files = JSON.parse(new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_files_to_save(ui.handle, ptr, length))) || '[]')
  status('Saving the files…')
  try {
    const { file, missing } = await zipSamples(files, (id) => store.sample(id))
    download(file, `${fileTitle(songTitle(ui.handle)) || 'Bloodline'} audio.zip`)
    status(missing.length ? `Saved ${files.length - missing.length} of ${files.length} files. Their audio is missing: ${missing.join(', ')}.` : `Saved ${files.length} files.`)
  } catch (error) {
    status('')
    show(`The files were not saved: ${error.message}`)
  }
}

async function saveReaperProject() {
  const { exports, handle } = ui
  const abort = new AbortController()
  reaperSave = abort
  const read = (name, Type, ...args) => pull(exports, Type, (ptr, length) => exports[name](handle, ...args, ptr, length))
  const say = (state, progress, note) => {
    if (appFailed) return
    lend(exports, [new TextEncoder().encode(note)], (ptr, length) => exports.app_reaper_save_state(handle, state, progress, ptr, length))
    ui.wake()
  }
  // A render that has begun cannot be stopped, but nobody waits for it.
  const stopped = new Promise((_, reject) => abort.signal.addEventListener('abort', () => reject(abort.signal.reason), { once: true }))
  stopped.catch(() => {})
  let heard
  try {
    const { savedNote, saveReaper } = await arrive(() => import('./reaper-export.js'))
    await Promise.race([stopped, songReady(true)])
    // From here to the first render nothing may wait, so that the file is the song at one moment.
    const rate = audio.sampleRate()
    heard = songAudio()
    const { file, name, missing } = await Promise.race([stopped, saveReaper({
      app: {
        plan: () => JSON.parse(new TextDecoder().decode(read('app_reaper_save_plan', Uint8Array)) || 'null'),
        input: (place) => read('app_reaper_save_input', Float64Array, place),
        rendered: (place, seconds) => exports.app_reaper_save_rendered(handle, place, seconds),
        text: () => read('app_reaper_save_text', Uint8Array),
      },
      rate,
      sample: heard.sample,
      load: (id) => heard.sample(id).then((sample) => sample && convert(sample, rate)),
      make: renderPart,
    }, (part, words) => abort.signal.aborted || say(1, part, words), abort.signal)])
    download(file, name)
    say(2, 1, savedNote(name, missing))
  } catch (error) {
    if (abort.signal.aborted) say(0, 0, 'Stopped. Nothing was saved.')
    else say(3, 0, error.message && `The REAPER project was not saved: ${error.message.replace(/\.$/, '')}.`)
  } finally {
    heard?.done()
    reaperSave = null
  }
}

// The controller of the AAF session that is being saved.
let aafSave = null

async function saveAafSession() {
  const { exports, handle } = ui
  const abort = new AbortController()
  aafSave = abort
  const read = (name, Type, ...args) => pull(exports, Type, (ptr, length) => exports[name](handle, ...args, ptr, length))
  const say = (state, progress, note) => {
    if (appFailed) return
    lend(exports, [new TextEncoder().encode(note)], (ptr, length) => exports.app_aaf_save_state(handle, state, progress, ptr, length))
    ui.wake()
  }
  // A render that has begun cannot be stopped, but nobody waits for it.
  const stopped = new Promise((_, reject) => abort.signal.addEventListener('abort', () => reject(abort.signal.reason), { once: true }))
  stopped.catch(() => {})
  let heard
  try {
    const [{ saveAaf }, { savedNote }] = await arrive(() => Promise.all([import('./aaf-export.js'), import('./reaper-export.js')]))
    await Promise.race([stopped, songReady(true)])
    // From here to the first render nothing may wait, so that the file is the song at one moment.
    const rate = audio.sampleRate()
    heard = songAudio()
    const { file, name, missing } = await Promise.race([stopped, saveAaf({
      app: {
        plan: (rate) => JSON.parse(new TextDecoder().decode(read('app_aaf_save_plan', Uint8Array, rate)) || 'null'),
        input: (place) => read('app_aaf_save_input', Float64Array, place),
        made: (facts) => lend(exports, [Float64Array.from(facts)], (ptr, length) => exports.app_aaf_save_made(handle, ptr, length)),
        file: (tail) => read('app_aaf_save_file', Uint8Array, tail),
      },
      rate,
      load: (id) => heard.sample(id).then((sample) => sample && convert(sample, rate)),
      make: renderPart,
    }, (part, words) => abort.signal.aborted || say(1, part, words), abort.signal)])
    download(file, name)
    say(2, 1, savedNote(name, missing))
  } catch (error) {
    if (abort.signal.aborted) say(0, 0, 'Stopped. Nothing was saved.')
    else say(3, 0, error.message && `The AAF session was not saved: ${error.message.replace(/\.$/, '')}.`)
  } finally {
    heard?.done()
    aafSave = null
  }
}

// DAWproject import/export state. Audio entries are streamed one at a time to keep memory bounded.
let dawprojectSet = null

function chooseDawprojectFile(renoise) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: renoise ? '.xrns' : '.dawproject,application/zip' })
  input.onchange = () => {
    const file = input.files?.[0]
    if (file) enqueue(() => openDawproject(file))
  }
  input.click()
}

const isRenoise = (file) => /\.xrns$/i.test(file.name)

async function openDawproject(blob) {
  const { isDawprojectFile, openDawprojectPreview, matchDawprojectPaths } = await arrive(() => import('./dawproject-import.js'))
  if (!isDawprojectFile(blob) && !isRenoise(blob)) return
  dawprojectSet?.abort?.abort()
  const abort = new AbortController()
  status(isRenoise(blob) ? 'Reading Renoise song…' : 'Reading DAWproject…')
  const { exports, handle } = ui
  try {
    const { name, projectBytes, entries } = await (isRenoise(blob) ? (await arrive(() => import('./renoise.js'))).openRenoisePreview : openDawprojectPreview)(blob, abort.signal)
    await sayFirst(`Reading ${blob.name}…`)
    abort.signal.throwIfAborted()
    status('')
    if (!lend(exports, [new TextEncoder().encode(name), projectBytes], (...slices) => exports.app_dawproject_open(handle, ...slices))) {
      ui.wake()
      return
    }
    const json = pull(exports, Uint8Array, (ptr, size) => exports.app_dawproject_needs(handle, ptr, size))
    const paths = json.length ? JSON.parse(new TextDecoder().decode(json)) : []
    dawprojectSet = { blob, entries, paths, abort }
    const flags = matchDawprojectPaths(entries, paths)
    lend(exports, [flags], (p, n) => exports.app_dawproject_found(handle, p, n))
    ui.wake()
  } catch (error) {
    status('')
    if (error?.name !== 'AbortError') inform(error.message || 'Cannot open DAWproject file.')
    ui.wake()
  }
}

async function buildDawproject(pending) {
  const { streamDawprojectAudio, matchDawprojectPaths } = await arrive(() => import('./dawproject-import.js'))
  if (!pending || pending !== dawprojectSet) return
  const { exports, handle } = ui
  const { blob, entries, paths, abort } = pending
  const ids = new Uint32Array(paths.length)
  const rates = new Float64Array(paths.length)
  const samples = new Map()
  try {
    const renoise = isRenoise(blob) && (await arrive(() => import('./renoise.js')))
    const turns = renoise && pull(exports, Float64Array, (p, n) => exports.app_renoise_turns(handle, p, n))
    await streamDawprojectAudio(blob, entries, paths, async (index, bytes, path) => {
      if (!bytes) return
      const name = entries.get(path).path.split('/').at(-1)
      const file = new File([bytes], name, { type: /\.flac$/i.test(name) ? 'audio/flac' : 'audio/wav' })
      let sample = await audio.decode(file)
      if (renoise) {
        rates[index] = renoise.renoiseRate(bytes)
        sample = renoise.withWayBack(sample, rates[index], turns[2 * index], turns[2 * index + 1])
      }
      ids[index] = await strays.add(samples, path, sample)
    }, {
      signal: abort.signal,
      progress: ({ index, total }) => {
        status(total ? `Reading project audio ${index + 1} of ${total}…` : '')
      },
    })
    if (pending !== dawprojectSet || abort.signal.aborted) return
    status('')
    if (renoise) lend(exports, [rates], (p, n) => exports.app_renoise_rates(handle, p, n))
    const ok = await buildSong(samples, () => lend(exports, [new Uint8Array(ids.buffer)], (p, n) => exports.app_dawproject_build(handle, p, n >> 2)))
    if (!ok) inform('The project did not fit.')
    dawprojectSet = null
    ui.wake()
  } catch (error) {
    status('')
    if (pending === dawprojectSet && error?.name !== 'AbortError') {
      const flags = matchDawprojectPaths(entries, paths)
      lend(exports, [flags], (p, n) => exports.app_dawproject_found(handle, p, n))
      inform(error.message || 'Could not import DAWproject.')
    }
    ui.wake()
  } finally {
    strays.drop(samples)
  }
}

// The tracker module in the preview. Another one, or Cancel, stops its import.
let trackerFile = null

function chooseTracker() {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.mod,.xm,.it,.s3m' })
  input.onchange = () => {
    const [file] = input.files
    if (file) enqueue(() => openTracker(file))
  }
  input.click()
}

async function openTracker(file) {
  const { exports, handle } = ui
  // The app refuses larger ones; this only keeps a wrong choice out of the memory.
  if (file.size > 64e6) throw Error('This module is too large.')
  const data = new Uint8Array(await file.arrayBuffer())
  // A file that is refused leaves the preview of the one before.
  if (lend(exports, [new TextEncoder().encode(file.name), data], (...slices) => exports.app_tracker_open(handle, ...slices))) trackerFile = file
  ui.wake()
}

async function buildTracker(file) {
  if (!file || file !== trackerFile) return
  const { exports, handle } = ui
  const samples = new Map()
  try {
    const wanted = JSON.parse(new TextDecoder().decode(pull(exports, Uint8Array, (ptr, size) => exports.app_tracker_needs(handle, ptr, size))))
    const ids = new Uint32Array(wanted.length)
    for (const [i, { name, rate, channels, frames }] of wanted.entries()) {
      if (file !== trackerFile) return
      status(`Reading sample ${i + 1} of ${wanted.length}…`)
      const all = pull(exports, Float32Array, (ptr, length) => exports.app_tracker_sound(handle, i, ptr, length))
      ids[i] = await strays.add(samples, name, { rate, channels: Array.from({ length: channels }, (_, k) => all.slice(k * frames, (k + 1) * frames)) })
    }
    if (file !== trackerFile) return
    if (!(await buildSong(samples, () => lend(exports, [ids], (ptr, length) => exports.app_tracker_build(handle, ptr, length))))) throw Error('The module did not fit into a song.')
    trackerFile = null
  } catch (error) {
    // Without samples it only gives the preview its Import button back.
    if (file === trackerFile && !appFailed) exports.app_tracker_build(handle, 0, 0)
    throw error
  } finally {
    status('')
    strays.drop(samples)
    ui.wake()
  }
}

async function exportAbleton(withSound) {
  const controller = new AbortController()
  const job = { controller }
  activeExport = job
  const { signal } = controller
  let heard
  try {
    if (withSound) await songReady(true)
    signal.throwIfAborted()
    // All at once, so that the recordings and the notes are of the same song.
    const { exports, handle } = ui
    const plan = withSound && planNow(true)
    const saved = JSON.parse(new TextDecoder().decode(withoutStrays()))
    const apart = JSON.parse(new TextDecoder().decode(pull(exports, Uint8Array, (ptr, length) => exports.app_save_layers(handle, ptr, length))))
    heard = songAudio()
    const { sample } = heard
    const render = withSound && liveStems({
      module: await WebAssembly.compile(await loadEngine()), rate: audio.sampleRate(), plan, saved, sample, signal,
    })
    const progress = (p) => sendExportState(1, p, -200, -200, 0, 'Packing Live set…')
    const { name, note, blob } = await abletonArchive({ saved: apart, sample, render, signal, progress })
    signal.throwIfAborted()
    download(blob, name)
    sendExportState(2, 1, -200, -200, blob.size, `Saved the Live set and its recordings.${note}`)
  } catch (error) {
    if (signal.aborted) sendExportState(0, 0, -200, -200, 0, 'Export stopped.')
    else sendExportState(3, 0, -200, -200, 0, error.message || 'Could not export the Live set.')
  } finally {
    heard?.done()
    if (activeExport === job) activeExport = null
    ui.wake()
  }
}

async function exportDawproject(soundMode) {
  const { exports, handle } = ui
  activeExport?.controller.abort()
  const controller = new AbortController()
  const job = { controller, worker: null }
  activeExport = job
  const mode = soundMode === 2 ? 'replace' : soundMode ? 'beside' : 'none'
  const readSong = () => {
    const xmlBytes = pull(exports, Uint8Array, (ptr, size) => exports.app_dawproject_export(handle, ptr, size))
    const planBytes = pull(exports, Uint8Array, (ptr, size) => exports.app_dawproject_export_plan(handle, ptr, size))
    const exportPlan = planBytes.length ? JSON.parse(new TextDecoder().decode(planBytes)) : { name: 'Untitled', audio: [], renders: [] }
    const needsRender = mode !== 'none' || (exportPlan.audio ?? []).some((a) => a.stretched) || (exportPlan.renders ?? []).some((r) => r.split)
    return { xmlBytes, exportPlan, needsRender }
  }
  let heard
  try {
    sendExportState(1, 0.02, -200, -200, 0, 'Preparing DAWproject…')
    let song = readSong()
    const needsRender = song.needsRender
    if (needsRender) {
      await songReady(true)
      controller.signal.throwIfAborted()
      // Once more, with the plan, so that all of it is of the same song.
      song = readSong()
    }
    const { xmlBytes, exportPlan } = song
    const plan = needsRender ? planNow(true) : null
    heard = songAudio()
    const [{ parseProjectXml }, { exportDawprojectArchive }] = await arrive(() => Promise.all([
      import('./dawproject.js'), import('./dawproject-export.js'),
    ]))
    controller.signal.throwIfAborted()
    const { project } = parseProjectXml(xmlBytes)
    project.title = exportPlan.name || 'Untitled'
    const module = needsRender ? await WebAssembly.compile(await loadEngine()) : null
    controller.signal.throwIfAborted()
    const rate = exportPlan.rate || audio.sampleRate() || 48000
    const result = await exportDawprojectArchive({
      module,
      rate,
      plan,
      exportPlan,
      project,
      mode,
      sample: heard.sample,
      onProgress: ({ progress, stage }) => {
        sendExportState(1, progress, -200, -200, 0, stage || 'Packing DAWproject…')
      },
      signal: controller.signal,
    })
    controller.signal.throwIfAborted()
    download(result.file, `${(exportPlan.name || 'song').replace(/[\\/:*?"<>|]/g, '_')}.dawproject`)
    const note = result.leftOut.length
      ? `Saved DAWproject (${result.leftOut.join(' ')}).`
      : 'Saved DAWproject archive.'
    sendExportState(2, 1, -200, -200, result.file.size, note)
  } catch (error) {
    if (controller.signal.aborted || error?.name === 'AbortError') {
      sendExportState(0, 0, -200, -200, 0, 'Export stopped.')
    } else {
      sendExportState(3, 0, -200, -200, 0, error?.message || 'DAWproject export failed.')
    }
  } finally {
    heard?.done()
    if (activeExport === job) activeExport = null
  }
  ui.wake()
}

// The Live set being imported: `needs` is what `app_live_needs` says, `found` maps the number of a file to the file.
let liveSet = null
// The files of each folder chosen since the page opened, newest first. The next set looks there by itself.
let audioFolders = []

// The list of all sets in a folder or on the computer. Its folders are searched for recordings as well.
let pluginNames = new Uint8Array(0)
const liveSets = createLiveSets({
  onAsk: () => inform('The Bloodline Companion asks in its own window whether it may look for Ableton Live sets.'),
  companion: () => liveCompanion,
  plugins: () => pluginNames,
  send(news) {
    if (!ui || appFailed) return
    try {
      lend(ui.exports, [new TextEncoder().encode(JSON.stringify(news))], (ptr, length) => ui.exports.app_live_sets(ui.handle, ptr, length))
      ui.wake()
    } catch (error) {
      onAppError(error)
    }
  },
})

async function chooseSetsFolder() {
  if (!window.showDirectoryPicker) {
    const input = Object.assign(document.createElement('input'), { type: 'file', webkitdirectory: true })
    input.addEventListener('change', () => input.files.length && settle(liveSets.look(listed([...input.files]))))
    return input.click()
  }
  try {
    const folder = await window.showDirectoryPicker({ id: 'live-sets' })
    await liveSets.look(walk(folder))
  } catch (error) {
    if (error.name !== 'AbortError') show(`The folder could not be looked through: ${error.message}.`)
  }
}

/** Offer a batch in My sounds, or place a single preset on the arrangement. */
async function openPresets(presets, point, signal) {
  if (presets.length === 1) return openLiveSet(presets[0].file, undefined, point)
  const { exports, handle } = ui
  const sounds = []
  const skipped = []
  try {
    for (const { file, path } of presets) {
      if (signal.aborted || handle !== ui.handle) return
      status(`Reading ${path}…`)
      try {
        const xml = await unpackSet(file)
        const name = new TextEncoder().encode(path.replace(/\.ad[gv]$/i, ''))
        const json = lend(exports, [name, xml], (...args) => pull(exports, Uint8Array, (p, n) => exports.app_live_sound(...args, p, n)))
        if (json.length && sounds.length < 1000) sounds.push(new TextDecoder().decode(json))
        else skipped.push(path)
      } catch (error) {
        if (error instanceof WebAssembly.RuntimeError) throw error
        skipped.push(path)
      }
    }
  } finally {
    status('')
  }
  if (signal.aborted || handle !== ui.handle) return
  if (sounds.length) mySounds.offer('Live presets', sounds)
  if (skipped.length) show(`Skipped ${skipped.length} presets. Drop them separately to check their recordings and devices. ${skipped.slice(0, 3).join(', ')}`)
}

// The limit of `sysex.read`.
const MAX_SYSEX_BYTES = 4 * 2 ** 20

/** Shows the voices in files of a DX7. Such files are messages one after another, so several make one. */
async function openFmBanks(files, point) {
  const size = files.reduce((sum, file) => sum + file.size, 0)
  if (size > MAX_SYSEX_BYTES) throw Error('These sounds of a DX7 are larger than 4 MB. Drop fewer files at a time.')
  const { exports, handle } = ui
  const bytes = new Uint8Array(await new Blob(files).arrayBuffer())
  if (handle !== ui.handle) return
  const name = new TextEncoder().encode(files.length === 1 ? files[0].name : `${files.length} files`)
  if (lend(exports, [name, bytes], (...slices) => exports.app_fm_bank_open(handle, ...slices, ...point))) mySounds.offered()
  ui.wake()
}

/** `beside` looks where the list of sets found the set. A drop point means a preset or a clip. */
async function openLiveSet(file, beside, point) {
  status(`Reading ${file.name}…`)
  const { exports, handle } = ui
  const cancel = new AbortController()
  const told = point ? null : trackCard.cancellable(() => cancel.abort())
  // Only reconnect to a companion the user has paired. An offline import keeps disabled slots.
  const ready = async () => {
    if (plugins.known()) await plugins.find().catch(() => useCompanion(null))
    if (handle !== ui.handle) return false
    // From here on, the app has the word.
    status('')
    return true
  }
  let opened = false
  try {
    if (point) {
      const xml = await unpackSet(file)
      if (!await ready()) return
      const name = new TextEncoder().encode(file.name.replace(/\.(?:al[cs]|ad[gv])$/i, ''))
      const place = /\.alc$/i.test(file.name) ? exports.app_live_clip : exports.app_live_preset
      opened = !!lend(exports, [name, xml], (...slices) => place(handle, ...slices, ...point))
    } else {
      opened = await readSet(file, {
        exports, handle, ready, signal: cancel.signal,
        progress: (share) => trackCard.tell(`Reading ${file.name} · ${Math.floor(share * 100)}%`),
      })
      if (handle !== ui.handle) return
      if (cancel.signal.aborted) {
        exports.app_live_missed(handle, true)
        return status(`Stopped reading ${file.name}. Nothing was imported.`)
      }
    }
  } catch (error) {
    if (error instanceof WebAssembly.RuntimeError) return onAppError(error)
    status('')
    throw Error(`${file.name} was not imported: ${error.message}.`)
  } finally {
    told?.()
  }
  // The app says what is wrong with a set it refuses.
  if (opened) {
    const json = pull(exports, Uint8Array, (ptr, length) => exports.app_live_needs(handle, ptr, length))
    liveSet = { preset: !!point, needs: JSON.parse(new TextDecoder().decode(json)), found: new Map(), file, unsure: new Map(), placed: new Set() }
    trouble(NOT_THERE, '')
    // Without the user: at the paths themselves, and in the folders of earlier sets.
    if (liveCompanion?.files) await findAudio((files) => findOnComputer(liveCompanion, files), false)
    if (liveCompanion?.files && /\.als$/i.test(file.name)) await findAudio(files => besideProject(file, liveCompanion, files.map(f => f.path)), false)
    for (const search of [beside ?? liveSets.search, ...audioFolders.map((index) => index.search.bind(index))]) await findAudio(search, false)
  }
  ui.wake()
}

// What a folder chosen with `folderPicker` is for.
let findWith

/** Asks for the folder with the set's audio. A page cannot open the paths in the set by itself. */
async function chooseAudioFolder(find) {
  findWith = find
  if (!window.showDirectoryPicker) return folderPicker.click()
  try {
    const folder = await window.showDirectoryPicker({ id: 'live-audio' })
    enqueue(() => find(walk(folder)))
  } catch (error) {
    // Closing the browser's dialog is not a problem.
    if (error.name !== 'AbortError') show(`The folder could not be opened: ${error.message}.`)
  }
}

/** Looks through a folder that the user chose, until its end or until the app says to stop. */
async function findInFolder(files) {
  if (!liveSet) return
  const { exports, handle } = ui
  let stopped = false
  const index = await indexOf(files, (count) => {
    stopped = handle !== ui.handle || !exports.app_live_looking(handle, count)
    ui.wake()
    return !stopped
  }).catch((error) => {
    if (handle === ui.handle) tellFound()
    throw error
  })
  if (handle !== ui.handle) return
  audioFolders = [index, ...audioFolders.slice(0, 3)]
  await findAudio(index.search.bind(index), true, stopped)
}

/** Looks through a folder for the audio that the imports of this song still miss, and puts what is there into the song. */
async function findLost(files) {
  const { exports, handle } = ui
  const song = store.song()
  const cancelled = () => handle !== ui.handle || song !== store.song()
  status('Looking for the audio files…')
  try {
    const index = await indexOf(files, () => !cancelled())
    if (cancelled()) return
    const needs = JSON.parse(new TextDecoder().decode(pull(exports, Uint8Array, (ptr, length) => exports.app_lost_needs(handle, ptr, length))))
    audioFolders = [index, ...audioFolders.slice(0, 3)]
    let unsure = 0
    const hits = await index.search(needs.files, { onUnsure: () => unsure++, onPlaced: () => {} })
    const found = new Map([...hits.entries()].filter(([, file]) => file))
    const same = unsure ? ` ${unsure === 1 ? 'One has' : `${unsure} have`} the right name there, but may belong to another song.` : ''
    trouble(NOT_THERE, found.size ? '' : `None of the missing audio files are in that folder.${same}`)
    if (!found.size) return
    await buildSet({ name: 'missing audio', needs, found }, exports.app_lost_build, 'The audio was not put in. If a track that plays it is frozen, unfreeze it first.', { cancelled, preset: true })
  } finally {
    status('')
  }
}

/** The lists of imports have the day. */
function tellDay() {
  const now = new Date()
  ui.exports.app_day(ui.handle, now.getFullYear(), now.getMonth() + 1, now.getDate())
}

// What the notice below is about.
const NOT_THERE = 'live audio'

/**
 * Looks for the files still missing. `search` returns a file or undefined for each. `asked` is false if the user did not ask,
 * `stopped` is true if the user ended the search early.
 */
async function findAudio(search, asked = true, stopped = false) {
  const { needs, found, file: set, unsure, placed } = liveSet
  const missing = needs.files.map((_, i) => i).filter((i) => !found.has(i))
  if (!missing.length) return tellFound()
  status('Looking for the audio files…')
  try {
    let named = false
    const onUnsure = (wanted, place, file) => {
      const i = needs.files.indexOf(wanted)
      // The folder that was chosen last comes first.
      if (asked || !unsure.has(i)) unsure.set(i, { place, file })
      named = true
    }
    const files = await search(missing.map((i) => needs.files[i]), { set, onUnsure, onPlaced: asked ? (wanted) => {
      placed.add(needs.files.indexOf(wanted))
      unsure.delete(needs.files.indexOf(wanted))
    } : undefined })
    files.forEach((file, n) => file && found.set(missing[n], file))
    const none = missing.length === 1 ? 'The missing audio file is not in that folder.' : `None of the ${missing.length} missing audio files are in that folder.`
    if (asked) trouble(NOT_THERE, named || stopped || files.some(Boolean) ? '' : none)
  } catch (error) {
    if (asked) throw error
  } finally {
    status('')
    tellFound()
  }
}

/** Takes the files that have only the right name, because the user says that they are the right ones. */
async function takeUnsure() {
  if (!liveSet) return
  for (const [i, { file }] of liveSet.unsure) if (!liveSet.found.has(i)) liveSet.found.set(i, file)
  tellFound()
}

/** Tells the app which files are there. One that has only the right name comes with its folder, also after it was taken. */
function tellFound() {
  const { needs, found, unsure, placed } = liveSet
  const flags = Uint8Array.from(needs.files, (_, i) => (placed.has(i) ? 2 : found.has(i) ? 1 : 0))
  const named = (i) => unsure.has(i) && (!found.has(i) || found.get(i) === unsure.get(i).file)
  const places = new TextEncoder().encode(JSON.stringify(needs.files.map((_, i) => (named(i) ? unsure.get(i).place : ''))))
  lend(ui.exports, [flags, places], (ptr, length, text, size) => ui.exports.app_live_found(ui.handle, ptr, length) && ui.exports.app_live_unsure(ui.handle, text, size))
  ui.wake()
}

/** Decodes and converts the audio that was found, then opens the set as a new song, or puts it into the open one if it `adds`. */
async function buildLiveSet(adds) {
  const { exports, handle } = ui
  const set = liveSet
  // No plugin is opened while the user is still deciding whether to import the set.
  if (liveCompanion && set.needs.conversions.length) {
    status('Checking VST2 settings…')
    try {
      await convertPluginSettings(liveCompanion, set.needs.conversions, audio.sampleRate(), (source, state, settings) => {
        if (handle !== ui.handle || set !== liveSet) return
        lend(exports, [new TextEncoder().encode(state)], (ptr, n) => exports.app_live_converted(handle, source, ptr, n))
        if (settings) lend(exports, [new TextEncoder().encode(JSON.stringify(settings))], (ptr, n) => exports.app_live_settings(handle, source, ptr, n))
      })
    } finally {
      status('')
    }
  }
  if (handle !== ui.handle || set !== liveSet) return
  if (set.preset || adds) {
    return buildSet({ ...set, name: set.file.name }, exports.app_live_build, adds ? `${set.file.name} was not added: there is no room for it in this song.` : 'The preset did not fit on this track.', {
      cancelled: () => liveSet !== set, preset: true,
    })
  }
  return buildSet({ ...set, name: set.file.name }, ui.exports.app_live_build, 'The Live set was not imported: it does not fit in a project.', { cancelled: () => liveSet !== set })
}

async function buildSet({ name, needs, found, seconds }, build, problem, { cancelled = () => false, requireFound = false, preset = false } = {}) {
  problems.step('import')
  tellDay()
  const { exports, handle } = ui
  const ids = new Uint32Array(needs.sources.length)
  const samples = new Map()
  const worker = new URL('./warp-worker.js', import.meta.url)
  const done = store.importing(name)
  try {
    const wasm = needs.sources.some((source) => source.map.length) ? await loadEngine() : null
    let count = 0
    for (const [index, file] of found) {
      if (cancelled()) break
      status(`Importing ${file.name} (${++count} of ${found.size})…`)
      try {
        let sample = await decodeSetFile(file, audio.decode)
        if (seconds?.has(index)) sample = await joined(sample, await decodeSetFile(seconds.get(index), audio.decode))
        for (const [i, source] of needs.sources.entries()) {
          if (source.file !== index) continue
          const played = source.map.length ? { rate: sample.rate, channels: await ask(worker, { wasm, source, sample }) } : source.backwards ? turned(sample) : sample
          const name = file.name.replace(/\.[^.]+$/, '') || file.name
          ids[i] = await strays.add(samples, source.backwards ? `${name} backwards` : name, played)
        }
      } catch (error) {
        if (error instanceof WebAssembly.RuntimeError) throw error
        if (requireFound) {
          found.delete(index)
          throw Error(`Could not import ${file.name}. ${error.message}. Choose another recording or import without it.`)
        }
        show(`${file.name} was not imported: ${error.message}.`)
      }
    }
    const apply = () => lend(exports, [ids], (ptr, length) => build(handle, ptr, length))
    if (preset) {
      // The existing song owns any recordings used after the edit. strays.drop stores just those.
      if (cancelled() || handle !== ui.handle) return
      if (!apply()) throw Error(problem)
      ui.wake()
      return
    }
    if (cancelled() || handle !== ui.handle || !(await buildSong(samples, apply))) {
      throw Error(problem)
    }
  } catch (error) {
    if (error instanceof WebAssembly.RuntimeError) return onAppError(error)
    if (!cancelled()) throw error
  } finally {
    done()
    strays.drop(samples)
    status('')
  }
}

async function saveLoopPack(preview) {
  const { exports, handle } = ui
  const abort = new AbortController()
  packing = abort
  const read = (name, Type, ...args) => pull(exports, Type, (ptr, length) => exports[name](handle, ...args, ptr, length))
  const say = (state, progress, note) => {
    if (appFailed) return
    lend(exports, [new TextEncoder().encode(note)], (ptr, length) => exports.app_loop_pack_state(handle, state, progress, ptr, length))
    ui.wake()
  }
  // A loop that has begun cannot be stopped, but nobody waits for it.
  const stopped = new Promise((_, reject) => abort.signal.addEventListener('abort', () => reject(abort.signal.reason), { once: true }))
  stopped.catch(() => {})
  try {
    let rough = false
    const listen = async (bytes, step) => {
      abort.signal.throwIfAborted()
      rough = step
      const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }))
      const player = new Audio(url)
      try {
        say(1, 1, 'Playing once…')
        await Promise.race([stopped, new Promise((resolve, reject) => {
          player.onended = resolve
          player.onerror = () => reject(Error('Cannot play this preview'))
          player.play().catch(reject)
        })])
      } finally {
        player.pause()
        URL.revokeObjectURL(url)
      }
    }
    const result = await Promise.race([stopped, savePack({
      listen: preview ? listen : undefined,
      app: {
        plan: () => JSON.parse(new TextDecoder().decode(read('app_loop_pack_plan', Uint8Array)) || 'null'),
        input: (place) => read('app_loop_pack_input', Float64Array, place),
        midi: (place) => read('app_loop_pack_midi', Uint8Array, place),
      },
      rate: audio.sampleRate(),
      load: (id) => audio.load(id),
      make: async (job, transfer) => ask(new URL('./loop-pack.js', import.meta.url), { ...job, wasm: await loadEngine() }, transfer),
    }, (part, words) => abort.signal.aborted || say(1, part, words), abort.signal)])
    if (preview) {
      say(rough ? 4 : 5, 0, rough ? 'Click at the seam smoothed. Trim the ends or use a short fade.' : 'Played once. No sharp step at the seam.')
      return
    }
    const { file, name, count } = result
    download(file, name)
    say(2, 1, `Saved ${name} with ${count === 1 ? '1 loop' : `${count} loops`}.`)
  } catch (error) {
    if (abort.signal.aborted) say(0, 0, 'Stopped. Nothing was saved.')
    else say(3, 0, `The pack was not made: ${error.message.replace(/\.$/, '')}.`)
  } finally {
    packing = null
  }
}

async function saveClickTrack() {
  const { exports, handle } = ui
  const abort = new AbortController()
  clicking = abort
  const say = (state, progress, note) => {
    if (appFailed) return
    lend(exports, [new TextEncoder().encode(note)], (ptr, length) => exports.app_click_track_state(handle, state, progress, ptr, length))
    ui.wake()
  }
  // A song that plays in the worker cannot be stopped, but nobody waits for it.
  const stopped = new Promise((_, reject) => abort.signal.addEventListener('abort', () => reject(abort.signal.reason), { once: true }))
  stopped.catch(() => {})
  try {
    const { file, name, note } = await Promise.race([stopped, makeClick({
      ui: () => ui,
      rate: audio.sampleRate(),
      request: (rate) => JSON.parse(new TextDecoder().decode(pull(exports, Uint8Array, (ptr, length) => exports.app_click_track_plan(handle, rate, ptr, length))) || 'null'),
      readPlan: finishedPlan,
      load: (id) => audio.load(id),
      make: async (job, transfer) => ask(new URL('./click-track.js', import.meta.url), { ...job, wasm: await loadEngine() }, transfer),
      async keep(title, sample) {
        const id = await importSample(title, sample)
        if (abort.signal.aborted || !exports.app_click_track_place(handle, id)) {
          exports.app_import_cancel(handle, id)
          abort.signal.throwIfAborted()
          throw Error('there is no room for it in the project, or the old click is on a frozen track')
        }
        await store.putSample(id, sample)
      },
    }, (part, words) => abort.signal.aborted || say(1, part, words), abort.signal)])
    if (file) download(file, name)
    say(2, 1, note)
  } catch (error) {
    if (abort.signal.aborted) say(0, 0, 'Stopped. Nothing was made.')
    else say(3, 0, `The click was not made: ${error.message.replace(/\.$/, '')}.`)
  } finally {
    clicking = null
  }
}

/** The tempo of decoded audio, or 0. An import never fails for lack of one. */
async function findTempo({ rate, channels, frames = channels[0].length, read }) {
  try {
    // Two minutes from the middle tell as much as a whole recording, and are quicker to copy.
    const most = 120 * rate
    const from = Math.max(0, Math.floor((frames - most) / 2))
    const parts = read ? (await read(from, most)).channels : channels.map((data) => data.slice(from, from + most))
    const wasm = await loadEngine()
    const url = new URL('./tempo-worker.js', import.meta.url)
    return await ask(url, { wasm, channels: parts, rate }, parts.map((data) => data.buffer))
  } catch (error) {
    console.warn('The tempo was not recognised.', error)
    return 0
  }
}

/** Starts a worker for one question and returns its answer. */
async function renderPart(job, transfer) {
  return ask(new URL('./render-worker.js', import.meta.url), { ...job, wasm: await loadEngine(job.plan) }, transfer)
}

function giveSounds(name, json) {
  const taken = lend(ui.exports, [json], (ptr, length) => ui.exports[name](ui.handle, ptr, length))
  ui.wake()
  return !!taken
}

async function ask(url, question, transfer = []) {
  const worker = new Worker(url, { type: 'module' })
  const detach = problems.worker(worker)
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessageerror = () => reject(Error('a background task failed'))
      worker.onmessage = ({ data }) => resolve(data)
      worker.onerror = (event) => reject(Error(workerFault(event)))
      worker.postMessage(question, transfer)
    })
  } finally {
    detach()
    worker.terminate()
  }
}

function readExportSettings() {
  if (!ui || appFailed) return new Uint8Array(0)
  const { exports, handle } = ui
  return pull(exports, Uint8Array, (ptr, length) => exports.app_export_settings(handle, ptr, length))
}

function saveExportSettings() {
  const bytes = readExportSettings()
  if (bytes.length) saveExportPrefs(bytes)
}

function sendExportState(state, progress, peakDb, lufs, bytes, note = '') {
  windowProgress(state, progress)
  if (!ui || appFailed) return
  const { exports, handle } = ui
  const pDb = Number.isFinite(peakDb) ? peakDb : -200
  const l = Number.isFinite(lufs) ? lufs : -200
  lend(exports, [new TextEncoder().encode(note)], (ptr, length) =>
    exports.app_export_state(handle, state, progress, pDb, l, bytes, ptr, length),
  )
  ui.wake()
}

/** The picture that exports carry: { data, width, height }, or null. */
let exportPicture = null
function setExportPicture(picture, name = '') {
  exportPicture = picture
  lend(ui.exports, [new TextEncoder().encode(name)], (ptr, length) =>
    ui.exports.app_export_picture(ui.handle, ptr, length, !picture || picture.width === picture.height))
  ui.wake()
}

// What the export knows of a video, by its file.
const filmsRead = new WeakMap()
function readFilmOnce(file) {
  if (!filmsRead.has(file)) filmsRead.set(file, arrive(() => import('./film-export.js')).then(({ readFilm }) => readFilm(file)))
  return filmsRead.get(file)
}

/** Tells the app whether the video of the song can be exported with the music. */
async function checkFilm() {
  const file = film.file()
  let seconds = 0
  let note = 'The file of the video is not here. The command Video asks for it.'
  try {
    if (file) {
      const read = await readFilmOnce(file)
      seconds = read.seconds
      note = read.webm ? 'WebM' : ''
    }
  } catch (error) {
    note = error.message
  }
  if (file !== film.file()) return
  lend(ui.exports, [new TextEncoder().encode(note)], (ptr, length) => ui.exports.app_export_film(ui.handle, seconds, ptr, length))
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

/** `give(file, name)` hands the file over. It downloads unless something else is asked for. */
function saveCopy(give) {
  enqueue(async () => {
    await pluginTracks.flush()
    const json = projectJson(ui.handle)
    if (json.length) await saveProjectFile(json, ui.exports.app_revision(ui.handle), give)
  })
}

const files = (count) => `${count} audio ${count === 1 ? 'file' : 'files'}`

/**
 * What a saved copy of a song has in it, as { json, unused, nameless }. With `leave` it goes to somebody else without what cannot be
 * heard; then `left` has the numbers of `app_leave_unheard` and `parts` the frames that stay of each recording that loses some.
 */
function copyOf(whole, leave) {
  return withHiddenApp((app) => {
    const x = ui.exports
    if (!loadInto(app, whole)) throw Error('The project could not be saved to a file.')
    const nameless = x.app_credits_leave(app)
    if (!leave) {
      let unused = 0
      // The app forgets only audio that no clip uses.
      for (const id of savedSampleIds(whole)) unused += x.app_import_cancel(app, id)
      return { json: projectJson(app), unused, nameless, parts: new Map() }
    }
    const left = [...pull(x, Float64Array, (ptr, length) => x.app_leave_unheard(app, ptr, length), 6)]
    if (left.length !== 6) throw Error('The project could not be saved to a file.')
    const json = projectJson(app)
    const parts = new Map([...savedSampleIds(json)].map((id) => [id, pull(x, Float64Array, (ptr, length) => x.app_given_parts(app, id, ptr, length))]))
    return { json, unused: 0, nameless, left, parts }
  })
}

/** Asks what goes into a copy for somebody else, and saves it. */
function giveAway() {
  enqueue(async () => {
    await pluginTracks.flush()
    const json = projectJson(ui.handle)
    if (!json.length) return
    const [own, less] = [copyOf(json, false), copyOf(json, true)]
    await openGiveAway({ own: own.json, less: less.json, left: less.left, save: (leave) => enqueue(() => leave ? saveProjectFile(json, 0, download, true) : saveProjectFile(json, ui.exports.app_revision(ui.handle))) })
  })
}

async function saveProjectFile(whole, saved, give = download, leave = false) {
  let done = ''
  const heard = songAudio(whole)
  status('Saving a copy…')
  try {
    const { json, unused, nameless, parts } = copyOf(whole, leave)
    const ids = [...savedSampleIds(json)]
    const samples = new Map()
    for (const [i, id] of ids.entries()) {
      status(`Reading audio file ${i + 1} of ${ids.length}…`)
      const sample = await heard.sample(id)
      if (sample) samples.set(id, parts.get(id)?.length ? await onlyParts(sample, parts.get(id)) : sample)
    }
    status('Writing the project file…')
    const included = await portable.choose(pluginTracks, 'Save a copy')
    if (included === null) return
    const file = await packProject(json, samples, included)
    const name = `${fileName(json)}${leave ? ' (to give away)' : ''}.bloodline`
    const handed = await give(file, name)
    // Nobody has the file.
    if (handed === 'closed') return
    const missing = ids.length - samples.size
    if (missing) show(`${files(missing)} missing from storage could not be put into ${name}.`)
    // It does not hold the whole song, so nothing counts it as a copy of one's own.
    if (leave) {
      done = `Check your downloads for ${name}. It has only what can be heard, so keep your own song too.`
      if (nameless) done += ' The credits stayed out: tick “Keep the credits” under Credits to send them along.'
      return
    }
    // Opening another project may skip its question only if this file holds everything.
    if (!missing && !unused && !nameless) ui.exports.app_file_saved(ui.handle, saved)
    copyReminder?.saved(store.song())
    takeBack(SAVE_COPY)
    done = handed === 'shared' ? `Shared ${name}. On the computer, choose Open file.` : unused ? `Saved ${name} without ${files(unused)} that no clip uses.` : `Check your downloads for ${name}. Use Open file to edit this copy.`
    if (nameless) done += ' The credits stayed out: tick “Keep the credits” under Credits to send them along.'
  } finally {
    heard.done()
    status(done)
  }
}

/** Opens a file made by this app: a whole project, tracks to add, a template, or a person's own sounds. */
function openOurFile(file) {
  if (SOUNDS_FILE.test(file.name)) return mySounds.open(file)
  if (/\.bloodbackup$/i.test(file.name)) return settle(backUp([file]))
  if (TEMPLATE_FILE.test(file.name)) return ownTemplates.openFile(file)
  if (SETTINGS_FILE.test(file.name)) return enqueue(() => openSettingsOf(file), 0)
  if (/\.bloodtracks$/i.test(file.name)) enqueue(() => openTracks(file))
  else offerProjectFile(file)
}

/** Lets the app ask before the file replaces the project. It answers with an effect. */
function offerProjectFile(file) {
  projectFile = file
  ui.exports.app_file_ready(ui.handle)
  ui.wake()
}

/** The project in an unpacked file as the store wants it, with the ids of its audio. */
function checkProject(name, unpacked) {
  const json = withHiddenApp((app) => loadInto(app, unpacked.json) && projectJson(app))
  if (!json) throw Error(`${name} was not opened. ${whyRefused(unpacked.json, withHiddenApp(projectJson))}`)
  const ids = [...savedSampleIds(json)]
  return { json, ids, plugins: unpacked.plugins, samples: new Map(ids.filter((id) => unpacked.samples.has(id)).map((id) => [id, unpacked.samples.get(id)])) }
}

/** Reads a song file and checks it in an app of its own. */
async function readSongFile(file) {
  status(`Reading ${file.name}…`)
  try {
    const unpacked = await unpackProject(file).catch((error) => {
      throw Error(`${file.name} was not opened. ${error.message}`)
    })
    return checkProject(file.name, unpacked)
  } finally {
    status('')
  }
}

async function openProjectFile(file, wanted) {
  cancelDemo()
  try {
    if (desktopCopies) {
      const original = await folderCopies?.original(file)
      if (original === null || !wanted()) return
      if (original) {
        if (original !== store.song()) await openSong(original, wanted)
        return
      }
    }
    const checked = await readSongFile(file)
    if (wanted() && await openChecked(file.name, checked)) {
      ui.exports.app_file_saved(ui.handle, ui.exports.app_revision(ui.handle))
    }
  } finally {
    status('')
  }
}

/** Makes a song of its own from what `checkProject` gave. False, with the old song open, if it cannot be stored. */
async function openChecked(name, { json, ids, samples, plugins }) {
  const stored = await switchSong(async () => {
    const stored = await store.openProject(json, samples, (count, total) => {
      status(`Storing the audio of ${name}: ${count} of ${total}…`)
    }, () => projectJson(ui.handle), plugins)
    if (stored) replaceSong(json)
    return stored
  })
  const missing = ids.length - samples.size
  if (stored && missing) show(`${name} lacks ${files(missing)}, so the clips that use them are silent.`)
  return stored
}

/** The tracks the app wants in a file, or added. */
function tracksJson() {
  return pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_tracks_json(ui.handle, ptr, length))
}

function sendTracks() {
  const json = tracksJson()
  const bare = uncovered(json, projectJson(ui.handle))
  const heard = songAudio()
  enqueue(async () => {
    let done = ''
    status('Saving the tracks…')
    try {
      const { name: song, tracks } = JSON.parse(new TextDecoder().decode(json)).project
      const included = await portable.choose(pluginTracks, 'Send tracks', new Set(tracks.map((t) => t.id)))
      if (included === null) return
      const { file, missing } = await packTracks(json, heard.sample, included)
      const name = `${fileTitle(tracks.length === 1 ? tracks[0].name : `${song} tracks`)}.bloodtracks`
      download(file, name)
      if (missing.length) show(`${files(missing.length)} missing from storage could not be put into ${name}.`)
      if (bare.length) show(`${name} also holds ${bare.map((x) => `“${x}”`).join(', ')} with nothing covered, because another clip on these tracks plays it. Whoever gets the file can hear what you covered.`)
      done = `Saved ${tracks.length === 1 ? '1 track' : `${tracks.length} tracks`} to ${name}. Your friend can add it with “Add tracks from a file…”.`
    } finally {
      heard.done()
      status(done)
    }
  })
}

/** Reads a friend's tracks and has the app show them. */
async function openTracks(file) {
  let tracks
  status(`Reading ${file.name}…`)
  try {
    tracks = await unpackTracks(file)
  } catch (error) {
    throw Error(`${file.name} was not opened. ${error.message}`)
  } finally {
    status('')
  }
  offerTracks(file.name, tracks)
}

function offerTracks(name, tracks) {
  const { exports, handle } = ui
  const slices = [new TextEncoder().encode(name), tracks.json, Uint32Array.from(tracks.samples.keys())]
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
  midiOut.changed()
}

/** The song as `addTracks` needs it. `add` puts what uses the new recordings into it. */
function songRecordings(add) {
  const { exports, handle } = ui
  const mine = JSON.parse(new TextDecoder().decode(projectJson(handle))).samples
  return {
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
    add(json, pairs) {
      const added = add(json, pairs)
      ui.wake()
      return added
    },
    store: (id, sample) => store.putSample(id, sample),
  }
}

async function addFriendsTracks(tracks) {
  const { exports, handle } = ui
  status('Adding the tracks…')
  try {
    await addTracks(tracks, songRecordings((json, pairs) =>
      lend(exports, [json, Uint32Array.from(pairs.flat())], (...args) => exports.app_tracks_add(handle, ...args))))
    if (tracks.plugins?.length) {
      await portable.receive(tracks.plugins)
      pluginTracks.refreshPortable()
    }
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

/** What to know about a ZIP of tracks, from the answer of `exportStems`. */
function stemsNote({ count, gain, missing, uneven, bare, plugins, frozen }) {
  const notes = [`${count} ${count === 1 ? 'file' : 'files'} in one ZIP.`]
  if (uneven.length) notes.push(`Not exactly the mix, because of the effects on ${uneven.join(', ')}.`)
  if (bare.length) notes.push(`Tracks are without the plugins on ${bare.join(', ')}.`)
  if (plugins) notes.push('Plugins stay in.')
  if (frozen) notes.push('Frozen tracks keep their effects.')
  return `${notes.join(' ')} ${exportNote(gain < 1 ? -20 * Math.log10(gain) : 0, missing)}`.trim()
}

/** Finds out how long the finer export of this song takes, while its panel is open. */
async function finerTrial(settings) {
  trialWorker?.terminate()
  const worker = (trialWorker = new Worker(new URL('./export-worker.js', import.meta.url), { type: 'module' }))
  const say = (note) => {
    if (worker !== trialWorker) return
    worker.terminate()
    trialWorker = null
    sendExportState(4, 0, -200, -200, 0, note)
  }
  try {
    const plan = readPlan()
    const wasm = await loadEngine(plan)
    const heard = samplesSoon(plan, trialAt(settings.start_s, settings.end_s), 2 * TRIAL_S)
    const samples = []
    let seconds = 0
    for (const id of planSamples(mixPlan(plan))) {
      const sample = pluginTracks.sample(id) ?? (await store.sample(id))
      if (!sample) continue
      seconds += (sample.channels[0].length / sample.rate) * Math.min(2, sample.channels.length)
      if (heard.has(id)) samples.push({ id, rate: sample.rate, channels: sample.channels })
    }
    worker.onmessage = ({ data }) => { if (data.type !== 'progress') say(data.note ?? '') }
    worker.onerror = () => say('')
    if (worker === trialWorker) worker.postMessage({ wasm, plan, samples, projectRate: audio.sampleRate(), settings, trial: { seconds } })
  } catch {
    say('')
  }
}

/** Has a worker make the files of `settings` from what `takeSong` gave. `job` holds the worker, and its controller stops it. */
async function renderExport(job, { plan, saved, picture, audio: heard }, settings, progress) {
  const projectRate = audio.sampleRate()
  const wasm = await exportEngine(plan, (ids) => {
    job.controller.signal.throwIfAborted()
    const names = trackNames(saved, ids) || 'the blood-sound tracks'
    return confirm(`The instruments for ${names} could not be downloaded. Export with those tracks silent?`)
  })
  job.controller.signal.throwIfAborted()
  const { stems } = settings
  // Copied, so that audio the store still holds is never detached by the transfer.
  const copy = async (id) => {
    const sample = await heard.sample(id)
    return sample && { id, rate: sample.rate, channels: sample.channels.map((data) => data.slice()) }
  }
  const buffers = (sample) => sample?.channels?.map((data) => data.buffer) ?? []
  const samples = []
  // Every track on its own asks for its audio when its turn comes.
  // A page to listen has a copy of the recordings, or of a part of the song, so it takes them whole.
  const inPieces = stems || settings.listening ? new Set() : readInPieces(plan)
  for (const id of stems ? [] : planSamples(mixPlan(plan))) {
    job.controller.signal.throwIfAborted()
    const info = inPieces.has(id) ? await heard.info(id) : undefined
    const sample = isLong(info, projectRate) ? { id, rate: info.rate, sides: info.channels, frames: info.frames } : await copy(id)
    if (sample) samples.push(sample)
  }
  job.controller.signal.throwIfAborted()

  const worker = new Worker(new URL('./export-worker.js', import.meta.url), { type: 'module' })
  job.worker = worker
  worker.postMessage({ type: 'playing', playing: songPlaying && fewCores })
  const onAbort = () => {
    try {
      worker.postMessage({ type: 'cancel' })
    } finally {
      worker.terminate()
    }
  }
  job.controller.signal.addEventListener('abort', onAbort, { once: true })

  let room = workersFor(songPlaying)
  const answer = await new Promise((resolve, reject) => {
    const stop = () => reject(new DOMException('Export stopped.', 'AbortError'))
    job.controller.signal.addEventListener('abort', stop, { once: true })
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') {
        progress(data.value, data.stage)
        if (stems && room !== workersFor(songPlaying)) worker.postMessage({ type: 'room', room: (room = workersFor(songPlaying)) })
      } else if (data.type === 'need') {
        copy(data.id).then((sample) => worker.postMessage({ type: 'sample', id: data.id, sample }, buffers(sample)), reject)
      } else if (data.type === 'part') {
        const { question } = data
        heard.range(data.id, data.from, data.count).then(
          (sample) => worker.postMessage({ type: 'part', question, sample }, buffers(sample)),
          (error) => worker.postMessage({ type: 'part', question, error: error.message || 'A recording could not be read' }),
        )
      } else if (data.type === 'done' || data.type === 'stems') {
        resolve(data)
      } else if (data.type === 'cancelled') {
        reject(new DOMException('Export stopped.', 'AbortError'))
      } else if (data.type === 'error') {
        reject(Error(data.message || 'Export failed'))
      }
    }
    worker.onerror = (event) => {
      if (job.controller.signal.aborted) stop()
      else reject(Error(workerFault(event)))
    }
    worker.postMessage({ wasm, plan, samples, saved: stems ? saved : null, projectRate, settings, picture, room, budget: STEMS_BYTES }, samples.flatMap(buffers))
  })

  worker.terminate()
  job.worker = null
  job.controller.signal.throwIfAborted()
  return answer
}

/** Encodes what the worker had to leave to the page. */
async function finishFiles(files, signal, progress) {
  for (const [i, file] of files.entries()) {
    if (!file.deferred) continue
    const report = (p) => progress((i + p) / files.length, file.format === 'opus' ? 'Encoding Opus…' : 'Encoding AAC…')
    report(0)
    file.blob = await encode(file.mix, file.rate, { format: file.format, bitrate: file.bitrate, tags: file.tags }, report, signal)
    file.mix = null
  }
}

/** Exports the versions of the song that the app has listed; see `song-versions.js`. */
async function startVersions(settings) {
  trialWorker?.terminate()
  trialWorker = null
  activeExport?.controller.abort()
  const controller = new AbortController()
  const { signal } = controller
  const job = { controller, worker: null }
  activeExport = job
  problems.step('export')
  problems.playing(false)
  const { exports, handle } = ui
  const tell = (p, stage) => { if (!signal.aborted) sendExportState(1, p, -200, -200, 0, stage) }
  let song
  try {
    const { exportVersions } = await arrive(() => import('./song-versions.js'))
    await exportVersions({
      job: () => new TextDecoder().decode(pull(exports, Uint8Array, (ptr, length) => exports.app_versions_job(handle, ptr, length))),
      show: (place) => { const shown = exports.app_versions_show(handle, place); ui.wake(); return !!shown },
      done: () => { exports.app_versions_done(handle); ui.wake() },
      async plan() {
        await songReady(false)
        song?.audio.done()
        return (song = takeSong(false, settings.include_marked))
      },
      progress: tell,
      async render(song, each, report) {
        signal.throwIfAborted()
        const answer = await renderExport(job, song, each, (p) => report(p * 0.9))
        await finishFiles(answer.files, signal, (p) => report(0.9 + p * 0.1))
        const files = answer.files.map(({ format, blob }) => ({ blob, extension: exportFilename('', format).split('.').pop() }))
        return { ...answer, files, peak: answer.loudest, frames: answer.longest, seconds: answer.longest / audio.sampleRate() }
      },
      async film({ sound, words, title, seconds }, report) {
        const [{ singAlong }, { filmFile }] = await arrive(() => Promise.all([import('./sing-along.js'), import('./film-export.js')]))
        const { file, film: read } = await singAlong({ words, title, seconds, signal }, report)
        return filmFile({ file, film: read, sound, start: 0, whole: false, tags: tagsOf({ ...settings, title: `${title} (Sing-along)`, parts: [], isrc: '', lyrics: '' }, song.picture), signal })
      },
      zip: (files) => zipFiles(files, () => {}, signal),
      download: (file, name) => { signal.throwIfAborted(); download(file, name) },
      finished({ peakDb, lufs, missing }, size, note, peak) {
        const quieter = settings.normalize || (settings.bits === 32 && settings.format === 'wav') ? 0 : 20 * Math.log10(Math.max(1, peak))
        sendExportState(2, 1, peakDb, lufs, size, `${note} ${exportNote(quieter, missing)}`.trim())
      },
    }, settings)
  } catch (error) {
    if (error?.name === 'AbortError' || signal.aborted) sendExportState(0, 0, -200, -200, 0, 'Export stopped.')
    else sendExportState(3, 0, -200, -200, 0, error?.message || 'Export failed.')
  } finally {
    song?.audio.done()
    exports.app_versions_done(handle)
    ui.wake()
    job.worker?.terminate()
    if (activeExport === job) activeExport = null
  }
}

/** The settings of an export with names and times as they are in the song now. A loop or a selection stays the one that was chosen. */
function settingsNow(chosen) {
  const now = JSON.parse(new TextDecoder().decode(readExportSettings()))
  const { range, start_s, end_s, parts, bpm } = chosen
  return range === 'loop' || range === 'selection' ? { ...now, range, start_s, end_s, parts, bpm } : now
}

const forgetExports = (id) => keptExports.forget(id).catch((error) => console.warn('The exports of a deleted song were not removed', error))

/** Keeps a finished export of the whole song to compare with later. It is a help only, so nobody is told when it fails. */
async function keepExport(id, name, file, tempo) {
  try {
    if (file.frames / file.rate > LONGEST_S) return
    await keptExports.keep(id, name, await shrink(file, { decode: audio.decode, encode }), tempo)
  } catch (error) {
    console.warn('The export was not kept to compare with', error)
  }
}

async function startExport(settings, progress = null) {
  trialWorker?.terminate()
  trialWorker = null
  activeExport?.controller.abort()
  const owner = store.song()
  const controller = new AbortController()
  const job = { controller, worker: null }
  activeExport = job
  // These have a panel of their own, which says how it goes.
  const apart = settings.listening || settings.look
  problems.step('export')
  problems.playing(false)
  let song
  try {
    if (!apart) sendExportState(1, 0.02, -200, -200, 0, 'Preparing…')
    await songReady(!!settings.stems)
    controller.signal.throwIfAborted()
    // From here to `takeSong` nothing may wait, so that names, times, picture and sound are of the same song.
    if (!apart) settings = settingsNow(settings)
    // The place of the video and its file, as they are now.
    const shot = settings.film ? { file: film.file(), start: settings.start_s - film.at() } : null
    if (shot) Object.assign(settings, { format: settings.film, also: [], place: false })
    song = takeSong(!!settings.stems, settings.include_marked)
    const answer = await renderExport(job, song, settings, progress ?? ((value, stage) => sendExportState(1, value * 0.95, -200, -200, 0, stage || 'Exporting…')))

    if (settings.listening) {
      const name = exportFilename(settings.name, 'wav').slice(0, -4)
      download(answer.page, name + '.html')
      return answer.page.size
    }
    if (answer.type === 'stems') {
      const { file, name } = answer
      download(file, name)
      return sendExportState(2, 1, -200, -200, file.size, stemsNote(answer))
    }

    const { files, peakDb, lufs, clippedDb, missing } = answer
    await finishFiles(files, controller.signal, (p, stage) => progress ? progress(0.65 + p * 0.35, stage) : sendExportState(1, 0.65 + p * 0.3, -200, -200, 0, stage))

    if (settings.look) {
      controller.signal.throwIfAborted()
      return { sound: files[0].blob, seconds: files[0].frames / files[0].rate, look: answer.look, missing }
    }

    const title = exportFilename(settings.name, 'wav').slice(0, -4)
    let [{ blob }] = files
    let name = exportFilename(settings.name, files[0].format)
    if (files.length > 1) {
      // Parts in several formats get a folder for each.
      const folders = settings.also.length && settings.range === 'parts'
      const named = files.map((file) => {
        const extension = exportFilename('', file.format).split('.').pop()
        return { name: (folders ? `${file.format.toUpperCase()}/` : '') + pieceName(file, title, extension), blob: file.blob }
      })
      const report = (p) => sendExportState(1, 0.95 + p * 0.05, -200, -200, 0, 'Putting the files into a ZIP…')
      blob = await zipFiles(named, report, controller.signal)
      name = `${title}.zip`
    } else if (files[0].part !== undefined) {
      name = pieceName(files[0], title, name.split('.').pop())
    }

    if (shot) {
      sendExportState(1, 0.96, -200, -200, 0, 'Adding the picture…')
      if (!shot.file) throw Error('The file of the video is not here.')
      const { filmFile } = await arrive(() => import('./film-export.js'))
      const read = await readFilmOnce(shot.file)
      const tags = tagsOf(settings, song.picture)
      blob = await filmFile({ file: shot.file, film: read, sound: blob, start: shot.start, whole: settings.range === 'song', tags, signal: controller.signal })
      name = `${title}.${read.webm ? 'webm' : settings.film === 'wav' ? 'mov' : 'mp4'}`
    }

    controller.signal.throwIfAborted()
    download(blob, name)
    const note = [answer.speech, files.length > 1 ? `${files.length} files in one ZIP.` : '', exportNote(clippedDb, missing), clicksNote(song.clicks)].filter(Boolean).join(' ')
    sendExportState(2, 1, peakDb, lufs, blob.size, note || (name.length <= 48 ? `Check your downloads for ${name}.` : 'Check your downloads for the mix.'))
    if (missing) show(`${missing} audio files are missing from storage and are silent in the export.`)
    if (settings.range === 'song' && !settings.film) keepExport(owner, title, files[0], tempoOf(song.plan))
  } catch (error) {
    if (apart) throw error
    if (error?.name === 'AbortError' || controller.signal.aborted) {
      sendExportState(0, 0, -200, -200, 0, 'Export stopped.')
    } else {
      sendExportState(3, 0, -200, -200, 0, error?.message || 'Export failed.')
    }
  } finally {
    song?.audio.done()
    job.worker?.terminate()
    if (activeExport === job) activeExport = null
  }
}

/** What `runMixJob` needs of the page. */
const mixHost = {
  job: () => new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_mix_job(ui.handle, ptr, length))),
  show(place) {
    const shown = ui.exports.app_mix_show(ui.handle, place)
    ui.wake()
    return !!shown
  },
  done(loud) {
    lend(ui.exports, [Float32Array.from(loud)], (ptr, length) => ui.exports.app_mix_done(ui.handle, ptr, length))
    ui.wake()
  },
  plan: () => exportPlan(),
  span: exportSpan,
  bounce: (plan, span) => audio.bounce(plan, span),
  loudness: async (wav) => (await measureWav(wav))[4],
  zip: zipFiles,
  download,
  status,
  note: show,
}

/** What `runTidyJob` needs of the page. */
const tidyHost = {
  job: () => new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_tidy_job(ui.handle, ptr, length))),
  read: (id) => store.sample(id),
  add: (name, sample) => importSample(name, sample),
  drop: (id) => ui.exports.app_import_cancel(ui.handle, id),
  keep: (id, sample) => store.putSample(id, sample),
  done(ids) {
    const taken = lend(ui.exports, [Uint32Array.from(ids)], (ptr, length) => ui.exports.app_tidy_done(ui.handle, ptr, length))
    ui.wake()
    return !!taken
  },
}

/** What `runSongFilesJob` needs of the page. */
const songFilesHost = {
  ...tidyHost,
  job: () => new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_song_files_job(ui.handle, ptr, length))),
  key: (audio, signal) => harmony(audio, () => {}, signal),
  done(ids, words = []) {
    const taken = lend(ui.exports, [Uint32Array.from(ids), Float64Array.from(words)], (a, n, b, m) => ui.exports.app_song_files_done(ui.handle, a, n, b, m))
    ui.wake()
    return !!taken
  },
}

/** Measures the very bytes an export would write. */
async function measureFile(plan) {
  let measured = new Float32Array(0)
  status('Measuring the song…')
  try {
    const { wav, missing } = await audio.bounce(plan, exportSpan())
    measured = await measureWav(wav)
    if (missing) show(`${missing} audio files are missing from storage and are silent in the measurement.`)
  } finally {
    status('')
    showMeasured(1, measured)
  }
}

/** What the engine measures of a WAV file of 24 bits, as in `bl_measured`. */
async function measureWav(wav) {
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
  return pull(x, Float32Array, (ptr, length) => x.bl_measured(handle, ptr, length))
}

for (const input of [picker, midiPicker, scorePicker, lyricsPicker, vitalPicker]) {
  input.addEventListener('change', () => {
    const files = [...input.files]
    input.value = ''
    media.start(files, [-1, -1])
  })
}

programPicker.addEventListener('change', async () => {
  const [file] = programPicker.files
  programPicker.value = ''
  if (!file) return
  try {
    if (file.size > 1 << 20) throw Error('The list is larger than 1 MB.')
    const bytes = new Uint8Array(await file.arrayBuffer())
    lend(ui.exports, [bytes], (...slice) => ui.exports.app_programs_open(ui.handle, ...slice))
    ui.wake()
  } catch (error) {
    show(error.message)
  }
})

picturePicker.addEventListener('change', async () => {
  const [file] = picturePicker.files
  picturePicker.value = ''
  if (!file) return
  try {
    const { readCover } = await arrive(() => import('./cover.js'))
    setExportPicture(await readCover(file), file.name)
  } catch (error) {
    show(error.message)
  }
})

setPicker.addEventListener('change', () => {
  const [file] = setPicker.files
  setPicker.value = ''
  if (file) enqueue(trackCard.around(() => openLiveSet(file, undefined, /\.alc$/i.test(file.name) ? [-1, -1] : undefined)))
})

comparePicker.addEventListener('change', () => {
  const [file] = comparePicker.files
  comparePicker.value = ''
  if (file) enqueue(() => whatChanged.compare(file))
})

projectPicker.addEventListener('change', () => {
  const [file] = projectPicker.files
  projectPicker.value = ''
  if (file) openOurFile(file)
})

// The host gives a control the keyboard only while the page's focus is inside the surface. A click on a message, or its
// Dismiss button going away, leaves the focus nowhere: the search would then open but not take what is typed.
addEventListener('keydown', () => {
  if (ui && document.activeElement === document.body) surface.focus({ preventScroll: true })
}, { capture: true })

folderPicker.addEventListener('change', () => {
  const files = [...folderPicker.files]
  folderPicker.value = ''
  if (files.length) enqueue(() => findWith(listed(files)))
})

/** Repaints the app in the theme the page has. It leaves the song and the sound alone. */
function sendAppearance() {
  if (!ui || appFailed) return
  ui.exports.app_track_colours(ui.handle, appearance.trackColours())
  ui.exports.app_appearance(ui.handle, ...appearance.now(), ...appearance.motion())
  if (ui.exports.app_own_theme) {
    const bytes = new TextEncoder().encode(appearance.ownTheme())
    lend(ui.exports, [bytes], (p, n) => ui.exports.app_own_theme(ui.handle, p, n))
  }
  ui.exports.app_language(ui.handle, language.code())
  ui.exports.app_note_names(ui.handle, readNoteNames(settings))
  ui.exports.app_track_hues(ui.handle, settings.get('trackHues') ?? -1)
  for (const colour of ownColours(settings).reverse()) ui.exports.app_own_colour(ui.handle, colour)
  ui.wake()
}

/** A pointer position in the surface's own coordinates. */
function surfacePoint(event) {
  const box = surface.getBoundingClientRect()
  const scale = surface.offsetWidth / box.width
  return [(event.clientX - box.left) * scale, (event.clientY - box.top) * scale]
}

/** Opens an instrument or a project of another program in what was dropped, also inside a folder or a ZIP. False if there is none. */
async function openWhole(entries, files) {
  const folders = entries.some((entry) => entry.isDirectory)
  // The import of single files says which of them cannot be read, and takes only the first of very many.
  const [{ holdsInstrument }, { isArdour }, { isAudacity }, { isAaf }, { findHydrogen }, { isLmms }] = await arrive(() => Promise.all([
    import('./sampled.js'), import('./ardour.js'), import('./audacity.js'), import('./aaf.js'), import('./hydrogen.js'), import('./lmms.js'),
  ]))
  const selection = await openZip(folders ? await reaperDrop(entries).catch(() => []) : files)
  const project = selection.some(file => /\.dawproject$/i.test(file.name))
    && (await arrive(() => import('./dawproject-import.js'))).findDawproject(selection)
  const recordings = holdsInstrument(selection) ? [] : zones.wanted(selection)
  if (recordings.length) await openRecordings(recordings)
  else if (holdsInstrument(selection)) await openInstrument(selection)
  else if (selection.some((file) => isArdour(file.name))) await openArdour(selection)
  else if (selection.some((file) => isAudacity(file.name))) await openAudacityProject(selection)
  else if (selection.some((file) => isAaf(file.name))) await openAafSession(selection)
  else if (selection.some(isRenoise)) await openDawproject(selection.find(isRenoise))
  else if (project) await openDawproject(project)
  else if (findHydrogen(selection)) await hydrogen.open(selection)
  else if (selection.some(isLmms)) await openLmms(selection)
  else if (selection.some((file) => /\.rpp$/i.test(file.name)) || (!folders && files.some((file) => /\.zip$/i.test(file.name)))) await openReaper(selection)
  else return false
  return true
}

const bringsFiles = (event) => event.dataTransfer?.types.includes('Files')
addEventListener('dragover', (event) => {
  if (!bringsFiles(event)) return
  event.preventDefault()
  const takes = ui && !hold.active()
  event.dataTransfer.dropEffect = takes ? 'copy' : 'none'
  overlay.hidden = !takes
})
addEventListener('dragleave', (event) => {
  // Null only when the pointer leaves the window, not when it crosses elements.
  if (!event.relatedTarget) overlay.hidden = true
})
addEventListener('drop', (event) => {
  if (!bringsFiles(event)) return
  event.preventDefault()
  overlay.hidden = true
  if (!ui || appFailed || hold.active()) return
  return dropFiles(event.dataTransfer, surfacePoint(event))
})

acceptFiles(dropFiles, () => !ui || appFailed || working || hold.active() || take || cellTake.active() ||
  document.querySelector('dialog[open]') || ui.exports.app_file_pending(ui.handle), show)
followMenu(runCommand)

function dropFiles(data, point) {
  // Taken now, because dropped data is gone after the event.
  const entries = [...(data.items ?? [])].map((item) => item.webkitGetAsEntry?.()).filter(Boolean)
  const files = [...data.files]
  if (ui.exports.app_reference_takes(ui.handle)) return settle(matcher.references(1, files))
  if (convertFiles.takes()) return settle(convertFiles.add(data))
  if (files.length === 1 && /\.(fxp|fxb|vstpreset)$/i.test(files[0].name)) {
    const track = ui.exports.app_preset_track(ui.handle, ...point) >>> 0
    const song = store.song()
    return enqueue(() => openPluginPreset(files[0], track, song))
  }
  const kit = folderKits.drop(data, entries, files, point)
  if (kit) return void settle(kit)
  if (ownTables.takes(files, point)) return enqueue(() => ownTables.open(files[0]))
  if (ampCaptures.takes(files, point)) return enqueue(() => ampCaptures.open(files[0]))
  media.start(data, point, () => openWhole(entries, files))
}

// Captured on the window, so the app decides before the UI host scrolls or the browser zooms.
addEventListener(
  'wheel',
  (event) => {
    if (!ui || appFailed || !surface.contains(event.target)) return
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

// Project versions. Flush an edit even when its autosave timer has not fired yet.
async function saveCurrent() {
  await pluginTracks.flush()
  if (!(await saveNow(true))) throw Error('Could not save this project. It has not been replaced.')
}

/** Call it right before the project is replaced: people go on working while a replacement is being made. */
async function keepCurrent(name) {
  // Demo and Live imports can still run in memory when this tab cannot save.
  if (!store.writable()) return
  await saveCurrent()
  if (!(await store.keepVersion(name))) throw Error('Could not keep the current version.')
}

async function versions(effect, id, wanted) {
  const { exports, handle } = ui
  try {
    if (effect === VERSIONS.restore) {
      await restore(id, wanted)
      return
    }
    if (effect === VERSIONS.compare) {
      const json = await store.readVersion(id)
      if (json && lend(exports, [json], (ptr, n) => exports.app_version_compare(handle, id, ptr, n))) return ui.wake()
      throw Error('This version cannot be read.')
    }
    const name = () => new TextDecoder().decode(pull(exports, Uint8Array, (ptr, n) => exports.app_version_name(handle, ptr, n)))
    if (effect === VERSIONS.keep) await keepCurrent(name())
    if (effect === VERSIONS.name && !(await store.nameVersion(id, name()))) throw Error('Could not name that version.')
    if (effect === VERSIONS.remove && !(await store.deleteVersion(id))) throw Error('Could not delete that version.')
  } catch (error) {
    show(error.message)
  }
  const rows = (await store.versions()).map((v) => ({ ...v, day: dayOf(v.time), time: new Date(v.time).toLocaleString() }))
  const json = new TextEncoder().encode(JSON.stringify({ writable: store.writable(), rows }))
  lend(exports, [json], (ptr, n) => exports.app_versions(handle, ptr, n))
  ui.wake()
}

// A pending engine update must not start uploading the old recordings while their IDs change.
function enginePlan(material) {
  if (restoring) return new Float64Array()
  const plan = readPlan(forceWhole ? 0 : material)
  forceWhole = false
  // Before the plan, so that no block of it plays without them.
  if (plan.length) secondOutput.holdForPlan(readSecond().marks)
  return plan
}

/**
 * Lets `enter` open something else in the store and in the app, with the sound off and the open song saved. Nothing else
 * is saved meanwhile. Without a `title`, a panel of the page already shows that one has to wait.
 */
async function switchSong(enter, title = 'Opening the song…') {
  if (take || cellTake.active()) throw Error('Stop recording before you open another project.')
  window.faceLink?.close()
  scrub.stop()
  restoring = true
  // Also when nobody asked for it through `hold`. What is changed after this save would be in no song.
  const end = hold.start(title)
  try {
    if (store.writable()) {
      await saveCurrent()
      folderCopies?.leave()
    }
    // Its recordings belong to the song that goes. In the next one their ids can be other audio.
    swells.stop()
    twoSongs.stop()
    swapSound.stop()
    copied.leave()
    if (store.writable()) { session.close(); faults.clear() }
    releaseHardware()
    midiOut.close()
    audio.stop()
    audio.seek(0)
    matcher.resetReferences()
    beats.adapt(-1)
    lineUp.cancel()
    stopRide()
    stopSpeakers()
    alike.stop()
    support.stop()
    similar.stop()
    beatbox.stop()
    speechMusic.stop()
    clipJobs.perform(68, 0, audio.preview) // Cancel prepared audio before sample IDs change.
    audio.preview.select(0)
    stretches.forget()
    audio.dropSamples()
    // What was wrong with the song before does not matter for the next one.
    lines.clear()
    drawNotice()
    sendHostState(SAVE.saving)
    const done = await enter()
    // The cover of one song does not belong on the next.
    if (exportPicture) setExportPicture(null)
    controls.dark()
    clearTimeout(saveTimer)
    saveTimer = 0
    revision = ui.exports.app_revision(ui.handle)
    film.changed()
    // Unless `enter` saved something, which has told the app how that went.
    if (saveState === SAVE.saving) sendHostState(store.writable() ? SAVE.saved : SAVE.failed)
    if (saveState !== SAVE.failed) storedRevision = revision
    if (desktop) windowSong(projectJson(ui.handle))
    if (done !== false) hold.changed()
    return done
  } finally {
    tab.song = store.song()
    players.again()
    sendTrackViews()
    listenFirst.open()
    sendRecorded()
    if (store.writable()) session.open()
    restoring = false
    forceWhole = true
    stretches.sync()
    pluginTracks.leave()
    songLoading.forget()
    syncPlugins()
    audio.planChanged()
    midiOut.changed()
    folderCopies?.opened()
    end()
    ui.wake()
  }
}

/** Shows another project in the app. */
function replaceSong(json = withHiddenApp(projectJson)) {
  window.faceLink?.close()
  // The recordings of its loops belong to the song that goes.
  packing?.abort()
  // Without the empty project in between, opening the same arrangement again would look like no change.
  return loadInto(ui.handle, withHiddenApp(projectJson)) && loadInto(ui.handle, json)
}

/** Gives the app the kept views of the open song, its folded tracks and the gaps in its recordings. */
function sendTrackViews() {
  const views = trackViews.of(store.song())
  if (views.length) lend(ui.exports, [new TextEncoder().encode(JSON.stringify(views))], (ptr, length) => ui.exports.app_use_track_views(ui.handle, ptr, length))
  lend(ui.exports, [Uint32Array.from(foldedTracks.of(store.song()))], (ptr, length) => ui.exports.app_use_folded(ui.handle, ptr, length))
  lend(ui.exports, [Float64Array.from(recordingGaps.of(store.song()))], (ptr, length) => ui.exports.app_use_gaps(ui.handle, ptr, length))
}

/** What this browser kept beside a song that was deleted. */
function forgetPlaces(song) {
  for (const kept of keptWithSong) kept.keep(song, [])
  listenFirst.remove(song)
}

/** Tells the app when the stored files of the open song were recorded. */
function sendRecorded() {
  for (const [id, seconds] of store.recorded()) ui.exports.app_import_recorded(ui.handle, id, seconds, 0)
}

/** Only the open text and its recording links change. Keep the transport where it was. */
async function changeVariant(id) {
  const preview = await store.readVersion(id)
  if (!preview || !withHiddenApp((app) => loadInto(app, preview))) throw Error('This variant could not be opened.')
  const { position, playing } = audio.playhead()
  try {
    await switchSong(async () => {
      if (!(await store.switchVariant(id))) throw Error('Could not switch variants. The original is still open.')
      replaceSong(preview)
    })
  } finally {
    if (playing) playSong(position)
    else audio.seek(position)
    ui.exports.app_transport(ui.handle, position, playing)
  }
}

// What the app wants for a song of another length.
const fitting = {
  name: () => new TextDecoder().decode(pull(ui.exports, Uint8Array, (ptr, length) => ui.exports.app_fit_name(ui.handle, ptr, length))),
  finish(go) {
    const done = !!ui.exports.app_fit_length(ui.handle, go)
    ui.wake()
    return done
  },
}

/** Reuse the track chooser and its recording matching. Unused recordings need not be read. */
async function variantTracks(id, name) {
  const source = await store.readVersion(id)
  const json = withHiddenApp((app) => {
    if (!source || !loadInto(app, source)) throw Error('This variant could not be opened.')
    for (const sample of savedSampleIds(source)) ui.exports.app_import_cancel(app, sample)
    return projectJson(app)
  })
  const samples = new Map()
  for (const sample of savedSampleIds(json)) {
    const audio = await store.sample(sample, id)
    if (audio) samples.set(sample, audio)
  }
  offerTracks(name, { json, samples })
}

/** Undo ends when a version is restored, so this names the one with the song from before. */
const howBack = ({ time, name }) => `Restored. Undo does not reach back before this. To go back, restore ${name ? `“${name}”, ` : 'the version of '}${new Date(time).toLocaleString()} in Earlier versions.`

async function restore(id, wanted) {
  const preview = await store.readVersion(id)
  if (!wanted()) return
  if (!preview || !withHiddenApp((app) => loadInto(app, preview))) {
    throw Error('This version cannot be opened. Your project is unchanged.')
  }
  await switchSong(async () => {
    if (!(await store.restoreVersion(id))) throw Error('Could not restore this version.')
    if (!loadInto(ui.handle, await store.project())) throw Error('Could not open the restored project.')
  })
  const left = await store.leftVersion()
  if (left) inform(howBack(left))
}

// Several songs. The store keeps them; the app shows the list.

/** A new song: from a template, numbered from 1, or else from the one that a person wants for every new song. */
async function newSong(template, wanted) {
  // Open the full template even offline. Playback fetches any missing instruments when it can.
  const own = template ? null : await ownTemplates.forNewSong()
  if (!wanted()) return
  return own ? openTemplate(own.name, own.checked) : emptySong(template)
}

async function openTemplate(name, checked) {
  try {
    return await openChecked(`“${name}”`, checked)
  } finally {
    status('')
  }
}

/** An empty song, or one from a template, numbered from 1. */
function emptySong(template = 0) {
  return switchSong(async () => {
    await store.newSong()
    replaceSong()
    if (template && ui.exports.app_template(ui.handle, template)) await saveNow(true)
  })
}

const shareFile = (file, name) => handOver(file, name, { download })

/** Gets a song ready for an idea (0 a new one, 1 the open one, which is empty), or deletes the open song (2). */
async function catchIdea(what) {
  let name = ''
  try {
    const old = store.song()
    if (what !== 1) await emptySong()
    if (what !== 2) name = ideaName(new Date())
    else if (await store.deleteSong(old)) {
      forgetPlaces(old)
      forgetExports(old)
    }
    else show('That song is open elsewhere, so it was not deleted.')
  } catch (error) {
    show(error.message)
  }
  // The microphone takes a moment, so the song is stored under its name before anything can be cut off.
  if (tellCaught(name)) await saveNow(true)
}

/** Gives the song for an idea its name, or an empty one if there is none. False if nothing is recorded then. */
function tellCaught(name) {
  const goes = lend(ui.exports, [new TextEncoder().encode(name)], (ptr, length) => ui.exports.app_caught(ui.handle, ptr, length))
  ui.wake()
  return goes
}

async function openSong(id, wanted) {
  const json = await store.readSong(id)
  if (!wanted()) return
  if (!json || !withHiddenApp((app) => loadInto(app, json))) {
    throw Error('This song cannot be opened. The one you have open is unchanged.')
  }
  await switchSong(async () => {
    await store.openSong(id)
    const [song, steps] = [await store.project(), await store.steps()]
    if (replaceSong(song)) useSteps(steps)
  })
  enqueue(() => recover(), 0)
}

/** Starts a new song and lets `build` make it in the app from these samples. False, with the old song open, if it cannot. */
function buildSong(samples, build) {
  tellDay()
  return switchSong(async () => {
    const before = store.song()
    await store.newSong()
    if (!build()) {
      await store.openSong(before)
      return false
    }
    // Reported by the store. The song stays open and is saved again after the next change.
    await strays.settle(samples, () => saveNow(true))
    return true
  })
}

/** Puts a song in a folder, marks it, or makes, names or takes away a folder. The app shows the first two at once by itself. */
async function fileSongs(effect, argument, text) {
  const [name, to] = text.split('\n')
  try {
    const done = await store.arrange((list) => {
      if (effect === FILING.file) return putInFolder(list, argument, name)
      if (effect === FILING.mark) return setState(list, Math.floor(argument / STATES), argument % STATES)
      return argument === 0 ? makeFolder(list, name) : argument === 1 ? renameFolder(list, name, to) : removeFolder(list, name)
    })
    if (done && effect !== FILING.folder) return
    if (!done && argument === 0 && effect === FILING.folder) show('There is a folder of that name.')
  } catch (error) {
    show(error.message)
  }
  await listSongs()
}

async function songs(effect, id, wanted) {
  const { exports, handle } = ui
  try {
    if (effect === SONGS.open) return await openSong(id, wanted)
    if (effect === SONGS.take) {
      const tracks = await store.wholeSong(id)
      if (!tracks) throw Error('That song is no longer here.')
      return offerTracks('', tracks)
    }
    if (effect === SONGS.copy) {
      if (id === store.song() && store.writable()) await saveCurrent()
      const before = new Set((await store.songs()).map((x) => x.id))
      await store.copySong(id)
      for (const x of await store.songs()) if (!before.has(x.id)) for (const kept of [...keptWithSong, listenFirst]) kept.copy(id, x.id)
    }
    const inUse = 'That song is open elsewhere. Close it there first.'
    if (effect === SONGS.rename) {
      const name = pull(exports, Uint8Array, (ptr, n) => exports.app_song_name(handle, ptr, n))
      if (!(await store.renameSong(id, new TextDecoder().decode(name)))) throw Error(inUse)
    }
    if (effect === SONGS.remove && !(await store.deleteSong(id))) throw Error(inUse)
    if (effect === SONGS.remove) {
      forgetPlaces(id)
      forgetExports(id)
    }
    // The list shows the last saved name and length.
    if (effect === SONGS.list) await saveNow()
  } catch (error) {
    show(error.message)
  }
  await listSongs()
}

/** Fills the open list of songs. */
async function listSongs() {
  const { exports, handle } = ui
  const rows = (await store.songs(build ?? true)).map(({ folder, state, ...x }) => ({ ...x, ...placeOf({ folder, state }), changed: new Date(x.changed).toLocaleString() }))
  const folders = await store.folders()
  function list(rows) {
    const json = new TextEncoder().encode(JSON.stringify({ open: store.song(), rows, folders }))
    return lend(exports, [json], (ptr, n) => exports.app_songs(handle, ptr, n))
  }
  // A very large or damaged index must never block the song list.
  if (!list(rows) && list(rows.map(({ search, ...song }) => song))) show('Search is limited to song names.')
  ui.wake()
}

// Copies in a folder of the computer, or a reminder where the browser cannot write to one.
async function startCopies() {
  const tell = (state, text) => {
    if (appFailed) return
    lend(ui.exports, [new TextEncoder().encode(text)], (ptr, n) => ui.exports.app_folder_copies(ui.handle, state + (desktopCopies ? 8 : 0), ptr, n))
    ui.wake()
  }
  if (!canCopy()) {
    tell(COPIES.cannot, '')
    copyReminder = createCopyReminder({ remind: () => show(SAVE_COPY), storage: sessionStorage })
    return
  }
  let question
  folderCopies = createFolderCopies({
    host: {
      song: store.song,
      ready: () => !appFailed && !restoring && store.writable(),
      // The recorder also takes in what a hardware synth plays, without a take of its own here.
      recording: () => !!take || cellTake.active() || liveTake.active() || !!recorder?.recording(),
      take() {
        const json = withoutStrays()
        return { json, readers: store.later(savedSampleIds(json)) }
      },
      rows: () => store.songs(),
    },
    pick: () => window.showDirectoryPicker({ id: 'song-copies', mode: 'readwrite', startIn: 'documents' }).catch((error) => {
      if (error.name !== 'AbortError') throw error
    }),
    tell,
    warn: (text) => trouble('copies', text),
    ask(name) {
      takeBack(question)
      question = name && `Your songs are not copied to “${name}” until you allow that folder again.`
      if (!question) return
      offers.set(question, ['Allow…', () => settle(folderCopies.again())])
      show(question)
    },
  })
  await folderCopies.start()
}

// The settings in a file, for another computer.

function useLanguage(code) {
  if (!language.set(code)) return false
  document.documentElement.lang = language.tag()
  ui.exports.app_language(ui.handle, language.code())
  ui.wake()
}

function useNotes(code) {
  if (!setNoteNames(settings, code)) return
  ui.exports.app_note_names(ui.handle, code)
  ui.wake()
}

async function saveSettings() {
  status('Collecting your settings…')
  let done = ''
  try {
    keepChoices()
    const values = collectSettings(settingsHost())
    const left = []
    const templates = []
    const rows = await ownTemplates.rows().catch((error) => void left.push(`Your templates could not be read: ${error.message}.`))
    for (const { id, name } of rows ?? []) {
      try {
        templates.push({ name, file: await ownTemplates.file(id) })
      } catch (error) {
        left.push(error.message)
      }
    }
    const file = await writeSettings({ values, sounds: await mySounds.file(), templates })
    const name = `Bloodline settings ${new Date().toLocaleDateString('sv')}.bloodsettings`
    download(file, name)
    if (values.controllers.unknown) left.push('Some assignments of controllers are not in the file. Connect that controller in Preferences, Controllers, and save again.')
    if (left.length) show(left.join(' '))
    done = `Check your downloads for ${name}. Your songs are not in it.`
  } finally {
    status(done)
  }
}

settingsPicker.addEventListener('change', () => {
  const [file] = settingsPicker.files
  settingsPicker.value = ''
  if (file) enqueue(() => openSettingsOf(file), 0)
})

/** Shows what is in a file of settings, all of it checked. Nothing changes before a person says what to take. */
async function openSettingsOf(file) {
  status(`Reading ${file.name}…`)
  try {
    const { made, parts, sounds, templates, left } = await readSettings(file)
    keepChoices()
    const rows = compare(parts, collectSettings(settingsHost()))
    const keys = parts.find(({ id }) => id === 'keys')?.values.shortcuts
    if (keys) left.push(...lostKeys(ui.exports, ui.handle, keys).slice(0, 50).map((name) => `the keys of ${name.slice(0, 120)}`))
    const own = sounds && await mySounds.read(sounds).catch((error) => void left.push(`your own sounds (${error.message.replace(/\.$/, '')})`))
    const number = (n) => `${n} ${n === 1 ? 'sound' : 'sounds'}`
    if (own?.count) {
      const here = (await mySounds.list()).length
      rows.push({ id: 'own', name: 'Your own sounds and chains', now: here ? number(here) : '', comes: `${number(own.count)}, added to those here`, ticked: true })
    }
    const good = []
    for (const template of templates) {
      try {
        checkProject(template.name, await readSong(template))
        good.push(template)
      } catch (error) {
        left.push(`the template “${template.name}”`)
      }
    }
    if (good.length) {
      const names = (list) => list.map(({ name }) => name).join(', ')
      rows.push({ id: 'templates', name: 'Your own templates', now: names(await ownTemplates.rows().catch(() => [])), comes: `${names(good)}, added to those here`, ticked: true })
    }
    openSettingsFile({
      title: 'Bring in settings', action: 'Bring in', working: 'Bringing it in…', coming: 'Will come', choose: true, rows, left,
      about: `${file.name}${made ? `, saved on ${new Date(made).toLocaleDateString([], { dateStyle: 'long' })}` : ''}. Choose what to take. Nothing else changes, and you can go back.`,
      closed: () => surface.focus({ preventScroll: true }),
      run: (ids) => inTurn(() => takeSettings(parts.filter(({ id }) => ids.includes(id)), ids.includes('templates') ? good : [], ids.includes('own') ? own : null)),
    })
  } finally {
    status('')
  }
}

/** Runs a job after those that wait, and resolves to what it gives. */
const inTurn = (job) => new Promise((resolve, reject) => enqueue(() => job().then(resolve, reject)))

function useGuard(on) {
  settings.set('loudGuard', on)
  audio.guard(on)
  if (!on) heldSound.clear()
  ui.exports.app_loud_guard(ui.handle, on ? 1 : 0)
}

function settingsHost() {
  return {
    settings, storage: localStorage, controls, appearance, useLanguage, useNotes, listenForKeys,
    x: ui.exports, handle: ui.handle,
    usePluginTags: (tags) => usePluginTags(ui, tags),
    useFingers(mode) {
      if (!ui.exports.app_finger_mode(ui.handle, mode)) return false
      settings.set(FINGERS_KEY, mode)
      setFingers(FINGER_MODES[mode])
    },
    useGuard,
  }
}

async function takeSettings(parts, templates, own) {
  keepChoices()
  const problems = await wayBack.bring(parts, templates, own)
  ui.wake()
  return ['Done.', ...problems, 'To undo this, choose Go back to how it was… in Preferences, Files.'].join(' ')
}

/** Shows what going back to the settings from before a file would change. */
async function openWayBack() {
  keepChoices()
  const last = await wayBack.look()
  if (!last) {
    await wayBack.tell()
    return inform('There are no settings to go back to any more.')
  }
  openSettingsFile({
    title: 'Go back to how it was', action: 'Go back', working: 'Going back…', coming: 'Comes back', choose: false, rows: last.rows, left: last.left,
    about: `Your settings from ${timeOf(last.made)}, right before you brought in a file. What you have changed in these parts since is replaced. Your own new sounds, templates, grooves and names of keys stay.`,
    closed: () => surface.focus({ preventScroll: true }),
    run: () => inTurn(async () => {
      const said = await wayBack.back(last.id)
      ui.wake()
      return said
    }),
  })
}

// Backups of all songs.

function backupState() {
  const saved = settings.get('backup')
  const time = (value) => (Number.isFinite(value) && value > 0 ? value : 0)
  return { last: time(saved?.last), since: time(saved?.since), remind: saved?.remind !== false }
}
function keepBackupState(change) {
  settings.set('backup', { ...backupState(), ...change })
}

/** Shows in the app when the last backup was, and at the start offers one if it is time. */
async function tellBackup(starting = false) {
  const { last, since } = backupState()
  if (!last && !since) keepBackupState({ since: Date.now() })
  const text = new TextEncoder().encode(await lastBackup(last))
  lend(ui.exports, [text], (ptr, n) => ui.exports.app_backup(ui.handle, ptr, n))
  ui.wake()
  if (!starting || !await isDue(backupState(), await store.songs())) return
  const days = Math.floor((Date.now() - (last || since)) / 86_400_000)
  const what = last ? `Your songs were last backed up ${days} days ago.` : wording('Your songs are only in this browser.', 'You have not made a backup of all your songs yet.')
  inform(`${what} Project menu, Back up all songs… saves them to a file.`)
}

// A module that checks songs of a backup, kept while the page is open.
let checkModule

async function checkBackups(files, progress, signal) {
  checkModule ??= await WebAssembly.compile(await (await load('./app.wasm')).arrayBuffer())
  // Chrome starts a module of this size on the page only in this way.
  const make = async () => {
    const { exports } = await WebAssembly.instantiate(checkModule, {})
    exports.__wasm_call_ctors()
    return exports
  }
  return checkBackup(files, { open: await createOpener(make), progress, signal })
}

async function backUp(files, move = {}) {
  await saveNow()
  const folder = await folderCopies?.folder()
  const { last, remind } = backupState()
  const panel = await openBackup({
    ...move,
    songs: await store.songs(),
    last,
    remind,
    onRemind: (on) => keepBackupState({ remind: on }),
    manyFiles: !globalThis.showSaveFilePicker,
    measure: measureVersions,
    save: (versions, progress, signal) => saveBackup(versions, progress, signal, !!move.moveTo),
    read: readBackups,
    check: checkBackups,
    copies: folder && globalThis.showOpenFilePicker ? async () => {
      try {
        const chosen = await window.showOpenFilePicker({ startIn: folder, multiple: true, types: [{ description: 'Bloodline song', accept: { 'application/zip': ['.bloodline'] } }] })
        return await Promise.all(chosen.map((handle) => handle.getFile()))
      } catch (error) {
        if (error.name === 'AbortError') return []
        throw error
      }
    } : null,
    bring: (choice, progress, signal) => new Promise((resolve, reject) => enqueue(() => bringBack(choice, progress, signal).then(resolve, reject))),
  })
  if (files) await panel?.open(files)
}

/** How many earlier versions all songs have, and the bytes that they would add to a backup. */
async function measureVersions() {
  const all = { count: 0, bytes: 0 }
  // One song at a time: saving goes on in between.
  for (const { id } of await store.songs()) {
    const versions = await store.versionsOf(id)
    all.count += versions.length
    for (const { bytes } of versions) all.bytes += bytes
  }
  return all
}

async function saveBackup(versions, progress, signal, moving) {
  const now = new Date()
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((x) => String(x).padStart(2, '0')).join('-')
  const name = `Bloodline backup ${day}` + (moving ? ` ${now.toTimeString().slice(0, 8).replaceAll(':', '-')}` : '')
  let open
  try {
    open = (await chooseFile(name)) ?? await downloads(name, download)
  } catch (error) {
    if (error?.name === 'AbortError') return ''
    throw error
  }
  await saveNow()
  const songs = await backupSongs(store)
  let unread = ''
  const templates = await ownTemplates.rows().catch((error) => {
    unread = `your templates (${error.message})`
    return []
  })
  let plugins, result
  try {
    plugins = await portable.backup(pluginTracks, songs, signal, moving)
    if (!plugins) return ''
    result = await writeBackup({
      personalFile: await personalBackup(settings),
      songs, open, signal,
      read: async (id) => {
        const song = await readBackupSong(store, id)
        return song && { ...song, plugins: plugins.files.get(id) }
      },
      history: (await versions) && { versions: (id) => store.versionsOf(id), audio: (keys) => store.audio(keys) },
      sounds: await mySounds.file(),
      templates,
      template: ownTemplates.file,
      settings: { pluginTags: settings.get('pluginTags'), theme: settings.get('theme'), size: settings.get('size'), motion: settings.get('motion'), carryLanes: settings.get('carryLanes'), explain: settings.get('explain'), notesHeight: settings.get('notesHeight') },
      progress: (done) => progress(done, songs.length, songs[done].name),
    })
  } catch (error) {
    if (error?.name === 'QuotaExceededError') throw Error('There is not enough room for the backup. Free some disk space and try again.')
    throw error
  }
  const { files: made, saved, missing, failed, versions: earlier, lost, without = [] } = result
  if (unread) failed.push(unread)
  const text = [
    `Backed up ${saved} of ${songs.length} songs${made > 1 ? ` in ${made} files. Keep all of them` : ''}.`,
    earlier ? `${earlier} earlier ${earlier === 1 ? 'version is' : 'versions are'} in it.` : '',
    lost ? `${lost} earlier ${lost === 1 ? 'version' : 'versions'} could not be read.` : '',
    missing ? `${files(missing)} were already missing from storage.` : '',
    plugins.note,
    without.length ? `With the sound of plugins, these songs were too large for the backup, so they are in it without: ${without.join(', ')}.` : '',
    failed.length ? `Not in it: ${failed.join(', ')}.` : '',
  ].filter(Boolean).join(' ')
  if (failed.length) return { text }
  keepBackupState({ last: now.getTime() })
  settle(tellBackup())
  return { text, time: now.getTime() }
}

/** Adds the versions of a song from a backup to the open song, which it has just become. Returns what went wrong, or ''. */
async function bringVersions({ name, versions }, signal, say) {
  // The number in the store of each place in the file, where 0 is the song.
  const numbers = [0]
  let lost = 0
  for (const [i, { time, name: called, shared, file }] of versions.entries()) {
    if (signal.aborted) return `“${name}” has only ${i} of its ${versions.length} earlier versions, because you stopped.`
    say(`${name}, earlier version ${i + 1} of ${versions.length}`)
    let version
    try {
      version = checkProject('An earlier version', await readSong({ file }))
    } catch (error) {
      console.warn('An earlier version of a backup was left out', error)
      numbers.push(undefined)
      lost++
      continue
    }
    const known = shared.filter(([, place]) => numbers[place] !== undefined).map(([id, place, other]) => [id, numbers[place], other])
    try {
      numbers.push(await store.addVersion({ time, name: called, json: version.json, samples: version.samples, shared: known }))
    } catch (error) {
      return `“${name}” has only ${i - lost} of its ${versions.length} earlier versions: ${error.message}.`
    }
  }
  return lost ? `${lost} of the ${versions.length} earlier versions of “${name}” are damaged and were left out.` : ''
}

/** Adds the chosen songs of a backup, each in one step, and leaves the open song open unless it was replaced. */
async function bringBack({ songs, all, templates, sounds, settings: values }, progress, signal) {
  const added = new Set()
  const problems = []
  // Opening a project without storage would replace the current song's in-memory recordings.
  const unsaved = async () => ({
    text: [await broughtSummary(all, added), 'Could not confirm the save. Keep the backup and try again.', ...problems].join(' '),
    now: await store.songs().catch(() => undefined),
  })
  if (songs.length && !store.writable()) return unsaved()
  let stopped = false
  if (songs.length) await switchSong(async () => {
    let back = store.song()
    for (const [i, { song, replace }] of songs.entries()) {
      if (signal.aborted) break
      progress(i, songs.length, song.name)
      try {
        // Its audio is let go of before the versions come.
        const stored = await readSong(song).then((unpacked) => {
          const { json, samples, plugins } = checkProject(song.name, unpacked)
          return store.openProject(json, samples, undefined, undefined, plugins, { restored: true })
        })
        // openProject can succeed in memory alone. The list row is committed with the song and its audio.
        let saved = false
        if (stored && store.writable()) await store.arrange((list) => {
          const entry = list.songs.find((x) => x.id === store.song())
          if (!entry) return false
          saved = true
          if (Number.isFinite(song.changed) && song.changed > 0) entry.changed = song.changed
          // A backup from before folders leaves the song where it was.
          const { folder = '', state = 0 } = 'folder' in song || 'state' in song ? song : list.songs.find((x) => x.id === replace) ?? {}
          return setState(list, store.song(), state) && putInFolder(list, store.song(), folder)
        }).catch((error) => problems.push(error.message))
        if (!saved) {
          stopped = true
          break
        }
        added.add(song)
        const short = await bringVersions(song, signal, (what) => progress(i, songs.length, what))
        if (short) problems.push(short)
        // The old one may be the only place that has them.
        if (replace && short) problems.push(`The old “${song.name}” is still there.`)
        else if (replace && replace !== store.song()) {
          if (!(await store.deleteSong(replace))) problems.push(`The old “${song.name}” is open elsewhere, so it is still there.`)
          else {
            forgetExports(replace)
            forgetPlaces(replace)
            if (replace === back) back = store.song()
          }
        }
      } catch (error) {
        problems.push(`“${song.name}”: ${error.message}`)
      }
    }
    if (back !== store.song()) await store.openSong(back)
    const json = await store.project()
    if (json) replaceSong(json)
  }, '')
  if (stopped) return unsaved()
  if (templates.length && !signal.aborted) problems.push(...await ownTemplates.bringAll(templates))
  if (sounds) mySounds.open(new File([sounds], 'Your own sounds'))
  if (values) {
    if (values.parts?.length) {
      try { problems.push(...await wayBack.bring(values.parts, [], null)) }
      catch (error) { problems.push(`Shortcuts, grooves and key names were left out. ${error.message}`) }
    }
    if (usePluginTags(ui, values.pluginTags)) settings.set('pluginTags', values.pluginTags)
    if (THEMES.includes(values.theme)) appearance.useTheme(THEMES.indexOf(values.theme))
    if (SIZES.includes(values.size)) appearance.useSize(values.size)
    if (TRACK_SETS.includes(values.trackColours)) appearance.useTrackColours(TRACK_SETS.indexOf(values.trackColours))
    if (MOTION.includes(values.motion)) appearance.useMotion(MOTION.indexOf(values.motion))
    if ('carryLanes' in values) ui.exports.app_carry(ui.handle, values.carryLanes ? 1 : 0)
    if ('explain' in values) ui.exports.app_explain(ui.handle, values.explain ? 1 : 0)
    if ('explainBeside' in values) ui.exports.app_explain_beside(ui.handle, values.explainBeside ? 1 : 0)
    if ('notesHeight' in values) ui.exports.app_notes_height(ui.handle, values.notesHeight)
  }
  const text = [await broughtSummary(all, added), ...problems].join(' ')
  return { text, now: await store.songs() }
}
