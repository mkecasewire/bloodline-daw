// node tools/page_check.mjs [folder] [--compare other/dist] [--panels]
// node tools/page_check.mjs [folder] --only equaliser,limiter     only the panels with these words in their names
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { open } from './browser.mjs'
import { serve } from './serve.mjs'
import { checkPanels, plantedFaults } from './page_check/panels.mjs'

const output = resolve('out/page-check')

async function healthy(page) {
  const notice = await page.run('document.querySelector("#error")?.textContent')
  // Chrome plays on without a sound output, and the app then says that there is none.
  if (notice && !/has no sound output/.test(notice)) throw Error('Expected an empty #error. Found: ' + notice)
  if (page.errors.length) throw Error('Expected no page or console errors. Found: ' + page.errors[0])
}

async function until(page, expected, probe) {
  const end = Date.now() + 30000
  do {
    try {
      await healthy(page)
      const value = await probe()
      if (value) return value
    } catch (error) {
      // A question that is on its way while the page reloads gets no answer.
      if (!/navigated or closed/.test(error.message)) throw error
    }
    await delay(50)
  } while (Date.now() < end)
  throw Error('Expected ' + expected + ' within 30 seconds')
}

async function button(page, label) {
  // The transparent accessibility buttons lie over the canvas. Dispatch real
  // pointer events to their centres rather than calling a handler directly.
  const selector = JSON.stringify(`button[aria-label="${label}"]`)
  return until(page, 'button "' + label + '"', () => page.run(`(() => {
    const r = document.querySelector(${selector})?.getBoundingClientRect()
    return r && [r.x + r.width / 2, r.y + r.height / 2]
  })()`))
}

async function click(page, label) {
  await page.click(...await button(page, label))
}

async function painted(page) {
  await page.run('document.fonts.ready.then(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))')
}

async function startup(page) {
  await painted(page)
  const { rgba } = readPng(await page.picture())
  assert(rgba.some((v, i) => v !== rgba[i % 4]), 'Expected a painted page, got a solid colour')
  assert.equal(await page.run('document.querySelector("#error")?.textContent'), '', 'Expected an empty #error on startup')
}

