// Every panel and dialog, and how to open it. A new panel is one line in PANELS.
import { readFileSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { textFaults, watchText } from './text.mjs'

/**
 * A line is a name and the steps to it. A step is a command of the search (Ctrl+K), `{ click }` for a control by its name,
 * `{ menu }` for a right-click on one, `{ maybe }` for one that only a narrow window has,
 * `audio` or `notes` for selecting a clip of that kind, `{ press }` for a key, `{ recordings }` with names to drop, `at` a control if it says so, or `{ run }` for a script in the page. Escape closes the panel;
 * `after` has the steps that are needed besides.
 */
const audio = { name: 'Drums', about: 'Clip at' }
const notes = { name: 'Melody', about: 'Clip at' }
const undo = { press: 'z', modifiers: 2 }
// The empty clip of the song has no notes to find chords in.
const chord = ['Chord at the start marker…', { click: 'Suggested: C' }]
const effect = (name, on = '') => ({ name: `effect ${name}`, open: [audio, `Add effect${on}: ${name}`], after: [undo] })
const instrument = (name) => ({ name: `instrument ${name}`, open: [notes, `Use instrument: ${name}`, 'Instrument of the track'] })
// The second page of an instrument whose sections do not all fit beside each other. A window with room for all shows them again.
const morePages = (name) => ({ name: `instrument ${name}, more`, open: [...instrument(name).open, { maybe: 'More' }] })
const panel = (name, ...open) => ({ name, open })
// Waits for a control that comes with an answer of a worker.
const shows = (name) => ({ run: `(async () => { for (let i = 0; i < 100 && ![...document.querySelectorAll('button')].some((e) => e.ariaLabel === '${name}'); i++) await new Promise((done) => setTimeout(done, 50)) })()` })
const toggled = (name, ...open) => ({ name, open, after: [open.at(-1)] })

// A box with eight knobs, which this computer lacks. `turnBox(n)` turns one of them.
const midiBox = `(() => {
  const ports = []
  navigator.requestMIDIAccess = async () => {
    const port = { id: 'box', name: 'Eight knobs', state: 'connected', connection: 'open', onmidimessage: null, close: async () => {} }
    ports.push(port)
    return { inputs: new Map([['box', port]]), outputs: new Map(), onstatechange: null }
  }
  window.turnBox = (n) => { for (let v = 60; v < 66; v++) for (const port of ports) port.onmidimessage?.({ data: Uint8Array.of(0xb0, n, v) }) }
})()`
// Fails if the panel of Sing along lies over the buttons of a track header.
const besideHeads = { run: `(() => {
  const places = [...document.querySelectorAll('button')].filter((e) => /^Mute ./.test(e.ariaLabel)).map((e) => e.getBoundingClientRect())
  if (!places.length) throw Error('No track header shows')
  if (places.some((r) => document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('#sing-along'))) throw Error('Sing along covers the track headers')
})()` }
// Two keyboards of one name. Each access has ports of its own, as in a browser.
const twoPlayers = `navigator.requestMIDIAccess = async () => {
  const port = (id) => [id, { id, name: 'Big keys', state: 'connected', connection: 'open', onmidimessage: null, close: async () => {} }]
  return { inputs: new Map([port('one'), port('two')]), outputs: new Map(), onstatechange: null }
}`
// The dialog that records a hardware synth for export, with an input that this computer lacks.
const synthReturn = `import('./hardware-record.js').then(({ chooseReturn }) => void chooseReturn([{ name: 'Lead', start: 0, end: 8 }], {
  recorder: { opened: () => true, recording: () => false, inputChannels: () => 2 },
  context: {}, delay: 0.02, settings: { delays: {} }, inputName: 'Box', remember() {},
}).catch(() => {}))`
// Keeps recordings from reaching the engine until `letSoundIn()`, as on a slow disk.
const slowSound = `(() => {
  const post = MessagePort.prototype.postMessage
  const held = []
  MessagePort.prototype.postMessage = function (data, ...rest) {
    if (data?.type === 'write') held.push(() => post.call(this, data, ...rest))
    else post.call(this, data, ...rest)
  }
  window.letSoundIn = () => { MessagePort.prototype.postMessage = post; for (const send of held) send() }
})()`
// Something to follow and something to send the beat to.
const midiPorts = `(() => {
  const port = (id, name) => [id, { id, name, state: 'connected', connection: 'open', onmidimessage: null, send() {}, clear() {}, open: async () => {}, close: async () => {} }]
  window.madeUpMidi ??= { inputs: new Map([port('in', 'Drum box')]), outputs: new Map([port('out', 'Synth')]), onstatechange: null }
  navigator.requestMIDIAccess = async () => madeUpMidi
})()`
// A companion with an ASIO driver, which this computer lacks. Workers with its names answer for it, and `endDriver()` takes it away again.
const madeUpDriver = `(() => {
  const Real = window.Worker
  const offer = { name: 'Made-up interface', inputs: ['In 1', 'In 2'], outputs: ['Out 1', 'Out 2', 'Out 3', 'Out 4'], rates: [44100, 48000, 88200, 96000, 176400, 192000], rate: 48000,
    buffers: [64, 128, 256, 512, 1024], buffer: 128, panel: true, listening: true }
  const answers = { hello: { version: 1, paired: true, drivers: true }, list: { plugins: [], failed: [], scanning: false }, drivers: { drivers: [{ id: '0'.repeat(32), name: offer.name }] }, driver: offer }
  let companion
  window.Worker = class {
    constructor(url, options) {
      this.driver = String(url).includes('driver-worker')
      if (!this.driver && !String(url).includes('companion-worker')) return new Real(url, options)
      if (this.driver) window.lateBlocks = () => this.tell({ type: 'late', late: 3, margin: 512 })
      else companion = this
    }
    tell(data) { queueMicrotask(() => this.onmessage?.({ data })) }
    postMessage({ id, url, send, type, rate, buffer }) {
      if (type === 'start') this.tell({ type: 'ready', info: { ...offer, rate, buffer, in: 180, out: 196, margin: 384, late: 0 } })
      else if (url) this.tell({ id, type: 'open' })
      else if (send) {
        const [re, word] = send.split(' ')
        this.tell({ id, type: 'message', data: JSON.stringify({ re: Number(re), ...answers[word] }) })
      }
    }
    terminate() {}
  }
  window.endDriver = () => { window.Worker = Real; companion?.onerror?.() }
})()`
// The same companion with plugins and a file that failed, for the plugin list.
const madeUpPlugins = madeUpDriver.replace('plugins: [], failed: []', `plugins: ${JSON.stringify([
  { id: '434C4150' + '0'.repeat(24), name: 'Air Delay', vendor: 'Studio', instrument: false, kind: 'Delay', version: '1.0' },
  { id: '1'.repeat(32), name: 'Air Delay', vendor: 'Studio', instrument: false, kind: 'Delay', version: '1.0' },
])}, failed: [{ file: 'Broken.vst3', why: 'not a VST3 file' }]`)
// A file of settings, dropped on the page.
const settingsFile = `(async () => {
  const { writeSettings } = await import('./settings-file.js')
  const values = { shortcuts: 'Split clips\\tCtrl+Shift+Y', theme: 'dark', size: 120, language: 0, grooves: [{ name: 'My swing', beats: 4, steps: 4, hits: [{ beat: 0, strength: 1 }] }],
    controllers: { assignments: [{ input: 'Launchpad X', channel: 0, type: 'note', number: 11, parameter: 'pad.cell.0.0', mode: 'button' }], surfaces: [], knobs: null } }
  const dt = new DataTransfer()
  dt.items.add(new File([await writeSettings({ values, sounds: new Blob(['damaged']), templates: [] })], 'Bloodline settings.bloodsettings'))
  dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
})()`

// Words with their times, dropped on the page.
const sungWords = `(() => {
  const dt = new DataTransfer()
  dt.items.add(new File(['[00:01.00]<00:01.00>Paper <00:01.40>boats <00:02.10>sail <00:02.60>home\\n[00:04.00]Copper sea'], 'boats.lrc'))
  dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
})()`

// A REAPER project with single notes that bend, without a word how far.
const bendsProject = `(() => {
  const dt = new DataTransfer()
  dt.items.add(new File(['<REAPER_PROJECT 0.1 "7.0" 0\\nTEMPO 60 4 4\\n<TRACK\\n<ITEM\\nLENGTH 1\\n<SOURCE MIDI\\nHASDATA 1 960 QN\\nE 0 91 3c 64\\nE 0 92 40 64\\nE 0 e1 00 40\\nE 480 e2 00 50\\nE 480 81 3c 00\\nE 0 82 40 00\\nE 0 b0 7b 00\\n>\\n>\\n>\\n>'], 'Bends.rpp'))
  dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
})()`

// The tracks of a friend with parts, lyrics and a chord, dropped on the page.
const friendsTracks = `(async () => {
  const { pack, TRACKS_ENTRY } = await import('./bundle.js')
  const track = (id, name, kind, group) => ({ id, name, colour: id, gain: 1, pan: 0, mute: false, solo: false, kind, group, sends: [], instrument: null, effects: [], lanes: [], motions: [], macros: [], delay: 0, frozen: null })
  const project = { name: 'Night walk', bpm: 90, beats_per_bar: 4, loop_on: false, loop_start: 0, loop_end: 16, metronome: false, master_gain: 1, next_id: 20, clips: [],
    tracks: [track(1, 'Band', 1, 0), track(2, 'Keys', 0, 1), track(3, 'Voice', 0, 0)], key: { tonic: 9, scale: 1 },
    markers: [{ id: 10, beat: 0, name: 'Verse', colour: 1 }], lyrics: [{ text: 'Walking home', beat: 2 }], chords: [{ beat: 0, length: 4, root: 9, kind: 1, bass: 9 }] }
  const json = new TextEncoder().encode(JSON.stringify({ version: 131, project, samples: [] }))
  const dt = new DataTransfer()
  dt.items.add(new File([await pack(TRACKS_ENTRY, json, new Map())], 'Night walk.bloodtracks'))
  dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
})()`

// Presses a button of the panel of the file of settings, waits until that is done, and closes it. The theme of the page stays.
const inSettingsPanel = (button) => `(async () => {
  const find = async (name) => {
    for (;;) {
      const found = [...document.querySelectorAll('#settings-file button')].find((one) => one.textContent === name)
      if (found) return found
      await new Promise((done) => setTimeout(done, 20))
    }
  }
  const go = await find('${button}')
  const look = [...document.querySelectorAll('#settings-file label')].find((one) => one.textContent.startsWith('Colours'))
  if (look) look.control.checked = false
  go.click()
  ;(await find('Close')).click()
})()`

// A game controller that holds a chord, bends it and moves a setting, and a second one, which this computer lacks.
const heldController = `navigator.getGamepads = () => [0, 1].map((index) => ({
  index, connected: true, mapping: 'standard', timestamp: 0, axes: [0.6, 0, 0.3, 0],
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: [4, 13, 7].includes(i), value: i === 7 ? 0.5 : [4, 13].includes(i) ? 1 : 0 })),
}))`
// The other panels see the computer as it is.
const unplugged = { run: 'delete navigator.requestMIDIAccess' }
const turned = [{ run: midiBox }, 'Knobs of a controller follow the open panel…', { run: 'for (let n = 20; n < 28; n++) turnBox(n)' }]
const forgotten = ['Preferences: Controllers', { click: 'Forget them' }, { click: 'Disconnect' }, unplugged]

// The page loads the drum steps when they are opened. Their styles come from a worker, and so do the hits.
const stepsFilled = { run: `(async () => {
  const wait = async (done) => { for (let i = 0; i < 200 && !done(); i++) await new Promise((go) => setTimeout(go, 50)) }
  const fill = () => document.querySelector('#drum-steps [data-fill]')
  await wait(() => fill() && !fill().disabled)
  fill().click()
  await wait(() => !document.querySelector('#drum-steps [data-add]').disabled)
})()` }

// Answers the next file window with voices that were made up for the tests.
const voices = `(() => {
  const click = HTMLInputElement.prototype.click
  HTMLInputElement.prototype.click = function () {
    HTMLInputElement.prototype.click = click
    const bytes = Uint8Array.from(atob('${readFileSync(new URL('../fuzz/sample.syx', import.meta.url)).toString('base64')}'), (c) => c.charCodeAt(0))
    Object.defineProperty(this, 'files', { value: [new File([bytes], 'Made up.syx')] })
    this.onchange()
  }
})()`

// One export of the open song, as `web/kept-exports.js` keeps it: a second of silence as a WAV file.
const earlierExport = `new Promise((done) => {
  const wav = new DataView(new ArrayBuffer(16044))
  const head = [0x46464952, 16036, 0x45564157, 0x20746d66, 16, 0x10001, 8000, 16000, 0x100002, 0x61746164, 16000]
  head.forEach((word, i) => wav.setUint32(i * 4, word, true))
  const request = indexedDB.open('bloodline-exports', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('files', { keyPath: 'id' })
  request.onsuccess = () => {
    const tx = request.result.transaction('files', 'readwrite')
    tx.objectStore('files').put({ id: 'one', song: 1, name: 'Song of yesterday', date: 1.8e12, file: new Blob([wav]) })
    tx.oncomplete = () => { request.result.close(); done() }
  }
})`

/** The instruments by their names in the search. `tools/face_check.mjs` opens the window of each. */
export const INSTRUMENTS = ['Synth', 'Sampler', 'Drum machine', 'FM synth', 'Wavetable', 'Organ', 'Electric piano', 'Strings', 'Granular', 'Voices', 'Winds and brass', 'Bass line', 'Drum synth', 'Phase synth', 'Chip', 'Accordion', 'Harmonics', 'Transitions', 'Struck', 'Drone', 'Kick maker', 'Acoustic drums', 'Bloodsynth', 'Drip Synth', 'Six operators', 'Four sounds', 'Piano', 'Electric keys', 'Strummed guitar', 'String section', 'Bass guitar', 'Pipe organ', 'Junebug', 'synth-80', 'Juniper', 'Minnow', 'Sibyl', 'Pianos', 'Plucked strings', 'Bowed strings', 'Horns and saxes', 'Woodwinds', 'Mallets and bells', 'Organs and accordion', 'Nine drum kits', 'Hardware synth', 'Patchwork']

export const PANELS = [
  panel('arrangement'),
  panel('audio clip', audio, 'Show the selected clip below the tracks'),
  { name: 'beat marks', open: [audio, 'Edit beat marks'], after: ['Edit beat marks'] },
  panel('note clip', notes, 'Show the selected clip below the tracks'),
  panel('ready chains', audio, 'Ready chains of effects…'),
  { name: 'ready chains question', open: [audio, 'Add effect: Delay', 'Ready chains of effects…', { click: 'Clear voice' }], after: [undo] },
  panel('sheet music settings', notes, 'Sheet music settings…', { click: 'Both' }, { click: 'Drop D' }),
  panel('command search', { press: 'k', modifiers: 2 }),
  toggled('automation', audio, 'Show or hide automation'),
  { name: 'track views', open: ['Show tracks: With notes', 'Keep the tracks that show as a view…'], after: ['Show all tracks', 'Show only some tracks, or all again'] },
  panel('ways to write', { click: 'How moves are written: Touch' }),
  panel('move automation', audio, 'Move all automation of the track…'),
  panel('automation of lost settings', 'Automation of settings that are gone…'),
  toggled('mixer', 'Mixer or arrangement'),
  { name: 'narrow mixer', open: ['Mixer or arrangement', 'Narrow or wide strips in the mixer'], after: ['Narrow or wide strips in the mixer', 'Mixer or arrangement'] },
  { name: 'linked fader', open: [audio, 'Link to a fader…', { press: 'Enter' }, { click: 'Link 1, linked fader, menu' }], after: [undo, 'Mixer or arrangement'] },
  { name: 'find an effect', open: ['Mixer or arrangement', { click: 'Add an effect to Drums' }, { type: 'comp' }], after: [{ press: 'Escape' }, 'Mixer or arrangement'] },
  toggled('launcher', 'Clip launcher or arrangement'),
  // Before the others, which leave cells of notes in the first row.
  { name: 'launcher several recordings', open: [audio, 'Copy to launcher', 'Clip launcher or arrangement', 'Launcher: Duplicate row', { press: 'ArrowUp', modifiers: 10 }, 'Launcher: Transpose the cells…'], after: ['Clip launcher or arrangement', undo, undo] },
  { name: 'launcher cell', open: ['Clip launcher or arrangement', 'Launcher: Add row', 'Launcher: New notes in the cell', 'Launcher: Start and length of the cell…'], after: ['Clip launcher or arrangement'] },
  { name: 'launcher several cells', open: ['Clip launcher or arrangement', 'Launcher: Add row', 'Launcher: New notes in the cell', 'Launcher: Duplicate row', { press: 'ArrowUp', modifiers: 10 }, 'Launcher: Transpose the cells…'], after: ['Clip launcher or arrangement'] },
  { name: 'launcher cell fill', open: ['Clip launcher or arrangement', 'Launcher: Add row', 'Launcher: New notes in the cell', 'Use instrument: Drum machine', { click: 'Replace instrument' }, 'Launcher: Add a fill to the cell…'], after: ['Clip launcher or arrangement', undo] },
  { name: 'launcher cell groove', open: ['Clip launcher or arrangement', 'Launcher: Add row', 'Launcher: New notes in the cell', 'Launcher: Groove of the cell…'], after: ['Clip launcher or arrangement'] },
  { name: 'launcher cell effect', open: [audio, 'Copy to launcher', 'Clip launcher or arrangement', 'Launcher: Effect on the cell…'], after: ['Clip launcher or arrangement', undo] },
  { name: 'launcher cell clean up', open: [audio, 'Copy to launcher', 'Clip launcher or arrangement', 'Launcher: Clean up the cell…'], after: ['Clip launcher or arrangement', undo] },
  { name: 'launcher cell colour', open: ['Clip launcher or arrangement', 'Launcher: Add row', 'Launcher: New notes in the cell', 'Launcher: Colour of the cell…'], after: ['Clip launcher or arrangement'] },
  { name: 'launcher cell start', open: ['Clip launcher or arrangement', 'Launcher: Add row', 'Launcher: New notes in the cell', 'Launcher: How the cell starts…'], after: ['Clip launcher or arrangement'] },
  { name: 'launcher cell automation', open: ['Clip launcher or arrangement', 'Launcher: Add row', 'Launcher: New notes in the cell', 'Launcher: Cell automation…'], after: ['Clip launcher or arrangement'] },
  { name: 'launcher capture', open: ['Clip launcher or arrangement', { click: 'Capture' }], after: [{ click: 'Capture' }, 'Clip launcher or arrangement'] },
  { name: 'launcher controller', open: ['Clip launcher or arrangement', 'Launcher: Assign to a controller…'], after: ['Clip launcher or arrangement'] },
  ...[['mixer', 'Mixer or arrangement'], ['launcher', 'Clip launcher or arrangement']].map(([place, command]) =>
    ({ name: 'crossfader in the ' + place, open: ['Put track on side A of the crossfader', command], after: [command, 'Take track off the crossfader'] })),
  toggled('loudness', 'Loudness'),
  toggled('mixes', 'Mixes of the song'),
  { name: 'macro positions', open: [notes, { menu: 'Melody volume' }, { click: 'Move with a macro…' }, { click: 'New macro' }, { press: 'Escape' }, 'Macros: Positions…', { click: 'Keep this position' }, { press: 'Enter' }], after: ['Macros: Positions…', 'Effects of the track', undo, undo] },
  panel('takes', 'Names, order and cuts of takes'),
  toggled('meters', 'Meters'),
  toggled('ideas', 'Ideas'),
  toggled('drummer', 'Drummer…'),
  toggled('notepad', 'Notes'),
  toggled('to do', 'To do: notes to yourself'),
  toggled('lyrics', 'Lyrics'),
  { name: 'sheet with words and chords', open: [...chord, { press: 'Escape' }, 'Lyrics: Sheet with words and chords…'], after: [undo, 'Show or hide the chord track'] },
  { name: 'lyrics times', open: [{ run: sungWords.replace('Copper sea', 'Copper sea\\nMorning') }, 'Lyrics', { click: 'Times' }], after: ['Lyrics', 'Lyrics: Show or hide the lane', undo] },
  { name: 'lyrics sing', open: [{ run: sungWords.replace('Copper sea', 'Copper sea\\nMorning') }, 'Lyrics', { click: 'Sing' }], after: ['Lyrics', 'Lyrics: Show or hide the lane', undo] },
  { name: 'lyrics files', open: [{ run: sungWords.replace('Copper sea', 'Copper sea\\nMorning') }, 'Lyrics', { click: 'Files…' }], after: ['Lyrics', 'Lyrics: Show or hide the lane', undo] },
  { name: 'lyrics word times', open: [{ run: sungWords }, 'Lyrics: Times of the words…'], after: ['Lyrics: Times of the words…', 'Lyrics', 'Lyrics: Show or hide the lane', undo] },
  toggled('lyrics lane', 'Lyrics: Show or hide the lane'),
  toggled('lyrics large', 'Lyrics: Large view for singing'),
  { name: 'chords to play', open: [...chord, { press: 'Escape' }, 'Chords to play: guitar, ukulele and piano'], after: ['Chords to play: guitar, ukulele and piano', undo, 'Show or hide the chord track'] },
  toggled('play an instrument', 'Play an instrument'),
  toggled('play on a surface', 'Play on a surface'),
  { name: 'chord pads', open: ['Chord pads', { click: 'Change the chosen pad' }], after: ['Chord pads'] },
  { name: 'record notes', open: [notes, 'Choose track to record'], after: ['Choose track to record', 'Choose track to record'] },
  toggled('game controller', 'Play with a game controller'),
  { name: 'game controller held', open: [notes, 'Play with a game controller', { click: 'Shoulders play chords' }, { run: heldController + ";dispatchEvent(new Event('gamepadconnected'))" }],
    // Its stick moved a setting. With a changed sound, each later choice of an instrument would only ask first.
    after: [{ run: 'delete navigator.getGamepads' }, 'Play with a game controller', undo] },
  panel('wait for sound', 'Wait for sound…'),
  panel('menu of record', { menu: 'Record' }),
  { name: 'record only the selection', open: [audio, 'Record only the selection, or everything'], after: ['Record only the selection, or everything', { press: 'Escape' }] },
  panel('drum steps', 'Drum steps', { click: 'Stop loop' }),
  { name: 'drum steps in 7/8', open: ['Time signature: 7/8', 'Drum steps', stepsFilled, { click: 'Stop loop' }], after: [undo] },
  panel('check the mix', 'Check the mix'),
  panel('first balance', 'First balance…'),
  panel('tracks in a room', 'Place the tracks in a room…'),
  panel('set list', 'Set list…'),
  panel('stage', 'Large view for the stage'),
  panel('tuner', 'Tuner'),
  { name: 'singing along', open: [notes, 'Sing along…', besideHeads], after: [{ click: 'Close' }] },
  panel('what is heavy', 'What is heavy?'),
  panel('microphone check', 'Check microphone'),
  panel('room check', 'Check your room…'),
  panel('metronome', 'Metronome sound and level…'),
  panel('time changes', 'Tempo and time signature changes…'),
  panel('time signature', 'Time signature: another, or its accents…'),
  panel('songs', 'Songs…'),
  panel('space', 'Space: what the songs take…'),
  panel('backup', 'Back up all songs…'),
  panel('move to the app', 'Move to the Bloodline app…'),
  panel('live sets', 'Look through Ableton sets…'),
  panel('earlier versions', 'Earlier versions…'),
  panel('variants', 'Try a variant…'),
  panel('listening page', 'A page to listen…'),
  panel('comparison with a version', 'Compare with an earlier version…', { click: 'Version name' }, { type: 'First mix' }, { click: 'Keep this version' }, { click: 'What changed' }),
  panel('export', 'Export song or tracks as WAV…'),
  { name: 'export details', open: ['Export song or tracks as WAV…', { click: 'More' }, { run: 'document.querySelector("canvas")?.dispatchEvent(new WheelEvent("wheel", { deltaY: 520, bubbles: true, clientX: innerWidth / 2, clientY: innerHeight / 2 }))' }, { click: 'Details…' }, { click: 'Yes' }], after: [undo] },
  { name: 'export as MP3', open: ['Export song or tracks as WAV…', { click: 'More' }, { run: 'document.querySelector("canvas")?.dispatchEvent(new WheelEvent("wheel", { deltaY: 200, bubbles: true, clientX: innerWidth / 2, clientY: innerHeight / 2 }))' }, { click: 'MP3' }, { run: 'document.querySelector("canvas")?.dispatchEvent(new WheelEvent("wheel", { deltaY: 120, bubbles: true, clientX: innerWidth / 2, clientY: innerHeight / 2 }))' }] },
  { name: 'export as DAWproject', open: ['Export song or tracks as WAV…', { click: 'More' }, { run: 'document.querySelector("canvas")?.dispatchEvent(new WheelEvent("wheel", { deltaY: 200, bubbles: true, clientX: innerWidth / 2, clientY: innerHeight / 2 }))' }, { click: 'DAWproject' }] },
  { name: 'export parts', open: ['Name this part', 'Export each part of the song…'], after: [undo] },
  panel('REAPER project', 'Save as REAPER project…'),
  panel('AAF export', 'Save as AAF session…'),
  panel('pack of loops', 'Pack of loops to give away…'),
  panel('click for the band', 'Click for the band…'),
  panel('convert files', 'Convert files…', { recordings: ['Kick.wav', 'Snare.wav'] }),
  panel('convert files, a list open', 'Convert files…', { click: 'WAV' }),
  panel('convert files to MP3', 'Convert files…', { click: 'WAV' }, { click: 'MP3' }),
  panel('undo steps', 'Undo steps…'),
  panel('last messages', 'Last messages'),
  panel('colour tracks by kind', 'Colour tracks by kind…'),
  panel('own colours', 'Your own colours…', { click: 'Other…' }),
  panel('tidy up', 'Tidy up…'),
  { name: 'tracks of one song', open: [{ recordings: ['Night Kick.wav', 'Night Bass.wav', 'Night Pad L.wav', 'Night Pad R.wav', 'Night Voice.wav'] }, { run: 'new Promise((done) => setTimeout(done, 3000))' }, 'Open files as the tracks of one song…'], after: [] },
  { name: 'check the notes', open: [notes, 'Edit notes', { press: 'n' }, ...Array(15).fill({ press: 'ArrowDown', modifiers: 2 }), 'Check the notes…'], after: Array(16).fill(undo) },
  panel('key of the song', 'Key of the song…'),
  panel('change the key', 'Change the key of the song…'),
  { name: 'pitch bend range', open: [notes, 'Choose how far the pitch wheel bends…'] },
  { name: 'notes from', open: [notes, 'Add a layer', { press: 'Escape' }, 'Notes from…'], after: [undo] },
  panel('my sounds', 'My sounds…'),
  panel('sounds of a DX7', { drop: fileURLToPath(new URL('../fuzz/sample.syx', import.meta.url)) }),
  // Before the next one, which looks for a real companion.
  { name: 'plugin list', open: [{ run: madeUpPlugins }, 'Add effect: Plugin…', shows('Select Air Delay v1.0, Studio, Delay, CLAP'), { click: 'Select Air Delay v1.0, Studio, Delay, CLAP' }], after: [{ run: 'endDriver()' }] },
  panel('missing plugins', 'Missing plugins…'),
  panel('finish for release', 'Finish for release…'),
  { name: 'finish for release, done', open: ['Finish for release…', { click: 'Start' }, ...Array(6).fill(shows('Hear after')), { click: 'MP3' }, { click: 'Save MP3' }, { run: 'new Promise((done) => setTimeout(done, 5000))' }], after: ['Finish for release…', { click: 'Change settings' }, { press: 'Escape' }] },
  { name: 'record the synth', open: [{ run: synthReturn }], after: [] },
  panel('practice', 'Practise…'),
  { name: 'practice with many tracks', open: [...Array(3).fill('Add audio track'), 'Practise…', { click: 'Later tracks' }, { click: 'Quiet' }], after: Array(3).fill(undo) },
  panel('ears', 'Train your ears…'),
  panel('find clashes', 'Find clashes…'),
  panel('tuning', 'Tuning of the song…'),
  panel('reference songs', 'Reference songs…'),
  { name: 'earlier exports', open: [{ run: earlierExport }, 'Reference songs…'], after: [] },
  { name: 'blind test', open: [{ run: earlierExport }, 'Reference songs…', { click: 'Blind test…' }], after: ['Reference songs…', { click: 'End test' }, { press: 'Escape' }] },
  { name: 'end of the blind test', open: [{ run: earlierExport }, 'Reference songs…', { click: 'Blind test…' }, ...Array(5).fill({ click: 'A is better' })],
    after: ['Reference songs…', { click: 'Back to the list' }, { press: 'Escape' }, { run: "new Promise((done) => { indexedDB.deleteDatabase('bloodline-exports').onsuccess = done })" }] },
  panel('match a song', 'Match a song…'),
  { name: 'match a song, done', open: ['Match a song…', { click: 'Start' }, ...Array(6).fill(shows('Hear after')), { click: 'Add to Main' }], after: ['Match a song…', { click: 'Change settings' }, { press: 'Escape' }, undo] },
  panel('templates', 'New from template…'),
  panel('video for posting', 'Video for posting…'),
  panel('album', 'Put together an album…'),
  panel('copy for somebody else', 'Save a copy for somebody else…', { click: 'Leave out what cannot be heard' }),
  panel('credits', 'Credits: who wrote, played and sang…', { click: 'Add the tracks' }),
  panel('mix of songs', 'Mix songs into a set…'),
  panel('first steps', 'First steps…'),
  ...['Make a beat', 'Record or drop a sound', 'Write a melody', 'Mix and export'].map((tour) => ({ name: 'tour ' + tour, open: ['First steps: ' + tour], after: ['First steps: Close the tour'] })),
  panel('keep as a template', 'Keep as a template…'),
  { name: 'own templates', open: ['Keep as a template…', { click: 'Keep' }, 'New from template…', { click: 'Yours' }, { click: 'Change Demo song' }], after: [] },
  panel('new instrument', 'New instrument from recordings…'),
  { name: 'sampler with a recording', open: [{ name: 'Bass', about: 'Clip at' }, 'Play as instrument', { click: 'Find loop' }], after: [undo, undo] },
  { name: 'instrument of its tones', open: [{ recordings: ['Hum.wav'] }, shows('Hum'), 'Make an instrument of its tones…', shows('Wavetable')], after: [undo] },
  panel('save as SFZ', notes, 'Use drum kit: Drum and bass', 'Save the instrument as SFZ…'),
  { name: 'zones', open: ['New instrument from recordings…', { recordings: ['Keys C2 soft.wav', 'Keys F#2 soft.wav', 'Keys C3 soft.wav', 'Keys C2 loud.wav', 'Keys F#2 loud.wav', 'Keys C3 loud.wav'] }, { click: 'Loop' }], after: [undo, undo] },
  { name: 'preferences Audio with a driver', open: [{ run: madeUpDriver }, 'Preferences: Plugins', 'Preferences: Audio', { click: 'The browser’s output' }, { click: 'ASIO driver: Made-up interface' }, shows('Driver’s window…'), { run: 'lateBlocks()' }], after: ['Preferences: Audio', { click: 'ASIO driver: Made-up interface' }, { click: 'The browser’s output' }] },
  { name: 'second output with a driver', open: [{ run: madeUpDriver }, 'Preferences: Plugins', 'Preferences: Audio', { click: 'The browser’s output' }, { click: 'ASIO driver: Made-up interface' }, shows('Driver’s window…'), 'Second output…', { click: 'Outputs 3 and 4: Out 3, Out 4' }, shows('It plays')], after: ['Second output…', { click: 'No second output' }, 'Preferences: Audio', { click: 'ASIO driver: Made-up interface' }, { click: 'The browser’s output' }] },
  { name: 'preferences Audio beside a driver', open: [{ run: madeUpDriver }, 'Preferences: Plugins', 'Preferences: Audio', shows('The browser’s output')], after: [{ run: 'endDriver()' }] },
  ...['Audio', 'Appearance', 'Keyboard', 'Files', 'Plugins', 'Controllers', 'Sync'].map((page) => panel('preferences ' + page, 'Preferences: ' + page)),
  { name: 'preferences Appearance with a list open', open: ['Preferences: Appearance', { click: 'English' }], after: ['Preferences: Appearance'] },
  panel('second output', 'Second output…'),
  panel('talk to the band', 'Talk to the band…'),
  panel('mix as a sheet', 'Mix as a sheet…'),
  panel('even out the speakers', 'Even out the speakers…'),
  panel('write as tablature', audio, 'Write as tablature…'),
  panel('time at the start of the video', 'Time at the start of the video…'),
  panel('file of settings', { run: settingsFile }),
  { name: 'going back to the settings from before', open: [{ run: settingsFile }, { run: inSettingsPanel('Bring in') }, 'Go back to the settings from before a file…'], after: [{ run: `document.getElementById('settings-file')?.close()` }, 'Go back to the settings from before a file…', { run: inSettingsPanel('Go back') }] },
  panel('my chains', 'My chains…'),
  panel('chain of commands', 'My chains…', { click: 'Change Get ready to export' }),
  { name: 'taking the next steps', open: ['Take the next steps as a chain', 'Add return'], after: ['Take the next steps as a chain', { click: 'Leave it' }, undo] },
  panel('keys of another program', 'Preferences: Keyboard', { click: 'Start from the keys of…' }),
  { name: 'preferences Sync with devices', open: [{ run: midiPorts }, 'Preferences: Sync', { click: 'Turn on' }], after: ['Preferences: Sync', { click: 'Turn off' }, unplugged] },
  { name: 'preferences Sync with timecode', open: [{ run: midiPorts }, 'Ruler: Time', 'Preferences: Sync', { click: 'Turn on' }, { click: 'MIDI timecode' }, { click: '29.97 drop' }], after: ['Preferences: Sync', { click: 'MIDI clock' }, { click: 'Turn off' }, unplugged, 'Ruler: Bars'] },
  { name: 'preferences Sync without all messages', open: [{ run: midiPorts }, 'Preferences: Sync', { click: 'Turn on' }, { click: 'MIDI timecode' }, { run: 'madeUpMidi.sysexEnabled = false' }, { click: '24' }], after: ['Preferences: Sync', { click: 'MIDI clock' }, { click: 'Turn off' }, { run: 'delete madeUpMidi.sysexEnabled' }, unplugged] },
  { name: 'knobs being turned', open: [...turned.slice(0, 2), { run: 'turnBox(20)' }], after: ['Preferences: Controllers', { click: 'Disconnect' }, unplugged] },
  { name: 'knobs that follow', open: turned, after: forgotten },
  { name: 'instrument with knobs', open: [...turned, { press: 'Escape' }, notes, 'Instrument of the track'], after: forgotten },
  { name: 'players', open: [notes, { run: twoPlayers }, 'Who plays which track…', { maybe: 'Use a MIDI keyboard' }, { click: 'Track of Big keys' }, { click: 'Melody' }], after: [{ press: 'Escape' }, unplugged] },
  { name: 'players, the tracks', open: [notes, { run: twoPlayers }, 'Who plays which track…', { maybe: 'Use a MIDI keyboard' }, { click: 'Track of Big keys (2)' }], after: [{ press: 'Escape' }, { press: 'Escape' }, unplugged] },
  { name: 'what comes in', open: [{ run: midiBox }, 'What comes in from MIDI…', { run: 'turnBox(21)' }], after: [unplugged] },
  { name: 'what comes in, tested', open: [{ run: midiBox }, 'What comes in from MIDI…', { click: 'Test my keyboard' }, { click: 'Skip' }, { click: 'Skip' }, { click: 'I have no pedal' }, { click: 'I have no wheels' }], after: [unplugged] },
  panel('guide', 'Guide'),
  panel('what is new', 'What is new'),
  { name: 'song that still loads', open: [{ run: slowSound }, { recordings: ['Night Bass.wav', 'Night Pad.wav'] }, { run: 'new Promise((done) => setTimeout(done, 1500))' }, { click: 'Play (Space)' }], after: [{ run: 'letSoundIn()' }, { click: 'Stop and return to the start marker' }, undo, undo] },
  panel('shortcuts', 'Keyboard and mouse shortcuts'),
  { name: 'something went wrong', open: ['Something went wrong…'], after: [{ run: "document.getElementById('fault')?.close()" }] },
  { name: 'built-in sounds', open: ['Built-in sounds'], after: ['Project audio'] },
  { name: 'built-in sounds, none found', open: ['Built-in sounds', { maybe: 'Show files and sounds' }, { click: 'Find sounds' }, { type: 'zzzq' }], after: [{ click: 'Clear the search' }, 'Project audio', { maybe: 'Hide files and sounds' }] },
  panel('unused files', 'Remove unused audio files…'),
  panel('replace a recording', audio, 'Replace a recording everywhere…'),
  panel('repeat', audio, 'Repeat the selection…'),
  panel('cut at hits', audio, 'Cut at hits…'),
  panel('cut out pauses', audio, 'Cut out pauses…'),
  panel('music from speech', audio, 'Music from speech…'),
  panel('find its parts', audio, 'Find its parts…'),
  panel('new beat', audio, 'New beat from this loop…'),
  { name: 'song map with parts', open: ['Name this part', { press: 'Enter' }], after: [undo] },
  { name: 'order of the parts', open: ['Name this part', { press: 'Enter' }, 'Order of the parts…'], after: [undo] },
  panel('fit to a length', 'Fit to a length…'),
  panel('song from a loop', { press: 'a', modifiers: 2 }, 'Make a song from this…'),
  panel('groove', notes, 'Groove…'),
  { name: 'drum fill', open: [notes, 'Use instrument: Drum machine', 'Add a fill…'], after: [undo] },
  { name: 'names of keys', open: [notes, 'Edit notes', 'Name the keys…'], after: [] },
  { name: 'playing styles strip', open: [notes, 'Use instrument: Hardware synth', 'Edit notes', 'Show playing styles under the notes'], after: ['Show velocity under the notes', undo] },
  { name: 'playing styles', open: [notes, 'Use instrument: Hardware synth', 'Edit notes', 'Playing styles…', { click: 'Add a style' }], after: [undo] },
  { name: 'chord', open: chord, after: [undo, 'Show or hide the chord track'] },
  { name: 'chord track', open: [...chord, { press: 'Escape' }], after: [undo, 'Show or hide the chord track'] },
  { name: 'move notes to the chords', open: [...chord, { press: 'Escape' }, notes, 'Move notes to the chords…'], after: [undo, 'Show or hide the chord track'] },
  panel('normalise', audio, 'Edit audio: Normalise…'),
  panel('correct pitch', audio, 'Correct pitch…'),
  panel('backing voices', audio, 'Add backing voices…'),
  panel('match the timing', { name: 'Lead', about: 'Clip at' }, 'Select above too', 'Match the timing…'),
  panel('swell before', audio, 'Swell before…'),
  panel('voice over other music', 'Voice over other music…'),
  panel('clip effect', audio, 'Effect on the clip…'),
  panel('export versions of the song', 'Export versions: instrumental, voices…'),
  panel('export for Ableton Live', 'Export for Ableton Live…'),
  panel('clean up', audio, 'Clean up the clip…'),
  panel('even out', audio, 'Even out…'),
  { name: 'sound like this one', open: [audio, 'Duplicate the selection', 'Duplicate the selection', 'Select the previous clip too', 'Select the previous clip too', 'Sound like this one…'], after: [undo, undo] },
  panel('remove a sound', audio, 'Remove a sound…'),
  panel('tidy a voice', audio, 'Tidy a voice…'),
  panel('draw the wave', audio, 'Draw the wave…'),
  panel('cover a word', audio, 'Cover a word…', { click: 'Cover all in view' }),
  panel('upside down', audio, 'Turn upside down…'),
  panel('split into parts', audio, 'Split into parts…'),
  panel('web effect', audio, 'Web effect…'),
  panel('beats', audio, 'Beats…'),
  panel('turn into notes', audio, 'Turn into notes…'),
  { name: 'finished tablature', open: [{ recordings: ['Hum.wav'] }, shows('Hum'), 'Write as tablature…', shows('View and print')], after: [undo] },
  { name: 'finished tablature, closing', open: [{ recordings: ['Hum.wav'] }, shows('Hum'), 'Write as tablature…', shows('View and print'), { click: 'Bass 4' }, { click: 'Move note 1 from string 3' }, { press: 'Escape' }], after: [{ press: 'Escape' }, undo] },
  panel('turn into drums', audio, 'Turn into drums…', shows('Listen to group 1')),
  panel('turn into drums with its list', audio, 'Turn into drums…', shows('Listen to group 1'), { click: 'Clap' }),
  { name: 'support with a sound', open: [audio, 'Support with a sound…', { click: 'Punch Kick' }] },
  panel('drum pad', audio, 'Put on a drum pad…'),
  panel('similar sounds', audio, 'Find sounds like the clip…'),
  panel('tempo and pitch', audio, 'Tempo and pitch…'),
  { name: 'curve of a fade', open: [audio, 'Longer fade in', 'Curve of the fade or crossfade at the start…'], after: [undo] },
  { name: 'sfz instrument', open: [notes, { drop: fileURLToPath(new URL('../fuzz/sample.sfz', import.meta.url)) }], after: [] },
  panel('split at every', audio, 'Split at every…'),
  panel('place clips', audio, 'Place clips…'),
  panel('clip colour', audio, 'Colour of the clips…'),
  panel('send track to', audio, 'Send track to…'),
  panel('track delay', audio, 'Track delay…'),
  panel('note editor', notes, 'Edit notes'),
  { name: 'steps of a drum clip', open: [notes, 'Use instrument: Drum machine', 'Edit notes', 'Notes or steps of a drum clip'], after: ['Notes or steps of a drum clip', undo] },
  { name: 'change notes', open: [notes, 'Edit notes', { press: 'n' }, 'Change notes…'], after: [undo] },
  { name: 'second voice', open: [notes, 'Edit notes', { press: 'n' }, 'Write a second voice…'], after: [undo] },
  { name: 'stretch notes', open: [notes, 'Edit notes', { press: 'n' }, 'Stretch notes…'], after: [undo] },
  panel('draw pitch', notes, 'Edit notes', 'Draw the pitch of single notes, on or off'),
  ...['velocity', 'how often notes play', 'the range of the velocities', 'pitch bend', 'modulation'].map((lane) =>
    ({ name: 'notes ' + lane, open: [notes, 'Edit notes', `Show ${lane} under the notes`], after: ['Show velocity under the notes'] })),
  { name: 'instrument Acoustic drums, hat', open: [...instrument('Acoustic drums').open, { click: 'Hat' }] },
  panel('programs of a hardware synth', notes, 'Use instrument: Hardware synth', 'Programs of the hardware synth…'),
  ...INSTRUMENTS.map(instrument),
  { name: 'instrument Bloodsynth, brass and voices', open: [...instrument('Bloodsynth').open, { click: 'Brass and voices' }] },
  { name: 'instrument Drip Synth, a kit', open: [...instrument('Drip Synth').open, { click: 'Drums', about: 'Group' }, { click: 'Kit dusty crate' }], after: [undo] },
  ...['2', '3'].map((page) => ({ name: `instrument Drip Synth, page ${page}`, open: [...instrument('Drip Synth').open, ...Array(page - 1).fill({ maybe: 'More' })] })),
  { name: 'instrument Six operators, voices of a file', open: [...instrument('Six operators').open, { run: voices }, { click: 'Open a .syx file…' }] },
  { name: 'instrument Six operators, algorithms', open: [...instrument('Six operators').open, { click: 'Algorithm 6' }] },
  { name: 'instrument Kick maker, level', open: [...instrument('Kick maker').open, { click: 'Level curve' }] },
  { name: 'instrument Kick maker, where to', open: [...instrument('Kick maker').open, 'Kick to Sampler, drum pad or My sounds…'] },
  { name: 'instrument Drum machine, layers', open: [...instrument('Drum machine').open, { maybe: 'Layers' }] },
  { name: 'instrument Drum machine, levels of layers', open: [...instrument('Drum machine').open, 'Level, pan and tune of the layers…'] },
  { name: 'instrument Drum machine, all pads', open: [...instrument('Drum machine').open, { click: 'All pads' }] },
  { name: 'instrument Drum machine, menu of a pad', open: [...instrument('Drum machine').open, { click: 'Edit…' }] },
  { name: 'instrument Drum machine, copy a pad', open: [...instrument('Drum machine').open, { click: 'Edit…' }, { click: 'Copy to another pad…' }] },
  { name: 'similar sounds, on a pad', open: [...instrument('Drum machine').open, { click: 'Edit…' }, { click: 'Find similar…' }] },
  ...['Strings', 'Organ', 'Voices', 'Winds and brass', 'Acoustic drums'].map((name) => morePages(name)),
  panel('drum kit', notes, 'Use drum kit: Drum and bass'),
  { name: 'instrument Bass line steps', open: [...instrument('Bass line').open, { click: 'Steps' }, { click: 'Another pattern' }], after: [undo, undo] },
  { name: 'sidechain', open: [audio, 'Add effect: Compressor', 'Sidechain: listen to another track…'], after: [undo] },
  { name: 'move by itself', open: [notes, 'Add effect: Delay', { menu: 'Mix' }, { click: 'Move by itself' }], after: [undo, undo] },
  { name: 'move by itself, played', open: [notes, 'Use instrument: Synth', 'Instrument of the track', { menu: 'Cutoff' }, { click: 'Move by itself' }, { click: 'Strength' }], after: [undo, undo, undo] },
  { name: 'fit the phase', open: [audio, 'Add effect: Phase fit', 'Fit the phase to another track…'], after: [undo] },
  { name: 'fit the phase, listening', open: [audio, 'Add effect: Phase fit', 'Fit the phase to another track…', { click: 'Bass' }, { click: 'Stop and return to the start marker' }], after: [undo, undo] },
  { name: 'effect Which notes', open: [notes, 'Add effect on notes: Which notes'], after: [undo] },
  { name: 'effect Scale', open: [notes, 'Add effect on notes: Scale'], after: [undo] },
  { name: 'effect Velocity', open: [notes, 'Add effect on notes: Velocity'], after: [undo] },
  { name: 'effect Arpeggiator', open: [notes, 'Add effect on notes: Arpeggiator'], after: [undo] },
  { name: 'tune drums', open: [notes, 'Use instrument: Drum machine', 'Key of the song…', { click: 'Use C major' }, { press: 'Escape' }, 'Tune the drums to the song…', { click: 'After' }], after: [undo, undo] },
  panel('sampled copy', notes, 'Make a sampled copy of the instrument…'),
  { name: 'REAPER project with bends', open: [{ run: bendsProject }, shows('Bend by 2 semitones')], after: [] },
  { name: 'MPC program', open: [{ drop: fileURLToPath(new URL('../fuzz/sample.xpm', import.meta.url)) }], after: [] },
  { name: 'tune in ABC notation', open: [{ drop: fileURLToPath(new URL('../fuzz/sample.abc', import.meta.url)) }, { click: 'The Lantern Jig' }], after: [] },
  { name: 'tunes in ABC notation', open: [{ drop: fileURLToPath(new URL('../fuzz/sample.abc', import.meta.url)) }], after: [] },
  { name: 'preview of sheet music', open: [{ drop: fileURLToPath(new URL('../fuzz/sample.musicxml', import.meta.url)) }], after: [] },
  { name: 'words of a karaoke file', open: [{ drop: fileURLToPath(new URL('../fuzz/sample.kar', import.meta.url)) }, { drop: fileURLToPath(new URL('../fuzz/sample.kar', import.meta.url)) }], after: ['Lyrics: Show or hide the lane', undo] },
  { name: 'tracks of a friend', open: ['Name this part', { press: 'Enter' }, { run: friendsTracks }], after: [undo] },
  { name: 'paste a tune', open: ['Paste a tune in ABC notation…'], after: [] },
  { name: 'tracker module', open: [{ drop: fileURLToPath(new URL('../fuzz/sample.xm', import.meta.url)) }], after: [] },
  { name: 'effect Note echo', open: [notes, 'Add effect on notes: Note echo'], after: [undo] },
  { name: 'effect Chord', open: [notes, 'Add effect on notes: Chord'], after: [undo] },
  { name: 'effect Human touch', open: [notes, 'Add effect on notes: Human touch'], after: [undo] },
  { name: 'effect Random', open: [notes, 'Add effect on notes: Random'], after: [undo] },
  { name: 'effect Note length', open: [notes, 'Add effect on notes: Note length'], after: [undo] },
  { name: 'effect Step pattern', open: [notes, 'Add effect on notes: Step pattern'], after: [undo] },
  { name: 'effect Step pattern, patterns to start from', open: [notes, 'Add effect on notes: Step pattern', { click: 'Effect sound' }, { click: 'Chord rhythms' }], after: [undo] },
  morePages('Synth'),
  { name: 'between two sounds', open: [notes, 'Use instrument: Synth', 'Between two sounds…', { click: 'Next sound on the right' }, { click: 'Very different' }], after: [] },
  { name: 'between two sounds, pinned', open: [notes, 'Use instrument: Synth', 'Between two sounds…', { click: 'Next sound on the right' }, { click: 'Pin this sound' }, { click: 'Next sound on the left' }, { click: 'Pin this sound' }], after: [] },
  { name: 'between two sounds, the list', open: [notes, 'Use instrument: Synth', 'Between two sounds…', { click: 'Sound on the left' }], after: [] },
  { name: 'instrument Synth, last', open: [...instrument('Synth').open, { maybe: 'Earlier' }] },
  ...[1, 2, 3, 4].map((n) => ({ name: `instrument Wavetable, page ${n + 1}`, open: [...instrument('Wavetable').open, ...Array(n).fill({ maybe: 'More' })] })),
  { name: 'instrument Wavetable, tables', open: [...instrument('Wavetable').open, { click: 'Osc A table' }] },
  { name: 'instrument Wavetable, own table', open: [...instrument('Wavetable').open, { recordings: ['Voice.wav'], at: 'Osc B table' }] },
  { name: 'instrument Wavetable, targets', open: [...instrument('Wavetable').open, { click: 'Mod 1 destination' }] },
  morePages('Sampler'),
  morePages('Granular'),
  { name: 'instrument Sampler with a recording', open: [...instrument('Sampler').open, { click: 'Choose file' }, { click: 'Lead' }], after: [undo] },
  { name: 'instrument Granular with a recording', open: [...instrument('Granular').open, { click: 'Choose file' }, { click: 'Lead' }], after: [undo] },
  { name: 'find a sound', open: [notes, 'Find a sound…'] },
  { name: 'layered sounds', open: [notes, 'Find a sound…', { click: 'Group Layered sounds' }, { click: 'Piano with strings' }] },
  { name: 'layered sound that divides', open: [notes, 'Upright bass and piano', 'Move where the keyboard divides…'], after: [undo] },
  { name: 'layered sound to keep', open: [notes, 'Piano with strings', 'Find a sound…', { click: 'Save sound…' }, { click: 'Keep all 2 instruments on these notes' }], after: [undo] },
  { name: 'find a sound in all instruments', open: [notes, 'Find a sound…', { click: 'All instruments' }, { click: 'Group Bells' }], after: [] },
  { name: 'effect Rhythm', open: [notes, 'Add effect on notes: Rhythm'], after: [undo] },
  { name: 'effect Rhythm, its list', open: [notes, 'Add effect on notes: Rhythm', { click: 'Bass rhythm' }], after: [{ press: 'Escape' }, undo] },
  { name: 'effect Rhythm, own steps', open: [notes, 'Add effect on notes: Rhythm', { click: 'Rhythm', about: 'Offbeats' }, { click: 'Own steps' }], after: [undo, undo] },
  { name: 'effect Follow the chords', open: [notes, 'Add effect on notes: Follow the chords'], after: [undo] },
  { name: 'effect Canon', open: [notes, 'Add effect on notes: Canon'], after: [undo] },
  { name: 'window of Bass player', open: [notes, 'Add effect on notes: Bass player', { click: 'Window' }], after: [{ run: 'window.faceLink?.close()' }, undo] },
  { name: 'effect Hold', open: [notes, 'Add effect on notes: Hold'], after: [undo] },
  { name: 'effect Ornaments', open: [notes, 'Add effect on notes: Ornaments'], after: [undo] },
  { name: 'effect Bass player', open: [notes, 'Add effect on notes: Bass player'], after: [undo] },
  { name: 'effect Bass player without a kick', open: [notes, 'Add effect on notes: Bass player', { click: 'Style' }, { click: 'With the kick' }], after: [undo, undo] },
  { name: 'effect Bass player, its sources', open: [notes, 'Add effect on notes: Bass player', { click: 'Source' }], after: [{ press: 'Escape' }, undo] },
  { name: 'effect Smooth chords', open: [notes, 'Add effect on notes: Smooth chords'], after: [undo] },
  morePages('FM synth'),
  { name: 'instrument Chip, drawn wave and own list', open: [...instrument('Chip').open, { click: 'Wave' }, { click: 'Drawn' }, { click: 'List' }, { click: 'Own' }], after: [undo, undo] },
  ...['Harmonics', 'Transitions', 'Phase synth', 'Drone', 'Accordion', 'Chip', 'Six operators', 'Kick maker', 'Four sounds', 'Patchwork', 'Piano', 'Electric keys', 'Strummed guitar', 'String section', 'Pipe organ', 'Junebug', 'synth-80', 'Juniper', 'Minnow', 'Sibyl'].map((name) => morePages(name)),
  { name: 'instrument Phase synth, pitch', open: [...instrument('Phase synth').open, { maybe: 'Pitch shape' }] },
  { name: 'instrument Four sounds, last', open: [...instrument('Four sounds').open, { maybe: 'More' }, { maybe: 'More' }] },
  { name: 'instrument Patchwork, a patch', open: [...instrument('Patchwork').open, { click: 'Next' }, { click: 'Next' }, { click: 'Box 3' }] },
  { name: 'instrument Patchwork, last', open: [...instrument('Patchwork').open, { maybe: 'More' }, { maybe: 'More' }] },
  { name: 'instrument FM synth, last', open: [...instrument('FM synth').open, { maybe: 'More' }, { maybe: 'More' }] },
  { name: 'sounds made for Vital', open: [{ drop: fileURLToPath(new URL('../fuzz/sample.vital', import.meta.url)) }], after: [] },
  { name: 'aaf session', open: [{ drop: fileURLToPath(new URL('../fuzz/sample.aaf', import.meta.url)) }], after: [] },
  { name: 'ardour session', open: [{ drop: fileURLToPath(new URL('../fuzz/sample.ardour', import.meta.url)) }], after: [] },
  { name: 'audacity project', open: [{ drop: fileURLToPath(new URL('../fuzz/sample.aup3', import.meta.url)) }], after: [] },
  { name: 'equaliser points', open: [audio, 'Add effect: Equaliser', { click: '2', about: 'Band 2' }], after: [undo] },
  ...[['mixer', 'Mixer or arrangement'], ['launcher', 'Clip launcher or arrangement']].map(([place, command]) =>
    ({ name: 'equaliser points in the ' + place, open: [audio, 'Add effect: Equaliser', command, { click: '2', about: 'Band 2' }], after: [command, undo] })),
  ...['Equaliser', 'Equaliser 8', 'Compressor', 'Delay', 'Reverb', 'Room', 'Limiter', 'Saturator', 'Chorus', 'Flanger', 'Phaser', 'Bitcrusher', 'Gate', 'De-esser',
    'Stereo tool', 'Transient shaper', 'Glitch', 'Dynamic EQ', 'Amp', 'Multiband compressor', 'Duck to the beat', 'Vocoder', 'Filter', 'Resonators', 'Echo', 'Space', 'Pitch and harmony', 'Shifter', 'Tremolo and pan', 'Rotating speaker', 'Drum bus', 'Grain cloud', 'Distortion', 'Vowels', 'Glue', 'Live tuning', 'Noise remover', 'Doubler', 'Make room', 'Clipper', 'Volume shape', 'Steady level', 'Looper', 'Worn tape and vinyl', 'Tape machine', 'Microphone', 'Step effect', 'Bass and air', 'Freeze and blur', 'Width', 'Harshness', 'Wooden body', 'Around the head', 'Channel strip', 'Split', 'Drawn echoes', 'Amp capture', 'Phase fit', 'Bad line', 'Stop and start', 'Sing back', 'Deep end', 'Endless', 'Crowd', 'Throw'].map((name) => effect(name)),
  { name: 'window of an effect', open: [audio, 'Add effect: Equaliser 8', { click: 'Window' }], after: [{ run: 'window.faceLink?.close()' }, undo] },
  { name: 'effect Split, four branches', open: [audio, 'Add effect: Split', { click: '+ Add', about: 'Add an effect to Above' }, { click: 'Delay and tape' }, { click: 'Delay' }, 'Add effect: Limiter', { click: 'Split', about: 'Effect' }, { click: 'Branches' }, { click: '4' }], after: [undo, undo, undo, undo] },
  { name: 'effect Split, whole copies', open: [audio, 'Add effect: Split', { click: 'Split by' }, { click: 'All to each' }], after: [undo, undo] },
  { name: 'effect Resonators, what plays it', open: [audio, 'Add effect: Resonators', 'Notes from: play this effect with a track or the chords…'], after: [undo] },
  { name: 'effect Resonators, played by the chords', open: [audio, 'Add effect: Resonators', { click: 'Notes from' }, { click: 'Chords of the song' }], after: [undo, undo] },
  { name: 'effect Noise remover, taught', open: [audio, 'Add effect: Noise remover', { click: 'Noise remover, follow' }], after: [undo, undo] },
  // Last, as it leaves the list of sounds open in a narrow window.
  { name: 'phrases', open: ['Phrases: chords, bass lines, melodies and drums', { click: 'Slow tide' }], after: ['Project audio'] },
  // It opens another song, so no panel may come after it.
  { name: 'what the import changed', open: [{ drop: fileURLToPath(new URL('../fuzz/sample.als', import.meta.url)) }, { run: `(async () => { for (let i = 0; i < 200; i++) { const buttons = [...document.querySelectorAll('button')]; const names = buttons.map((e) => e.ariaLabel); if (names.includes('Copy as text')) return; const imp = names.find((n) => n === 'Import' || /^Import without /.test(n || '')); if (imp) buttons.find((e) => e.ariaLabel === imp)?.click(); await new Promise((done) => setTimeout(done, 50)) } throw Error('the import panel did not open') })()` }, 'What the import changed…'] },
]

/** Commands with a panel that are left out, and why. */
export const LEFT_OUT = {
  'Macros: Keep this position…': 'the same field as with the button of "Macros: Positions…", which "macro positions" opens',
  'Automation: Fewer points…': 'asks for a click in an automation lane with three points, which no step here can make; app/fewer_tests.blood opens it',
  'Export in finer quality…': 'the panel of the export, with one line more',
  'Even out the track…': 'the panel of "Even out…"',
  'Other takes…': 'the command search with the takes of the clip',
  'Search songs and take tracks or clips…': 'the panel of "Songs…"',
  'Kit from a folder…': 'the file dialog of the browser',
  'Save my settings…': 'saves a file',
  'Bring in settings…': 'the file dialog of the browser, and then the panel of the file of settings',
  'What changed in a song file…': 'the file dialog of the browser, and then the panel of the comparison with a version',
  'Pitch of the kick…': 'the panel of "Tune the drums to the song…"',
  'Support the track with a sound…': 'the panel of "Support with a sound…"',
  'Find sounds like the pad…': 'the panel "similar sounds, on a pad"',
  'Find sounds like the chosen one…': 'the panel of "Find sounds like the clip…"',
  'Send tracks as a file…': 'saves a file at once',
  'Import a folder…': 'the file dialog of the browser',
  'Import from Ableton…': 'the file dialog of the browser',
  'Import REAPER project…': 'the file dialog of the browser',
  'Import DAWproject…': 'the file dialog of the browser',
  'Import Ardour session…': 'the file dialog of the browser',
  'Import Audacity project…': 'the file dialog of the browser',
  'Import AAF session…': 'the file dialog of the browser',
  'Import Renoise song…': 'the file dialog of the browser',
  'Open a Decent Sampler instrument…': 'the file dialog of the browser',
  'Import LMMS project…': 'the file dialog of the browser',
  'Open a .syx file for Six operators…': 'the file dialog of the browser',
  'Import from Hydrogen…': 'the file dialog of the browser',
  'Import sheet music…': 'the file dialog of the browser',
  'Lyrics: Import a file…': 'the file dialog of the browser',
  'Import Guitar Pro…': 'the file dialog of the browser',
  'Import sounds made for Vital…': 'the file dialog of the browser',
  'Import tracker module…': 'the file dialog of the browser',
  'Curve of the fade or crossfade at the end…': 'the panel of the one at the start',
  'Add tracks from a file…': 'the file dialog of the browser',
  'Add a folder of sounds…': 'the file dialog of the browser',
  'Time at the start of the video…': 'a field in the menu of the ruler, only with a video, which this check cannot make',
  'Export the video with the music…': 'needs a Chrome-decodable video file (ffmpeg is not available here to generate one)',
  'Launcher: Details of the cell…': 'the panel of "Start and length of the cell…"',
  'Launcher: What follows the cell…': 'a menu',
  'Launcher: Normalise the cell…': 'the panel of "Edit audio: Normalise…"',
  'Launcher: Correct the pitch of the cell…': 'the panel of "Correct pitch…"',
  'Launcher: Turn the cell upside down…': 'the panel of "Turn upside down…"',
  'Launcher: Row: next and tempo…': 'a menu',
  'Launcher: Make a song from the row…': 'the panel of "Make a song from this…"',
  'Plugin list…': 'needs the companion app',
  'Key of the built-in loops…': 'a menu',
  'Add effect: Plugin…': 'needs the companion app',
  'Plugin list…': 'needs the companion app',
  'Plugin outputs…': 'needs the companion app and a plugin that runs',
  'Put velocities on a line…': 'the panel of "Stretch notes…" with other settings',
  'Put velocities on a curve…': 'the panel of "Stretch notes…" with other settings',
  'Put velocities on a wave…': 'the panel of "Stretch notes…" with other settings',
  'Push velocities apart or together…': 'the panel of "Stretch notes…" with other settings',
  'Split notes…': 'the panel of "Stretch notes…" with other settings',
  'Make the ends of notes meet…': 'the panel of "Stretch notes…" with other settings',
  'Join notes of one pitch…': 'the panel of "Stretch notes…" with other settings',
  'Less room…': 'the panel of "Clean up the clip…"',
  'Zones of the instrument…': 'the panel that a new instrument opens',
}

export const SIZES = { laptop: [1280, 600, 100], small: [1280, 720, 100], usual: [1440, 900, 100], large: [1440, 900, 150] }
export const THEMES = ['light', 'dark', 'contrast']

/** Faults that are meant to be, as a pattern of the fault with the reason. */
export const ACCEPTED = [
  [/^preferences Appearance with a list open: Controls overlap: "Dismiss menu"/, 'while a list is open, a press anywhere beside it closes it'],
  [/^convert files, a list open: Hard to read: "−1 dB"/, 'nothing can be chosen there without a loudness, and behind an open list the page names no control that could say so'],
  [/^convert files, a list open: Controls overlap: "Dismiss menu"/, 'while a list is open, a press anywhere beside it closes it'],
  [/^fit the phase, listening: Controls overlap: .*"Dismiss"/, 'it plays, and a computer without a sound output says so over the clips'],
  [/^tune drums: Outside the window: "Write"$/, 'while a track is soloed, Clear solo pushes the last button above the tracks out at large scale'],
  [/^practice( with many tracks)?: Cut off: "1:10"$/, 'the times above the tracks end at the edge of a small window'],
  [/^preferences Sync with timecode: Cut off: "01:00:\d\d;\d\d"$/, 'the last time above the tracks ends at the edge of a small window'],
  [/Cut off: "(Drums|Bass|Chords|Lead|Melody|Loop 8 bars)"$/, 'names in the song end where their clip or part does'],
  [/^(instrument of its tones|finished tablature|finished tablature, closing): Cut off: "Hum"$/, 'the name of a short clip ends where the clip does'],
  [/^sound like this one: Cut off: "Drums, matched"$/, 'the name of the new track ends where its header does'],
  [/^notes from: Cut off: "(Instrument \d|Melody layers)"$/, 'the names of tracks in a group end where their header does'],
  [/^layered sounds?( that divides| to keep)?: Cut off: "(Piano with strings|Upright bass and piano)"$/, 'the names of tracks in a group end where their header does'],
  [/^phrases: Controls overlap: "Slow tide" .* and "Give this sound a star"/, 'the star of a chosen sound lies on its row'],
  [/^effect Microphone: Controls overlap: "Where the microphone hears".* and "Singer,/, 'the singer lies on the pattern of the microphone'],
  [/^(phrases|built-in sounds, none found): (Cut off|Hard to read): "0:40"/, 'the times under the tracks end at the edge of the window at large scale'],
  [/^(guide|what is new): (Cut off: "Drop audio or MIDI|Hard to read: "Loop 8 bars")/, 'the guide takes a part of the width while it is open'],
  [/^(song that still loads|voice over other music): Cut off: "Night (Bass|Pad)"$/, 'the name of a short clip ends where the clip does'],
  [/^(song that still loads|move by itself|preferences Audio with a driver|second output with a driver): (Cut off: "(Remove unused|0:0\d\.\d)"|Over each other: "Remove unused" and "Remove unused")$/, 'the quiet bars beside it move, so only a part of the page is painted again, and its edge runs through this text'],
  [/^window of (an effect|Bass player): Hard to read: "Space plays from the start marker/, 'the shadow of the window lies on the words at the foot of the page'],
  [/^instrument .+, (more|last): Hard to read: .+, 2\.[89] to 1$/, 'the shadow of the help card beside More lies on the name of a control that does nothing now'],
  [/^effect Multiband compressor: .*"(Bar = used|Remove unused)"/, 'the tall panel covers the end of the list of files in a low window'],
  [/^effect (Dynamic EQ|Multiband compressor): Control too small: "(Chords|Lead)"/, 'the tall panel covers the lower edge of the track list'],
  [/^(effect|instrument) .+: Control too small: "Lead" \(312x12 px/, 'the open panel covers the lower edge of the track list at large scale'],
  [/^effect (Dynamic EQ|Multiband compressor|Step pattern): Control too small: "(Auto|Preview volume)"/, 'the tall panel covers the lower edge of the files bar at large scale and in a low window'],
  [/^(drum kit|built-in sounds|(effect|instrument) .+): Control too small: "[^"]+" \(208x/, 'a long list of files or sounds scrolls and shows a part of its last row'],
  [/^instrument Chip, drawn wave and own list: Control too small: "Wave \d+"/, 'one drag draws across the 32 heights of a cycle, and the arrow keys change each'],
  [/^turn into drums with its list: Controls overlap: .* and "(Kick|Snare|Clap)" \(/, 'the open list lies over the choices below it'],
  [/^export parts: Control too small: "(44\.1|48|96) kHz"/, 'the choices scroll in a low window, and it shows a part of the last row'],
  [/^song map with parts: Control too small: "Part 1"/, 'the name of a part on the ruler is as high as its row'],
  [/^names of keys: Controls overlap: "Name of [^"]+" .* and "List to use"/, 'the list of keys scrolls and shows a part of its last row'],
  [/^words of a karaoke file: Cut off: "(Paper boat on|row me home)/, 'a line in the lane of the lyrics ends where the next one begins'],
  [/^lyrics (word times|files|sing|times): Cut off: "(Paper boats sail home|Copper sea)"$/, 'a line in the lane of the lyrics ends where the next one begins, and this window lies over it'],
  [/^lyrics lane: Control too small: "Chords" \(285x13\.5 px/, 'the track list is scrolled, and this header ends under the lane at large scale'],
  [/^(launcher cell groove|draw pitch|names of keys|note editor|notes .+|playing styles( strip)?): Controls overlap: "Notes" .* and "Record something"/, 'the button of an empty clip lies over its grid of notes'],
  [/^what the import changed: Cut off: "18"$/, 'the bar numbers above the tracks end at the edge of a small window'],
  [/^what the import changed: Cut off: "0:30"$/, 'the times under the tracks end at the edge of the window at large scale'],
  [/^launcher cell groove: Control too small: "Drums"/, 'the bottom panel covers the lower edge of the clip launcher'],
  [/^(guide|what is new): Control too small: "Drums, audio clip on Drums/, 'a clip that begins just before the edge of the arrangement shows its first pixels'],
  [/^drum steps: Hard to read: "Melody"/, 'the shadow of the open panel darkens a clip half behind it'],
  [/^(guide|what is new): Controls overlap: .*"(Beats per bar|Play \(Space\)|Stop and return to the start marker|Loop \(Ctrl\+L\)|Metronome|Record|Go to position|Tap)"/, 'the guide takes a part of the width while it is open at large scale'],
  [/^command search: Controls overlap: "Dismiss dialog"/, 'a click beside the window of PoraUI closes it, so the button for that lies behind the whole window'],
]

// OFF_TEXT of app/theme.blood and app/themes.blood.
export const FAINT = { light: [0x6b, 0x6d, 0x6f], dark: [0x8d, 0x90, 0x93], contrast: [0xbf, 0xbf, 0xbf] }

const frame = (page) => page.run('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))')

/** A place to click on the control with this name, and with a description that starts with `about`. */
const spot = (page, name, about, within) => page.run(`(() => {
  const e = [...document.querySelectorAll('${within} :is(button, input)')].find((e) => {
    const r = e.getBoundingClientRect()
    return (e.ariaLabel || e.textContent.trim()) === ${JSON.stringify(name)} && (e.getAttribute('aria-description') ?? '').startsWith(${JSON.stringify(about)}) && r.width && r.height
  })
  if (e?.disabled) throw Error('"' + e.ariaLabel + '" cannot be used: ' + e.getAttribute('aria-description'))
  const r = e?.getBoundingClientRect()
  return r && [r.x + Math.min(r.width / 2, 12), r.y + Math.min(r.height / 2, 8)]
})()`)

async function find(page, name, about = '', within = 'body', wait = 5000) {
  for (const end = Date.now() + wait; Date.now() < end; await delay(30)) {
    const at = await spot(page, name, about, within)
    if (at) return at
  }
  throw Error(`Expected the control "${name}"`)
}

// Drops short tones with these names on the page, as WAV files of one channel with 16 bits.
function dropTones(names, x = 0, y = 0) {
  const [rate, frames] = [8000, 12000]
  const data = new DataTransfer()
  names.forEach((name, i) => {
    const words = Int16Array.from({ length: frames }, (_, k) => 9000 * Math.sin((2 * Math.PI * 65.4 * 2 ** ((i % 3) / 2) * k) / rate) * Math.exp(-k / frames))
    const head = new DataView(new ArrayBuffer(44))
    new Uint8Array(head.buffer).set(new TextEncoder().encode('RIFF    WAVEfmt                     data'))
    for (const [at, value] of [[4, 36 + 2 * frames], [16, 16], [24, rate], [28, 2 * rate], [40, 2 * frames]]) head.setUint32(at, value, true)
    for (const [at, value] of [[20, 1], [22, 1], [32, 2], [34, 16]]) head.setUint16(at, value, true)
    data.items.add(new File([head, words], name, { type: 'audio/wav' }))
  })
  dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true, clientX: x, clientY: y }))
}

async function step(page, what) {
  if (what.run) await page.run(what.run)
  else if (what.press) await page.press(what.press, what.modifiers)
  else if (what.type) {
    await page.press('a', 2)
    await page.type(what.type)
  } else if (what.recordings) await page.run(`(${dropTones})(${JSON.stringify([what.recordings, ...what.at ? await find(page, what.at) : []]).slice(1, -1)})`)
  else if (what.drop) {
    const content = await readFile(what.drop)
    const name = basename(what.drop)
    await page.run(`(() => {
      const dt = new DataTransfer()
      dt.items.add(new File([new Uint8Array(${JSON.stringify([...content])})], ${JSON.stringify(name)}))
      dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
    })()`)
  } else if (what.click) await page.click(...await find(page, what.click, what.about))
  else if (what.menu) {
    const [x, y] = await find(page, what.menu)
    for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x, y, button: 'right', clickCount: 1 })
  } else if (what.maybe) {
    const at = await spot(page, what.maybe, '', 'body')
    if (at) await page.click(...at)
  } else {
    const { name, about } = what.name ? what : { name: what }
    await page.press('k', 2)
    await frame(page)
    await page.type(name)
    await frame(page)
    await page.click(...await find(page, name, about, '#access-overlay'))
  }
  await frame(page)
}

/** Waits until nothing on the page has changed for a moment, for at most four seconds. */
async function settled(page) {
  let before
  for (const end = Date.now() + 4000; Date.now() < end; await delay(120)) {
    const now = await page.run(`[...document.querySelectorAll('button, [role]')].map((e) => e.ariaLabel + e.getAttribute('aria-description')).join() + document.body.innerText`)
    if (now === before) return
    before = now
  }
}

/** Paints the whole page again, with or without its texts: a window that is one pixel wider or narrower does that. */
async function repaint(page, [width, height], hide) {
  await page.run(`watchedText.runs = []; watchedText.hide = ${hide}; document.documentElement.toggleAttribute('data-no-text', ${hide}); void 0`)
  await page.resize(hide ? width : width + 1, height)
  await frame(page)
  await frame(page)
}

const device = ({ name }) => /^(effect|instrument) /.test(name)
const plain = PANELS.filter((panel) => !device(panel))
/** What a pull request checks: `[theme, size, panels]`. The effects and instruments share their drawing, so light is enough. */
const FEW = [['light', 'laptop', PANELS.filter(device)], ['light', 'small', PANELS], ['light', 'large', PANELS], ['dark', 'small', plain], ['contrast', 'small', plain]]

/**
 * Checks the panels in some or all themes and sizes, a few pages at a time. Fails with a list of the faults. `only`
 * checks just the panels with these words in their names.
 */
export async function checkPanels(open, { folder, readPng, all, only }) {
  const wanted = (panels) => only ? panels.filter(({ name }) => only.some((part) => name.toLowerCase().includes(part.toLowerCase()))) : panels
  if (!wanted(PANELS).length) throw Error(`No panel has "${only.join('" or "')}" in its name. They are listed in tools/page_check/panels.mjs`)
  const views = (all ? THEMES.flatMap((theme) => Object.keys(SIZES).map((size) => [theme, size, PANELS])) : FEW)
    .map(([theme, size, panels]) => [theme, size, wanted(panels)])
  const jobs = views.flatMap(([theme, size, panels]) => {
    const pages = Math.ceil(panels.length / 50)
    return Array.from({ length: pages }, (_, i) => ({ theme, size, folder: join(folder, theme + '-' + size), readPng, only: panels.filter((_, at) => at % pages === i) }))
  })
  const found = new Set()
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let job; (job = jobs.shift());) {
      for (const [name, fault] of await panelFaults(open, job)) found.add(`${job.theme}, ${job.size}: ${name}: ${fault}`)
    }
  }))
  if (found.size) {
    const names = [...new Set([...found].map((fault) => fault.split(': ')[1]))]
    throw Error(`Faults in the panels:\n${[...found].sort().join('\n')}\nRepeat these alone with: node tools/page_check.mjs --only "${names.join()}"`)
  }
}

const fmtNum = (n) => Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '')
const fmtRect = ([l, t, r, b]) => `${fmtNum(l)},${fmtNum(t)}..${fmtNum(r)},${fmtNum(b)}`

