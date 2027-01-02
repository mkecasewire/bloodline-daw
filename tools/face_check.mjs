// Opens the window of every instrument and measures how quick it is, in Chrome or Chromium and in Firefox.
// Usage, after building: node tools/face_check.mjs [folder] [--only kick,drip] [--browser chrome,firefox]
// It keeps a picture of each window in out/face-check/, as it is seen and as it is drawn for a screen with 2 pixels per point, and checks
// their texts. Firefox needs
// geckodriver on PATH, and playing needs a sound output; without one that column stays empty.
import { once } from 'node:events'
import { mkdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { encodePng, readPng } from './page_check.mjs'
import { FAINT, INSTRUMENTS } from './page_check/panels.mjs'
import { textFaults, watchText } from './page_check/text.mjs'
import { serve } from './serve.mjs'

// What a window may take, in ms.
const OPEN = 300, TURN = 8
const SAMPLED = 'SF2 / SFZ'

/** Runs in the page of the song and in that of the window before their own scripts: times their frames and notes what they paint. */
export function probe() {
  const raf = requestAnimationFrame.bind(window)
  // Each page counts its time from its own start, so both read the clock of the song's page.
  const clock = (parent === window ? window : parent).performance
  const seen = (window.faceProbe = { raf, clock, frames: 0, ms: 0, painted: 0, first: null, last: null, pictures: 0 })
  window.requestAnimationFrame = (call) => raf((now) => {
    const from = clock.now()
    try { call(now) } finally {
      seen.frames++
      seen.ms += clock.now() - from
    }
  })
  const decode = window.createImageBitmap
  window.createImageBitmap = async (...args) => {
    const made = await decode.apply(window, args)
    seen.pictures += 4 * made.width * made.height
    return made
  }
  // The host clips to a rectangle in pixels before it clears a part of the canvas for the texts, which every frame uses.
  let part = null
  const { rect, clearRect } = CanvasRenderingContext2D.prototype
  CanvasRenderingContext2D.prototype.rect = function (x, y, w, h) {
    if (this.canvas.id === 'labels' && this.getTransform().isIdentity) part = w * h
    return rect.call(this, x, y, w, h)
  }
  CanvasRenderingContext2D.prototype.clearRect = function (...args) {
    const { id, width, height } = this.canvas
    if (id === 'labels') {
      seen.painted += Math.min(1, (part ?? width * height) / (width * height))
      seen.last = clock.now()
      seen.first ??= seen.last
      part = null
    }
    return clearRect.apply(this, args)
  }
  const { instantiate } = WebAssembly
  WebAssembly.instantiate = async (...args) => {
    const made = await instantiate(...args)
    const x = (made.instance ?? made).exports
    if (!x.step_surface || window.faceApp) return made
    const exports = { ...x, step_surface(handle, ...rest) {
      window.faceApp = { x, handle }
      return x.step_surface(handle, ...rest)
    } }
    return made.instance ? { module: made.module, instance: { exports } } : { exports }
  }
}

/** Runs in the page of the song. Gives it `faceCheck`, whose functions each do one part of the work. */
export function checks() {
  const own = window.faceProbe
  const frame = () => new Promise(own.raf)
  const wait = (ms) => new Promise((done) => setTimeout(done, ms))
  // After both pages have done their frame. Events come between frames, as those of a mouse do.
  const { port1, port2 } = new MessageChannel()
  const task = () => new Promise((done) => { port1.onmessage = done; port2.postMessage(0) })
  const between = () => frame().then(task)
  const inside = () => document.querySelector('iframe#face, #face iframe')?.contentWindow
  const fire = (view, target, type, x, y) => target.dispatchEvent(new view.PointerEvent(type, {
    bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, clientX: x, clientY: y, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1,
  }))
  const middle = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] }
  async function until(what, probe) {
    for (const end = performance.now() + 15000; performance.now() < end; await wait(10)) if (probe()) return
    throw Error(`No ${what} within 15 seconds`)
  }
  async function command(name) {
    const { x, handle } = window.faceApp
    const bytes = new TextEncoder().encode(name)
    const at = x.blood_alloc(bytes.length, 16) >>> 0
    new Uint8Array(x.memory.buffer, at, bytes.length).set(bytes)
    const found = x.app_run(handle, at, bytes.length)
    x.blood_free(at, bytes.length)
    if (!found) throw Error(`There is no command ${name}`)
    // The app draws and acts with its next frame.
    fire(window, document.querySelector('#surface'), 'pointermove', 5, 5)
  }
  async function quiet(ms) {
    let count = -1
    for (const end = performance.now() + 3000; performance.now() < end; await wait(ms)) {
      const now = own.frames + (inside()?.faceProbe?.frames ?? 0)
      if (now === count) return true
      count = now
    }
    return false
  }
  /** The work of both pages in each of `count` frames, with `act(i)` before each. */
  async function during(count, act) {
    const view = inside(), theirs = view.faceProbe
    const work = [], face = [], painted = [], gaps = []
    const read = () => [own.ms, theirs.ms, theirs.painted]
    await between()
    let before = read(), last = performance.now()
    for (let i = 0; i < count; i++) {
      act(i)
      await between()
      const now = read(), at = performance.now()
      work.push(now[0] - before[0] + now[1] - before[1])
      face.push(now[1] - before[1])
      painted.push(now[2] - before[2])
      gaps.push(at - last)
      before = now
      last = at
    }
    return { work, face, painted, gaps }
  }

  // This one has no sound of its own, so it gets a small file with half a second of a tone.
  async function dropSampled() {
    const rate = 8000, tone = new DataView(new ArrayBuffer(44 + rate))
    const word = (at, text) => [...text].forEach((c, i) => tone.setUint8(at + i, c.charCodeAt(0)))
    for (const [at, text] of [[0, 'RIFF'], [8, 'WAVE'], [12, 'fmt '], [36, 'data']]) word(at, text)
    for (const [at, value] of [[4, 36 + rate], [16, 16], [24, rate], [28, 2 * rate], [40, rate]]) tone.setUint32(at, value, true)
    for (const [at, value] of [[20, 1], [22, 1], [32, 2], [34, 16]]) tone.setUint16(at, value, true)
    for (let i = 0; i < rate / 2; i++) tone.setInt16(44 + 2 * i, 9000 * Math.sin(2 * Math.PI * 220 * i / rate), true)
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File(['<region> sample=tone.wav key=57 lokey=0 hikey=127'], 'Tone.sfz'))
    dataTransfer.items.add(new File([tone], 'tone.wav'))
    const place = { clientX: 700, clientY: 500, bubbles: true, cancelable: true, dataTransfer }
    for (const type of ['dragenter', 'dragover', 'drop']) document.elementFromPoint(700, 500).dispatchEvent(new DragEvent(type, place))
    await wait(1500)
  }

  window.faceCheck = {
    command,
    ready: () => !!window.faceApp && !!document.querySelector('#access button'),
    async open(name) {
      if (name === SAMPLED) await dropSampled()
      else {
        await command(`Use instrument: ${name}`)
        await quiet(100)
        // It asks this when a knob of the one before was turned.
        const sure = document.querySelector('button[aria-label="Replace instrument"]')
        sure?.click()
      }
      await quiet(100)
      const { x } = window.faceApp
      const memory = x.memory.buffer.byteLength
      const from = own.clock.now()
      await command('Open the window of the instrument')
      await until('picture', () => inside()?.faceProbe?.first != null)
      const first = inside().faceProbe.first - from
      if (first < 0) throw Error(`The first picture came ${-first} ms before the window was opened`)
      const still = await quiet(120)
      if (!inside().document.title.startsWith(name)) throw Error(`The window shows ${inside().document.title}`)
      const seen = inside().faceProbe
      const canvases = [...inside().document.querySelectorAll('canvas')].reduce((sum, c) => sum + 4 * c.width * c.height, 0)
      return { first, whole: seen.last - from, still, app: x.memory.buffer.byteLength - memory, page: canvases + seen.pictures }
    },
    async turn(count) {
      const view = inside(), knob = view.document.querySelector('#access [role=slider]')
      if (!knob) return null
      const surface = view.document.querySelector('#surface'), [x, y] = middle(knob)
      fire(view, surface, 'pointermove', x, y)
      fire(view, surface, 'pointerdown', x, y)
      await quiet(50)
      const seen = await during(count, (i) => fire(view, surface, 'pointermove', x, y + 2 * Math.abs(i % 40 - 20) - 20))
      fire(view, surface, 'pointerup', x, y)
      fire(view, surface, 'pointermove', 1, 1)
      return seen
    },
    /** How often anything ran while nothing happened. */
    async rest() {
      // Until the hint of what the pointer left is gone.
      await wait(650)
      const theirs = inside().faceProbe, before = own.frames + theirs.frames
      await wait(250)
      return own.frames + theirs.frames - before
    },
    async play(count) {
      const plays = () => document.querySelector('button[aria-label^="Pause"]')
      await command('Play or stop')
      for (const end = performance.now() + 1000; !plays() && performance.now() < end;) await frame()
      if (!plays()) return null
      window.faceLink.play(60)
      const seen = await during(count, () => {})
      window.faceLink.play(null)
      await command('Play or stop')
      // Until the last note has rung out. A picture that still moves paints a part of a text again, and that looks cut off.
      await quiet(300)
      return seen
    },
    /** Paints the window whole at so many pixels per point, without its texts if they are hidden. Gives its place and its texts. */
    async paint(scale, hide) {
      const view = inside()
      if (!view.watchedText) view.watchTextLater()
      view.watchedText.hide = hide
      for (const pixels of [scale + 0.5, scale]) {
        Object.defineProperty(view, 'devicePixelRatio', { value: pixels, configurable: true })
        view.watchedText.runs = []
        view.dispatchEvent(new view.Event('resize'))
      }
      await between()
      await frame()
      const { x, y, width, height } = document.querySelector('iframe#face, #face iframe').getBoundingClientRect()
      // At 1 a picture of the page is compared, at 2 what the window itself has drawn. The texts are given in pixels of that.
      const at = (r) => r.map((v, i) => (scale === 1 ? v + [x, y][i % 2] : v * scale))
      const runs = view.watchedText.all().filter((run) => !run.page).map((run) => ({ ...run, full: at(run.full), wanted: at(run.wanted), shown: at(run.shown) }))
      return { runs, place: [x, y, width, height].map(Math.round) }
    },
    /** What the window has drawn, as a PNG in base64. */
    drawn(scale) {
      const { document: page, innerWidth, innerHeight } = inside()
      const sheet = page.createElement('canvas')
      sheet.width = innerWidth * scale
      sheet.height = innerHeight * scale
      const ink = sheet.getContext('2d')
      for (const canvas of page.querySelectorAll('#surface canvas')) {
        if (canvas.style.display === 'none' || !canvas.width) continue
        const r = canvas.getBoundingClientRect()
        ink.drawImage(canvas, r.x * scale, r.y * scale, r.width * scale, r.height * scale)
      }
      return sheet.toDataURL().split(',')[1]
    },
    close: () => { window.faceLink?.close() },
  }
}

