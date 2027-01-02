// Makes a whole song in the built app with the pointer and the keyboard only.
// node tools/song_check.mjs [folder] [--song first|second|third]     needs Chrome or Chromium, as tools/page_check.mjs does.
// With BLOODLINE_BROWSER=firefox it takes Firefox, and needs geckodriver.
// The three songs do not need each other: Chrome makes them side by side. After a failure, --song repeats only that one.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { writeLiveSong } from './live_song.mjs'
import { serve } from './serve.mjs'

/** Chrome's made-up microphone is silent for half a second after each beep. Sound that got lost has other lengths. */
function betweenBeeps(notice) {
  const [, gaps, total] = /^This recording has (\d+) gaps, about ([\d.]+) seconds in all/.exec(notice) ?? []
  return !!gaps && Math.abs(total / gaps - 0.49) < 0.03
}

const SONGS = ['first', 'second', 'third']
const { values: { song }, positionals: [site = 'dist'] } = parseArgs({ allowPositionals: true, options: { song: { type: 'string' } } })
if (song && !SONGS.includes(song)) throw Error('Expected --song first, second or third')
const firefox = process.env.BLOODLINE_BROWSER === 'firefox'
const { open } = await import(firefox ? './firefox.mjs' : './browser.mjs')
const slow = process.env.BLOODLINE_SLOW ? await import('./slow_computer.mjs') : null
const outside = slow?.outside ?? (work => work())
const delay = ms => outside(() => sleep(ms))

// Each song in a process of its own. Firefox takes them one after another, as it needs the processor for itself.
if (!song && !firefox) {
  const ends = await Promise.all(SONGS.map((name) => new Promise((done) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), site, '--song', name], { stdio: 'inherit' })
    child.on('error', () => done(1))
    child.on('exit', done)
  })))
  process.exit(ends.every((code) => code === 0) ? 0 : 1)
}

const output = join(resolve(firefox ? 'out/song-check-firefox' : 'out/song-check'), song ?? '')
const ALT = 1
const CTRL = 2
const SHIFT = 8
// A window of 1440 by 900 when the song starts: the lanes begin here, and a bar is 48 pixels wide.
const LANES_X = 208
const LANES_Y = 98
const ROW = 66
const BAR = 48

const server = serve(site)
server.listen(0, '127.0.0.1')
await once(server, 'listening')
// The test microphone beeps once a second.
const url = 'http://127.0.0.1:' + server.address().port + '/'
// The app opens once its settings are made, below. Firefox can change them only from a file of the same address.
const page = await open(firefox ? url + 'icons/bloodline-16.png' : 'about:blank', [
  ...(slow?.switches ?? []),
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required',
])

async function until(expected, probe) {
  const seconds = slow ? 120 : 20
  const end = Date.now() + seconds * 1000
  do {
    try {
      const notice = await page.run('document.querySelector("#error")?.textContent')
      // The test microphone is silent between its beeps, and the app rightly mentions it. So it does if the computer that
      // runs this has no sound output, which Chrome plays on without.
      // The plugins of the imported set do not exist, and it says so too.
      if (notice && !/completely silent|has no sound output|Lantern Synth, Tape Room/.test(notice) && !betweenBeeps(notice)) throw Error('The app reported: ' + notice)
      if (page.errors.length) throw Error('The page reported: ' + page.errors[0])
      const value = await probe()
      if (value) return value
    } catch (error) {
      // A question that is on its way while the page reloads gets no answer.
      if (!/navigated or closed/.test(error.message)) throw error
    }
    await sleep(50)
  } while (Date.now() < end)
  throw Error('Expected ' + expected + ' within ' + seconds + ' seconds')
}

const frame = () => page.run('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))')

