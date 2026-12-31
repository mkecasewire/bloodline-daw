// One short way through each feature of the whole app, in every browser: what people do, and what is stored of it.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { unzip } from '../../web/reaper.js'
import { RATE, expect, test, wav } from './page.mjs'

test.use({ viewport: { width: 1440, height: 900 } })

/** Runs in the page before the app: a microphone that hums, and no folder dialog of Chromium's own, which no test can answer. */
function standIns() {
  delete globalThis.showDirectoryPicker
  const contexts = []
  globalThis.AudioContext = class extends AudioContext {
    constructor(...args) {
      super(...args)
      contexts.push(this)
    }
  }
  const { mediaDevices } = navigator
  // Firefox can run this script in a blank document before opening the app.
  if (!mediaDevices) return
  mediaDevices.enumerateDevices = async () => [
    { kind: 'audioinput', deviceId: 'm', label: 'Microphone' },
    { kind: 'audiooutput', deviceId: 'default', label: 'Speakers' },
  ]
  mediaDevices.getUserMedia = async () => {
    const tone = new OscillatorNode(contexts.at(-1))
    const out = new MediaStreamAudioDestinationNode(contexts.at(-1), { channelCount: 1 })
    tone.connect(out)
    tone.start()
    return out.stream
  }
}

let folder
test.beforeEach(async ({ page }) => {
  folder = mkdtempSync(join(tmpdir(), 'bloodline-features-'))
  await page.addInitScript(standIns)
  await page.goto('/')
  await control(page, 'Play (Space)').waitFor({ state: 'attached' })
})
test.afterEach(async ({ page }) => {
  rmSync(folder, { recursive: true, force: true })
  await expect(page.locator('#error')).toHaveText('')
})

const control = (page, name) => page.getByRole('button', { name, exact: true }).first()
const press = (page, name) => control(page, name).click({ force: true })

/** Finds a command by its name, as people do. */
async function command(page, name) {
  await page.keyboard.press('Control+k')
  const search = page.getByRole('textbox', { name: 'Find a command, track, clip or audio file' })
  await expect(search).toBeFocused()
  await search.fill(name)
  await expect(control(page, name)).toBeAttached()
  await page.keyboard.press('Enter')
}

/** Does something that asks for a file, and answers with `files`. */
async function choose(page, act, files) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), act()])
  await chooser.setFiles(files)
}

/** Waits until `check` gives something for the project in the browser's storage, and returns it. */
async function stored(page, check, song = 'current') {
  let found
  await expect.poll(async () => {
    const project = await page.evaluate(async (song) => {
      const db = await new Promise((resolve, reject) => Object.assign(indexedDB.open('bloodline'), { onsuccess: ({ target }) => resolve(target.result), onerror: reject }))
      const bytes = await new Promise((resolve) => (db.transaction('project').objectStore('project').get(song).onsuccess = ({ target }) => resolve(target.result)))
      db.close()
      return bytes && JSON.parse(new TextDecoder().decode(bytes)).project
    }, song)
    return !!(found = project && check(project))
  }).toBe(true)
  return found
}

/** Writes a folder with sounds in it and returns its path. */
function sounds(name, files) {
  for (const [path, seconds] of Object.entries(files)) {
    const file = join(folder, name, path)
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, wav(seconds))
  }
  return join(folder, name)
}

const v = (name, value) => `<${name} Value="${value}" />`

test('a Live set comes in with the audio of its folder', async ({ page }) => {
  const project = sounds('Old Project', { 'Samples/Hum.wav': 2, 'Samples/Other.wav': 1 })
  const hum = `<FileRef>${v('Path', 'D:/Old Project/Samples/Hum.wav')}${v('OriginalFileSize', 44 + 4 * RATE)}</FileRef>`
  const clip = `<AudioClip>${v('CurrentStart', 4)}${v('CurrentEnd', 8)}<Loop>${v('LoopStart', 0)}${v('LoopEnd', 2)}${v('LoopOn', false)}</Loop>${v('Name', 'Hum')}${v('IsWarped', false)}<SampleRef>${hum}${v('DefaultDuration', 2 * RATE)}${v('DefaultSampleRate', RATE)}</SampleRef></AudioClip>`
  const set = `<Ableton><LiveSet><Tracks><AudioTrack Id="9"><Name>${v('UserName', 'Humming')}</Name><DeviceChain><MainSequencer><Sample><ArrangerAutomation><Events>${clip}</Events></ArrangerAutomation></Sample></MainSequencer></DeviceChain></AudioTrack></Tracks></LiveSet></Ableton>`
  await choose(page, () => command(page, 'Import from Ableton…'), { name: 'Old.als', mimeType: 'application/gzip', buffer: gzipSync(set) })
  await choose(page, () => press(page, 'Choose folder…'), project)
  await press(page, 'Import')
  const [track, one] = await stored(page, (p) => p.clips.length === 1 && [p.tracks[0], p.clips[0]])
  expect(track.name).toBe('Humming')
  expect([one.name, one.start]).toEqual(['Hum', 4])
})

