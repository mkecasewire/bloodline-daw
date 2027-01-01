// Does one step at a time in the built page, as a person would, and says what went wrong.
import { readFileSync } from 'node:fs'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { open } from '../browser.mjs'
import { writeLiveSong } from '../live_song.mjs'

const text = (file) => readFileSync(new URL(file, import.meta.url), 'utf8')
const PROBE = text('probe.js')
// The app's own worker, after the made-up companion has taken the place of the socket.
const FILES = {
  '/robot/companion.js': text('companion.js'),
  '/robot/companion-worker.js': `import './companion.js'\nimport '../companion-worker.js'\n`,
}
export const ALT = 1
export const CTRL = 2
export const SHIFT = 8
export const SIZE = { w: 1440, h: 900 }
const LANES = { x: 208, y: 98, row: 66 }
const SEARCH = 'Find a command, track, clip or audio file'
// The robot may have chosen another language.
const WORDS = ['i18n', 'i18n_nl'].map((file) => readFileSync(new URL(`../../app/${file}.blood`, import.meta.url), 'utf8')).join('')
const inAll = (key) => [...WORDS.matchAll(new RegExp(`"${key}" => \\.Some\\("([^"]+)"`, 'g'))].map(([, word]) => word + ' (Space)')
const [PLAY, PAUSE] = ['bar.play', 'bar.pause'].map(inAll)
const CODES = { Home: 36, End: 35, PageUp: 33, PageDown: 34, Delete: 46, F2: 113, F10: 121 }
// What the app rightly says in words: a refused file, a silent test microphone, a program that is not there.
const EXPECTED_ERRORS = /ERR_CONNECTION_REFUSED|WebSocket connection to 'ws:\/\/(127\.0\.0\.1|localhost)|Permissions? policy|AudioContext was not allowed/

/** Has a server from `serve` deliver the made-up companion too. */
export function withCompanion(server) {
  const [answer] = server.listeners('request')
  server.off('request', answer)
  return server.on('request', (request, response) => {
    const file = FILES[request.url]
    if (!file) return answer(request, response)
    response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' })
    response.end(file)
  })
}

/** What the robot looks for. `kind` groups the same fault with other numbers and names in it. */
export class Fault extends Error {
  constructor(message, detail = '') {
    super(message)
    this.detail = detail
    // Where two songs differ belongs to the fault, but not what stands there.
    this.kind = message.split('\n')[0].replace(/( at [\w.]+): .* became .*/, '$1').replace(/^(Reloading at once loses work).*/, '$1').replace(/"[^"]*"|“[^”]*”/g, '"…"').replace(/blob:\S+/g, 'blob:…').replace(/\d+(\.\d+)?/g, '#').slice(0, 160)
  }
}

/** A quarter of a second of a tone, as a WAV file. */
function wav() {
  const file = Buffer.alloc(44 + 24000)
  file.write('RIFF', 0); file.writeUInt32LE(36 + 24000, 4); file.write('WAVEfmt ', 8)
  file.writeUInt32LE(16, 16); file.writeUInt16LE(1, 20); file.writeUInt16LE(1, 22); file.writeUInt32LE(48000, 24)
  file.writeUInt32LE(96000, 28); file.writeUInt16LE(2, 32); file.writeUInt16LE(16, 34); file.write('data', 36); file.writeUInt32LE(24000, 40)
  for (let i = 0; i < 12000; i++) file.writeInt16LE(Math.round(9000 * Math.sin(i * 0.06)), 44 + 2 * i)
  return file
}

// Two notes of a beat each, in a file of 96 ticks for a beat.
const MIDI = Buffer.from('4d546864000000060000000100604d54726b0000001400903c6460803c00009040646080400000ff2f00', 'hex')

