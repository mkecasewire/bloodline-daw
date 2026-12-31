// How long a template takes until it plays, in Chrome on a computer that is made slower.
// node tools/template_speed.mjs [--dist folder] [--slower n]     needs Chrome or Chromium, as tools/page_check.mjs does.
// `--slower 6` is the default: the page gets a sixth of its processor. Chrome cannot slow down the threads for audio, so
// what the engine needs is measured alone in Node: the processor time of the busiest second of each template, in percent.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { openWindow } from '../web/blood-ui/window.js'
import { Engine } from '../web/engine.js'
import { pull } from '../web/wasm.js'
import { open } from './browser.mjs'
import { serve } from './serve.mjs'

// The longest waits that pass, in ms, and the most of the audio thread's time that a second may take here.
const MOST_TO_OPEN = 3000
const MOST_TO_PLAY = 1500
const MOST_TO_LISTEN = 1500
const MOST_WORK = 50
const RATE = 48000
const BLOCK = 128

const { values } = parseArgs({ options: { dist: { type: 'string', default: 'dist' }, slower: { type: 'string', default: '6' } } })
const names = ['Beat', 'Song', 'Voice', 'Loops', 'House', 'Techno', 'Trap', 'Drum and bass', 'Lo-fi', 'Ambient', 'Band', 'Podcast',
  'Film', 'Synth pop', 'Band session', 'Rainy lo-fi', 'Live techno', 'Interview']
const silent = ['Voice', 'Loops']

/** The busiest second of a template in the engine, in percent of real time. */
async function work(which) {
  const [app, engineFile] = await Promise.all(['app', 'engine'].map((name) => readFile(join(values.dist, name + '.wasm'))))
  const ui = await openWindow(app, 1280, 720, false)
  ui.step(20)
  assert.ok(ui.exports.app_template(ui.handle, which))
  const plan = pull(ui.exports, Float64Array, (p, n) => ui.exports.app_plan(ui.handle, 0, p, n))
  ui.close()
  const engine = new Engine(await WebAssembly.compile(engineFile), RATE)
  assert.equal(engine.plan(plan), 0)
  engine.x.bl_play(engine.handle, 0)
  let worst = 0
  for (let second = 0; second < 30; second++) {
    const from = process.cpuUsage()
    for (let i = 0; i < RATE / BLOCK; i++) engine.render(BLOCK, true)
    const { user, system } = process.cpuUsage(from)
    // The first second warms up the code.
    if (second) worst = Math.max(worst, (user + system) / 1000)
  }
  return worst / 10
}

const server = serve(values.dist)
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const page = await open('http://127.0.0.1:' + server.address().port + '/', [
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required',
])

async function until(what, probe, seconds = 60) {
  for (const end = Date.now() + 1000 * seconds; Date.now() < end; await delay(20)) {
    const value = await page.run(probe).catch(() => false)
    if (value) return value
  }
  throw Error(`No ${what} within ${seconds} seconds. The app says: “${await page.run('document.querySelector("#error")?.textContent')}”`)
}

const control = (label) => `[...document.querySelectorAll('button')].find(e => (e.ariaLabel || e.textContent.trim()) === ${JSON.stringify(label)})`

/** Clicks a control and starts the clock of the page. */
async function click(label) {
  await until(`control “${label}”`, `!!${control(label)}`)
  const { x, y } = await page.run(`(() => { const r = ${control(label)}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
  await page.run('(window.heardAt = 0, window.clickedAt = performance.now(), 1)')
  await page.click(x, y)
}

const sound = (what) => until(what, 'window.heardAt && Math.max(1, window.heardAt - window.clickedAt)')

async function gallery() {
  await click('Project menu')
  await click('Project')
  await click('New from template…')
}

let failed = false
function row(name, cells) {
  const text = cells.map(([value, most, unit]) => {
    if (value === undefined) return ''.padStart(12)
    if (value > most) failed = true
    return `${Math.round(value)} ${unit}${value > most ? ' !' : ''}`.padStart(12)
  })
  console.log(name.padEnd(16) + text.join(''))
}

try {
  // Listens to all that goes to the speakers.
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.heardAt = 0
    const connect = AudioNode.prototype.connect
    const ears = []
    AudioNode.prototype.connect = function (to, ...more) {
      if (to instanceof AudioDestinationNode) {
        const ear = this.context.createAnalyser()
        ear.fftSize = 2048
        connect.call(this, ear)
        ears.push(ear)
      }
      return connect.call(this, to, ...more)
    }
    const data = new Float32Array(2048)
    setInterval(() => {
      if (window.heardAt) return
      for (const ear of ears) {
        ear.getFloatTimeDomainData(data)
        if (data.some((v) => Math.abs(v) > 1e-3)) window.heardAt = performance.now()
      }
    }, 5)` })
  await page.reload()
  await until('the app', `!!${control('Play (Space)')}`)
  await page.send('Emulation.setCPUThrottlingRate', { rate: Number(values.slower) })
  console.log(`A page ${values.slower} times slower`.padEnd(16) + '\n' + ''.padEnd(16) + ['open', 'play', 'listen', 'engine'].map((x) => x.padStart(12)).join(''))
  for (const [i, name] of names.entries()) {
    await gallery()
    let listen
    if (!silent.includes(name)) {
      await click('Listen to ' + name)
      listen = await sound('sound of ' + name)
      await click('Stop ' + name)
      await delay(300)
    }
    await click(`${name} template`)
    // The name of the song in the bar and its tracks come with the first picture after it is made.
    const opened = await until('the song', `document.querySelector('[role=dialog]') ? 0 : (${control('Project menu')} && !${control(name + ' template')} && ${control('Export…')}) ? performance.now() - window.clickedAt : 0`)
    let play
    if (!silent.includes(name)) {
      await click('Play (Space)')
      play = await sound('sound of the song ' + name)
      await page.press(' ')
      await delay(300)
    }
    row(name, [[opened, MOST_TO_OPEN, 'ms'], [play, MOST_TO_PLAY, 'ms'], [listen, MOST_TO_LISTEN, 'ms'], [silent.includes(name) ? undefined : await work(i + 1), MOST_WORK, '%']])
  }
  assert.deepEqual(page.errors, [])
} finally {
  await page.close()
  server.close()
}
if (failed) {
  console.error('The times marked with ! are too long.')
  process.exitCode = 1
}
