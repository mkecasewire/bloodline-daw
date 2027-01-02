// Hours of use by a script: instrument windows, sounds, undo and redo, playing, launching, freezing, short exports and other songs.
// node tools/long_use.mjs [--dist dist] [--minutes 120] [--limit 6000] [--only windows,sounds] > use.jsonl
// With BLOODLINE_BROWSER=firefox it takes Firefox, and needs geckodriver, and for the sound PulseAudio with an output. Prints a line of JSON after every round, each with the
// same work and looked at in the same place: the first song, at rest, with nothing open and after a forced garbage collection.
// So a number that grows from line to line is a leak, and one that stays is not. Bytes are in MB and times in ms. Times mean little on a
// busy computer. `block` is the part of its time that a block of sound needs, in percent. It ends when the browser takes more than
// --limit MB. `kept` counts what is still in memory, `listeners` those on the window and the document, `urls` blob addresses.
import { once } from 'node:events'
import { readdirSync, readFileSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { packProject } from '../web/bundle.js'
import { largeSong } from './large_song.mjs'
import { writeLiveSong } from './live_song.mjs'
import { observe, sessionServer } from './long_session.mjs'
import { withCompanion } from './restless/hands.mjs'

const CTRL = 2, SHIFT = 8
const PARTS = ['windows', 'sounds', 'undo', 'play', 'launch', 'freeze', 'export', 'songs', 'panels']
const PANELS = ['Mixer or arrangement', 'Undo steps…', 'Preferences: Audio', 'Meters', 'What is heavy?', 'Built-in sounds', 'Check the mix', 'Ideas']
const TOGGLES = ['Mixer or arrangement', 'Meters', 'What is heavy?', 'Built-in sounds', 'Check the mix', 'Ideas']
const firefox = process.env.BLOODLINE_BROWSER === 'firefox'
const { values } = parseArgs({ options: {
  dist: { type: 'string', default: 'dist' }, minutes: { type: 'string', default: '120' }, limit: { type: 'string', default: '6000' }, only: { type: 'string' },
} })
const minutes = Number(values.minutes)
if (!(minutes > 0 && Number.isFinite(minutes))) throw Error('Give --minutes above 0')
const only = values.only?.split(',') ?? PARTS
if (only.some((part) => !PARTS.includes(part))) throw Error('Choose --only from ' + PARTS)
const wanted = (part) => only.includes(part)
// The list of songs begins with the one that was changed last. So each has to change for all to take turns.
if (wanted('songs') && !wanted('windows') && !wanted('sounds')) throw Error('songs needs windows or sounds')

const MB = (bytes) => (bytes == null ? null : Math.round(bytes / 2 ** 20 * 10) / 10)
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null)
const median = (list) => (list.length ? [...list].sort((a, b) => a - b)[list.length >> 1] : null)
const round = (value) => (value == null ? null : Math.round(value * 100) / 100)