/** The faults of a window at 1 and at 2 pixels per point, each with where it was seen. */
export function bothScales(one, two) {
  return [...new Set([...one, ...two])].sort().map((fault) => `${fault} (${[...one.includes(fault) ? ['1x'] : [], ...two.includes(fault) ? ['2x'] : []].join(' and ')})`)
}

const sorted = (list) => [...list].sort((a, b) => a - b)
const median = (list) => sorted(list)[list.length >> 1]
const mean = (list) => list.reduce((sum, v) => sum + v, 0) / list.length
const worst = (list) => Math.max(...list)

/** One line of the table, and what is too slow or wrong. */
export function row(name, { opened, turned, rest, played, faults }) {
  const n = (v, digits = 0) => v.toFixed(digits)
  const mb = (v) => (v / 2 ** 20).toFixed(1)
  const slow = []
  if (opened.whole > OPEN) slow.push(`opens in ${n(opened.whole)} ms`)
  if (turned && median(turned.work) > TURN) slow.push(`${n(median(turned.work), 1)} ms a frame while a knob turns`)
  if (rest || !opened.still) slow.push('works at rest')
  const cells = [
    n(opened.first), n(opened.whole),
    ...turned ? [n(median(turned.work), 1), n(worst(turned.work), 1), n(median(turned.face), 1), n(100 * mean(turned.painted))] : ['', '', '', ''],
    ...played ? [n(median(played.work), 1), n(worst(played.work), 1), n(median(played.face), 1), n(100 * mean(played.painted))] : ['', '', '', ''],
    rest, mb(opened.app), mb(opened.page),
  ]
  return { line: `| ${name} | ${cells.join(' | ')} |`, faults: [...slow, ...faults] }
}

