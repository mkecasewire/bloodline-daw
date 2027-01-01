// A small WebDriver client for Firefox with the parts of tools/browser.mjs that tools/song_check.mjs needs.
// It needs Firefox and geckodriver on PATH.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const KEYS = {
  Enter: '\uE007', Escape: '\uE00C', Tab: '\uE004', Delete: '\uE017', Backspace: '\uE003', End: '\uE010', Home: '\uE011',
  ArrowLeft: '\uE012', ArrowUp: '\uE013', ArrowRight: '\uE014', ArrowDown: '\uE015', F10: '\uE03A',
}
// The bits for modifiers are those of the Chrome DevTools Protocol.
const MODIFIERS = [[1, '\uE00A'], [2, '\uE009'], [4, '\uE03D'], [8, '\uE008']]
const PREFS = {
  'media.navigator.streams.fake': true,
  'media.navigator.permission.disabled': true,
  'media.autoplay.default': 0,
  'media.autoplay.blocking_policy': 0,
  'devtools.console.stdout.content': true,
  'browser.download.folderList': 2,
  'browser.download.useDownloadDir': true,
  'browser.download.always_ask_before_handling_new_types': false,
}

/** Opens a page in a fresh profile, 1440 by 900, with more preferences if needed. Always await page.close() in a finally block. */
export async function open(url, _switches = [], more = {}) {
  const profile = await mkdtemp(join(tmpdir(), 'bloodline-'))
  const folder = join(profile, 'downloads')
  await mkdir(folder)
  // Its own process group, so that close() ends Firefox too when it no longer answers.
  const driver = spawn('geckodriver', ['--port', '0'], { stdio: ['ignore', 'pipe', 'pipe'], detached: true })
  const exited = once(driver, 'exit').catch(() => {})
  const log = []
  const errors = []
  let failed
  driver.on('error', error => { failed = Error(`Could not start geckodriver. ${error.message}`) })
  let base
  for (const stream of [driver.stdout, driver.stderr]) {
    let rest = ''
    stream.setEncoding('utf8')
    stream.on('data', data => {
      const lines = (rest + data).split('\n')
      rest = lines.pop()
      for (const line of lines) {
        log.push(line)
        base ??= line.match(/Listening on (127\.0\.0\.1:\d+)/)?.[1]
        // Firefox also prints the faults of its own parts. Those of the page come with its address.
        if (/^JavaScript error: https?:/.test(line)) errors.push(line)
      }
    })
  }

  let session
  async function call(method, path, body) {
    // Not AbortSignal.timeout: with it, Node waited for ever for a Firefox that had frozen.
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(Error(`Firefox did not answer ${method} ${path} for 40 seconds`)), 40_000)
    try {
      const answer = await fetch(`http://${base}/session${path}`, {
        method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
      })
      const { value } = await answer.json()
      if (!answer.ok) throw Error(`${method} ${path}: ${value.message}`)
      return value
    } finally {
      clearTimeout(timer)
    }
  }
  const ask = (method, path, body) => call(method, `/${session}${path}`, body)
  async function close() {
    try {
      if (session) await ask('DELETE', '').catch(() => {})
    } finally {
      try {
        process.kill(-driver.pid, 'SIGKILL')
      } catch {}
      await exited
      await rm(profile, { recursive: true, force: true, maxRetries: 3 })
    }
  }

  async function run(expression) {
    const { value, error } = await ask('POST', '/execute/async', {
      script: `const done = arguments[0]
        Promise.resolve().then(() => (${expression})).then(value => done({ value }), error => done({ error: String(error) }))`,
      args: [],
    })
    if (error) throw Error(error)
    return value
  }

  // Holds the modifiers during one pointer or key action. Every list of actions has as many steps.
  function act(kind, action, modifiers = 0) {
    const held = MODIFIERS.filter(([bit]) => modifiers & bit).map(([, value]) => value)
    const pauses = n => Array.from({ length: n }, () => ({ type: 'pause' }))
    const down = held.map(value => ({ type: 'keyDown', value }))
    const up = held.map(value => ({ type: 'keyUp', value }))
    const source = kind === 'pointer' ? { type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' } } : { type: 'key', id: 'key' }
    return ask('POST', '/actions', { actions: [
      { type: 'key', id: 'modifiers', actions: [...down, ...pauses(action.length), ...up] },
      { ...source, actions: [...pauses(held.length), ...action, ...pauses(held.length)] },
    ] })
  }
  const to = (x, y) => ({ type: 'pointerMove', x: Math.round(x), y: Math.round(y), duration: 0 })
  const DOWN = { type: 'pointerDown', button: 0 }
  const UP = { type: 'pointerUp', button: 0 }

  const known = new Set()
  const downloads = []
  try {
    for (const end = Date.now() + 20_000; !base;) {
      if (failed || Date.now() > end) throw failed ?? Error('geckodriver did not start.')
      await delay(50)
    }
    const made = await call('POST', '', { capabilities: { alwaysMatch: {
      'moz:firefoxOptions': { args: ['-headless'], prefs: { ...PREFS, ...more, 'browser.download.dir': folder } },
    } } })
    session = made.sessionId
    log.push(`Firefox ${made.capabilities.browserVersion}`)
    await ask('POST', '/url', { url })
    const [w, h] = await run('[outerWidth - innerWidth, outerHeight - innerHeight]')
    await ask('POST', '/window/rect', { width: 1440 + w, height: 900 + h })
    // Firefox answers before the page has its new size and the app has drawn with it.
    await run(`new Promise(done => {
      const drawn = () => requestAnimationFrame(() => requestAnimationFrame(done))
      const look = () => innerWidth === 1440 ? drawn() : setTimeout(look, 10)
      look()
    })`)
    const drag = (x, y, endX, endY) => act('pointer', [to(x, y), DOWN, to(endX, endY), UP])
    return {
      profile, log, errors, run, close, drag,
      click: (x, y) => drag(x, y, x, y),
      /** The finished downloads, as paths from `profile`. */
      get downloads() {
        const names = readdirSync(folder)
        // The next download can have the name of one that was moved away.
        for (const name of known) if (!names.includes(name)) known.delete(name)
        for (const name of names) {
          // Firefox first takes the name with an empty file.
          if (known.has(name) || name.endsWith('.part') || names.includes(name + '.part') || !statSync(join(folder, name), { throwIfNoEntry: false })?.size) continue
          known.add(name)
          downloads.push(join('downloads', name))
        }
        return downloads
      },
      allowDownloads: async () => {},
      move: (x, y, modifiers) => act('pointer', [to(x, y)], modifiers),
      down: (x, y, modifiers) => act('pointer', [to(x, y), DOWN], modifiers),
      up: (x, y, modifiers) => act('pointer', [to(x, y), UP], modifiers),
      press: (key, modifiers) => act('key', ['keyDown', 'keyUp'].map(type => ({ type, value: KEYS[key] ?? key })), modifiers),
      reload: () => ask('POST', '/refresh', {}),
      /** Opens an address and waits until it has loaded. */
      go: url => ask('POST', '/url', { url }),
      /** Drops a file or a folder on a point. A page cannot be given a real one here, so it gets events with its bytes. */
      async drop(path, x, y) {
        if (statSync(path).isDirectory()) return run(folderDrop(await tree(path), x, y))
        const data = (await readFile(path)).toString('base64')
        await run(`(() => {
          const bytes = Uint8Array.from(atob(${JSON.stringify(data)}), c => c.charCodeAt(0))
          const dataTransfer = new DataTransfer()
          dataTransfer.items.add(new File([bytes], ${JSON.stringify(basename(path))}))
          const place = { clientX: ${x}, clientY: ${y}, bubbles: true, cancelable: true, dataTransfer }
          const target = document.elementFromPoint(${x}, ${y})
          for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, place))
        })()`)
      },
      picture: async () => Buffer.from(await ask('GET', '/screenshot'), 'base64'),
    }
  } catch (error) {
    await close()
    throw Error(`${error.message}\n${log.slice(-20).join('\n')}`)
  }
}