export async function hands(address) {
  const page = await open('about:blank', [
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required',
  ])
  const files = { 'tone.wav': join(page.profile, 'tone.wav'), 'notes.mid': join(page.profile, 'notes.mid'), 'damaged.bloodline': join(page.profile, 'damaged.bloodline') }
  files['Harbour Project'] = await writeLiveSong(page.profile)
  await writeFile(files['tone.wav'], wav())
  await writeFile(files['notes.mid'], MIDI)
  await writeFile(files['damaged.bloodline'], 'PK\x03\x04 not really')
  await page.allowDownloads(page.profile)
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: PROBE })
  // The windows of instruments would lie over the song that the robot works on.
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `if (window === top)
    localStorage.setItem('bloodline-settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('bloodline-settings')), autoWindows: false }))` })
  // A button for a file opens nothing; files come in by dropping them.
  await page.send('Page.setInterceptFileChooserDialog', { enabled: true })
  let size = SIZE
  // Whether a key may do something else now, by “Change the keys…”.
  let rekeyed = false
  // Each message of the app, and after how many steps it was there.
  const said = new Map()

  async function run(expression) {
    try {
      return await page.run(expression)
    } catch (error) {
      if (/Timed out/.test(error.message)) throw new Fault('The page does not answer any more')
      throw error
    }
  }
  const ask = (name, ...args) => run(`robot.${name}(${args.map((arg) => JSON.stringify(arg)).join(', ')})`)
  const frame = () => run('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))')

  async function until(probe, ms = 8000) {
    for (const end = Date.now() + ms; Date.now() < end; await delay(30)) {
      const value = await probe()
      if (value) return value
    }
  }

  async function start() {
    if (!(await until(() => run('!!window.robot?.handle && !!document.querySelector("#access button")').catch(() => false), 20_000))) {
      await healthy()
      throw new Fault('The app does not start')
    }
    await frame()
  }

  /** Throws when the page has reported an error or shows the rescue panel. */
  async function healthy() {
    const found = page.errors.find((text) => !EXPECTED_ERRORS.test(text))
    const { dialog, report, notice } = await ask('look').catch((error) => { if (error instanceof Fault) throw error; return {} })
    if (dialog) throw new Fault('The rescue panel opened: ' + dialog, `${report}\n${page.log.slice(-12).join('\n')}`)
    if (found) throw new Fault('The page reported: ' + found.split('\n')[0], found)
    for (const line of (notice ?? '').split('\n').filter(Boolean)) said.set(line, (said.get(line) ?? 0) + 1)
    const bad = notice?.match(/^.*(could not be opened|could not be read|went wrong|could not start|is not a function|undefined|refused the|unreachable|missing from storage|returned invalid audio).*$/m)
    if (bad) throw new Fault('The app said: ' + bad[0])
  }

  const mouse = (type, x, y, more = {}) => page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', ...more })
  const BUTTONS = { left: 1, right: 2 }

  async function press(name, mods = 0) {
    const code = CODES[name] ?? { Tab: 9, Enter: 13, Escape: 27, ' ': 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[name] ?? name.toUpperCase().charCodeAt(0)
    const params = { key: mods & SHIFT && name.length === 1 ? name.toUpperCase() : name, modifiers: mods, windowsVirtualKeyCode: code }
    // Without the text, Enter would not send a form of the page.
    if (name === 'Enter' && !(mods & (CTRL | ALT))) params.text = '\r'
    const text = params.text ? { type: 'keyDown' } : name.length === 1 && !(mods & (CTRL | ALT)) ? { type: 'keyDown', text: params.key } : { type: 'rawKeyDown' }
    await page.send('Input.dispatchKeyEvent', { ...params, ...text })
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...params, text: undefined })
  }

  /** Where a step points: a control by its name, or a place in the window. */
  async function place({ on, nth = 0, x, y }) {
    if (on === undefined) return { x: Math.min(x, size.w - 1), y: Math.min(y, size.h - 1) }
    const found = (await ask('controls')).filter((c) => c.name === on)[nth]
    return found && { x: found.x + found.w * (x ?? 0.5), y: found.y + found.h * (y ?? 0.5) }
  }

  async function drop(name, at) {
    // A name with a folder is a file of the repository, such as a kept song of an old version.
    const file = files[name] ?? fileURLToPath(new URL('../../' + name, import.meta.url))
    const data = { items: [], files: [file], dragOperationsMask: 1 }
    for (const type of ['dragEnter', 'dragOver', 'drop']) await page.send('Input.dispatchDragEvent', { type, x: at.x, y: at.y, data })
    await delay(150)
  }

  /** Ends what is held or open, and waits until nothing changes the song by itself. */
  async function calm() {
    for (let i = 0; i < 4; i++) await press('Escape')
    await frame()
    let last
    await until(async () => {
      const { revision, busy } = await ask('look')
      const still = revision === last && !busy
      last = revision
      if (!still) await delay(120)
      return still
    }, 30_000)
  }

  const song = async () => {
    const { project, notes } = await ask('song')
    return { project, notes }
  }
  const difference = (a, b) => run(`robot.difference(${JSON.stringify(a)}, ${JSON.stringify(b)})`)

  /** Presses a key until it no longer changes the song. */
  async function all(mods) {
    const revision = async () => (await ask('look')).revision
    for (let count = 0; count < 110; count++) {
      const before = await revision()
      await press('z', mods)
      if ((await revision()) !== before) continue
      await frame()
      if ((await revision()) === before) return
    }
  }

  async function history() {
    // Work that ends by itself, such as an import, may change the song in between. Then the second look is right.
    for (let look = 0; ; look++) {
      await calm()
      await all(CTRL | SHIFT)
      const before = await song()
      await all(CTRL)
      await healthy()
      await all(CTRL | SHIFT)
      const changed = await difference(before, await song())
      if (!changed) return
      if (look) throw new Fault('Undoing everything and doing it again gives another song' + changed)
    }
  }

  // The field may stick out of a small window, so what matters is that it takes the typing.
  const searching = (yes) => until(async () => ((await ask('look')).focus === SEARCH) === yes, 6000)
  const shows = (names) => until(async () => (await ask('controls')).some((c) => names.includes(c.name)), 6000)

  async function stuck(verb) {
    const { focus, status, notice } = await ask('look')
    throw new Fault(`The song does not ${verb} any more`, `The keyboard is at “${focus}”. The status line says “${status}”. ${notice}`)
  }

  /** Whether the search opens and closes and the song starts and stops, whatever happened before. */
  async function obeys() {
    if (rekeyed) return
    await press('k', CTRL)
    if (!(await searching(true))) throw new Fault('Ctrl+K does not open the search any more')
    await press('Escape')
    if (!(await searching(false))) throw new Fault('Escape does not close the search any more')
    if ((await ask('controls')).some((c) => PAUSE.includes(c.name))) await press(' ')
    if (!(await shows(PLAY))) await stuck('stop')
    for (const [names, verb] of [[PAUSE, 'play'], [PLAY, 'stop']]) {
      await press(' ')
      if (await shows(names)) continue
      // On a busy computer the button may lag behind the sound, and the key then did the opposite.
      await press(' ')
      if (!(await shows(names))) await stuck(verb)
      said.set(`The song did not ${verb} until the second press`, 1)
    }
  }

  const steps = {
    async click({ count = 1, button = 'left', mods = 0, ...step }) {
      const at = await place(step)
      if (!at) return
      rekeyed ||= /^(Change|Remove) the keys of /.test(step.on)
      await mouse('mouseMoved', at.x, at.y, { button: 'none', modifiers: mods })
      for (let clickCount = 1; clickCount <= count; clickCount++) {
        await mouse('mousePressed', at.x, at.y, { button, buttons: BUTTONS[button], clickCount, modifiers: mods })
        await mouse('mouseReleased', at.x, at.y, { button, clickCount, modifiers: mods })
      }
    },
    async drag({ dx, dy, mods = 0, during, ...step }) {
      const at = await place(step)
      if (!at) return
      await mouse('mouseMoved', at.x, at.y, { button: 'none', modifiers: mods })
      await mouse('mousePressed', at.x, at.y, { buttons: 1, clickCount: 1, modifiers: mods })
      for (const share of [0.3, 1]) {
        await mouse('mouseMoved', at.x + dx * share, at.y + dy * share, { buttons: 1, modifiers: mods })
        await frame()
        if (during && share < 1) await press(during.key, during.mods)
      }
      await mouse('mouseReleased', at.x + dx, at.y + dy, { clickCount: 1, modifiers: mods })
    },
    wheel: ({ dx, dy, mods = 0, x, y }) => page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: dx, deltaY: dy, modifiers: mods }),
    key: ({ key, mods }) => press(key, mods),
    async type({ text }) {
      await press('a', CTRL)
      await page.type(text)
      await press('Enter')
    },
    async find({ name }) {
      await press('k', CTRL)
      await frame()
      await page.type(name)
      await frame()
      await press('Enter')
    },
    async size({ w, h }) {
      size = { w, h }
      await page.resize(w, h)
    },
    // For the demo song only until it is there.
    wait: ({ ms, tracks }) => (tracks ? until(async () => (await ask('song')).project.tracks.length >= tracks, ms) : delay(ms)),
    drop: ({ file, x, y }) => drop(file, { x, y }),
    /** Loads the page again, at once or after the song was stored. The song must still be there. */
    async reload({ soon }) {
      if (!soon) {
        await calm()
        await delay(900)
      }
      let before = await song()
      await run('window.robot.old = true')
      await page.send('Page.reload')
      await until(() => run('!!window.robot && !robot.old').catch(() => false))
      await start()
      await healthy()
      const left = await ask('left')
      if (soon && left) before = { project: left.project, notes: left.notes }
      const changed = await difference(before, await ask('reloaded'))
      if (changed) throw new Fault((soon ? 'Reloading at once loses work' : 'Reloading loses work') + changed)
    },
    /** Saves a copy, opens it, and compares. */
    async copy({ sound = false }) {
      await calm()
      const before = await song()
      let count = page.downloads.length
      await press('s', CTRL)
      // Another file that was asked for earlier may come first.
      const id = await until(async () => {
        // With plugins that have played, the app first asks whether to add their sound.
        const box = (await ask('controls')).find(({ name }) => name.startsWith('With the sound of plugins'))
        if (box) {
          if (sound) await steps.click({ on: box.name })
          await steps.click({ on: 'Continue' })
        }
        const next = page.downloads[count]
        if (!next) return
        count++
        return (await readFile(join(page.profile, next))).includes('project.json') && next
      })
      // The app says why it has no file, for example because work is under way.
      if (!id) return
      // The song may have changed by itself, when work ended that was begun earlier.
      if (await difference(before, await song())) return
      files['song.bloodline'] = join(page.profile, 'song.bloodline')
      await rename(join(page.profile, id), files['song.bloodline'])
      await drop('song.bloodline', { x: 700, y: 300 })
      await until(async () => (await ask('controls')).some((c) => c.name === 'Open file'), 1000)
      await steps.click({ on: 'Open file' })
      await delay(700)
      await calm()
      const changed = await difference(before, await song())
      if (changed) throw new Fault('A saved copy opens as another song' + changed)
    },
    /** Tries a variant, and goes back to the first one, which must still be the same. */
    async variant({ name }) {
      const open = async () => {
        await steps.find({ name: 'Try a variant…' })
        return shows(['New variant name', 'Switch'])
      }
      await calm()
      // A song needs a change before it is stored.
      await delay(900)
      if (!(await open()) || !(await shows(['New variant name']))) return calm()
      const before = await song()
      await steps.click({ on: 'New variant name' })
      await steps.type({ text: name })
      // The app refuses a name that is taken, and says so in the panel.
      if (!(await until(async () => !(await ask('modal'))))) return calm()
      await calm()
      let changed = await difference(before, await song())
      if (changed) throw new Fault('A new variant is another song' + changed)
      await steps.find({ name: 'Add instrument track' })
      await calm()
      if (!(await open())) return calm()
      // The first of them is the newest, which is the song from before.
      await steps.click({ on: 'Switch' })
      await until(async () => !(await ask('modal')))
      await calm()
      changed = await difference(before, await song())
      if (changed) throw new Fault('Going back to a variant gives another song' + changed)
    },
    companion: ({ act, value }) => ask('companion', act, value),
    async look() {
      const wrong = await ask('inspect')
      if (wrong) throw new Fault(wrong)
    },
    async check() {
      await steps.look()
      await history()
      await steps.look()
      await obeys()
    },
  }

  await page.send('Page.navigate', { url: address })
  await start().catch(async (error) => {
    await page.close()
    throw error
  })

  return {
    page, healthy, said,
    controls: () => ask('controls'),
    look: () => ask('look'),
    song: () => ask('song'),
    lanes: LANES,
    size: () => size,
    async act(step) {
      await steps[step.do](step)
      await frame()
      await healthy()
    },
    close: () => page.close(),
  }
}