// A slow computer: what runs on a timer must not need what the page sets up after the editor has started.
async function slowStart(page) {
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    const { instantiate } = WebAssembly
    WebAssembly.instantiate = async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      window.startedLate = true
      return instantiate.apply(WebAssembly, args)
    }` })
  // Leaving before the first save makes Chrome log that it would have asked.
  await until(page, 'the first save', () => page.run("dispatchEvent(new Event('beforeunload', { cancelable: true }))"))
  await page.send('Page.reload')
  await until(page, 'the late start', () => page.run('window.startedLate').catch(() => false))
  await button(page, 'Load the demo song')
}

export function hasDemoTracks(controls) {
  const tracks = controls.filter(b => /^Track \d+\./.test(b.description)).map(b => b.name)
  return tracks.length === 4 && ['Drums', 'Bass', 'Chords', 'Lead'].every(name => tracks.includes(name))
}

// The page takes no edits until the demo is whole; see `web/hold.js`.
async function fourTracks(page) {
  await until(page, 'four demo tracks', async () => await page.run("document.getElementById('hold')?.open !== true") && hasDemoTracks(await page.run(`
    [...document.querySelectorAll('button')].map(b => ({
      name: b.ariaLabel || '', description: b.getAttribute('aria-description') || ''
    }))`)))
}

async function loadDemo(page) {
  await click(page, 'Load the demo song')
  await fourTracks(page)
  await saved(page, 4)
}

// Both new projects and the demo start with a transient "Saving" label.
// Wait for the corresponding transaction before taking a picture.
async function saved(page, tracks) {
  await until(page, 'the project in IndexedDB', () => page.run(`new Promise((resolve, reject) => {
    const request = indexedDB.open('bloodline')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const read = db.transaction('project').objectStore('project').get('current')
      read.onsuccess = () => resolve(!!read.result && JSON.parse(new TextDecoder().decode(read.result)).project.tracks.length === ${tracks})
      read.onerror = () => reject(read.error)
      db.close()
    }
  })`))
}

async function firstClick(page) {
  await click(page, 'Load the demo song')
  await fourTracks(page)
  const mute = () => page.run(`(() => {
    const b = document.querySelector('button[aria-label="Mute Drums"]')
    const r = b.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, pressed: b.ariaPressed }
  })()`)
  const { x, y, pressed } = await mute()
  assert.equal(pressed, 'false', 'Expected Drums to start unmuted')
  await page.click(x, y)
  await painted(page)
  assert.equal((await mute()).pressed, 'true', 'Expected one click after loading the demo to mute Drums')
}

async function playback(page) {
  await loadDemo(page)
  // Observe real audio-thread reports. The on-screen clock also interpolates
  // locally, so it could move even if the worklet made no sound.
  const { result } = await page.send('Runtime.evaluate', { expression: 'MessagePort.prototype' })
  const { objects } = await page.send('Runtime.queryObjects', { prototypeObjectId: result.objectId })
  await page.send('Runtime.callFunctionOn', {
    objectId: objects.objectId,
    functionDeclaration: `function () {
      for (const port of this) port.addEventListener('message', ({ data }) => {
        if (data?.type === 'state') window.transport = { playing: data.playing, position: data.position, peak: Math.max(...data.peaks) }
      })
    }`,
  })
  await click(page, 'Play (Space)')
  await until(page, 'Play to advance the audio position and produce sound', () =>
    page.run('window.transport?.playing && transport.position > 0.15 && transport.peak > 0.001'))
  await button(page, 'Pause (Space)')
  await click(page, 'Stop and return to the start marker')
  await until(page, 'Stop to return the audio position to zero', () =>
    page.run('!transport.playing && transport.position === 0'))
  await button(page, 'Play (Space)')
  await page.run('window.beforeReload = true')
  await page.send('Page.reload')
  await until(page, 'a new document after reload', () => page.run('!window.beforeReload'))
  await fourTracks(page)
}

function testWav() {
  // Half a second of a simple test tone, 16-bit mono.
  const rate = 44100
  const bytes = Buffer.alloc(44 + rate)
  bytes.write('RIFF')
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(rate, 24)
  bytes.writeUInt32LE(rate * 2, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(rate, 40)
  for (let i = 0; i < rate / 2; i++) bytes.writeInt16LE(8000 * Math.sin(2 * Math.PI * 440 * i / rate), 44 + 2 * i)
  return bytes
}

async function roundTrip(page) {
  const input = join(page.profile, 'Test.wav')
  const downloads = join(page.profile, 'downloads')
  await writeFile(input, testWav())
  await mkdir(downloads)
  await page.allowDownloads(downloads)
  const { root } = await page.send('DOM.getDocument')
  const { nodeId } = await page.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#files' })
  await page.send('DOM.setFileInputFiles', { nodeId, files: [input] })
  await button(page, 'Test volume')
  await click(page, 'Export…')
  await click(page, 'Export')
  // The destination can exist before Chrome finishes writing it.
  const name = await until(page, 'a completed WAV download', () => page.downloads[0])
  const wav = await readFile(join(downloads, name))
  assert(wav.length >= 44 && wav.toString('ascii', 0, 4) === 'RIFF' && wav.toString('ascii', 8, 16) === 'WAVEfmt ',
    'Expected an exported WAV file')
  const rate = wav.readUInt32LE(24)
  assert(rate > 0 && wav.readUInt16LE(22) === 2 && wav.readUInt16LE(34) === 24, 'Expected 24-bit stereo audio')
  // The place in the song comes before the audio, and the title follows it.
  const start = wav.indexOf('data', 36) + 8
  const data = wav.readUInt32LE(start - 4)
  assert(start > 8 && wav.length >= start + data, 'Expected a complete WAV data chunk')
  assert.equal(data, Math.round(rate / 2) * 6, 'Expected half a second of audio')
  assert(wav.subarray(start, start + data).some(sample => sample !== 0), 'Expected a non-silent export')
}

// Messages come and go by themselves. app/toasts_tests.blood looks at their buttons.
async function messagesGone(page) {
  const end = Date.now() + 30_000
  while ((await page.tree()).some(node => isControl(node) && node.name?.value === 'Dismiss notification')) {
    assert(Date.now() < end, 'A message stays on the page')
    await new Promise(next => setTimeout(next, 250))
  }
}

async function accessibility(page) {
  const known = JSON.parse(await readFile(new URL('./page_check/known.json', import.meta.url)))
  for (const state of ['empty', 'demo', 'menu']) {
    if (state === 'demo') await loadDemo(page)
    if (state === 'menu') await click(page, 'Project menu')
    await messagesGone(page)
    await painted(page)
    const nodes = await page.tree()
    const controls = nodes.filter(isControl)
    const visible = new Set()
    await Promise.all(controls.map(async ({ backendDOMNodeId: backendNodeId }) => {
      const { model } = await page.send('DOM.getBoxModel', { backendNodeId })
      const [x, y, , , right, bottom] = model.border
      if (x < 1440 && y < 900 && right > 0 && bottom > 0) visible.add(backendNodeId)
    }))
    const order = []
    // Chrome can give its own toolbar a turn before returning to the first control.
    for (let i = 0; i < controls.length + 4; i++) {
      await page.press('Tab')
      const active = (await page.tree()).find(node => isControl(node) && property(node, 'focused'))
      if (!active) continue
      order.push(active.backendDOMNodeId)
      if (order.length > 1 && order[0] === order.at(-1)) break
    }
    const faults = accessibilityFaults(nodes, order, visible)
    page.log.push(`${state} accessibility: ${JSON.stringify(faults)}`)
    try { checkFaults(faults, known[state]) }
    catch (error) { throw Error(state + ' page: ' + error.message) }
  }
}

async function pictures(page) {
  await saved(page, 0)
  const images = new Map()
  for (const state of ['empty', 'demo', 'menu']) {
    if (state === 'demo') await loadDemo(page)
    if (state === 'menu') await click(page, 'Project menu')
    for (const [w, h] of [[1440, 900], [1024, 768]]) {
      await page.resize(w, h)
      await painted(page)
      images.set(`${state}-${w}x${h}`, await page.picture())
    }
    await page.resize(1440, 900)
    await painted(page)
  }
  return images
}

async function check(url, name, test) {
  const page = await open(url)
  try {
    await button(page, 'Load the demo song')
    const result = await test(page)
    await healthy(page)
    console.log('Passed:', name)
    return result
  } catch (error) {
    await mkdir(output, { recursive: true })
    const picture = await page.picture().catch(() => null)
    if (picture) await writeFile(join(output, name + '.png'), picture)
    await writeFile(join(output, name + '.log'), [error.message, ...page.log].join('\n'))
    throw Error(`${name}: ${error.message}. See ${output}`)
  } finally {
    await page.close()
  }
}

async function withSite(folder, work) {
  const server = serve(folder)
  server.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    return await work('http://127.0.0.1:' + server.address().port + '/')
  } finally {
    server.close()
    server.closeAllConnections()
  }
}

async function compare(before, after) {
  const lines = ['### Bloodline page comparison']
  for (const [name, image] of after) {
    const other = before.get(name)
    const { changed, png } = comparePng(other, image)
    if (!changed) continue
    await mkdir(output, { recursive: true })
    await writeFile(join(output, name + '-before.png'), other)
    await writeFile(join(output, name + '-after.png'), image)
    await writeFile(join(output, name + '-changes.png'), png)
    lines.push(`- ${name}: ${changed} changed pixels`)
  }
  if (lines.length === 1) lines.push('All six pictures match.')
  console.log(lines.join('\n'))
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n')
}

async function main(args) {
  const at = args.indexOf('--panels')
  const all = at >= 0 && args.splice(at, 1).length > 0
  const onlyAt = args.indexOf('--only')
  const only = onlyAt >= 0 ? args.splice(onlyAt, 2)[1]?.split(',').filter(Boolean) : undefined
  const index = args.indexOf('--compare')
  const other = index >= 0 ? args.splice(index, 2)[1] : undefined
  if (args.length > 1 || (index >= 0 && !other) || (onlyAt >= 0 && !only?.length)) throw Error('Usage: node tools/page_check.mjs [folder] [--compare other/dist] [--panels] [--only panel,panel]')
  const images = await withSite(args[0] ?? 'dist', async url => {
    const panels = () => checkPanels(() => open(url), { folder: join(output, 'panels'), readPng, all, only }).then(() => console.log('Passed: panels'))
    if (only) return panels()
    await check(url, 'startup', startup)
    await check(url, 'slowStart', slowStart)
    await check(url, 'firstClick', firstClick)
    if (all) return panels()
    await check(url, 'plantedFaults', (page) => plantedFaults(page, readPng))
    const tests = { playback, roundTrip, accessibility, pictures }
    const results = await Promise.allSettled(Object.entries(tests).map(([name, test]) => check(url, name, test)))
    const failed = results.filter(r => r.status === 'rejected')
    if (failed.length) throw Error(failed.map(r => r.reason.message).join('\n'))
    await panels()
    return results.at(-1).value
  })
  if (other) await compare(await withSite(other, url => check(url, 'reference', pictures)), images)
}

// Picture comparison and accessibility rules
import { crc32, deflateSync, inflateSync } from 'node:zlib'

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

function chunk(type, data) {
  const out = Buffer.alloc(data.length + 12)
  out.writeUInt32BE(data.length)
  out.write(type, 4)
  data.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4)
  return out
}

export function encodePng(width, height, rgba) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 6
  const stride = 4 * width
  const rows = Buffer.alloc(height * (stride + 1))
  for (let y = 0; y < height; y++) rgba.copy(rows, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  return Buffer.concat([pngSignature, chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

function paeth(left, up, corner) {
  const a = Math.abs(up - corner)
  const b = Math.abs(left - corner)
  const c = Math.abs(left + up - 2 * corner)
  return a <= b && a <= c ? left : b <= c ? up : corner
}

// Chrome captures non-interlaced 8-bit RGB or RGBA. Decode scanline filters
// before comparing pixels so compression and chunk boundaries do not matter.
export function readPng(bytes) {
  function requirePng(ok, why) {
    if (!ok) throw new Error('Invalid PNG: ' + why)
  }
  requirePng(bytes.subarray(0, 8).equals(pngSignature), 'signature')
  let width, height, channels
  const data = []
  let offset = 8
  while (true) {
    requirePng(offset + 12 <= bytes.length, 'truncated chunk')
    const size = bytes.readUInt32BE(offset)
    const type = bytes.toString('latin1', offset + 4, offset + 8)
    const end = offset + 8 + size
    requirePng(end + 4 <= bytes.length, 'truncated ' + type)
    requirePng(crc32(bytes.subarray(offset + 4, end)) === bytes.readUInt32BE(end), type + ' CRC')
    const payload = bytes.subarray(offset + 8, end)
    if (type === 'IHDR') {
      requirePng(offset === 8 && size === 13, 'header')
      width = payload.readUInt32BE()
      height = payload.readUInt32BE(4)
      requirePng(width && height && width <= 8192 && height <= 8192, 'dimensions')
      requirePng(payload[8] === 8 && [2, 6].includes(payload[9]) && payload.readUIntBE(10, 3) === 0, 'unsupported format')
      channels = payload[9] === 6 ? 4 : 3
    } else {
      requirePng(width, 'missing header')
      if (type === 'IDAT') data.push(payload)
      else if (type === 'IEND') {
        requirePng(size === 0 && end + 4 === bytes.length && data.length, 'end')
        break
      } else requirePng(type === 'PLTE' || /^[a-z]/.test(type), 'unknown critical chunk')
    }
    offset = end + 4
  }
  const stride = width * channels + 1
  const rows = inflateSync(Buffer.concat(data), { maxOutputLength: height * stride })
  requirePng(rows.length === height * stride, 'scanline count')
  const rgba = Buffer.alloc(width * height * 4, 255)
  for (let y = 0; y < height; y++) {
    const filter = rows[y * stride]
    requirePng(filter <= 4, 'filter')
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < channels; c++) {
        const i = (y * width + x) * 4 + c
        const a = x ? rgba[i - 4] : 0
        const b = y ? rgba[i - width * 4] : 0
        const corner = x && y ? rgba[i - width * 4 - 4] : 0
        const predictor = filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b :
          filter === 3 ? (a + b) >> 1 : paeth(a, b, corner)
        rgba[i] = rows[y * stride + 1 + x * channels + c] + predictor
      }
    }
  }
  return { width, height, rgba }
}

export function comparePng(before, after) {
  const a = readPng(before)
  const b = readPng(after)
  const width = Math.max(a.width, b.width)
  const height = Math.max(a.height, b.height)
  const marked = Buffer.alloc(width * height * 4)
  let changed = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const was = x < a.width && y < a.height
      const now = x < b.width && y < b.height
      const i = (y * width + x) * 4
      const j = (y * b.width + x) * 4
      if (was !== now || (now && a.rgba.readUInt32BE((y * a.width + x) * 4) !== b.rgba.readUInt32BE(j))) {
        marked.writeUInt32BE(0xff007fff, i)
        changed++
      } else if (now) {
        const grey = (b.rgba[j] + b.rgba[j + 1] + b.rgba[j + 2]) / 4
        marked[i] = marked[i + 1] = marked[i + 2] = grey
        marked[i + 3] = 255
      }
    }
  }
  return { changed, png: changed ? encodePng(width, height, marked) : null }
}

const controlRoles = new Set([
  'button', 'togglebutton', 'switch', 'checkbox', 'radio', 'slider', 'spinbutton', 'textbox', 'combobox',
  'listbox', 'searchbox', 'link', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'treeitem',
])
const property = (node, name) => node.properties?.find(p => p.name === name)?.value?.value
export function isControl(node) {
  const role = node.role?.value
  // The face's surface has tabindex=-1 as a focus fallback. Tab visits its controls.
  if (role === 'group' && node.name?.value === 'Instrument') return false
  return !node.ignored && role !== 'RootWebArea' && (controlRoles.has(role) || Boolean(property(node, 'focusable')))
}

// Backend IDs change across runs. Use roles, names and occurrence counts for
// stable fault descriptions, and IDs only for matching focus within this page.
export function accessibilityFaults(nodes, tabOrder, visible) {
  const faults = []
  const names = new Map()
  const reached = new Set(tabOrder)
  const controls = nodes.filter(isControl)
  if (!controls.length) faults.push('No controls in the accessibility tree')
  for (const node of controls) {
    const id = node.backendDOMNodeId
    const role = node.role?.value
    const name = node.name?.value?.trim().replace(/\s+/g, ' ') ?? ''
    if (!role || ['none', 'generic', 'presentation'].includes(role)) faults.push('Missing role: ' + name)
    if (!name) faults.push('Missing name: ' + role)
    if (name && (role === 'button' || role === 'togglebutton') && (!visible || visible.has(id))) {
      names.set(name, (names.get(name) ?? 0) + 1)
    }
    // Tab stops at one clip, or at the arrangement. The arrow keys reach the others: e2e/tests/keyboard.spec.mjs.
    const byArrows = property(node, 'roledescription') === 'clip'
    if (!property(node, 'disabled') && !reached.has(id) && !byArrows) faults.push('Tab missed ' + role + ': ' + name)
  }
  for (const [name, count] of names) if (count > 1) faults.push('Duplicate button: ' + name + ' (' + count + ')')
  if (tabOrder.length && (tabOrder.length < 2 || tabOrder[0] !== tabOrder.at(-1))) faults.push('Tab did not return to start')
  const counts = new Map()
  for (const fault of faults) counts.set(fault, (counts.get(fault) ?? 0) + 1)
  return [...counts].map(([fault, count]) => count > 1 ? fault + ' × ' + count : fault).sort()
}

export function checkFaults(actual, known) {
  const messages = []
  for (const fault of actual) if (!Object.hasOwn(known, fault)) messages.push('New fault: ' + fault)
  for (const [fault, reason] of Object.entries(known)) {
    if (!reason?.trim()) messages.push('Explain known fault: ' + fault)
    if (!actual.includes(fault)) messages.push('No longer reproduced: ' + fault)
  }
  if (messages.length) throw new Error(messages.join('\n'))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