function box(label) {
  return until('the control "' + label + '"', () => page.run(`(() => {
    const all = [...document.querySelectorAll('button, input')].filter(e => (e.ariaLabel || e.textContent.trim()) === ${JSON.stringify(label)})
    const r = all.map(e => e.getBoundingClientRect()).find(r => r.width && r.height)
    return r && { x: r.x, y: r.y, w: r.width, h: r.height }
  })()`))
}

async function click(label) {
  const { x, y, w, h } = await box(label)
  await press(x + w / 2, y + h / 2)
}

async function press(x, y, modifiers = 0, count = 1) {
  await page.move(x, y, modifiers)
  await frame()
  for (let clickCount = 1; clickCount <= count; clickCount++) {
    await page.down(x, y, modifiers, clickCount)
    await page.up(x, y, modifiers, clickCount)
  }
  await frame()
}

async function drag(x, y, endX, endY) {
  await page.move(x, y)
  await frame()
  await page.drag(x, y, endX, endY)
  await frame()
}

async function key(name, modifiers) {
  await page.press(name, modifiers)
  await frame()
}

/** The project as it is stored in the browser, once it is as expected. */
function stored(expected, check) {
  return until(expected, async () => {
    const file = await page.run(`new Promise((resolve, reject) => {
      const request = indexedDB.open('bloodline')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        const projects = db.transaction('project').objectStore('project')
        projects.get('songs').onsuccess = ({ target }) => {
          const song = target.result?.last ?? 1
          const read = projects.get(song === 1 ? 'current' : 'current:' + song)
          read.onsuccess = () => resolve(read.result ? JSON.parse(new TextDecoder().decode(read.result)) : null)
          read.onerror = () => reject(read.error)
        }
        db.close()
      }
    })`)
    if (!file) return null
    const written = file.notes.reduce((sum, list) => sum + list.notes.length / 5, 0)
    return check(file.project, written) ? file.project : null
  })
}

/** Draws notes, as [beat, length, key], in the open editor of a bar of 4 beats. `centre` is the key in the middle. */
async function draw(centre, notes) {
  const { x, y, w, h } = await grid()
  for (const [beat, length, note] of notes) {
    const row = y + h / 2 + 16 * (centre - note)
    await drag(x + (beat / 4) * w + 3, row, x + ((beat + length) / 4) * w - 3, row)
  }
}

// The tab above the grid has the same name.
const grid = () => until('the note grid', async () => {
  const all = await page.run(`[...document.querySelectorAll('button[aria-label="Notes"]')].map(e => e.getBoundingClientRect()).map(r => ({ x: r.x, y: r.y, w: r.width, h: r.height }))`)
  return all.find(r => r.h > 100)
})

const lane = (bar, row) => [LANES_X + BAR * bar + 14, LANES_Y + ROW * row + 40]
const count = (project, name) => project.clips.filter(c => c.track === project.tracks.find(t => t.name === name)?.id).length

async function instrument(row, kind) {
  await click('Instrument track')
  await click('Synth')
  if (kind !== 'Synth') await click(kind)
  else await key('Escape')
  await press(...lane(0, row), 0, 2)
}

/** Repeats the clip at the start of a row until it fills four bars. */
async function fourBars(row) {
  await key('Escape')
  await press(LANES_X + 20, LANES_Y + ROW * row + 7)
  for (let i = 0; i < 3; i++) await key('d', CTRL)
}

async function writeParts() {
  await click('Add instrument track')
  await click('Synth')
  await click('Drum machine')
  await press(...lane(0, 0), 0, 2)
  // An empty clip of a drum machine opens on its drums.
  const [kick, snare, hat] = [36, 38, 42]
  await draw(40.5, [0, 1, 2, 3].flatMap(beat => [[beat, 0.25, kick], [beat + 0.5, 0.25, hat]]).concat([[1, 0.25, snare], [3, 0.25, snare]]))
  await stored('a bar of drums on a track named after its instrument', (p, notes) => p.tracks[0]?.name === 'Drum machine' && notes === 10)
  await fourBars(0)

  await instrument(1, 'Synth')
  await draw(66, [[0, 0.5, 62], [1.5, 0.5, 62], [3, 0.5, 65]])
  await stored('a bar of bass', (p, notes) => notes === 13)
  await fourBars(1)

  await instrument(2, 'Electric piano')
  await draw(66, [[0, 3.5, 62], [0, 3.5, 65], [0, 3.5, 69]])
  await stored('a chord', (p, notes) => notes === 16)
  await fourBars(2)
  await stored('four bars of drums, bass and chords', p => p.tracks.length === 3 && p.clips.length === 12)
}