// The names of the instruments, from the same list as the app.
const catalog = readFileSync(new URL('../catalog/catalog.blood', import.meta.url), 'utf8')
const labels = new Map([...catalog.matchAll(/^ +(\w+) => \.Some\("([^"]+)"\)/gm)].map(([, kind, label]) => [kind, label]))
const ids = catalog + readFileSync(new URL('../catalog/bloodsound.blood', import.meta.url), 'utf8')
const INSTRUMENTS = catalog.match(/const INSTRUMENTS: [^=]+ = \[([^\]]+)\]/)[1].match(/\w+/g)
  .map((kind) => ({ name: labels.get(kind), kind: Number(ids.match(new RegExp(`const ${kind}: u32 = (\\d+)`))[1]) }))
  // It begins with the choice of a file.
  .filter(({ name }) => name !== 'SF2 / SFZ')

/** What the browser that this process started takes, without what it shares with other programs, in MB: all of it, and the page's part. */
function browserMemory() {
  const all = new Map()
  for (const pid of readdirSync('/proc').filter((name) => /^\d+$/.test(name))) {
    try {
      const status = readFileSync(`/proc/${pid}/status`, 'utf8')
      const of = (name) => Number(status.match(new RegExp(`^${name}:\\s+(\\d+)`, 'm'))?.[1] ?? 0)
      all.set(Number(pid), { parent: of('PPid'), kb: of('RssAnon') + of('RssShmem'), command: readFileSync(`/proc/${pid}/cmdline`, 'utf8') })
    } catch {} // It has just ended.
  }
  const mine = ({ parent }) => parent === process.pid || (all.has(parent) && mine(all.get(parent)))
  const found = [...all.values()].filter(mine)
  const pages = found.filter(({ command }) => /--type=renderer|-contentproc/.test(command)).map(({ kb }) => kb)
  return { all: Math.round(found.reduce((sum, { kb }) => sum + kb, 0) / 1024), page: Math.round(Math.max(0, ...pages) / 1024) }
}

const scripts = Object.fromEntries(['probe', 'watch'].map((name) => [`/robot/${name}.js`, readFileSync(new URL(`restless/${name}.js`, import.meta.url), 'utf8')]))
const server = withCompanion(await sessionServer(values.dist))
const [answer] = server.listeners('request')
server.off('request', answer)
server.on('request', async (request, response) => {
  const path = request.url.split('?')[0]
  const html = { '/': 'index.html', '/index.html': 'index.html', '/face.html': 'face.html' }[path]
  if (!html && !scripts[path] && path !== '/empty') return answer(request, response)
  response.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
  response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
  response.setHeader('Cache-Control', 'no-store')
  response.writeHead(200, { 'content-type': scripts[path] ? 'text/javascript' : 'text/html; charset=utf-8' })
  if (!html) return response.end(scripts[path] ?? '<!doctype html><link rel="icon" href="data:,">')
  // The scripts that are served with probes in them have other hashes than the page knows.
  const text = (await readFile(join(values.dist, html), 'utf8')).replace(/<script type="importmap">.*?<\/script>/s, '').replace(/ integrity="[^"]*"/g, '')
  const names = html === 'face.html' ? ['watch'] : ['probe', 'watch']
  response.end(text.replace(/<head>|<meta charset[^>]*>/i, (head) => head + names.map((name) => `<script src="/robot/${name}.js"></script>`).join('')))
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = `http://127.0.0.1:${server.address().port}/`

const { open } = await import(firefox ? './firefox.mjs' : './browser.mjs')
const page = await open(url + 'empty', ['--autoplay-policy=no-user-gesture-required', '--js-flags=--max-old-space-size=2048'], { 'dom.testing.testutils.enabled': true })
const note = (...words) => console.error(new Date().toTimeString().slice(0, 8), ...words)
let doing = 'starting'

async function until(what, check, seconds = 90) {
  for (const end = Date.now() + 1000 * seconds; Date.now() < end; await delay(50)) {
    const found = await check()
    if (found) return found
  }
  const { notice, status } = await page.run('robot.look()')
  throw Error(`Waited in vain for ${what}, while ${doing}. ${notice} ${status} On the screen: ${(await controls()).map(({ name }) => name).slice(0, 60).join(', ')}`)
}
const controls = () => page.run('robot.controls()')
const frame = () => page.run('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))')
const song = () => page.run('robot.song()').then(({ project }) => project)
const has = async (name) => (await controls()).some((control) => control.name === name)
async function key(name, mods = 0) {
  await page.press(name, mods)
  await frame()
}
async function click(name, which = 0) {
  const { x, y, w, h } = await until(`the control “${name}”`, async () => (await controls()).filter((control) => control.name === name).at(which), 30)
  await page.click(x + w / 2, y + h / 2)
  await frame()
}
async function write(text) {
  if (page.type) return page.type(text)
  for (const letter of text) await page.press(letter)
}
async function find(name) {
  const there = () => page.run('document.activeElement.ariaLabel === "Find a command, track, clip or audio file"')
  await until('the search', async () => {
    await key('k', CTRL)
    for (let i = 0; i < 40; i++, await delay(50)) if (await there()) return true
    // A dialog that was still closing can take the keys away.
    await key('Escape')
  }, 20)
  await write(name)
  await frame()
  await key('Enter')
}
const playing = () => has('Pause (Space)')
async function play(on) {
  if (await playing() === on) return
  await key(' ')
  await until(on ? 'playing' : 'rest', async () => await playing() === on)
}
const idle = () => until('the end of the work', async () => !(await page.run('robot.look()')).busy, 240)
/** The song as the browser has it is the one on the screen. */
const saved = () => idle().then(() => delay(1200))

// What is in the window of an instrument: its buttons by their id, and its knobs.
const inFace = (work) => page.run(`(() => { const face = document.querySelector('iframe#face'), page = face?.contentDocument; return page?.querySelector('#close') ? (${work}) : null })()`)
const faceThere = () => until('the window of the instrument', () => inFace(`page.querySelector('#access button') && face.title`), 40)
const faceButton = (id) => inFace(`(page.querySelector('#${id}').click(), true)`)

async function select(track) {
  if (await has(track + ' menu')) {
    await click(track + ' menu')
    await key('Escape')
  } else await find(track)
}

let next = 0
async function use({ name, kind }, track) {
  doing = `using ${name} on ${track}`
  await find('Use instrument: ' + name)
  await frame()
  // It asks first when the sound before was changed.
  const yes = (await controls()).find((control) => /^Replace (sound|instrument)$/.test(control.name))
  if (yes) await click(yes.name)
  await until(name, async () => (await song()).tracks.find((t) => t.name === track)?.instrument?.kind === kind, 30)
  await key('Escape')
}
/** Another instrument, its window, two other sounds, a knob, and the window away again. */
async function instrument(track) {
  await use(INSTRUMENTS[next++ % INSTRUMENTS.length], track)
  if (wanted('windows')) {
    await find('Open the window of the instrument')
    await faceThere()
    if (wanted('sounds')) {
      for (let i = 0; i < 2; i++) {
        await faceButton('after')
        await frame()
      }
      const knob = await inFace(`(() => {
        const box = face.getBoundingClientRect()
        const size = page.defaultView.innerWidth / box.width
        const knobs = [...page.querySelectorAll('#access [role=slider]')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 10 && r.height > 10)
        const r = knobs[${next} % knobs.length]
        return r && { x: box.x + (r.x + r.width / 2) / size, y: box.y + (r.y + r.height / 2) / size }
      })()`)
      if (knob) await page.drag(knob.x, knob.y, knob.x + 4, knob.y - 12)
      await frame()
      // Some are numbers that take typing.
      if (await inFace('page.activeElement.matches("input")')) await key('Escape')
    }
    if (wanted('play') && next % 2) await play(true)
    await delay(600)
    // Away again, by each of its ways. The first Escape may only end something in it.
    if (next % 3) await faceButton('close')
    else for (let i = 0; i < 3 && await inFace('true'); i++) await key('Escape')
    await until('the window to close', () => page.run('!document.querySelector("iframe#face")'), 20)
  }
}

async function history() {
  doing = 'undoing'
  for (let i = 0; i < 12; i++) await key('z', CTRL)
  for (let i = 0; i < 8; i++) await key('z', CTRL | SHIFT)
}

async function launch() {
  doing = 'launching'
  await play(true)
  await find('Clip launcher or arrangement')
  await find('Launcher: Launch the row')
  await delay(2500)
  await find('Launcher: All back to the song')
  await delay(500)
  await find('Clip launcher or arrangement')
  await play(false)
}

async function freeze(track) {
  doing = 'freezing ' + track
  const frozen = async () => (await song()).tracks.find(({ name }) => name === track)?.frozen
  await select(track)
  await find('Freeze track or its tracks')
  await until('the frozen track', frozen, 240)
  await play(true)
  await delay(1500)
  await play(false)
  await select(track)
  await find('Unfreeze track or its tracks')
  await until('the track itself', async () => !(await frozen()), 60)
}

let exports = 0
async function exportLoop() {
  doing = 'exporting'
  const before = page.downloads.length
  await find('Export song or tracks as WAV…')
  await until('the export panel', () => has('More'), 20)
  if (!(await has('Loop'))) await click('More')
  if (await has('Loop')) await click('Loop')
  // The button waits until it is known how long the song is.
  await click('Export')
  await until('the export', () => page.downloads.length > before, 240)
  exports++
  await until('the panel to close', async () => {
    if (await has('Close')) await click('Close')
    return !(await has('More'))
  }, 30)
  for (const name of page.downloads.slice(before)) await rm(join(page.profile, name), { force: true })
}

let panel = 0
async function panels() {
  for (let i = 0; i < 2; i++) {
    const name = PANELS[panel++ % PANELS.length]
    doing = 'opening ' + name
    await find(name)
    await delay(400)
    if (TOGGLES.includes(name)) await find(name)
    await key('Escape')
  }
}

/** Opens the song that was left alone for longest, so that all take turns. */
async function other() {
  doing = 'opening another song'
  await play(false)
  await saved()
  const now = (await song()).name
  await find('Songs…')
  await until('the list of songs', () => has('Open'))
  await click('Open', -1)
  const name = await until('another song', async () => {
    const { name } = await song()
    return name !== now && !(await has('Open')) && name
  }, 120)
  await idle()
  return name
}

/** The times of pictures and sound since the last call. */
const times = async () => {
  const { pictures, blocks } = await page.run('({ pictures: longUse.pictures.splice(0), blocks: longUse.blocks.splice(0) })')
  return { picture: round(median(pictures)), block: blocks.length ? round(mean(blocks) * 100) : null }
}
/** The same for a while of playing with the pointer on the move. */
async function pace() {
  await key('Home')
  await play(true)
  await delay(1000)
  await times()
  for (let i = 0; i < 40; i++) {
    await page.move(500 + 10 * i, 300 + 5 * (i % 20))
    await delay(60)
  }
  const found = await times()
  await play(false)
  return found
}

const INSTRUMENTS_OF = { Small: 6, Beat: 3, Set: 3, Large: 2 }
let large
async function visit(name) {
  const { tracks } = await song()
  const track = TRACK[name]
  if (!tracks.some((t) => t.name === track)) throw Error(`No track ${track} in ${name}, but ${tracks.map((t) => t.name)}`)
  await select(track)
  if (wanted('windows') || wanted('sounds')) {
    for (let i = 0; i < INSTRUMENTS_OF[name]; i++) await instrument(track)
    await play(false)
  }
  if (wanted('undo')) await history()
  if (wanted('panels')) await panels()
  if (wanted('launch') && name === 'Set') await launch()
  if (wanted('freeze') && ['Small', 'Beat'].includes(name)) await freeze(FREEZE[name])
  if (wanted('export') && ['Small', 'Beat'].includes(name)) await exportLoop()
  doing = 'playing'
  if (wanted('play') && name !== 'Small') {
    const found = await pace()
    if (name === 'Large') large = found
  }
}

const collect = async () => {
  for (let i = 0; i < 3; i++) {
    if (firefox) await page.run('(async () => { for (let i = 0; i < 3; i++) await TestUtils.gc() })()')
    else await page.send('HeapProfiler.collectGarbage')
    await delay(700)
  }
}
/** What the browser's storage holds, by database and store: how many entries. */
const entries = () => page.run(`(async () => {
  const found = {}
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise((done, fail) => { const r = indexedDB.open(name); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error) })
    try {
      for (const store of db.objectStoreNames) found[name.replace('bloodline-', '') + '.' + store] = await new Promise((done) => { db.transaction(store).objectStore(store).count().onsuccess = ({ target }) => done(target.result) })
    } finally { db.close() }
  }
  return found
})()`)

/** How much of its memory a module uses, in MB, which its size does not tell: it only ever grows, in steps of half of it. A second
 *  instance gets a copy of the memory, and what can be had there before it grows was free. */
const usedBy = (wasm, memory) => page.run(`(async () => {
  const bytes = await ${memory}
  longUse['${wasm}'] ??= await WebAssembly.compileStreaming(fetch('./${wasm}'))
  const { app } = robot
  const { exports: x } = await WebAssembly.instantiate(longUse['${wasm}'], {})
  // The probe takes every new one for that of the page.
  robot.app = app
  x.memory.grow((bytes.byteLength - x.memory.buffer.byteLength) / 65536)
  new Uint8Array(x.memory.buffer).set(new Uint8Array(bytes))
  let free = 0
  while (x.blood_alloc(65536, 16) && x.memory.buffer.byteLength === bytes.byteLength) free += 65536
  return bytes.byteLength - free
})()`).then(MB)

const started = performance.now()
let rounds = 0
async function measure() {
  await select(TRACK.Small)
  await use(INSTRUMENTS[0], TRACK.Small)
  doing = 'measuring'
  const { picture, block } = await pace()
  await saved()
  await page.move(700, 880)
  await collect()
  const now = await page.run('sampleSession()')
  const metrics = firefox ? [] : (await page.send('Performance.getMetrics')).metrics
  const metric = (name) => metrics.find((m) => m.name === name)?.value ?? null
  const heap = firefox ? null : await page.send('Runtime.getHeapUsage')
  const { all, page: one } = browserMemory()
  const counted = await page.run(`(() => {
    const all = [document, ...[...document.querySelectorAll('iframe')].map((f) => f.contentDocument).filter(Boolean)]
    return {
      canvases: all.reduce((sum, page) => sum + page.querySelectorAll('canvas').length, 0), elements: all.reduce((sum, page) => sum + page.querySelectorAll('*').length, 0),
      kept: longUse.alive(), listeners: Object.values(longUse.listeners).reduce((a, b) => a + b, 0), by: longUse.listeners,
      urls: longUse.urls.size, urlBytes: [...longUse.urls.values()].reduce((a, b) => a + b, 0), workers: Object.fromEntries(Object.entries(longUse.workers).filter(([, n]) => n)),
      local: Object.entries(localStorage).reduce((sum, [name, value]) => sum + name.length + value.length, 0),
    }
  })()`)
  const row = {
    minute: round((performance.now() - started) / 60_000), rounds, instruments: next, exports,
    browser: all, page: one, heap: MB(heap?.usedSize), buffers: MB(heap?.backingStorageSize), total: MB(now.total),
    app: MB(now.pageWasm), engine: MB(now.audioWasm), families: MB(await page.run('window.sessionAudio?.families ?? null')),
    modules: now.modules.length + now.workers.reduce((sum, { modules }) => sum + modules.length, 0),
    nodes: metric('Nodes'), allListeners: metric('JSEventListeners'), ...counted, urlBytes: MB(counted.urlBytes),
    picture, block, largePicture: large?.picture ?? null, largeBlock: large?.block ?? null,
    stored: MB(await page.run('navigator.storage.estimate().then(({ usage }) => usage)')), entries: await entries(), clips: (await song()).clips.length,
    appUsed: await usedBy('app.wasm', 'robot.app.memory.buffer'),
    engineUsed: await usedBy('engine.wasm', "new Promise((done) => { window.sessionCopy = done; sessionPort.postMessage({ type: 'copy' }) })"),
  }
  console.log(JSON.stringify(row))
  return row
}

const TRACK = { Small: 'Keys', Beat: 'Bass', Set: 'Bells', Large: '' }
const FREEZE = { Small: 'Bass', Beat: 'Drums' }

async function rename(name) {
  await find('Rename the project')
  await key('a', CTRL)
  await write(name)
  await key('Enter')
  await until('the new name', async () => (await song()).name === name, 20)
  await saved()
}

/** The four songs, the first last so that it is the one that is open. */
async function songs() {
  const files = join(page.profile, 'files')
  await mkdir(files)
  const fresh = async () => {
    await find('New project')
    await until('an empty song', async () => !(await song()).tracks.length)
  }
  if (wanted('songs')) {
    note('Making the large song')
    const made = await largeSong(await readFile(join(values.dist, 'app.wasm')))
    await writeFile(join(files, 'Large.bloodline'), Buffer.from(await (await packProject(made.json, made.samples)).arrayBuffer()))
    await page.drop(join(files, 'Large.bloodline'), 700, 300)
    const project = await until('the large song', async () => {
      const project = await song()
      return project.clips.length > 1000 && project
    }, 240)
    TRACK.Large = project.tracks.find((track) => track.instrument).name
    await rename('Large')
    await fresh()
    await page.drop(await writeLiveSong(files), 700, 300)
    await click('Import')
    await until('the set', async () => (await song()).tracks.length === 29)
    await click('Close')
    await rename('Set')
    await fresh()
    await click('Beat')
    await until('the beat', async () => (await song()).tracks.length === 2)
    await rename('Beat')
    await fresh()
  }
  await click('Song')
  await until('the small song', async () => (await song()).tracks.length === 7)
  await rename('Small')
}

try {
  await page.allowDownloads(page.profile)
  await page.run(`localStorage.setItem('bloodline-settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('bloodline-settings')), autoWindows: false }))`)
  if (firefox) await page.go(url)
  else {
    await page.send('Performance.enable')
    await page.send('HeapProfiler.enable')
    await page.send('Page.navigate', { url })
  }
  await until('the app', () => page.run('!!window.robot?.handle && !!document.querySelector("#access button")').catch(() => false))
  await page.run('delete window.showSaveFilePicker')
  await page.run(`(${observe})()`)
  await page.run('longUse.clocks()')
  doing = 'making the songs'
  await songs()
  await measure()
  while (performance.now() - started < 60_000 * minutes) {
    rounds++
    await visit('Small')
    if (wanted('songs')) {
      for (let name = await other(); name !== 'Small'; name = await other()) {
        note(`Round ${rounds}: ${name}`)
        await visit(name)
      }
    }
    if (page.errors.length) throw Error('The page reported: ' + page.errors.join('\n'))
    const { browser } = await measure()
    if (browser > Number(values.limit)) throw Error(`The browser takes ${browser} MB, more than the limit`)
  }
} catch (error) {
  note(`While ${doing}: ${error.stack}`)
  // A page that has frozen gives no picture.
  const picture = process.env.LONG_USE_PICTURE && await page.picture().catch(() => null)
  if (picture) await writeFile(process.env.LONG_USE_PICTURE, picture)
  process.exitCode = 1
} finally {
  await page.close()
  server.close()
  server.closeAllConnections()
}