/** A part of a picture as a PNG. */
function cut({ width, rgba }, [x, y, w, h]) {
  const out = Buffer.alloc(4 * w * h)
  for (let i = 0; i < h; i++) Buffer.from(rgba.buffer, rgba.byteOffset, rgba.length).copy(out, 4 * w * i, 4 * (width * (y + i) + x), 4 * (width * (y + i) + x + w))
  return encodePng(w, h, out)
}

/** The build in `dist`, with the probe in both pages. */
export function serveProbed(dist) {
  const app = serve(dist)
  // A window that opens by itself is there before it is measured.
  const settings = "localStorage.setItem('bloodline-settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('bloodline-settings')), autoWindows: false }))"
  const script = `(${probe})()\nif (location.pathname === '/') { ${settings}; const SAMPLED = ${JSON.stringify(SAMPLED)}; (${checks})() }\nelse window.watchTextLater = ${watchText}`
  return createServer((request, response) => {
    const path = request.url.split('?')[0]
    if (path === '/face-probe.js') return response.writeHead(200, { 'content-type': 'text/javascript' }).end(script)
    if (path === '/' || path === '/face.html') {
      const { end } = response
      response.end = (body) => end.call(response, String(body).replace(/<head>/i, '$&\n<script src="face-probe.js"></script>'))
    }
    app.emit('request', request, response)
  })
}