/** A file as its name and bytes, a folder as its name and what is in it. */
async function tree(path) {
  const name = basename(path)
  if (!statSync(path).isDirectory()) return { name, data: (await readFile(path)).toString('base64') }
  return { name, inside: await Promise.all((await readdir(path)).map(inner => tree(join(path, inner)))) }
}

/** The script that drops a folder as a browser gives it to a page: by entries, which list what is inside a part at a time. */
export const folderDrop = (folder, x, y) => `(() => {
  const entry = ({ name, data, inside }) => inside
    ? { name, isDirectory: true, isFile: false, createReader() {
        const parts = [inside.map(entry), []]
        return { readEntries: done => done(parts.shift() ?? []) }
      } }
    : { name, isDirectory: false, isFile: true, file: done => done(new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], name)) }
  const item = { kind: 'file', type: '', webkitGetAsEntry: () => entry(${JSON.stringify(folder)}) }
  const dataTransfer = { types: ['Files'], items: [item], files: [], dropEffect: 'copy', effectAllowed: 'all', getData: () => '' }
  const target = document.elementFromPoint(${x}, ${y})
  for (const type of ['dragenter', 'dragover', 'drop']) {
    const event = new DragEvent(type, { clientX: ${x}, clientY: ${y}, bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', { value: dataTransfer })
    target.dispatchEvent(event)
  }
})()`