/** Checks whether control `a` is nested inside `b` or `b` inside `a` (DOM nesting or flat canvas container backdrop). */
function isNested(a, b) {
  if (a.id != null && Array.isArray(b.ancestorIds) && b.ancestorIds.includes(a.id)) return true
  if (b.id != null && Array.isArray(a.ancestorIds) && a.ancestorIds.includes(b.id)) return true
  if (a.id != null && b.parentId != null && a.id === b.parentId) return true
  if (b.id != null && a.parentId != null && b.id === a.parentId) return true
  const inside = (outer, inner) =>
    inner.rect[0] >= outer.rect[0] - 2 && inner.rect[1] >= outer.rect[1] - 2 &&
    inner.rect[2] <= outer.rect[2] + 2 && inner.rect[3] <= outer.rect[3] + 2
  if (a.container && !b.container && inside(a, b)) return true
  if (b.container && !a.container && inside(b, a)) return true
  return false
}

/**
 * Checks visible interactive controls for geometry faults:
 * - smaller than 18×18 CSS pixels
 * - partly or wholly outside its enclosing panel or the browser window (1 px tolerance)
 * - overlapping another non-nested control (>1 px overlap in both axes)
 */
export function controlFaults(controls, viewport, panelName = '') {
  const faults = new Set()
  const visible = controls.filter((c) => {
    if (!c || c.hidden) return false
    const [l, t, r, b] = c.rect ?? [0, 0, 0, 0]
    return r - l > 0 && b - t > 0
  })
  const where = (c) => c.panel?.label || panelName || 'window'
  for (const c of visible) {
    const [l, t, r, b] = c.rect
    const w = r - l
    const h = b - t
    const label = JSON.stringify(c.label || '')
    const panel = where(c)
    if (!c.scrollClipped && (w < 18 - 0.01 || h < 18 - 0.01)) {
      faults.add(`Control too small: ${label} (${fmtNum(w)}x${fmtNum(h)} px at [${fmtRect(c.rect)}], panel ${JSON.stringify(panel)})`)
    }
    if (viewport && (l < -1 || t < -1 || r > viewport.w + 1 || b > viewport.h + 1)) {
      faults.add(`Control outside window: ${label} ([${fmtRect(c.rect)}], window ${fmtNum(viewport.w)}x${fmtNum(viewport.h)}, panel ${JSON.stringify(panel)})`)
    }
    if (c.panel?.rect) {
      const [pl, pt, pr, pb] = c.panel.rect
      if (l < pl - 1 || t < pt - 1 || r > pr + 1 || b > pb + 1) {
        faults.add(`Control outside panel: ${label} ([${fmtRect(c.rect)}], panel ${JSON.stringify(c.panel.label || panel)} [${fmtRect(c.panel.rect)}])`)
      }
    }
  }
  const maxOverlap = (a, b) => {
    let best = null
    for (const ar of (a.rects?.length ? a.rects : [a.rect])) {
      for (const br of (b.rects?.length ? b.rects : [b.rect])) {
        const ow = Math.min(ar[2], br[2]) - Math.max(ar[0], br[0])
        const oh = Math.min(ar[3], br[3]) - Math.max(ar[1], br[1])
        if (ow > 1 && oh > 1 && (!best || ow * oh > best.ow * best.oh)) best = { ow, oh }
      }
    }
    return best
  }
  for (let i = 0; i < visible.length; i++) {
    for (let j = i + 1; j < visible.length; j++) {
      const a = visible[i]
      const b = visible[j]
      if (isNested(a, b)) continue
      // An open dialog or popup overlay intentionally covers the background canvas.
      if (a.layer && b.layer && a.layer !== b.layer && (a.layer === 'dialog' || b.layer === 'dialog' || a.layer === 'overlay' || b.layer === 'overlay')) continue
      const hit = maxOverlap(a, b)
      if (hit) {
        const panel = where(a) === where(b) ? where(a) : `${where(a)} / ${where(b)}`
        faults.add(`Controls overlap: ${JSON.stringify(a.label || '')} ([${fmtRect(a.rect)}]) and ${JSON.stringify(b.label || '')} ([${fmtRect(b.rect)}]) (panel ${JSON.stringify(panel)}, overlap ${fmtNum(hit.ow)}x${fmtNum(hit.oh)} px)`)
      }
    }
  }
  return [...faults].sort()
}