async function check(browser, url, names, folder) {
  const { open } = await import(browser === 'firefox' ? './firefox.mjs' : './browser.mjs')
  const began = Date.now()
  // Firefox rounds its clock to whole milliseconds without this.
  const page = await open(url, ['--autoplay-policy=no-user-gesture-required'], { 'privacy.reduceTimerPrecision': false })
  const faults = []
  try {
    for (const end = Date.now() + 60000; !await page.run('window.faceCheck?.ready()').catch(() => false);) {
      if (Date.now() > end) throw Error('The app did not start')
      await delay(100)
    }
    await delay(500)
    for (const name of ['Add instrument track', 'New note clip on the track']) await page.run(`faceCheck.command('${name}')`)
    await page.press('Escape')
    await mkdir(folder, { recursive: true })
    console.log(`\n### ${browser === 'firefox' ? 'Firefox' : 'Chrome'}\n`)
    console.log('| Window | First picture (ms) | Whole (ms) | Turn (ms) | Worst | Window alone | Painted (%) | Play (ms) | Worst | Window alone | Painted (%) | Frames at rest | App (MB) | Pictures and canvases (MB) |')
    console.log('|---|' + '---:|'.repeat(13))
    // The first window also loads the scripts, so it is opened once before.
    for (const [i, name] of [names[0], ...names].entries()) {
      try {
        const opened = await page.run(`faceCheck.open(${JSON.stringify(name)})`)
        if (i) {
          const turned = await page.run('faceCheck.turn(40)')
          const rest = await page.run('faceCheck.rest()')
          const played = await page.run('faceCheck.play(30)')
          const file = join(folder, name.replace(/\W+/g, '-'))
          const sharp = (await page.run('faceCheck.paint(2, false)')).runs
          await writeFile(`${file}-2x.png`, Buffer.from(await page.run('faceCheck.drawn(2)'), 'base64'))
          await page.run('faceCheck.paint(2, true)')
          const atTwo = textFaults(sharp, readPng(Buffer.from(await page.run('faceCheck.drawn(2)'), 'base64')), 4.5, FAINT.light)
          // Pictures of the page itself, so that what lies over the window is seen too.
          const { runs, place } = await page.run('faceCheck.paint(1, false)')
          await writeFile(`${file}-1x.png`, cut(readPng(await page.picture()), place))
          await page.run('faceCheck.paint(1, true)')
          const atOne = textFaults(runs, readPng(await page.picture()), 4.5, FAINT.light)
          const made = row(name, { opened, turned, rest, played, faults: bothScales(atOne, atTwo) })
          console.log(made.line)
          for (const fault of made.faults) faults.push(`${name}: ${fault}`)
        }
      } catch (error) { faults.push(`${name}: ${error.message}`) }
      await page.run('faceCheck.close()')
      for (const error of page.errors.splice(0)) if (!error.includes(':47813')) faults.push(`${name}: The page reported: ${error}`)
    }
  } finally { await page.close() }
  console.log(`\n${names.length} windows in ${Math.round((Date.now() - began) / 1000)} seconds.${faults.length ? '\n\n- ' + faults.join('\n- ') : ' Nothing found.'}`)
  return faults
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { only: { type: 'string' }, browser: { type: 'string', default: 'chrome,firefox' } } })
  const wanted = values.only?.toLowerCase().split(',')
  // The last one takes the place of the others only as a file.
  const names = [...INSTRUMENTS, SAMPLED].filter((name) => name !== 'Hardware synth' && (!wanted || wanted.some((part) => name.toLowerCase().includes(part))))
  if (!names.length) throw Error(`No instrument has "${values.only}" in its name`)
  const server = serveProbed(resolve(positionals[0] ?? 'dist'))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    for (const browser of values.browser.split(',')) {
      const faults = await check(browser, `http://127.0.0.1:${server.address().port}/`, names, resolve('out/face-check', browser))
      if (faults.length) process.exitCode = 1
    }
  } finally {
    server.close()
    server.closeAllConnections()
  }
}