async function melody() {
  await click('Project menu')
  await click('Play and write')
  await click('Ideas')
  for (const part of ['Drums', 'Chords', 'Bass']) await click(part)
  await click('Add to song')
  await stored('the melody as a track', p => p.tracks.length === 4 && p.clips.length === 13)
  await click('Close the ideas')
}

async function recordTake() {
  await press(LANES_X + 4 * BAR, LANES_Y - 8)
  await record('Track 5', 4500)
}

/** Records the test microphone on a new track. */
async function record(track, ms) {
  await key('t', ALT)
  await click('Record')
  await click(`Arm ${track}`)
  await until('the test microphone', () => page.run(`!document.querySelector('[aria-label="Choose the input"]')?.getAttribute('aria-description')?.includes('Default input')`))
  await click('Start recording')
  await delay(ms)
  await click('Stop recording')
  await stored('the take on its track', p => count(p, track) === 1)
  // Chrome's test microphone beeps, and the app reports the silence between. Firefox's never falls silent.
  await dismiss()
  await click('Close panel')
}

async function dismiss() {
  if (await page.run(`!!document.querySelector('#dismiss')?.offsetParent`)) await click('Dismiss')
}

/** Intro, verse and chorus: twelve bars, first without bass and melody, then without the melody, then with everything. */
async function arrange() {
  await page.click(LANES_X + 600, LANES_Y + 6 * ROW)
  await key('a', CTRL)
  // The take stays out of it.
  await press(LANES_X + 4 * BAR + 20, LANES_Y + 4 * ROW + 7, SHIFT)
  await key('d', CTRL)
  await key('d', CTRL)
  await stored('three times four bars', p => p.clips.length === 40)
  await press(LANES_X + 20, LANES_Y + ROW + 7)
  for (const [bar, row] of [[1, 1], [2, 1], [3, 1], [0, 3], [4, 3]]) await press(LANES_X + BAR * bar + 20, LANES_Y + ROW * row + 7, SHIFT)
  await key('Delete')
  await stored('an intro and a verse', p => count(p, 'Synth') + count(p, 'Instrument 2') === 8 && count(p, 'Melody') === 1)
}

async function mix() {
  // The bass joins a group, a send takes the melody to a reverb.
  await click('Instrument 2 menu')
  await click('Group')
  await click('Add a return')
  await click('Mixer')
  await click('Add an effect to Return 1')
  await click('Reverb')
  await click('Close the effects')
  // The return has the name of its first effect now.
  const send = await box('Melody to Reverb')
  await drag(send.x + 2, send.y + send.h / 2, send.x + send.w / 2, send.y + send.h / 2)
  await click('Add an effect to Drum machine')
  await click('Compressor')
  await click('Close the effects')
  const project = await stored('a group, a send and two effects', p =>
    p.tracks.some(t => t.kind === 1) && p.tracks.some(t => t.sends.length === 1) && p.tracks.filter(t => t.effects.length === 1).length === 2)
  const reverb = project.tracks.find(t => t.kind === 2).effects[0]
  assert.equal(reverb.params.at(-1), 100, 'Expected only the effect on a return')
  await click('Mixer')
}

