// A small Chrome DevTools Protocol client. Chrome reads fd 3 and writes fd 4.
// Each message is UTF-8 JSON terminated by a zero byte.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { access, mkdtemp, rm } from 'node:fs/promises'
import { constants } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

async function executable() {
  if (process.env.BLOODLINE_BROWSER) return process.env.BLOODLINE_BROWSER
  const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome', 'chrome.exe']
  const paths = (process.env.PATH ?? '').split(delimiter).flatMap(dir => names.map(name => join(dir, name)))
  paths.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium')
  // Where cloud machines have the browser of Playwright.
  if (process.env.PLAYWRIGHT_BROWSERS_PATH) paths.push(join(process.env.PLAYWRIGHT_BROWSERS_PATH, 'chromium'))
  for (const path of paths) {
    try { await access(path, constants.X_OK); return path } catch {}
  }
  throw Error('Chrome or Chromium not found. Install it or set BLOODLINE_BROWSER to its executable.')
}

function connect(child, log, errors, downloads) {
  let id = 0
  const pending = new Map()
  const input = child.stdio[3]
  const output = child.stdio[4]
  let closed
  function fail(error) {
    closed ??= error
    for (const call of pending.values()) call.reject(closed)
    pending.clear()
  }
  child.on('error', fail)
  child.on('exit', (code, signal) => fail(Error(`Browser exited (${signal ?? code})`)))
  input.on('error', fail)
  output.on('error', fail)
  output.on('end', () => fail(Error('Chrome closed the debugging pipe')))
  let buffer = ''
  output.setEncoding('utf8')
  output.on('data', data => {
    const lines = (buffer + data).split('\0')
    buffer = lines.pop()
    for (const line of lines) {
      const { id, result, error, method, params, sessionId } = JSON.parse(line)
      const call = pending.get(id)
      if (call) {
        pending.delete(id)
        if (error) call.reject(Error(`${call.method}: ${error.message}`))
        else call.resolve(result)
      } else if (method === 'Browser.downloadProgress') {
        if (params.state === 'completed') downloads.push(params.guid)
        if (params.state === 'canceled') errors.push('Chrome canceled the download')
      } else if (method === 'Page.javascriptDialogOpening') {
        // "Leave this page?" holds everything up until it is answered.
        send('Page.handleJavaScriptDialog', { accept: true }, sessionId).catch(() => {})
      } else if (method === 'Runtime.consoleAPICalled') {
        const text = params.args.map(arg => arg.description ?? arg.value).join(' ')
        log.push(`${params.type}: ${text}`)
        if (['error', 'assert'].includes(params.type)) errors.push(text)
      } else if (method === 'Runtime.exceptionThrown') {
        const detail = params.exceptionDetails
        const text = detail.exception?.description ?? detail.text
        log.push(text)
        errors.push(text)
      } else if (method === 'Log.entryAdded') {
        const { level, text, url } = params.entry
        const entry = `${level}: ${text} ${url ?? ''}`
        log.push(entry)
        if (level === 'error') errors.push(entry)
      }
    }
  })
  function send(method, params = {}, sessionId, timeout = 8000) {
    if (closed) return Promise.reject(closed)
    const request = ++id
    let timer
    return new Promise((resolve, reject) => {
      pending.set(request, { resolve, reject, method })
      timer = setTimeout(() => reject(Error(`Timed out waiting for Chrome: ${method}`)), timeout)
      input.write(JSON.stringify({ id: request, sessionId, method, params }) + '\0')
    }).finally(() => {
      clearTimeout(timer)
      pending.delete(request)
    })
  }
  return send
}