test('a dropped folder brings its sounds, also from the folders in it', async ({ page }) => {
  // No test can drop a folder from the desktop, so the entries that the browser would give stand in for it.
  await page.evaluate((contents) => {
    const file = (name) => {
      const bytes = Uint8Array.from(atob(contents[name]), (c) => c.charCodeAt(0))
      return { isFile: true, name, file: (done) => done(new File([bytes], name)) }
    }
    const directory = (name, entries) => ({
      isDirectory: true,
      name,
      createReader: () => {
        const left = [...entries]
        return { readEntries: (done) => done(left.splice(0)) }
      },
    })
    const pack = directory('Pack', [file('Kick.wav'), directory('More', [file('Snare.wav')]), file('Read me.txt')])
    const transfer = { types: ['Files'], files: [], items: [{ kind: 'file', webkitGetAsEntry: () => pack }] }
    const event = new DragEvent('drop', { bubbles: true, cancelable: true, clientX: 700, clientY: 300 })
    Object.defineProperty(event, 'dataTransfer', { value: transfer })
    document.elementFromPoint(700, 300).dispatchEvent(event)
  }, { 'Kick.wav': wav(1).toString('base64'), 'Snare.wav': wav(2).toString('base64'), 'Read me.txt': btoa('Hello') })
  await expect(control(page, 'Kick')).toBeAttached()
  await expect(control(page, 'Snare')).toBeAttached()
  // It says which file is no sound, and nothing else.
  await expect(page.locator('#error')).toHaveText('Imported 2 files.\nPack/Read me.txt was skipped: not audio or video.')
  await press(page, 'Dismiss')
})

test('shortcuts still work after a right-click on Dismiss', async ({ page }) => {
  await choose(page, () => press(page, 'Import audio'), { name: 'Read me.txt', mimeType: 'text/plain', buffer: Buffer.from('Hello') })
  await expect(page.locator('#error')).not.toHaveText('')
  await page.locator('#dismiss').click({ button: 'right' })
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('textbox', { name: 'Find a command, track, clip or audio file' })).toBeFocused()
  await page.keyboard.press('Escape')
  await press(page, 'Dismiss')
})

test('recording round a loop gives takes to choose from', async ({ page }) => {
  await choose(page, () => press(page, 'Import audio'), { name: 'Bar.wav', mimeType: 'audio/wav', buffer: wav(1) })
  await stored(page, (p) => p.clips.length === 1)
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Control+l')
  await press(page, 'Audio track')
  await press(page, 'Arm Track 2 for recording')
  await expect(control(page, 'Measure delay')).toBeAttached()
  await press(page, 'Off')
  await press(page, 'Start recording')
  await page.waitForTimeout(3500)
  await press(page, 'Stop recording')
  const { takes } = await stored(page, (p) => p.clips.find((c) => c.takes))
  expect(takes.count).toBeGreaterThanOrEqual(3)
  await command(page, 'Show or hide takes')
  await press(page, 'Listen to take 1 of Track 2')
})

test('Room takes a recording of a room', async ({ page }) => {
  await choose(page, () => press(page, 'Import audio'), { name: 'Hall.wav', mimeType: 'audio/wav', buffer: wav(1) })
  const { id, name } = await stored(page, (p) => p.clips.length === 1 && p.tracks[0] && { id: p.clips[0].sample, name: p.tracks[0].name })
  await press(page, `Effects of ${name}`)
  await press(page, '+ Add')
  await press(page, 'Space and voice')
  await press(page, 'Room')
  await press(page, 'Choose recording')
  await page.getByRole('button', { name: 'Hall', exact: true }).last().click({ force: true })
  await stored(page, (p) => p.tracks[0].effects.some((e) => e.samples?.includes(id)))
  await press(page, 'Play (Space)')
  await expect(control(page, 'Pause (Space)')).toBeAttached()
})

