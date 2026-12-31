// The window belongs to the program. Only the page knows what could be lost on closing it.
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { front } = require('./mac.cjs')

// How much of a title bar lies on a screen.
const share = (d, { x, y, width }) => (y >= d.y && y < d.y + d.height ? Math.min(x + width, d.x + d.width) - Math.max(x, d.x) : 0)

function place(saved, displays, primary, mac = false) {
  const { x, y, width, height } = saved
  const known = [x, y, width, height].every(Number.isSafeInteger) && width > 0 && height > 0
  // Keep a reachable title bar even if the screen became smaller or changed scale.
  // On a Mac a window may hang over the left edge. It belongs to the screen with the most of its title bar.
  const screen = known && (mac
    ? displays.filter(d => share(d, saved) >= 100).sort((a, b) => share(b, saved) - share(a, saved))[0]
    : displays.find(d => x >= d.x && x < d.x + d.width && y >= d.y && y < d.y + d.height))
  const area = screen || primary
  const w = Math.min(area.width, Math.max(800, known ? width : 1440))
  const h = Math.min(area.height, Math.max(500, known ? height : 900))
  return {
    width: w, height: h, minWidth: Math.min(800, w), minHeight: Math.min(500, h),
    x: area.x + (screen ? Math.min(x - area.x, area.width - w) : Math.floor((area.width - w) / 2)),
    y: area.y + (screen ? Math.min(y - area.y, area.height - h) : Math.floor((area.height - h) / 2)),
  }
}

// Check again on each report. A recording can start while a save is finishing.
function closing({ recording, exporting, saving, failed, busy }) {
  if (recording) return 'Bloodline is still recording.'
  if (exporting) return 'Bloodline is still exporting.'
  if (failed) return 'The last save failed.'
  if (saving) return 'wait'
  if (busy) return 'Some work has not been saved.'
  return 'close'
}

function install({ app, screen, Menu, dialog, powerSaveBlocker, powerMonitor }, answer, create, system = process.platform) {
  const mac = system === 'darwin'
  const file = join(app.getPath('userData'), 'window.json')
  let saved = {}
  try { saved = JSON.parse(readFileSync(file, 'utf8')) || {} } catch { /* First start. */ }
  const bounds = place(saved, screen.getAllDisplays().map(d => d.workArea), screen.getPrimaryDisplay().workArea, mac)
  const window = create(bounds)
  const page = window.webContents
  // mac.cjs makes the one of a Mac, with its keys.
  if (!mac) Menu.setApplicationMenu(null)
  let timer
  function remember() {
    clearTimeout(timer)
    if (window.isDestroyed() || window.isMinimized()) return
    const full = window.isFullScreen()
    saved = { ...window.getNormalBounds(), maximized: full ? saved.maximized : window.isMaximized(), full }
    try { writeFileSync(file, JSON.stringify(saved)) } catch (error) { console.warn('Window position:', error.message) }
  }
  for (const event of ['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) {
    window.on(event, () => { clearTimeout(timer); timer = setTimeout(remember, 350) })
  }
  if (saved.maximized) window.maximize()
  if (saved.full) window.setFullScreen(true)

  if (!mac) page.on('before-input-event', (event, input) => {
    if (input.key === 'F11') {
      event.preventDefault()
      if (input.type === 'keyDown' && !input.isAutoRepeat) {
        remember()
        window.setFullScreen(!window.isFullScreen())
      }
    }
    // Keep the key event for the song, even if the system menu would take it.
    page.setIgnoreMenuShortcuts(input.control || input.meta || input.key === 'F12')
  })
  page.on('context-menu', (_, { isEditable }) => {
    if (isEditable) Menu.buildFromTemplate(['cut', 'copy', 'paste'].map(role => ({ role }))).popup({ window })
  })

  let blocker, last = {}, waiting = false, allow = false, discard = false, connected = false
  function awake(on) {
    if (on && blocker === undefined) blocker = powerSaveBlocker.start('prevent-app-suspension')
    if (!on && blocker !== undefined) {
      powerSaveBlocker.stop(blocker)
      blocker = undefined
    }
  }
  function confirm(why) {
    if (mac) front(app, window)
    return dialog.showMessageBoxSync(window, { type: 'question', message: why + ' Close anyway?',
      detail: 'Anything unfinished could be lost.', buttons: ['Close anyway', 'Go back'], defaultId: 1, cancelId: 1, noLink: true }) === 0
  }
  function finish(state) {
    const action = closing(state)
    if (action === 'wait') {
      if (!state.exporting) window.setProgressBar(2)
      window.setTitle('Saving… — Bloodline')
      return
    }
    waiting = false
    discard = action !== 'close' && confirm(action)
    if (action === 'close' || discard) {
      allow = true
      window.close()
    } else page.send('stayOpen')
  }
  answer('windowState', (state, prepared) => {
    if (!state || typeof state !== 'object' || window.isDestroyed()) return
    last = state
    connected = true
    awake(state.playing || state.recording || state.exporting)
    window.setProgressBar(state.exporting ? (Number.isFinite(state.progress) ? Math.min(1, Math.max(0, state.progress)) : 2) : -1)
    const name = typeof state.name === 'string' && state.name.trim().slice(0, 256)
    window.setTitle(name ? name + ' — Bloodline' : 'Bloodline')
    if (waiting && prepared) finish(state)
  })
  function request(event) {
    remember()
    if (allow || !connected || page.isCrashed()) return
    event.preventDefault()
    if (waiting) return
    waiting = true
    page.send('prepareClose')
  }
  window.on('close', request)
  if (process.platform === 'linux' && powerMonitor) require('./linux.cjs').watchShutdown(window, powerMonitor)
  // On Windows only the query can postpone logout. The final notification cannot be cancelled.
  window.on('query-session-end', event => {
    if (closing(last) !== 'close') request(event)
    else remember()
  })
  window.on('session-end', () => { remember(); if (connected) page.send('prepareClose') })
  page.on('will-prevent-unload', event => {
    // A change made between the last report and beforeunload still gets a say.
    if (discard || confirm('Some work has not been saved.')) event.preventDefault()
    else { allow = false; page.send('stayOpen') }
  })
  let recovered = 0
  function recover() {
    if (window.isDestroyed() || allow) return
    awake(false)
    connected = waiting = false
    if (Date.now() - recovered < 60000) {
      dialog.showErrorBox('Bloodline stopped again', 'Open Bloodline again to return to the last saved song.')
      window.destroy()
      return
    }
    recovered = Date.now()
    // The regular startup restores the active song, its autosave and unfinished recordings.
    page.reload()
  }
  const child = (_, details) => {
    if (details.type === 'GPU' && details.reason !== 'clean-exit') recover()
  }
  page.on('render-process-gone', recover)
  app.on('child-process-gone', child)
  window.on('closed', () => {
    clearTimeout(timer)
    awake(false)
    app.off('child-process-gone', child)
  })
  return window
}

module.exports = { place, closing, install }
