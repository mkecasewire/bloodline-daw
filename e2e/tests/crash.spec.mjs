// Stops the whole browser with a signal that no program can catch, as a crash or an empty battery would, and looks at what
// the next start finds. It uses the built app in dist/, or in the folder that CRASH_DIST names.
import { chromium, expect, firefox, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '../../tools/serve.mjs'
import { panelsOnly } from './page.mjs'

const dist = process.env.CRASH_DIST ?? fileURLToPath(new URL('../../dist', import.meta.url))
const RATE = 48000

test.skip(({ browserName }) => browserName === 'webkit' || process.platform === 'win32', 'needs a persistent profile and pkill')
test.skip(!existsSync(join(dist, 'app.wasm')), 'dist/ is not built')
test.describe.configure({ timeout: 120_000 })

let server, folder, address
test.beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'bloodline-crash-'))
  server = serve(dist).listen(0, '127.0.0.1')
  await once(server, 'listening')
  address = `http://localhost:${server.address().port}`
})
test.afterEach(() => {
  kill()
  server.closeAllConnections()
  server.close()
  // The last of the stopped processes may still be writing.
  try {
    rmSync(folder, { recursive: true, force: true })
  } catch {
    const left = folder
    setTimeout(() => rmSync(left, { recursive: true, force: true }), 1000)
  }
})

function kill() {
  try {
    execFileSync('pkill', ['-KILL', '-f', folder])
  } catch {
    // Nothing was running.
  }
}

/** A mono WAV file of a quiet tone. */
function tone(name, seconds) {
  const frames = seconds * RATE
  const file = Buffer.alloc(44 + 2 * frames)
  file.write('RIFF', 0)
  file.writeUInt32LE(36 + 2 * frames, 4)
  file.write('WAVEfmt ', 8)
  file.writeUInt32LE(16, 16)
  file.writeUInt16LE(1, 20)
  file.writeUInt16LE(1, 22)
  file.writeUInt32LE(RATE, 24)
  file.writeUInt32LE(2 * RATE, 28)
  file.writeUInt16LE(2, 32)
  file.writeUInt16LE(16, 34)
  file.write('data', 36)
  file.writeUInt32LE(2 * frames, 40)
  for (let i = 0; i < frames; i++) file.writeInt16LE(Math.round(8000 * Math.sin(i / 17)), 44 + 2 * i)
  const path = join(folder, name)
  writeFileSync(path, file)
  return path
}

/** Starts the browser with the profile of this test. Closing it is not possible, only `crash`. */
async function open(browserName) {
  const profile = join(folder, 'profile')
  const size = { viewport: { width: 1280, height: 800 } }
  const context =
    browserName === 'firefox'
      ? await firefox.launchPersistentContext(profile, {
          ...size,
          firefoxUserPrefs: { 'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': true, 'media.autoplay.default': 0 },
        })
      : await chromium.launchPersistentContext(profile, {
          ...size,
          args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
        })
  const saves = []
  const begun = []
  await context.exposeBinding('noteBegin', (_, save) => begun.push(save))
  await context.exposeBinding('noteSave', (_, save) => saves.push(save))
  await context.addInitScript(panelsOnly)
  await context.addInitScript(() => {
    // Reports each stored project, once it is stored, with the time its contents are from.
    const { put } = IDBObjectStore.prototype
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === 'current') {
        const save = { from: Date.now(), json: new TextDecoder().decode(value) }
        globalThis.noteBegin(save)
        this.transaction.addEventListener('complete', () => globalThis.noteSave(save))
      }
      const request = put.call(this, value, key)
      if (globalThis.diskFull && !this.transaction.error) {
        const error = { value: new DOMException('full', 'QuotaExceededError') }
        Object.defineProperty(this.transaction, 'error', error)
        queueMicrotask(() => this.transaction.abort())
      }
      return request
    }
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(address)
  await page.locator('button[aria-label="Project menu"]').waitFor()
  await page.waitForTimeout(500)
  return {
    page,
    saves,
    begun,
    errors,
    press: async (name) => {
      await page.locator(name === 'R' ? 'button[aria-label^="Arm "]' : `button[aria-label="${name}"]`).first().click({ force: true, timeout: 8000 })
      await page.waitForTimeout(150)
    },
    async crash() {
      const at = Date.now()
      kill()
      await context.close().catch(() => {})
      return at
    },
  }
}