async function play() {
  // A click on a message leaves the focus nowhere. The search must still take what is typed.
  await page.run('document.activeElement.blur()')
  await key('k', CTRL)
  await until('the search', () => page.run('document.activeElement.ariaLabel === "Find a command, track, clip or audio file"'))
  await key('Escape')
  await key('Home')
  await key(' ')
  await click('Pause (Space)')
}

/** Clicks a control and returns the file that it downloads. */
async function download(work, name) {
  const before = page.downloads.length
  await work()
  const id = await until('a download', () => page.downloads[before])
  const path = join(page.profile, name)
  await rename(join(page.profile, id), path)
  return path
}

async function startOver() {
  await click('Project menu')
  await click('New project')
  await box('Load the demo song')
  await until('the new song', () => page.run("!document.querySelector('#hold[open]')"))
}

async function saveAndOpen() {
  const before = await stored('the finished song', () => true)
  const path = await download(() => key('s', CTRL), 'Song.bloodline')
  await startOver()
  await page.drop(path, 700, 300)
  await box('Drum machine menu')
  const after = await stored('the opened song', p => p.tracks.length === before.tracks.length)
  const outline = p => [p.tracks.map(t => [t.name, t.kind, t.gain, t.effects.length]), p.clips.map(c => [c.name, c.start, c.dur])]
  assert.deepEqual(outline(after), outline(before), 'Expected the same song after opening it')
}

async function exported(name, choices = []) {
  // The switch More shows the choices. It stays on for the next export.
  const path = await download(async () => {
    await click('Export…')
    if (choices.length) {
      await box('More')
      if (!(await page.run(`[...document.querySelectorAll('button, input')].some(e => (e.ariaLabel || e.textContent.trim()) === ${JSON.stringify(choices[0])})`))) await click('More')
    }
    for (const choice of [...choices, 'Export']) await click(choice)
  }, name)
  await click('Close')
  await dismiss()
  return readFile(path)
}

async function exportMix() {
  const wav = await exported('Song.wav')
  assert.equal(wav.toString('latin1', 0, 4), 'RIFF')
  const rate = wav.readUInt32LE(24)
  const start = wav.indexOf('data', 36) + 8
  const frames = wav.readUInt32LE(start - 4) / 6
  // Twelve bars at 120 BPM, and what still rings after them.
  assert(frames >= 24 * rate && frames < 40 * rate, `Expected 24 seconds or a little more, got ${frames / rate}`)
  for (let bar = 0; bar < 12; bar++) {
    let peak = 0
    for (let i = bar * 2 * rate; i < (bar + 1) * 2 * rate; i++) peak = Math.max(peak, Math.abs(wav.readIntLE(start + 6 * i, 3)))
    assert(peak > 1 << 16, `Expected sound in bar ${bar + 1}`)
  }
}

async function loadAgain() {
  await page.run('window.beforeReload = true')
  await page.reload()
  await until('the page after a reload', () => page.run('!window.beforeReload'))
}

/** A reload keeps the song and the settings that nobody has changed. */
async function reload() {
  await loadAgain()
  await box('Drum machine menu')
  assert.equal(await page.run(`JSON.parse(localStorage.getItem('bloodline-settings')).carryLanes`), true, 'Expected automation to go along with clips still')
}