const KEYS = { ' ': 'Space', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', PageUp: 'Page Up', PageDown: 'Page Down' }
const keys = (key, mods = 0) => [mods & CTRL && 'Ctrl', mods & ALT && 'Alt', mods & SHIFT && 'Shift', KEYS[key] ?? (key.length === 1 ? key.toUpperCase() : key)].filter(Boolean).join('+')

/** A step in words that a person can follow. */
export function describe(step) {
  const { on, nth, x, y, mods } = step
  const where = on === undefined ? `${Math.round(x)}, ${Math.round(y)}` : `“${on}”${nth ? ` (number ${nth + 1})` : ''}`
  const held = mods ? ` with ${keys('', mods).replace(/\+$/, '')}` : ''
  switch (step.do) {
    case 'click': return `${step.button === 'right' ? 'Right-click' : step.count === 2 ? 'Double-click' : 'Click'} ${where}${held}`
    case 'drag': return `Drag from ${where} by ${step.dx}, ${step.dy}${held}${step.during ? `, and press ${keys(step.during.key, step.during.mods)} on the way` : ''}`
    case 'wheel': return `Turn the wheel by ${step.dx}, ${step.dy} at ${where}${held}`
    case 'key': return `Press ${keys(step.key, mods)}`
    case 'type': return `Select all, type “${step.text}” and press Enter`
    case 'find': return `Press Ctrl+K, type “${step.name}” and press Enter`
    case 'size': return `Make the window ${step.w} by ${step.h}`
    case 'wait': return step.tracks ? 'Wait until the song is there' : `Wait ${step.ms} ms`
    case 'drop': return `Drop the file ${step.file} at ${where}`
    case 'reload': return step.soon ? 'Reload the page at once' : 'Wait a second and reload the page'
    case 'copy': return `Save a copy with Ctrl+S${step.sound ? ', with the sound of plugins if it asks,' : ''} and open it`
    case 'variant': return `Try a variant called “${step.name}”, add a track there, and switch back`
    case 'companion': return { on: 'Start the made-up companion', off: 'Stop the made-up companion', turn: `Turn the first knob to ${step.value} in the window of every made-up plugin`, crash: 'Let every made-up plugin crash' }[step.act]
    case 'look': return 'Look whether the song can be saved, opened and played'
    case 'check': return 'Undo everything, redo everything, look at the song, open the search, and play'
  }
}