/** What is stored: the project, and how many seconds of audio each of its files has. */
const stored = (page) =>
  page.evaluate(async () => {
    const db = await new Promise((resolve) => (indexedDB.open('bloodline').onsuccess = ({ target }) => resolve(target.result)))
    const tx = db.transaction(['project', 'samples'])
    const get = (store, key) => new Promise((resolve) => (tx.objectStore(store).get(key).onsuccess = ({ target }) => resolve(target.result)))
    const json = JSON.parse(new TextDecoder().decode(await get('project', 'current')) || 'null')
    const { links = new Map() } = (await get('project', 'history')) ?? {}
    const seconds = {}
    for (const [id, key] of links) {
      const head = await get('samples', key)
      seconds[id] = head ? Math.round(((head.frames ?? head.channels[0].length) / head.rate) * 100) / 100 : 0
    }
    db.close()
    return { json, seconds }
  })

/** The empty song is saved at the start too, so any save is not enough to know that a file is stored. */
const withAudio = (saves) => saves.some(({ json }) => JSON.parse(json).samples.length > 0)
const notice = (page) => page.locator('#error').textContent()
const log = (text) => console.log(`${test.info().project.name}: ${text}`)

test('a clip that is being dragged keeps the place it had two seconds before at the latest', async ({ browserName }) => {
  let app = await open(browserName)
  await app.page.locator('#files').setInputFiles(tone('loop.wav', 4))
  await expect.poll(() => withAudio(app.saves)).toBe(true)
  await app.page.waitForTimeout(1500)
  await app.page.mouse.move(260, 104)
  await app.page.mouse.down()
  const until = Date.now() + 5000
  for (let x = 260; Date.now() < until; x += 2) {
    await app.page.mouse.move(x, 104)
    await app.page.waitForTimeout(16)
  }
  const at = await app.crash()
  const { saves, begun } = app
  app = await open(browserName)
  const { json, seconds } = await stored(app.page)
  // One that began after the last known save may have been stored too, without a word of it from the browser that stopped.
  const last = begun.filter(({ from }) => from >= saves.at(-1).from).find((save) => JSON.stringify(JSON.parse(save.json).project.clips) === JSON.stringify(json.project.clips))
  expect(last, 'the last save, or one after it').toBeTruthy()
  log(`drag: the last ${((at - last.from) / 1000).toFixed(1)} s are missing`)
  expect(Object.values(seconds)).toEqual([4])
  expect(json.project.clips[0].start).toBeGreaterThan(0)
  expect(at - last.from).toBeLessThan(2000)
  log(`notice: ${await notice(app.page)}`)
})

test('a browser that stops during a save leaves the song before or after it, whole', async ({ browserName }) => {
  let app = await open(browserName)
  await app.page.locator('#files').setInputFiles(tone('loop.wav', 4))
  await expect.poll(() => withAudio(app.saves)).toBe(true)
  let tracks = 1
  for (const wait of [0, 0, 2, 5, 10]) {
    await app.page.waitForTimeout(1000)
    const count = app.begun.length
    await app.press('Audio track')
    while (app.begun.length === count) await new Promise((resolve) => setTimeout(resolve, 1))
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait))
    await app.crash()
    app = await open(browserName)
    const { json, seconds } = await stored(app.page)
    const found = json.project.tracks.length
    log(`save: stopped ${wait} ms into it, ${found} tracks after ${tracks} and one more`)
    expect([tracks, tracks + 1]).toContain(found)
    tracks = found
    expect(Object.values(seconds)).toEqual([4])
  }
})