/** All songs go into one file and come back beside themselves, with the same sound. */
async function backUp() {
  const panel = (work) => until(`the backup panel with ${work.slice(0, 200)}`, () => page.run(`(() => { const panel = document.getElementById('backup'); return panel && (${work}) })()`))
  const button = (label) => panel(`[...panel.querySelectorAll('button')].some(b => b.textContent === '${label}' && !b.disabled && (b.click(), true))`)
  const says = (text) => panel(`panel.querySelector('[data-status]').textContent.includes('${text}')`)
  const songs = () => page.run(`(async () => {
    const { openStore } = await import('./store.js')
    const { createFlacStorage } = await import('./flac-storage.js')
    const { loadEngine } = await import('./audio.js')
    const store = await openStore(() => {}, Date.now, undefined, { flac: createFlacStorage(loadEngine) })
    const found = []
    for (const { id } of await store.songs()) {
      const { json, samples, missing } = await store.wholeSong(id)
      const parts = [json, ...[...samples.values()].flatMap(({ channels }) => channels)]
      const sums = await Promise.all(parts.map(async (part) => new Uint32Array(await crypto.subtle.digest('SHA-256', part)).join()))
      found.push([missing, samples.size, ...sums].join(' '))
    }
    return found.sort()
  })()`)
  const before = await songs()
  // Nobody could press the buttons of a save dialog here.
  await page.run('delete window.showSaveFilePicker')
  await click('Project menu')
  await click('Project')
  await click('Back up all songs…')
  const file = await download(() => button('Back up'), 'All.bloodbackup')
  await says(`Backed up ${before.length} of ${before.length} songs`)
  await button('Close')
  await page.drop(file, 700, 300)
  await panel(`panel.querySelectorAll('li').length === ${before.length} && [...panel.querySelectorAll('li input')].every(box => box.checked || (box.click(), true))`)
  await button('Bring back')
  await says(`Brought back ${before.length} of ${before.length} songs`)
  await button('Close')
  assert.deepEqual(await songs(), [...before, ...before].sort(), 'Expected every song twice')
}

/** Nothing can be changed while the demo song is being made, so nothing is lost with it. After Cancel the song before is free again. */
async function keepLateWork() {
  await startOver()
  await click('Load the demo song')
  await key('t', ALT | SHIFT)
  await key('Escape')
  await until('the song before', () => page.run("!document.querySelector('#hold[open]')"))
  await key('t', ALT | SHIFT)
  await stored('the track added after Cancel', p => p.name !== 'Demo song' && p.tracks.length === 1)
  await key('z', CTRL)
  await click('Load the demo song')
  await key('t', ALT | SHIFT)
  await stored('the demo song', p => p.name === 'Demo song' && p.tracks.length === 4)
  await click('Drums')
  await click('Play preview')
  await box('Stop preview')
}

/** A song of an older version, opened before there was any sound. Its file lacks the stretched audio, which is made again. */
async function openOldSong() {
  await startOver()
  await loadAgain()
  await box('Project menu')
  await page.drop(fileURLToPath(new URL('old_songs/17.bloodline', import.meta.url)), 700, 300)
  await stored('the old song', p => p.tracks.some(t => t.name === 'Stretched'))
  // The file comes after the audio has been read from storage, and by then a complaint about that shows.
  await download(() => key('s', CTRL), 'Old.bloodline')
}

/** An SF3 file, whose recording only a browser can decode. */
async function openCompressed() {
  await startOver()
  await box('Load the demo song')
  await page.drop(fileURLToPath(new URL('tone.sf3', import.meta.url)), 700, 300)
  const p = await stored('the compressed instrument', p => p.tracks[0]?.instrument?.samples.length === 1)
  assert(p.tracks[0].instrument.params.includes(0.45), 'Expected the end of the loop, in seconds, near the end of the recording')
}

/** Another kind of song: from a template, with what the first one does not use. */
async function secondSong() {
  await click('Project menu')
  await click('New project')
  await click('Song')
  await stored('the template', p => p.tracks.length === 7 && p.markers.length === 0)
}

async function drumSteps() {
  await click('Drums menu')
  await key('Escape')
  await click('Project menu')
  await click('Play and write')
  await click('Drum steps')
  for (const step of [1, 5, 9, 13]) await click(`Kick step ${step} · 0%`)
  await click('Add to song')
  await click('Close')
  await stored('the drum steps', p => p.clips.some(c => c.name === 'Drum steps' && c.start === 0))
}