/** Open a fresh browser profile, with more switches for Chrome if needed. Always await page.close() in a finally block. */
export async function open(url, switches = []) {
  const browser = await executable()
  const profile = await mkdtemp(join(tmpdir(), 'bloodline-'))
  const child = spawn(browser, [
    '--remote-debugging-pipe', '--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-dev-shm-usage', '--disable-extensions',
    // Chrome does not start for root, as in a container, without this.
    ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
    ...(switches.includes('--sound') ? [] : ['--mute-audio']), ...switches, '--user-data-dir=' + profile, 'about:blank',
  ], { detached: process.platform !== 'win32', stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] })
  let stderr = ''
  child.stderr.on('data', data => { stderr = (stderr + data).slice(-3000) })
  const log = []
  const errors = []
  const downloads = []
  const sendBrowser = connect(child, log, errors, downloads)
  const exited = once(child, 'exit').catch(() => {})
  function kill() {
    if (!child.pid) return
    try {
      if (process.platform === 'win32') child.kill('SIGKILL')
      else process.kill(-child.pid, 'SIGKILL')
    } catch {} // Already gone.
  }
  process.once('SIGINT', kill)
  process.once('SIGTERM', kill)
  async function close() {
    const timer = setTimeout(kill, 1500)
    try {
      await sendBrowser('Browser.close', {}, undefined, 1000).catch(() => {})
      await exited
    } finally {
      clearTimeout(timer)
      process.off('SIGINT', kill)
      process.off('SIGTERM', kill)
      await rm(profile, { recursive: true, force: true, maxRetries: 3 })
    }
  }

  try {
    // The first answer waits for Chrome to start, which can take longer than 8 seconds on a busy CI machine.
    const { targetId } = await sendBrowser('Target.createTarget', { url: 'about:blank' }, undefined, 60_000)
    const { sessionId } = await sendBrowser('Target.attachToTarget', { targetId, flatten: true })
    const send = (method, params) => sendBrowser(method, params, sessionId)
    const resize = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    await Promise.all([send('Runtime.enable'), send('Log.enable'), send('Page.enable'), resize(1440, 900)])
    const { errorText } = await send('Page.navigate', { url })
    if (errorText) throw Error(`Cannot open ${url}: ${errorText}`)
    async function run(expression) {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (exceptionDetails) throw Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
      return result.value
    }
    const mouse = (type, x, y, modifiers = 0, clickCount = 1) => send('Input.dispatchMouseEvent', {
      type, x, y, modifiers, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: type === 'mouseMoved' ? 0 : clickCount,
    })
    async function drag(x, y, endX, endY) {
      await mouse('mousePressed', x, y)
      if (endX !== x || endY !== y) await mouse('mouseMoved', endX, endY)
      await mouse('mouseReleased', endX, endY)
    }
    return {
      profile, log, errors, send, run, resize, close, drag, downloads,
      allowDownloads: downloadPath => sendBrowser('Browser.setDownloadBehavior', {
        behavior: 'allowAndName', eventsEnabled: true, downloadPath,
      }),
      click: (x, y) => drag(x, y, x, y),
      move: (x, y, modifiers = 0) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, modifiers }),
      down: (x, y, modifiers, count) => mouse('mousePressed', x, y, modifiers, count),
      up: (x, y, modifiers, count) => mouse('mouseReleased', x, y, modifiers, count),
      reload: () => send('Page.reload'),
      async drop(path, x, y) {
        const data = { items: [], files: [path], dragOperationsMask: 1 }
        for (const type of ['dragEnter', 'dragOver', 'drop']) await send('Input.dispatchDragEvent', { type, x, y, data })
      },
      type: text => send('Input.insertText', { text }),
      async press(key, modifiers = 0) {
        const codes = { Tab: 9, F10: 121, Enter: 13, Escape: 27, ' ': 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }
        const windowsVirtualKeyCode = codes[key] ?? key.toUpperCase().charCodeAt(0)
        const params = { key, modifiers, windowsVirtualKeyCode }
        await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...params })
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...params })
      },
      tree: async () => (await send('Accessibility.getFullAXTree')).nodes,
      picture: async () => Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'),
    }
  } catch (error) {
    await close()
    throw Error(`Could not start ${browser}. Check BLOODLINE_BROWSER. ${error.message}\n${stderr}`)
  }
}