test('large settings of plugins are written once, and a browser that stops during a save has them all', async ({ browserName }) => {
  let app = await open(browserName)
  await app.press('Audio track')
  await expect.poll(() => app.saves.some(({ json }) => JSON.parse(json).project.tracks.length === 1)).toBe(true)
  await app.page.waitForTimeout(500)
  // A song from before settings lay beside it, with four plugins that this computer does not have.
  await app.page.context().route('**/blank', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>blank</title>' }))
  await app.page.goto(`${address}/blank`)
  await app.page.evaluate(async () => {
    const db = await new Promise((resolve) => (indexedDB.open('bloodline').onsuccess = ({ target }) => resolve(target.result)))
    const projects = db.transaction('project', 'readwrite').objectStore('project')
    const bytes = await new Promise((resolve) => (projects.get('current').onsuccess = ({ target }) => resolve(target.result)))
    const song = JSON.parse(new TextDecoder().decode(bytes))
    song.project.tracks[0].effects = ['QUJD', 'REVG', 'R0hJ', 'SktM'].map((text, i) => ({
      id: 100 + i, kind: 1000, on: true, params: [], plugin: { id: 'AB'.repeat(16), name: `Made up ${i}`, vendor: '', state: text.repeat(250_000) },
    }))
    song.project.next_id = 200
    projects.put(new TextEncoder().encode(JSON.stringify(song)), 'current')
    await new Promise((resolve) => (projects.transaction.oncomplete = resolve))
    db.close()
  })
  await app.crash()

  /** The start and length of the settings of each plugin, wherever they are stored, and the number of tracks. */
  const settings = (page) =>
    page.evaluate(async () => {
      const db = await new Promise((resolve) => (indexedDB.open('bloodline').onsuccess = ({ target }) => resolve(target.result)))
      const tx = db.transaction(['project', 'samples'])
      const get = (store, key) => new Promise((resolve) => (tx.objectStore(store).get(key).onsuccess = ({ target }) => resolve(target.result)))
      const { project } = JSON.parse(new TextDecoder().decode(await get('project', 'current')))
      const { links } = await get('project', 'history')
      const states = []
      for (const { plugin: { state } } of project.tracks[0].effects) {
        const text = state.startsWith('#') ? new TextDecoder().decode(await get('samples', links.get(state))) : state
        states.push(text.slice(0, 4) + text.length)
      }
      db.close()
      return { states, tracks: project.tracks.length }
    })
  const all = ['QUJD1000000', 'REVG1000000', 'R0hJ1000000', 'SktM1000000']

  app = await open(browserName)
  let tracks = 1
  // The first save moves the settings, and is interrupted most.
  for (const wait of [0, 10, 30, 0, 5, 1000]) {
    const count = app.begun.length
    await app.press('Audio track')
    while (app.begun.length === count) await new Promise((resolve) => setTimeout(resolve, 1))
    await new Promise((resolve) => setTimeout(resolve, wait))
    if (wait === 1000) expect(app.saves.at(-1).json.length).toBeLessThan(100_000)
    await app.crash()
    app = await open(browserName)
    const found = await settings(app.page)
    log(`settings: stopped ${wait} ms into a save, ${found.tracks} tracks after ${tracks} and one more`)
    expect(found.states).toEqual(all)
    expect([tracks, tracks + 1]).toContain(found.tracks)
    tracks = found.tracks
    // The app has opened it, and goes on with it.
    expect(await app.page.locator('button[aria-label^="Arm "]').count()).toBe(tracks)
  }
})

test('a recording comes back without more than its last second', async ({ browserName }) => {
  const length = Number(process.env.CRASH_RECORD ?? 8)
  let app = await open(browserName)
  await app.press('Audio track')
  await app.press('R')
  await app.page.waitForTimeout(1500)
  await app.press('Start recording')
  // A bar of count-in at 120 beats a minute.
  await app.page.waitForTimeout(2000 + 1000 * length)
  await app.crash()
  app = await open(browserName)
  await expect.poll(async () => (await stored(app.page)).json.project.clips.length, { timeout: 20_000 }).toBe(1)
  const { json, seconds } = await stored(app.page)
  const { dur } = json.project.clips[0]
  log(`recording: ${dur.toFixed(2)} s of about ${length} s are there; notice: ${await notice(app.page)}`)
  expect(dur).toBeGreaterThan(length - 1)
  expect(Object.values(seconds)[0]).toBeGreaterThan(length - 1)
})

test('played notes come back', async ({ browserName }) => {
  let app = await open(browserName)
  await app.press('Instrument track')
  await app.press('R')
  await app.press('Play with the computer keys')
  await app.press('Start recording')
  await app.page.waitForTimeout(2300)
  for (let i = 0; i < 12; i++) {
    await app.page.keyboard.down('adgk'[i % 4])
    await app.page.waitForTimeout(200)
    await app.page.keyboard.up('adgk'[i % 4])
    await app.page.waitForTimeout(200)
  }
  await app.page.waitForTimeout(100)
  await app.crash()
  app = await open(browserName)
  await app.page.waitForTimeout(2500)
  const { json } = await stored(app.page)
  // Five numbers a note.
  const count = json.notes.reduce((sum, { notes }) => sum + notes.length / 5, 0)
  log(`notes: ${count} of 12 are there; notice: ${await notice(app.page)}`)
  expect(count).toBeGreaterThan(9)
})

test('a large file that is still coming in leaves the song as it was', async ({ browserName }) => {
  const large = tone('large.wav', 600)
  let app = await open(browserName)
  await app.page.locator('#files').setInputFiles(tone('loop.wav', 4))
  await expect.poll(() => withAudio(app.saves)).toBe(true)
  await app.page.waitForTimeout(1000)
  for (const wait of [300, 1500, 3000]) {
    await app.page.locator('#files').setInputFiles(large)
    await app.page.waitForTimeout(wait)
    await app.crash()
    app = await open(browserName)
    const { json, seconds } = await stored(app.page)
    log(`file: stopped after ${wait} ms, files of ${Object.values(seconds)} s`)
    expect(Object.keys(seconds).length).toBe(json.samples.length)
    expect(Object.values(seconds)[0]).toBe(4)
    for (const [i, { frames, rate }] of json.samples.entries()) expect(Object.values(seconds)[i]).toBeCloseTo(frames / rate, 1)
    if (json.samples.length > 1) break
  }
})

test('closing the tab asks only while something is not stored', async ({ browserName }) => {
  const { page, press, saves } = await open(browserName)
  const asked = []
  page.on('dialog', async (dialog) => {
    asked.push(dialog.type())
    await dialog.dismiss()
  })
  /** Whether the browser asked. It says so, or closes the page, whenever it gets to it. */
  const leave = async () => {
    await page.close({ runBeforeUnload: true })
    await expect.poll(() => asked.length > 0 || page.isClosed()).toBe(true)
    return asked.splice(0)
  }
  // Another use of the database holds the save up: by itself it can be over before the tab is closed.
  await page.evaluate(async () => {
    const db = await new Promise((resolve) => (indexedDB.open('bloodline').onsuccess = ({ target }) => resolve(target.result)))
    const projects = db.transaction('project', 'readwrite').objectStore('project')
    const again = () => (globalThis.letSave ? db.close() : (projects.get('none').onsuccess = again))
    again()
  })
  await press('Audio track')
  expect(await leave()).toEqual(['beforeunload'])
  const count = saves.length
  await page.evaluate(() => (globalThis.letSave = true))
  await expect.poll(() => saves.length).toBeGreaterThan(count)
  await page.waitForTimeout(500)
  await press('R')
  await page.waitForTimeout(1500)
  await press('Start recording')
  await page.waitForTimeout(1500)
  expect(await leave()).toEqual(['beforeunload'])
  await press('Stop recording')
  await page.waitForTimeout(2000)
  expect(page.isClosed()).toBe(false)
  expect(await leave()).toEqual([])
  expect(page.isClosed()).toBe(true)
})

test('a second tab with the same song neither writes over it nor takes a recording', async ({ browserName }) => {
  let app = await open(browserName)
  await app.press('Audio track')
  await app.press('R')
  await app.page.waitForTimeout(1500)
  await app.press('Start recording')
  await app.page.waitForTimeout(3000)
  const other = await app.page.context().newPage()
  await other.goto(address)
  await other.locator('button[aria-label="Audio track"]').first().click({ force: true })
  await other.waitForTimeout(1500)
  await expect(other.locator('#error')).toContainText('already open in another tab')
  await app.crash()
  app = await open(browserName)
  await expect.poll(async () => (await stored(app.page)).json.project.clips.length, { timeout: 20_000 }).toBe(1)
  expect((await stored(app.page)).json.project.tracks.length).toBe(2)
})

test('a disk that fills up during a recording costs neither the song nor what was already kept', async ({ browserName }) => {
  let app = await open(browserName)
  await app.press('Audio track')
  await app.press('R')
  await app.page.waitForTimeout(1500)
  await app.press('Start recording')
  await app.page.waitForTimeout(4500)
  // The refusal is simulated: browsers notice a new limit only after a while.
  await app.page.evaluate(() => (globalThis.diskFull = true))
  await expect(app.page.locator('#error')).toContainText('a crash would lose it')
  await app.page.getByRole('button', { name: 'Continue' }).click()
  // Stopped, it fits nowhere, and that is said. The page still plays it.
  await app.press('Stop recording')
  await expect(app.page.locator('#error')).toContainText('could not be saved')
  await app.crash()
  app = await open(browserName)
  await expect.poll(async () => (await stored(app.page)).json.project.clips.length, { timeout: 20_000 }).toBe(1)
  const { json, seconds } = await stored(app.page)
  log(`full disk: ${json.project.clips[0].dur.toFixed(2)} s of the recording are there, from before it was full`)
  expect(json.project.clips[0].dur).toBeGreaterThan(1.5)
  expect(Object.values(seconds)[0]).toBeGreaterThan(1.5)
})