async function follow() {
  await click('Effects of Bass')
  await click('+ Add')
  await click('Compressor')
  await click('Sidechain track')
  await click('Drums')
  await stored('a bass that ducks under the drums', p => {
    const [drums, bass] = ['Drums', 'Bass'].map(name => p.tracks.find(t => t.name === name))
    return bass.effects[0]?.key === drums.id
  })
  await click('Close the effects')
}

async function writePan() {
  await key('Home')
  await click('Write')
  await click('Play (Space)')
  const { x, y, w, h } = await box('Keys pan')
  await page.down(x + w / 2, y + h - 6)
  for (const at of [0.7, 0.9, 0.6, 0.2]) {
    await page.move(x + w * at, y + h - 6)
    await delay(250)
  }
  await page.up(x + w / 5, y + h - 6)
  await click('Pause (Space)')
  await click('Write')
  await stored('a pan that moves', p => p.tracks.find(t => t.name === 'Keys').lanes[0]?.points.length > 3)
}

async function captureCells() {
  const lane = await box('Bass menu')
  // On the name strip of the first bass clip, in bars 5 to 8.
  await press(LANES_X + 300, lane.y + 2)
  await key('F10', SHIFT)
  await click('Edit')
  await click('Copy to launcher')
  await key('Home')
  await key('g')
  await click('Capture')
  // Go of the first row, which plays the bass from the next bar on.
  await press(330, 136)
  await delay(4500)
  await click('Capture')
  await click('Add to song')
  await stored('the bass of the launcher in the song', p => count(p, 'Bass') === 4)
  await click('Stop and return to the start marker')
  await key('g')
}

async function freeze() {
  await click('Keys menu')
  await click('Freeze and flatten')
  await click('Freeze')
  await stored('a frozen track', p => p.tracks.find(t => t.name === 'Keys').frozen)
}

async function sameSound() {
  const before = await exported('Before.wav')
  const path = await download(() => key('s', CTRL), 'Second.bloodline')
  await startOver()
  await page.drop(path, 700, 300)
  await box('Keys menu')
  await stored('the second song', p => p.tracks.find(t => t.name === 'Keys')?.frozen)
  const after = await exported('After.wav')
  assert(before.length > 1e6 && before.equals(after), 'Expected the same sound after saving and opening')
}

/** The third song comes from Ableton Live: a made-up set with 21 tracks, dropped as the folder of its project. */
// The whole song is in view after an import, and a bar is this wide.
const SET_BAR = 59.2

async function importSet() {
  const folder = await outside(() => writeLiveSong(page.profile))
  await startOver()
  await page.drop(folder, 700, 300)
  // It has all its recordings beside it. With one missing, this button has another name.
  await click('Import')
  const p = await stored('the set', p => p.tracks.length === 29)
  assert.deepEqual(p.markers.map(m => m.name), ['Intro', 'Verse', 'Hook'], 'Expected the locators as the parts of the song')
  assert.equal(p.rows.length, 3, 'Expected the scenes as rows of the launcher')
  await click('Close')
}

// A scene from bar 10 on. The tempo changes in bar 11, while its notes and loops play.
async function launchSet() {
  await press(LANES_X + SET_BAR * 9 + 2, LANES_Y - 8)
  await key('g')
  await press(330, 184)
  await delay(4500)
  await click('Stop and return to the start marker')
  await key('g')
}