/** Runs in the page. Collects visible interactive controls with rects and enclosing panel info. */
export function collectControls() {
  const selector = [
    'button', 'input', 'select', 'textarea', 'a[href]',
    '[role="button"]', '[role="checkbox"]', '[role="switch"]', '[role="radio"]',
    '[role="slider"]', '[role="spinbutton"]', '[role="textbox"]', '[role="combobox"]',
    '[role="listbox"]', '[role="searchbox"]', '[role="tab"]', '[role="menuitem"]',
    '[role="option"]',
  ].join(',')
  const elements = [...document.querySelectorAll(selector)]
  const idMap = new WeakMap()
  elements.forEach((el, i) => idMap.set(el, i))
  const accessOverlay = document.querySelector('#access-overlay')
  const modalOpen = accessOverlay?.getAttribute('aria-modal') === 'true'
  const arrEl = [...document.querySelectorAll('#access button, #access [role]')].find((el) => el.getAttribute('aria-label') === 'Arrangement')
  const arrRect = arrEl ? arrEl.getBoundingClientRect() : null
  const out = []
  for (const el of elements) {
    if (el.dataset?.offscreen === '1') continue
    if (el.type === 'hidden' || el.hidden) continue
    if (el.closest('[inert], [aria-hidden="true"]')) continue
    if (modalOpen && el.closest('#access')) continue
    // Links and the buttons between the words of the guide scroll with its text, so its edge may cut them.
    if (el.closest('#guide article')) continue
    if (el.tagName === 'A' && el.closest('#guide')) continue
    if (el.checkVisibility && !el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) continue
    const r = el.getBoundingClientRect()
    if (!(r.width > 0 && r.height > 0)) continue
    const style = getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') continue
    // Skip DOM elements scrolled completely outside a scrollable ancestor.
    let scrolledOut = false
    for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      const ps = getComputedStyle(p)
      if (!/(auto|scroll|hidden|clip)/.test(ps.overflowX + ' ' + ps.overflowY)) continue
      const pr = p.getBoundingClientRect()
      if (r.right <= pr.left + 1 || r.left >= pr.right - 1 || r.bottom <= pr.top + 1 || r.top >= pr.bottom - 1) {
        scrolledOut = true
        break
      }
    }
    if (scrolledOut) continue
    const panelEl = el.closest('dialog, [role="dialog"], [role="alertdialog"], [data-panel], [role="region"]')
    let panel
    if (panelEl) {
      const pr = panelEl.getBoundingClientRect()
      if (pr.width > 0 && pr.height > 0) {
        panel = {
          label: panelEl.getAttribute('aria-label') || panelEl.id || panelEl.tagName.toLowerCase(),
          rect: [pr.x, pr.y, pr.right, pr.bottom],
        }
      }
    }
    const ancestorIds = []
    for (let p = el.parentElement; p; p = p.parentElement) {
      const pid = idMap.get(p)
      if (pid !== undefined) ancestorIds.push(pid)
    }
    const rawLabel = el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || ''
    const label = (rawLabel || el.tagName.toLowerCase()).trim().replace(/\s+/g, ' ').slice(0, 60)
    const desc = el.getAttribute('aria-description') || ''
    const inOverlay = !!el.closest('#access-overlay')
    const inCanvas = !!el.closest('#access') || inOverlay
    const layer = panelEl ? 'dialog' : inOverlay ? 'overlay' : inCanvas ? 'canvas' : 'page'
    const container = inCanvas && (
      label === 'Arrangement' ||
      label === 'Chord track' ||
      label === 'Lyrics lane' ||
      label === 'Start marker' ||
      label.startsWith('Clip launcher.') ||
      /^(Track|Return|Strip) \d+\./.test(desc) ||
      /^Return \d+$/.test(label) ||
      /^Effect \d+(, in branch \d of the Split)?$/.test(desc) ||
      (!rawLabel.trim() && r.width > 120 && r.height <= 60)
    )
    const scrollClipped = inCanvas && !container && !!arrRect && arrRect.height > 0 &&
      (Math.abs(r.top - arrRect.top) < 1.5 || Math.abs(r.bottom - arrRect.bottom) < 1.5) && r.height < 18
    const rects = el.tagName === 'A'
      ? [...el.getClientRects()].filter((cr) => cr.width > 0 && cr.height > 0).map((cr) => [cr.x, cr.y, cr.right, cr.bottom])
      : undefined
    out.push({
      id: idMap.get(el),
      ancestorIds,
      label,
      rect: [r.x, r.y, r.right, r.bottom],
      ...(rects?.length > 1 ? { rects } : {}),
      panel,
      layer,
      container,
      scrollClipped,
    })
  }
  return { controls: out, viewport: { w: innerWidth, h: innerHeight } }
}