test('a cell of notes in the launcher is written and launched', async ({ page }) => {
  await press(page, 'Instrument track')
  await press(page, 'Synth')
  await page.keyboard.press('Escape')
  await command(page, 'Clip launcher or arrangement')
  await command(page, 'Launcher: Add row')
  await page.mouse.click(420, 135)
  await command(page, 'Launcher: New notes in the cell')
  await stored(page, (p) => p.cells?.length === 1)
  await command(page, 'Launcher: Launch the cell')
  await expect(control(page, 'Pause (Space)')).toBeAttached()
})

test('the theme and the size are there again after a reload', async ({ page }) => {
  await command(page, 'Preferences: Appearance')
  await press(page, 'Dark')
  await press(page, '120%')
  const looks = () => page.evaluate(() => [getComputedStyle(document.body).backgroundColor, document.querySelector('[aria-label="Import audio"]').getBoundingClientRect().height])
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  const before = await looks()
  await page.reload()
  await control(page, 'Play (Space)').waitFor({ state: 'attached' })
  await expect.poll(looks).toEqual(before)
  await command(page, 'Preferences: Appearance')
  await expect(control(page, 'Dark')).toHaveAttribute('aria-pressed', 'true')
  await expect(control(page, '120%')).toHaveAttribute('aria-pressed', 'true')
})

test('a project file is saved, and opens as the same song', async ({ page }) => {
  await choose(page, () => press(page, 'Import audio'), ['One', 'Two'].map((name, i) => ({ name: `${name}.wav`, mimeType: 'audio/wav', buffer: wav(1 + i) })))
  const outline = (p) => [p.tracks.map((t) => [t.name, t.gain, t.pan]), p.clips.map((c) => [c.name, c.start, c.dur])]
  const before = await stored(page, (p) => p.clips.length === 2 && outline(p))
  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')])
  expect(download.suggestedFilename()).toMatch(/\.bloodline$/)
  const file = { name: 'Song.bloodline', mimeType: 'application/zip', buffer: readFileSync(await download.path()) }
  await command(page, 'New project')
  // An empty song is only stored once something is in it.
  await expect(page.getByRole('button', { name: 'One menu', exact: true })).toHaveCount(0)
  await choose(page, () => page.keyboard.press('Control+o'), file)
  expect(await stored(page, (p) => p.clips.length === 2 && outline(p), 'current:2')).toEqual(before)
})

test('What is new opens the guide at its page', async ({ page }) => {
  await command(page, 'What is new')
  await expect(page.getByRole('heading', { name: 'What is new' })).toBeVisible()
  // More than one entry may lead there.
  await page.getByRole('button', { name: 'Preferences: Appearance' }).first().click()
  await expect(control(page, 'High contrast')).toBeAttached()
})

test('a DAWproject file takes the sound along, and opens as a new song', async ({ page }) => {
  await choose(page, () => command(page, 'Import audio'), { name: 'Hum.wav', mimeType: 'audio/wav', buffer: wav(2) })
  await stored(page, (p) => p.clips.length === 1)
  await command(page, 'Export song or tracks as WAV…')
  await press(page, 'DAWproject')
  const path = join(folder, 'song.dawproject')
  const [download] = await Promise.all([page.waitForEvent('download'), press(page, 'Export')])
  await download.saveAs(path)
  await page.keyboard.press('Escape')
  await choose(page, () => command(page, 'Import DAWproject…'), path)
  await press(page, 'Import')
  const [before, after] = [await stored(page, (p) => p), await stored(page, (p) => p.clips.length === 1 && p, 'current:2')]
  expect(after.clips.map((c) => [c.start, c.dur])).toEqual(before.clips.map((c) => [c.start, c.dur]))
})