async function changeSet() {
  // A loop that follows the tempo goes to where the tempo changes, and stays in one piece.
  const { y } = await box('Congas menu')
  const [from, to] = [14, 16].map(bar => LANES_X + SET_BAR * (bar - 1) + 20)
  await drag(from, y + 2, to, y + 2)
  await stored('a loop over the change of tempo', p => count(p, 'Congas') === 8 && p.clips.some(c => c.tempo && p.tracks.find(t => t.id === c.track).name === 'Congas'
    && p.bpm.some(({ beat }) => c.start < beat - 0.01 && c.start + c.dur * c.tempo / 60 > beat + 0.01)))
  // A pad without a sound gets one.
  await click('Instrument of Kit')
  await click('Pad 3')
  await click('Choose file')
  await click('snare')
  await stored('a sound on a silent pad', p => p.tracks.some(t => t.name === 'Kit' && t.instrument?.params[2 * 13 + 6] === 0.7))
  // Another hit in the fill, in bar 10.
  await click('Close the instrument')
  const kit = await box('Instrument of Kit')
  // A long paint between presses can use up the double-click interval.
  await press(LANES_X + SET_BAR * 9 + 20, kit.y - 10, 0, slow ? 1 : 2)
  if (slow) await click('Edit notes')
  const notes = await grid()
  let before
  await stored('the notes', (p, notes) => (before = notes))
  await click('Draw')
  await press(notes.x + notes.w * 0.2, notes.y + notes.h / 2)
  await stored('another note', (p, notes) => notes === before + 1)
  await click('Close the notes')
  // The launcher has clips for the drums, which would not play on a frozen track.
  await click('Claps menu')
  await click('Freeze and flatten')
  await click('Freeze')
  await stored('a frozen track', p => p.tracks.some(t => t.name === 'Claps' && t.frozen))
}

async function recordOver() {
  await press(LANES_X + SET_BAR * 10 + 2, LANES_Y - 8)
  // A bar of count-in comes first.
  await record('Track 30', 4000)
}

/** The imported song sounds the same once it is saved and opened again. Its parts come out one by one. */
async function sameSet() {
  const before = await exported('Before set.wav')
  const path = await download(() => key('s', CTRL), 'Set.bloodline')
  const parts = await exported('Set.zip', ['Every track on its own', 'Loop'])
  assert(parts.includes('Verse.wav') && parts.includes('Bells.wav') && parts.length > 1e6, 'Expected a file for every track')
  await startOver()
  await page.drop(path, 700, 300)
  await box('Top Loop menu')
  await stored('the set again', p => p.tracks.length === 30)
  const after = await exported('After set.wav', ['Whole mix', 'Whole song'])
  assert(before.length > 1e6 && before.equals(after), 'Expected the same sound after saving and opening')
}

let step
try {
  await page.allowDownloads(page.profile)
  // These gestures draw notes in the lanes behind the floating instrument. An app that is open would write its own settings over this.
  const panels = "if (window === top) localStorage.setItem('bloodline-settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('bloodline-settings')), autoWindows: false }))"
  if (firefox) {
    await page.run(`(() => { ${panels} })()`)
    // Not by a script: one that leaves its page gets no answer now and then.
    await page.go(url)
  } else {
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: panels })
    if (!slow) await page.send('Page.navigate', { url })
  }
  const steps = {
    first: [writeParts, melody, recordTake, arrange, mix, play, saveAndOpen, exportMix, reload, backUp, keepLateWork, openOldSong, openCompressed],
    second: [secondSong, drumSteps, follow, writePan, captureCells, freeze, sameSound],
    third: [importSet, launchSet, changeSet, recordOver, sameSet],
  }
  let route = song ? steps[song] : SONGS.flatMap((name) => steps[name])
  if (slow) route = await slow.prepare(page, url, () => box('Project menu'), route)
  for (step of route) {
    if (slow) await slow.measure(page, step)
    else await step()
    console.log('Passed:', step.name)
  }
} catch (error) {
  await mkdir(output, { recursive: true })
  console.error(`${step?.name}: ${error.message}. See ${output}`)
  if (song) console.error(`Repeat it with: node tools/song_check.mjs --song ${song}`)
  console.error(page.log.slice(-15).join('\n'))
  process.exitCode = 1
  await writeFile(join(output, 'failure.log'), page.log.join('\n'))
  // A page that has frozen gives no picture.
  const picture = await page.picture().catch(() => null)
  if (picture) await writeFile(join(output, 'failure.png'), picture)
} finally {
  await page.close()
  server.close()
  server.closeAllConnections()
}
