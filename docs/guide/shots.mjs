// From the repository root, with Playwright installed outside the project:
//   npm install --prefix ../guide-tools playwright
//   ../guide-tools/node_modules/.bin/playwright install chromium
//   node tools/build.mjs
//   NODE_PATH=../guide-tools/node_modules node docs/guide/shots.mjs
// Set CHROMIUM to use an existing Chromium executable instead.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile, readdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { serve } from '../../tools/serve.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--disable-gpu', '--use-fake-device-for-media-stream'] })
// A recording made up from a function of time, as a mono WAV file.
function wave(name, seconds, sound) {
  const rate = 22050
  const samples = Int16Array.from({ length: seconds * rate }, (_, i) => 32000 * sound(i / rate))
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + samples.byteLength, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(samples.byteLength, 40)
  return { name: name + '.wav', mimeType: 'audio/wav', buffer: Buffer.concat([head, Buffer.from(samples.buffer)]) }
}

const server = serve(fileURLToPath(new URL('../../dist/', import.meta.url)))
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const settings = {
    viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1,
    colorScheme: 'light', locale: 'en-US', hasTouch: true,
  }
  let page = await browser.newPage(settings)
  const button = name => page.getByRole('button', { name, exact: true })
  // The canvas processes pointer events on the next animation frame.
  const frame = () => page.evaluate(() => new Promise(done => {
    requestAnimationFrame(() => requestAnimationFrame(() => done()))
  }))
  async function click(name) {
    const { x, y, width, height } = await button(name).boundingBox()
    await page.mouse.click(x + width / 2, y + height / 2, { delay: 50 })
    await frame()
  }
  async function press(key) {
    await page.keyboard.press(key)
    await frame()
  }
  // What the control does follows its value.
  const startsAt = async place => assert.equal((await button('Start').getAttribute('aria-description')).split('. ')[0], place)
  const pictures = new Set()
  // Draw on a separate layer. The app paints its controls on a canvas, but exposes
  // their bounds to screen readers. Follow the named control when the layout changes.
  async function shot(name, target, clip) {
    const box = typeof target === 'string' ? await button(target).boundingBox() : target
    assert(box, name)
    const { x, y, width, height } = box
    assert(x >= clip.x && x + width <= clip.x + clip.width &&
      y >= clip.y && y + height <= clip.y + clip.height, name + ': control outside picture')
    assert.equal(await page.locator('#error').textContent(), '')
    const ring = await page.evaluateHandle(({ x, y, width, height }) => {
      const mark = document.createElement('div')
      mark.style.cssText = `position: fixed; z-index: 9999; pointer-events: none;
        left: ${x}px; top: ${y}px; width: ${width}px; height: ${height}px;
        border-radius: 5px; box-shadow: 0 0 0 1px white, 0 0 0 4px #b3174d, 0 0 0 5px white`
      document.body.append(mark)
      return mark
    }, box)
    const png = await page.screenshot({ clip, path: fileURLToPath(new URL(name + '.png', import.meta.url)) })
    await ring.evaluate(mark => mark.remove())
    assert(png.length < 80000, name + ': picture must be under 80 KB')
    pictures.add(name + '.png')
  }

  await page.goto('http://127.0.0.1:' + server.address().port)
  await button('Load the demo song').waitFor({ state: 'attached' })
  await page.evaluate(() => document.fonts.ready)
  await shot('time', 'Tap', { x: 225, y: 0, width: 190, height: 42 })
  const tools = { x: 1120, y: 0, width: 320, height: 42 }
  await shot('launcher', 'Launch', tools)
  await shot('playing', 'Keyboard: play an instrument', tools)
  await shot('sound', 'Open preferences', tools)
  await shot('shortcuts', 'Keyboard shortcuts', tools)
  await click('Open preferences')
  const plugins = await button('Plugins').boundingBox()
  await shot('plugins', plugins, { x: plugins.x - 12, y: plugins.y - 144, width: 154, height: 230 })
  await press('Escape')
  await press('Control+k')
  await page.keyboard.type('tuning')
  await frame()
  await shot('tunings', 'Tuning of the song…', { x: 440, y: 70, width: 560, height: 94 })
  await press('Escape')

  // Songs that would take hours to record, for the ring of what takes space.
  await page.evaluate(() => {
    const MB = 1e6
    const song = (id, name, kinds) => ({ id, name, project: 0.4 * MB, steps: 0.3 * MB, recordings: 0, frozen: 0, unused: 0, stretched: 0, versions: 0, shared: 0, unnamed: 0, ...kinds })
    const songs = [song(1, 'Night drive', { recordings: 310 * MB, stretched: 40 * MB, shared: 64 * MB }), song(2, 'Paper boats', { recordings: 150 * MB, versions: 30 * MB, shared: 64 * MB }), song(3, 'Harbour', { recordings: 42 * MB })]
    const stringify = JSON.stringify
    JSON.stringify = (x, ...more) => stringify(x?.songs && 'library' in x ? { ...x, songs, shared: 64 * MB, plugins: 120 * MB, videos: 210 * MB, library: 88 * MB, temporary: 9 * MB } : x, ...more)
    navigator.storage.estimate = async () => ({ usage: 1100 * MB, quota: 8000 * MB })
  })
  await press('Control+k')
  await page.keyboard.type('Space: what the songs take')
  await frame()
  await press('Enter')
  const ring = page.getByRole('button', { name: /^What takes space/ })
  await ring.waitFor()
  await page.waitForTimeout(1500)
  const around = await ring.boundingBox()
  await shot('space', around, { x: around.x - 26, y: around.y - 50, width: 842, height: 350 })
  await press('Escape')

  async function openIdeas() {
    // Ideas uses the clock when its panel opens to choose the first pattern.
    // Give that click a fixed time and let the clock run from there afterwards.
    await page.evaluate(() => { performance.now = () => 60000 })
    await click('Ideas')
    await page.evaluate(() => {
      const now = Performance.prototype.now.bind(performance)
      const start = now()
      performance.now = () => 60000 + now() - start
    })
  }

  // Keep both names of a menu path in view.
  const menu = { x: 0, y: 0, width: 450, height: 340 }
  await click('Project menu')
  await click('Project')
  await shot('templates', 'New from template…', menu)
  await shot('storage', 'Songs…', menu)
  await click('Import')
  await shot('files', 'Import audio', { ...menu, height: 418 })
  await shot('ableton', 'Import from Ableton…', { ...menu, height: 418 })
  await shot('soundfonts', 'New instrument from recordings…', { ...menu, height: 418 })
  await click('Play and write')
  await shot('from-ableton', 'Clip launcher', { ...menu, height: 460 })
  await shot('chords', 'Chord track', { ...menu, height: 418 })
  await shot('ideas-menu', 'Ideas', { ...menu, height: 418 })
  await openIdeas()
  const listen = await button('Listen').boundingBox()
  await shot('ideas', listen, { x: listen.x - 16, y: listen.y - 408, width: 368, height: 444 })
  await click('Listen')
  await button('Stop').waitFor()
  await click('Stop')
  await click('Add to song')
  await button('Melody menu').waitFor()
  await click('Close the ideas')
  await press('Control+d')
  await press('w')
  await startsAt('5.1.1')
  await page.mouse.move(350, 42)
  await page.waitForTimeout(900) // Let the half-second autosave finish.
  const tracks = { x: 1186, y: 40, width: 254, height: 370 }
  await shot('automation', 'Automation', tracks)
  await shot('mixing', await page.getByRole('slider', { name: 'Drums volume' }).boundingBox(), tracks)
  await shot('instruments', 'Instrument of Bass', tracks)
  await shot('notes', 'Instrument track', tracks)
  await shot('recording', 'Audio track', tracks)
  const song = { x: 0, y: 0, width: 1440, height: 406 }
  const melody = await page.getByRole('button', { name: /note clip on Melody, bar 1 / }).boundingBox()
  const strip = { ...melody, height: 15 }
  await shot('arranged', strip, song)
  await shot('arrangement', strip, { x: 197, y: 220, width: 504, height: 150 })

  // The name strip in the first four bars of the Melody row.
  await page.mouse.click(strip.x + 100, strip.y + 8, { delay: 50 })
  await frame()
  await startsAt('1.1.1')
  await press('Delete')
  await press('Home')
  await page.mouse.move(350, 42)
  await page.waitForTimeout(900)
  await shot('ending', 'Play (Space)', song)
  await page.mouse.click(310, 105, { delay: 50 })
  await frame()
  await click('Project menu')
  await click('Finish and share')
  await shot('finish', 'Finish for release…', { ...menu, height: 440 })
  await click('Save and send')
  await shot('sharing', 'Send tracks…', { ...menu, height: 440 })
  await press('Escape')
  await press('Home')
  await press('Space')
  await button('Pause (Space)').waitFor()
  await press('Space')

  await click('Project menu')
  await click('Project')
  await click('Rename')
  await page.keyboard.type('First song')
  await press('Enter')
  await click('Project menu')
  const copy = page.waitForEvent('download')
  await click('Save and send')
  await click('Save a copy')
  assert.equal((await copy).suggestedFilename(), 'First song.bloodline')

  await click('Export…')
  await button('Export').waitFor()
  await page.mouse.move(350, 42)
  await frame()
  const save = await button('Export').boundingBox()
  await shot('export-formats', 'WAV', { x: save.x - 455, y: save.y - 484, width: 559, height: 524 })
  await shot('export', save, { x: save.x - 455, y: save.y - 78, width: 559, height: 118 })
  const download = page.waitForEvent('download')
  await click('Export')
  const mix = await download
  assert.equal(mix.suggestedFilename(), 'First song.wav')
  const wav = await readFile(await mix.path())
  assert.equal(wav.readUInt16LE(22), 2)
  assert.equal(wav.readUInt16LE(34), 24)
  // Eight bars, and the last notes ring out.
  const seconds = (wav.length - 44) / wav.readUInt32LE(28)
  assert(seconds >= 16 && seconds < 17)
  assert(wav.subarray(44).some(byte => byte !== 0))
  await press('Escape')
  await page.touchscreen.tap(350, 120)
  await frame()
  const edit = await button('Edit').boundingBox()
  await shot('touch', edit, { x: edit.x - 10, y: 862, width: 310, height: 38 })
  // Each evening starts in a browser without songs, and with the rows as they are for a mouse.
  async function fresh() {
    await page.close()
    page = await browser.newPage({ ...settings, hasTouch: false })
    await page.goto('http://127.0.0.1:' + server.address().port)
    await button('Load the demo song').waitFor({ state: 'attached' })
    await page.evaluate(() => document.fonts.ready)
  }
  // The window around one of its buttons, with some of the song beside it.
  const around = (box, left, top, right, bottom) => ({
    x: box.x - left, y: box.y - top, width: left + box.width + right, height: top + box.height + bottom,
  })
  const boxOf = async name => {
    await button(name).waitFor({ timeout: 60000 })
    return button(name).boundingBox()
  }

  async function command(name) {
    await press('Control+k')
    await page.keyboard.insertText(name)
    await frame()
    await click(name)
  }

  await fresh()
  const choose = page.waitForEvent('filechooser')
  await click('Import audio')
  // A band at 100 BPM: a hit on some beats of each bar, 24 bars long.
  const hit = (beats, pitch, length, level) => second => {
    const beat = second / 0.6 % 4
    const from = beats.findLast(at => at <= beat)
    const since = (beat - from) * 0.6
    return from === undefined ? 0 : level * Math.sin(2 * Math.PI * pitch * since) * Math.exp(-since / length)
  }
  await (await choose).setFiles([
    ['Kick', hit([0, 2, 2.5], 60, 0.08, 0.8)], ['Snare', hit([1, 3], 200, 0.06, 0.6)],
    ['Overheads', hit([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5], 3300, 0.03, 0.3)], ['Bass', hit([0, 1, 2, 3], 110, 0.5, 0.4)],
    ['Guitar', hit([0, 1, 2, 3], 330, 0.4, 0.3)], ['Voice', hit([0, 2], 440, 0.9, 0.2)],
  ].map(([name, sound]) => wave('Our Song ' + name, 57.6, sound)), { timeout: 60000 })
  await boxOf('Open as the tracks of one song')
  await click('Open as the tracks of one song')
  const open = await boxOf('Open as a song')
  await shot('band-tracks', open, around(open, 480, 370, 30, 24))

  await fresh()
  await click('Loops')
  await button('Capture').waitFor()
  await click('Sounds')
  const find = await page.getByLabel('Find sounds').boundingBox()
  await page.mouse.click(find.x + 20, find.y + 10, { delay: 50 })
  await page.keyboard.type('lagoon')
  await button('Lagoon Texture').waitFor()
  const [drums, bass, chords, extras] = [420, 556, 692, 964]
  const [intro, verse, chorus] = [136, 184, 232]
  for (const [name, x, y] of [
    ['Chords', chords, intro], ['Texture', extras, intro],
    ['Calm Drums', drums, verse], ['Calm Bass', bass, verse], ['Chords', chords, verse],
    ['Drums', drums, chorus], ['Bass', bass, chorus], ['Chords', chords, chorus], ['Texture', extras, chorus],
  ]) {
    const from = await button('Lagoon ' + name).boundingBox()
    await page.mouse.move(from.x + 60, from.y + 8)
    await page.mouse.down()
    await page.mouse.move(from.x + 90, from.y + 20, { steps: 4 })
    await page.mouse.move(x, y, { steps: 8 })
    await frame()
    await page.mouse.up()
    await page.waitForTimeout(1500) // The loop is made before it lies in its cell.
  }
  await page.mouse.move(700, 600)
  await frame()
  await shot('launcher-rows', { x: 312, y: verse - 12, width: 36, height: 24 }, { x: 208, y: 40, width: 824, height: 312 })

  await fresh()
  await click('More styles…')
  await click('Podcast template')
  await button('Host menu').waitFor()
  // Syllables of a quarter of a second while somebody speaks.
  const talk = (pitch, turns) => second => turns.some(([from, to]) => second >= from && second < to)
    ? 0.4 * Math.sin(2 * Math.PI * pitch * second) * Math.abs(Math.sin(4 * Math.PI * second)) : 0
  for (const [name, y, sound] of [
    ['Host', 200, talk(130, [[1, 8], [9.5, 14], [24, 30]])], ['Guest', 265, talk(220, [[15.5, 22], [32, 38]])],
  ]) {
    const file = wave(name, 40, sound)
    await page.evaluate(({ name, base64, y }) => {
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(new File([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], name, { type: 'audio/wav' }))
      const target = document.elementFromPoint(447, y)
      for (const type of ['dragenter', 'dragover', 'drop']) {
        target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: 447, clientY: y, dataTransfer }))
      }
    }, { name: file.name, base64: file.buffer.toString('base64'), y })
    await page.getByRole('button', { name: `${name}, audio clip on ${name}` }).waitFor()
  }
  await page.mouse.click(600, 237, { delay: 50 })
  await page.keyboard.down('Shift')
  await page.mouse.click(600, 171, { delay: 50 })
  await page.keyboard.up('Shift')
  await press('Control+k')
  await page.keyboard.type('Cut out pauses')
  await frame()
  await click('Cut out pauses…')
  await boxOf('Close the gaps')
  await click('Close the gaps')
  await page.waitForTimeout(1500) // The recordings are read.
  const gaps = await boxOf('Close the gaps')
  await shot('podcast-pauses', gaps, around(gaps, 16, 270, 770, 74))

  await fresh()
  await click('Load the demo song')
  await button('Lead menu').waitFor({ timeout: 60000 })
  // Double-click the number of a slider in the panel and type another.
  async function setting(name, value) {
    const { x, y, width } = await page.getByRole('slider', { name, exact: true }).boundingBox()
    await page.mouse.dblclick(x + width - 14, y + 8, { delay: 30 })
    await frame()
    await page.keyboard.type(value)
    await press('Enter')
  }
  await click('Effects of Chords')
  await click('+ Add')
  await click('Equaliser')
  await click('Shape')
  await click('Low cut')
  await setting('Band 1 frequency', '180')
  await click('+ Add')
  await click('Loudness and tone')
  await click('Make room')
  await click('Sidechain track')
  const inMenu = await button('Lead').last().boundingBox()
  await page.mouse.click(inMenu.x + 20, inMenu.y + 10, { delay: 50 })
  await frame()
  await setting('Amount', '5')
  await page.mouse.move(700, 500)
  await frame()
  await shot('make-room', 'Sidechain track', { x: 0, y: 572, width: 1234, height: 260 })
  await click('Effects of Lead')
  await click('+ Add')
  await click('Compressor')
  await click('Close the effects')
  await click('Add a return')
  await click('Effects of Return 1')
  await click('+ Add')
  await click('Reverb')
  await click('Close the effects')
  await click('Mixer')
  for (const [name, level] of [['Drums', '0'], ['Bass', '-8'], ['Chords', '-9'], ['Lead', '-5']]) {
    await click(`Type the ${name} level`)
    await page.keyboard.type(level)
    await press('Enter')
  }
  // The level of a send stands above the right end of its slider: a click turns it on, another opens its menu.
  let level
  for (const name of ['Chords', 'Lead']) {
    const send = await page.getByRole('slider', { name: name + ' to Reverb', exact: true }).boundingBox()
    level = { x: send.x + 58, y: send.y - 18, width: 58, height: 18 }
    for (let i = 0; i < 2; i++) {
      await page.mouse.click(level.x + 47, level.y + 9, { delay: 50 })
      await page.waitForTimeout(600) // Two quick clicks would count as a double click.
    }
    await click('Type its level')
    await page.keyboard.type('-10')
    await press('Enter')
  }
  await page.mouse.move(900, 600)
  await frame()
  await shot('evening-mixing', level, { x: 0, y: 100, width: 652, height: 420 })
  // Start with the same part for all three pictures. A bass line has pitches
  // a concert flute cannot play, so Range has real notes to visit.
  await fresh()
  await click('Project menu')
  await click('Play and write')
  await openIdeas()
  await click('Add to song')
  await button('Bass menu').waitFor()
  await click('Close the ideas')
  const bassNote = page.getByRole('button', { name: /note clip on Bass, bar / }).first()
  const bassClip = await bassNote.boundingBox()
  await page.mouse.click(bassClip.x + 20, bassClip.y + 8, { delay: 50 })
  await frame()
  await command('Find a sound…')
  await click('All instruments')
  const field = await page.getByLabel('Find a sound by its name or group', { exact: true }).boundingBox()
  await page.mouse.click(field.x + 16, field.y + 12, { delay: 50 })
  await page.keyboard.insertText('woodwinds')
  await frame()
  const breathy = await boxOf('Breathy flute')
  await shot('flute-sounds', breathy, { x: 340, y: field.y - 20, width: 760, height: breathy.y - field.y + 62 })

  await click('Concert flute')
  await click('Use sound')
  const face = page.frameLocator('iframe#face')
  const flute = face.getByRole('button', { name: 'Concert flute', exact: true })
  if (!await page.locator('iframe#face').isVisible()) await command('Open the window of the instrument')
  await flute.waitFor()
  await page.waitForTimeout(600) // The picture of the instrument loads on first use.
  const windowBox = await page.locator('iframe#face').boundingBox()
  await shot('woodwinds-window', await flute.boundingBox(), { ...windowBox, height: 282 })
  await press('Escape')
  const fluteClip = await page.getByRole('button', { name: /note clip on Concert flute/ }).first().boundingBox()
  await page.mouse.click(fluteClip.x + 20, fluteClip.y + 8, { delay: 50 })
  await frame()
  await command('Edit notes')
  await click('Player range')
  const octave = await boxOf('Move an octave')
  const automatic = await boxOf('Automatic')
  await shot('player-range', octave, { x: automatic.x - 12, y: automatic.y - 60, width: 840, height: 210 })

  for (const file of await readdir(new URL('.', import.meta.url))) {
    if (!file.endsWith('.md')) continue
    const text = await readFile(new URL(file, import.meta.url), 'utf8')
    const images = [...text.matchAll(/^!\[([^\]\n]+)\]\(([^)]+\.png)\)$/gm)]
    for (const [, alt, image] of images) {
      assert(alt.trim() && pictures.has(image), file + ': missing description or picture for ' + image)
    }
  }
  console.log(`Made ${pictures.size} guide pictures and exported a stereo mix of about 16 seconds.`)
} finally {
  await browser.close()
  server.close()
}