test('a sampled copy keeps the synth and puts its recordings below it', async ({ page }) => {
  await press(page, 'Add instrument track')
  await command(page, 'Make a sampled copy of the instrument…')
  await press(page, 'Record every 6 semitones')
  await press(page, 'Velocities 1 velocities')
  await press(page, 'Make the copy')
  const [original, copy] = await stored(page, (p) => p.tracks.length === 2 && p.tracks)
  expect(original.mute).toBe(true)
  expect(copy.name).toBe(original.name + ' (sampled)')
  expect(copy.instrument.samples.length).toBeGreaterThan(0)
  await page.keyboard.press('Control+z')
  await stored(page, (p) => p.tracks.length === 1 && !p.tracks[0].mute)
})

test('Ctrl plus and minus zoom the clip without resizing the browser page', async ({ page }) => {
  await choose(page, () => press(page, 'Import audio'), { name: 'Bar.wav', mimeType: 'audio/wav', buffer: wav(2) })
  const clip = page.getByRole('button', { name: /, audio clip on / }).first()
  const width = async () => (await clip.boundingBox()).width
  const viewport = () => page.evaluate(() => [innerWidth, devicePixelRatio])
  const before = await width()
  const size = await viewport()
  await page.keyboard.press('Control+Shift++')
  await expect.poll(width).toBeGreaterThan(before)
  expect(await viewport()).toEqual(size)
  const wide = await width()
  await page.keyboard.press('Control+-')
  await expect.poll(width).toBeLessThan(wide)
  expect(await viewport()).toEqual(size)
})

test('dropping two recordings makes one instrument instead of arrangement clips', async ({ page }) => {
  await command(page, 'New instrument from recordings…')
  await expect(control(page, 'Choose file…')).toBeAttached()
  await page.evaluate((sounds) => {
    const dataTransfer = new DataTransfer()
    for (const [name, data] of Object.entries(sounds)) {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
      dataTransfer.items.add(new File([bytes], name, { type: 'audio/wav' }))
    }
    const event = new DragEvent('drop', { bubbles: true, cancelable: true, clientX: 700, clientY: 300, dataTransfer })
    document.elementFromPoint(700, 300).dispatchEvent(event)
  }, {
    'Bell A4.wav': wav(0.25).toString('base64'),
    'Bell A3.wav': wav(0.25, 1, (i) => 0.25 * Math.sin((2 * Math.PI * 220 * i) / RATE)).toString('base64'),
  })
  const project = await stored(page, (p) => p.tracks[0]?.instrument?.samples?.length && p)
  expect(project.clips).toHaveLength(0)
  expect(project.tracks).toHaveLength(1)
  expect(new Set(project.tracks[0].instrument.samples).size).toBe(2)
})

test('an MP3 and the versions of a song hold its sound', async ({ page }) => {
  const tone = (hz) => wav(2, 1, (i) => 0.25 * Math.sin((2 * Math.PI * hz * i) / RATE))
  await choose(page, () => press(page, 'Import audio'), [['Band', 440], ['Singer', 880]].map(([name, hz]) => ({ name: `${name}.wav`, mimeType: 'audio/wav', buffer: tone(hz) })))
  await stored(page, (p) => p.clips.length === 2)
  /** The level of both tones in a file, in dB, as this browser decodes it. */
  const levels = (file) => page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    const audio = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(bytes.buffer)
    // Half a second, in which both tones have whole waves.
    const side = audio.getChannelData(0).subarray(24000, 48000)
    return [440, 880].map((hz) => {
      let [x, y] = [0, 0]
      side.forEach((value, i) => {
        x += value * Math.cos((2 * Math.PI * hz * i) / 48000)
        y += value * Math.sin((2 * Math.PI * hz * i) / 48000)
      })
      return 20 * Math.log10((2 * Math.hypot(x, y)) / side.length + 1e-9)
    })
  }, file.toString('base64'))
  const save = async (button) => {
    const [download] = await Promise.all([page.waitForEvent('download'), press(page, button)])
    return [download.suggestedFilename(), readFileSync(await download.path())]
  }

  await command(page, 'Export song or tracks as WAV…')
  await press(page, 'MP3')
  const [name, mp3] = await save('Export')
  expect(name).toMatch(/\.mp3$/)
  const whole = await levels(mp3)
  expect(Math.min(...whole)).toBeGreaterThan(-25)

  await press(page, 'Versions…')
  await press(page, 'Lead voice: Singer')
  await expect(control(page, 'Instrumental')).toBeEnabled()
  for (const version of ['Complete', 'Instrumental', 'Voices only']) {
    if ((await control(page, version).getAttribute('aria-pressed')) !== 'true') await press(page, version)
  }
  const [zipped, zip] = await save('Export versions')
  expect(zipped).toMatch(/\.zip$/)
  const files = await unzip(new Blob([zip]))
  const version = async (part) => levels(Buffer.from(await files.find((file) => file.name.includes(part)).arrayBuffer()))
  const [music, voice] = [await version('Instrumental'), await version('Voices only')]
  expect(files).toHaveLength(3)
  // Each has its own tone as loud as the song, and nothing of the other.
  expect(Math.abs(music[0] - whole[0])).toBeLessThan(0.5)
  expect(music[1]).toBeLessThan(-60)
  expect(Math.abs(voice[1] - whole[1])).toBeLessThan(0.5)
  expect(voice[0]).toBeLessThan(-60)
})

