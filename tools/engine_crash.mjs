// Breaks the audio engine of the built app at six moments, and looks whether the song is whole and Play works again.
// node tools/engine_crash.mjs [folder] [--only word]     needs Chrome or Chromium, as tools/page_check.mjs does.
// The engine fails by a plan that is none: its worklet then gives up as it does after a trap.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { open } from './browser.mjs'
import { serve } from './serve.mjs'

const { values: { only = '' }, positionals: [site = 'dist'] } = parseArgs({ allowPositionals: true, options: { only: { type: 'string' } } })
const [ALT, SHIFT] = [1, 8]
const PLUGIN = 'Stand-in'

/** Runs in the page before its scripts: keeps the engine's node at hand, and stands in for the companion with one plugin. */
function prepare(plugin) {
  localStorage.setItem('bloodline-settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('bloodline-settings') ?? '{}'), companionKey: 'a'.repeat(64) }))
  const engines = (globalThis.engines = [])
  globalThis.AudioWorkletNode = class extends AudioWorkletNode {
    constructor(context, name, options) {
      super(context, name, options)
      if (name !== 'bloodline-engine') return
      engines.push(this)
      this.port.addEventListener('message', ({ data }) => { if (data.type === 'launch' && !data.code) globalThis.launched = true })
    }
  }
  globalThis.crash = () => engines.at(-1).port.postMessage({ type: 'plan', words: null })
  // The next plugin waits for `openPlugin()`.
  const opened = new Promise((done) => { globalThis.openPlugin = done })
  // Audio comes back without its notes and moves, and a little higher, by which one hears that it went through the plugin.
  const played = (data) => {
    const frames = new DataView(data).getUint32(12, true)
    const back = data.slice(0, 48 + frames * 8)
    new Float32Array(back, 48).forEach((x, i, all) => { all[i] = x + 0.05 })
    return back
  }
  const Real = Worker
  globalThis.Worker = class {
    constructor(url, options) {
      return String(url).includes('companion-worker.js') ? this : new Real(url, options)
    }
    async postMessage({ id, url, send, port }) {
      const say = (type, data) => setTimeout(() => this.onmessage({ data: { id, type, data } }))
      if (url) return say('open')
      if (port) {
        // In a worker, as in the real one: the page may be too busy to answer in time.
        const answer = `const played = ${played}; onmessage = ({ data: port }) => { port.onmessage = ({ data: { serial, data } }) => port.postMessage({ serial, data: played(data) }) }`
        return new Real(URL.createObjectURL(new Blob([answer]))).postMessage(port, [port])
      }
      if (!send) return
      if (typeof send !== 'string') return say('message', played(send))
      const [re, word] = send.split(' ')
      const answer = (more = {}) => say('message', JSON.stringify({ re: Number(re), ...more }))
      if (word === 'hello') return answer({ version: 1, paired: true, notes: true, settings: true })
      if (word === 'list') return answer({ scanning: false, failed: [], plugins: [{ id: 'AB12', name: plugin, vendor: 'Test', version: '1', instrument: false, kind: 'Fx' }] })
      if (word === 'state') {
        const data = new ArrayBuffer(49)
        new DataView(data).setUint32(4, Number(re), true)
        return say('message', data)
      }
      if (word !== 'open') return answer({ settings: [] })
      globalThis.pluginAsked = true
      await opened
      answer({ plugin: 1, latency: 0, window: true })
    }
  }
}

const server = serve(site)
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = `http://127.0.0.1:${server.address().port}/`

async function check(name, act) {
  if (!name.includes(only)) return
  const page = await open('about:blank', ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'])
  const until = async (expected, probe) => {
    for (const end = Date.now() + 30_000; Date.now() < end; await delay(50)) {
      const value = await probe()
      if (value) return value
    }
    throw Error(`Expected ${expected}`)
  }
  const box = (label) => until(`the control "${label}"`, () => page.run(`(() => {
    const all = [...document.querySelectorAll('button, input')].filter(e => (e.ariaLabel || e.textContent.trim()) === ${JSON.stringify(label)})
    const r = all.map(e => e.getBoundingClientRect()).find(r => r.width && r.height)
    return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })()`))
  const click = async (label) => {
    const { x, y } = await box(label)
    await page.move(x, y)
    await page.click(x, y)
    await delay(100)
  }
  const song = () => page.run(`new Promise((resolve, reject) => {
    const request = indexedDB.open('bloodline')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const projects = db.transaction('project').objectStore('project')
      projects.get('songs').onsuccess = ({ target }) => {
        const song = target.result?.last ?? 1
        projects.get(song === 1 ? 'current' : 'current:' + song).onsuccess = ({ target }) =>
          resolve(target.result ? JSON.parse(new TextDecoder().decode(target.result)).project : null)
      }
      db.close()
    }
  })`)
  const stored = (expected, check) => until(expected, async () => { const p = await song(); return p && check(p) ? p : null })
  const outline = (p) => JSON.stringify([p.tracks, p.clips])
  /** Breaks the engine and answers the notice about it. */
  const crash = async () => {
    await page.run('crash()')
    await until('the notice that the engine stopped', () => page.run(`document.body.textContent.includes('The audio engine stopped')`))
    await click('Continue')
  }
  const throughPlugin = () => until('sound from the plugin', () => page.run('middle() > 0.02'))
  /** Plays, and hears the engine of now. */
  const playsAgain = async (plugin = false) => {
    const engines = await page.run('engines.length')
    await click('Play (Space)')
    await until('a new engine', () => page.run(`engines.length > ${engines - 1}`))
    await page.run(`(() => {
      const tap = new AnalyserNode(engines.at(-1).context)
      engines.at(-1).connect(tap)
      tap.fftSize = 32768
      globalThis.middle = () => { const x = new Float32Array(32768); tap.getFloatTimeDomainData(x); return x.reduce((a, b) => a + b) / x.length }
      globalThis.level = () => { const x = new Float32Array(2048); tap.getFloatTimeDomainData(x); return Math.max(...x.map(Math.abs)) }
    })()`)
    await until('sound after Play', () => page.run('level() > 0.001'))
    if (plugin) await throughPlugin()
    await click('Pause (Space)')
    // One engine for one crash: it must not start again and again.
    await delay(500)
    assert.equal(await page.run('engines.length'), 2, 'engines')
  }
  try {
    await page.allowDownloads(page.profile)
    // For the worker of the stand-in.
    await page.send('Page.setBypassCSP', { enabled: true })
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `if (location.protocol !== 'about:') (${prepare})(${JSON.stringify(PLUGIN)})` })
    await page.send('Page.navigate', { url })
    await click('Load the demo song')
    await stored('the demo song', (p) => p.name === 'Demo song')
    await box('Mixer')
    await delay(3000)
    await act({ page, until, box, click, song, stored, outline, crash, playsAgain, throughPlugin })
    assert.deepEqual(page.errors, [], 'errors of the page')
    console.log('✓ ' + name)
  } catch (error) {
    process.exitCode = 1
    await mkdir('out/engine-crash', { recursive: true })
    await writeFile(`out/engine-crash/${name}.png`, await page.picture().catch(() => ''))
    console.error(`✗ ${name}: ${error.message}. See out/engine-crash\n${page.log.slice(-8).join('\n')}`)
  } finally {
    await page.close()
  }
}