// The resize that `repaint` does must not give a picture inside a panel the size of the window.
const STRETCHED = `[...document.querySelectorAll('#surface canvas')].filter((c) => {
  const { width, height } = c.getBoundingClientRect()
  return width && height && Math.abs(c.width / c.height / (width / height) - 1) > 0.05
}).map((c) => 'Stretched picture: ' + c.id)`

// The app catches a crash itself and tells it in a dialog, which the next Escape closes. So each one is noted as it opens.
export function watchProblems() {
  globalThis.problemsSeen = []
  const show = HTMLDialogElement.prototype.showModal
  HTMLDialogElement.prototype.showModal = function () {
    if (this.id === 'bloodline-problem') problemsSeen.push(this.querySelector('h2').textContent)
    show.call(this)
  }
}

/** Opens every panel in one theme and size. Gives a list of `[panel, fault]`, and saves the pictures in `folder`. */
export async function panelFaults(open, { theme, size, folder, readPng, only = PANELS }) {
  const [width, height, percent] = SIZES[size]
  const page = await open()
  const out = []
  // The song shows behind most panels, so a fault counts where it is seen first.
  const known = new Set()
  try {
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${watchText})()
      ;(${watchProblems})()
      localStorage.setItem('bloodline-settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('bloodline-settings')), theme: '${theme}', size: ${percent}, autoWindows: false }))
      addEventListener('DOMContentLoaded', () => document.head.insertAdjacentHTML('beforeend', '<style>[data-no-text] * { color: transparent !important }</style>'))` })
    await page.resize(width, height)
    await page.reload()
    await find(page, 'Load the demo song', '', 'body', 20000)
    await step(page, 'Load the demo song')
    // Six pages make the demo song at once, which takes 11 seconds on a quick computer.
    await find(page, 'Drums menu', '', 'body', 60000)
    // Until the demo is whole, the page takes no edits; see `web/hold.js`.
    for (const end = Date.now() + 60000; Date.now() < end && await page.run("document.getElementById('hold')?.open === true"); ) await delay(30)
    for (const what of ['Add return', 'Add instrument track', 'Rename track', { type: 'Melody' }, { press: 'Enter' }, { click: 'Synth' }, { press: 'Escape' }, 'New note clip on the track']) await step(page, what)
    for (const { name, open: steps, after = [] } of only) {
      const from = page.errors.length
      try {
        await page.press('Escape')
        await page.press('Escape')
        // What an earlier panel had to say.
        await page.run("document.querySelector('#notice #error:not([hidden]) ~ #dismiss')?.click()")
        for (const what of steps) await step(page, what)
        await settled(page)
        const look = async () => {
          await repaint(page, [width, height], false)
          const runs = await page.run('watchedText.all()')
          const foundControls = await page.run(`(${collectControls})()`)
          const seen = await page.picture()
          await repaint(page, [width, height], true)
          const faults = [
            ...await page.run(STRETCHED),
            ...textFaults(runs, readPng(await page.picture()), theme === 'contrast' ? 7 : 4.5, FAINT[theme]),
            ...controlFaults(foundControls.controls, foundControls.viewport, name),
          ]
          return [faults.filter((fault) => !known.has(fault) && !ACCEPTED.some(([pattern]) => pattern.test(`${name}: ${fault}`))), seen]
        }
        let [faults, seen] = await look()
        // Something that changed in between, such as a waveform that arrived, is no fault.
        if (faults.length) {
          const [again, later] = await look()
          faults = faults.filter((fault) => again.includes(fault))
          seen = later
        }
        if (folder) {
          await mkdir(folder, { recursive: true })
          await writeFile(join(folder, name.replace(/\W+/g, '-') + '.png'), seen)
        }
        for (const fault of faults) {
          known.add(fault)
          out.push([name, fault])
        }
        await page.press('Escape')
        await page.press('Escape')
        for (const what of after) await step(page, what)
      } catch (error) { out.push([name, 'Could not be opened: ' + error.message]) }
      // Port 47813 is the companion app, which is not there.
      for (const error of page.errors.splice(from)) if (!error.includes(':47813')) out.push([name, 'The page reported: ' + error])
      const problems = await page.run('problemsSeen.splice(0)')
      for (const problem of problems) out.push([name, 'The page said: ' + problem])
      // Nothing opens any more.
      if (problems.includes('The editor stopped responding')) {
        out.push([name, 'The panels after it were not looked at'])
        break
      }
    }
  } finally { await page.close() }
  return out
}

/** Puts a fault of each kind on the page and checks that all are found. */
export async function plantedFaults(page, readPng) {
  await page.run(`(${watchText})()`)
  const paint = (hide) => page.run(`(() => {
    document.querySelector('#planted')?.remove()
    const canvas = document.createElement('canvas')
    canvas.id = 'planted'
    canvas.width = innerWidth
    canvas.height = innerHeight
    canvas.style.cssText = 'position:absolute; inset:0; z-index:9'
    document.querySelector('#surface').append(canvas)
    Object.assign(watchedText, { runs: [], hide: ${hide} })
    const ink = canvas.getContext('2d')
    ink.fillStyle = '#eeeeee'
    ink.fillRect(0, 0, innerWidth, innerHeight)
    ink.font = '14px sans-serif'
    const write = (text, x, y, colour = '#111111') => { ink.fillStyle = colour; ink.fillText(text, x, y) }
    write('fine', 20, 40)
    write('pale', 20, 80, '#bbbbbb')
    write('beyond', innerWidth - 20, 120)
    write('one', 20, 160)
    write('two', 30, 163)
    ink.save()
    ink.beginPath()
    ink.rect(20, 180, 30, 20)
    ink.clip()
    write('shortened', 20, 195)
    ink.restore()
    ink.beginPath()
    ink.rect(20, 220, 90, 8)
    ink.clip()
    write('halved', 20, 233)
  })()`)
  await paint(false)
  const runs = (await page.run('watchedText.all()')).filter((r) => !r.page)
  await paint(true)
  await frame(page)
  const faults = textFaults(runs, readPng(await page.picture()), 4.5).join(' | ')
  const expected = 'Cut off above or below: "halved" | Cut off: "shortened" | Hard to read: "pale", 1.7 to 1 | Outside the window: "beyond" | Over each other: "one" and "two"'
  if (faults !== expected) throw Error(`Expected ${expected}. Found: ${faults}`)
  const problems = await page.run(`(() => {
    (${watchProblems})()
    const dialog = document.createElement('dialog')
    dialog.id = 'bloodline-problem'
    dialog.innerHTML = '<h2>planted</h2>'
    document.body.append(dialog)
    dialog.showModal()
    dialog.remove()
    return problemsSeen.join()
  })()`)
  if (problems !== 'planted') throw Error(`Expected the dialog of a problem to be noted. Found: ${problems}`)
}