/** Puts an ear on what goes to the speakers: `ear(from, to)` gives the loudest tone between two frequencies, in Hz, and its level in dB. */
function listen() {
  const { connect } = AudioNode.prototype
  let tap
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode && to.context instanceof AudioContext) {
      tap = new AnalyserNode(to.context, { fftSize: 16384, smoothingTimeConstant: 0 })
      connect.call(this, tap)
    }
    return connect.call(this, to, ...rest)
  }
  globalThis.ear = (from, to) => {
    if (!tap) return { hz: 0, level: -Infinity }
    const bins = new Float32Array(tap.frequencyBinCount)
    tap.getFloatFrequencyData(bins)
    const width = tap.context.sampleRate / tap.fftSize
    let best = Math.ceil(from / width)
    for (let i = best; i * width < to; i++) if (bins[i] > bins[best]) best = i
    return { hz: best * width, level: bins[best] }
  }
}

test('Bloodsynth sounds while a key is held, and a slide on the surface bends its note', async ({ page }) => {
  await page.addInitScript(listen)
  await page.reload()
  await press(page, 'Instrument track')
  await press(page, 'Synth')
  await press(page, 'Bloodsynth')
  await press(page, 'Winds')
  await press(page, 'Keyboard: play an instrument')
  await expect(control(page, 'Surface')).toBeAttached()
  // The strongest tone around C4, or 0 while it is quiet.
  const tone = () => page.evaluate(() => { const { hz, level } = ear(240, 320); return level > -70 ? Math.round(hz) : 0 })
  const [C, D] = [262, 294]
  await page.keyboard.down('a')
  await expect.poll(async () => Math.abs((await tone()) - C)).toBeLessThan(5)
  await page.keyboard.up('a')
  await expect.poll(tone).toBe(0)

  await press(page, 'Surface')
  // The rows of keys lie above the button, and C4 begins the third key of the middle one.
  const { x, y } = await control(page, 'Octave down').boundingBox()
  await page.mouse.move(x + 117, y - 135)
  await page.mouse.down()
  await expect.poll(async () => Math.abs((await tone()) - C)).toBeLessThan(5)
  await page.mouse.move(x + 117 + 93, y - 135, { steps: 10 })
  await expect.poll(async () => Math.abs((await tone()) - D)).toBeLessThan(5)
  await page.mouse.up()
  await expect.poll(tone).toBe(0)
})

test('the keys of FL Studio work, also those that a browser uses, and stay after a reload', async ({ page }) => {
  await choose(page, () => press(page, 'Import audio'), { name: 'Bar.wav', mimeType: 'audio/wav', buffer: wav(1) })
  await stored(page, (p) => p.clips.length === 1)
  await command(page, 'Preferences: Keyboard')
  await press(page, 'Start from the keys of…')
  await press(page, 'FL Studio')
  await press(page, 'Use these keys')
  await page.keyboard.press('Escape')
  await expect(control(page, 'Use these keys')).toHaveCount(0)
  await page.keyboard.press('Control+a')
  // Firefox opens its bookmarks with these.
  await page.keyboard.press('Control+b')
  await stored(page, (p) => p.clips.length === 2)
  await page.reload()
  await control(page, 'Play (Space)').waitFor({ state: 'attached' })
  await expect(control(page, 'Metronome')).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Control+m')
  await expect(control(page, 'Metronome')).toHaveAttribute('aria-pressed', 'true')
})