try {
  await Promise.all([
    check('playing', async ({ click, song, outline, crash, playsAgain }) => {
      const before = outline(await song())
      await click('Play (Space)')
      await delay(1000)
      await crash()
      await playsAgain()
      assert.equal(outline(await song()), before)
    }),
    check('recording', async ({ page, click, song, stored, crash, playsAgain }) => {
      const { clips, tracks } = await song()
      await page.press('t', ALT)
      const p = await stored('a new track', (p) => p.tracks.length > tracks.length)
      const track = p.tracks.at(-1)
      await click('Record')
      await click(`Arm ${track.name}`)
      await delay(1000)
      await click('Start recording')
      await delay(5000)
      await crash()
      const kept = await stored('the take', (p) => p.clips.some((c) => c.track === track.id))
      assert.equal(kept.clips.length, clips.length + 1)
      const take = kept.clips.find((c) => c.track === track.id)
      assert(take.dur > 1, `The take has only ${take.dur} s`)
      await playsAgain()
    }),
    check('exporting', async ({ page, until, click, song, outline, crash, playsAgain }) => {
      const before = outline(await song())
      await click('Play (Space)')
      await delay(500)
      await click('Export…')
      await click('Export')
      await crash()
      const id = await until('the file', () => page.downloads[0])
      const path = join(page.profile, 'song.wav')
      await rename(join(page.profile, id), path)
      const wav = await readFile(path)
      assert(wav.length > 1e6 && wav.subarray(-3e6).some((x) => x), 'Expected a whole file')
      await click('Close')
      await playsAgain()
      assert.equal(outline(await song()), before)
    }),
    check('a plugin loading', async ({ page, until, click, song, stored, crash, playsAgain }) => {
      const { tracks } = await song()
      await click(`Effects of ${tracks[0].name}`)
      await click('+ Add')
      await click('Plugin…')
      await page.click(610, 371)
      const has = (p) => p.tracks[0].effects.some((e) => e.plugin)
      await stored('the plugin in the song', has)
      await until('the plugin on its way', () => page.run('globalThis.pluginAsked'))
      await crash()
      await page.run('openPlugin()')
      await playsAgain(true)
      assert(has(await song()))
    }),
    check('the launcher running', async ({ page, until, click, song, stored, outline, crash, playsAgain }) => {
      // The first bass clip, by its name, into the first row, and that row from its Go on.
      await page.click(400, 171)
      await page.press('F10', SHIFT)
      await delay(300)
      await click('Edit')
      await click('Copy to launcher')
      const { rows } = await stored('a row of the launcher', (p) => p.rows?.length)
      assert(rows.length)
      const before = outline(await song())
      await page.press('g')
      await delay(300)
      await page.click(330, 136)
      await until('the launcher to play', () => page.run('globalThis.launched'))
      await delay(1500)
      await crash()
      await page.press('g')
      await playsAgain()
      assert.equal(outline(await song()), before)
    }),
    check('a plugin on Main in live play', async ({ page, until, click, stored, crash, playsAgain, throughPlugin }) => {
      await click('Effects of Main')
      await click('+ Add')
      await click('Plugin…')
      await page.click(610, 371)
      await page.run('openPlugin()')
      await stored('the plugin in the song', (p) => p.main_effects?.some((e) => e.plugin))
      await page.click(400, 171)
      await page.press('F10', SHIFT)
      await delay(300)
      await click('Edit')
      await click('Copy to launcher')
      await stored('a row of the launcher', (p) => p.rows?.length)
      await page.press('g')
      await delay(300)
      const launch = async () => {
        await page.run('globalThis.launched = false')
        await page.click(330, 136)
        await until('the launcher to play', () => page.run('globalThis.launched'))
      }
      await launch()
      await delay(1500)
      await crash()
      await playsAgain()
      await launch()
      await throughPlugin()
    }),
  ])
} finally {
  server.close()
  server.closeAllConnections()
}
