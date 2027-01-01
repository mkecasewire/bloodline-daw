// What the program does on a Mac only: menu bar, its keys, the microphone, the way into Applications. See docs/design/desktop-mac.md.
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

// Keys that belong to macOS. The page never sees them, whatever a set of keys gives them for a song.
const KEYS = { q: 'quit', h: 'hide', m: 'minimize', w: 'close', ',': 'preferences', 'alt h': 'hideOthers', 'control f': 'fullScreen' }

function macKey({ meta, control, alt, shift, key, code }) {
  if (!meta || shift) return
  // Option makes another sign of a letter, and a Cyrillic keyboard has none of these letters.
  const letter = /^[a-z,]$/i.test(key) ? key.toLowerCase() : code === 'Comma' ? ',' : /^Key([A-Z])$/.exec(code)?.[1].toLowerCase()
  return KEYS[(control ? 'control ' : '') + (alt ? 'alt ' : '') + letter]
}

/** Shows the window however it is hidden: a question in a hidden program would never be answered. */
function front(app, window) {
  app.show()
  if (window.isMinimized()) window.restore()
  window.show()
  app.focus({ steal: true })
}

// Where a click in the Edit menu means the text and not the song.
const WRITING = `!!document.querySelector('dialog:modal') || !getSelection().isCollapsed ||
  !!document.activeElement?.matches('textarea, [contenteditable], input:not([type=range], [type=checkbox], [type=radio], [type=button])')`

// Gives Cmd+Z to what has the keyboard. True if that did something with it.
const pressZ = shiftKey => `!document.activeElement?.dispatchEvent(new KeyboardEvent('keydown',
  { key: 'z', code: 'KeyZ', metaKey: true, shiftKey: ${shiftKey}, bubbles: true, cancelable: true }))`

/** The menu bar and the keys. `openFile` takes a path as if macOS had sent it. */
function behave({ app, Menu, dialog }, window, openFile) {
  const page = window.webContents
  const command = name => page.send('menu', name)
  const act = {
    quit: () => app.quit(),
    hide: () => app.hide(),
    hideOthers: () => Menu.sendActionToFirstResponder('hideOtherApplications:'),
    minimize: () => window.minimize(),
    close: () => window.close(),
    preferences: () => command('Preferences: Audio'),
    fullScreen: () => window.setFullScreen(!window.isFullScreen()),
  }
  page.on('before-input-event', (event, input) => {
    const name = macKey(input)
    if (!name) return
    event.preventDefault()
    if (input.type === 'keyDown' && !input.isAutoRepeat) act[name]()
  })

  // Every other key reaches the menu only after the page left it alone, which it does while somebody writes.
  async function edit(name, action) {
    const writing = !window.isFocused() || await page.executeJavaScript(WRITING).catch(() => true)
    if (!writing) command(name)
    else if (/^(un|re)do:$/.test(action) && window.isFocused()) {
      // The fields of the app keep steps of their own and take them back on the key, as when it is pressed.
      const taken = await page.executeJavaScript(pressZ(action === 'redo:')).catch(() => false)
      if (!taken) page[action.slice(0, -1)]()
    }
    else Menu.sendActionToFirstResponder(action)
  }
  async function choose() {
    const { filePaths } = await dialog.showOpenDialog(window, { properties: ['openFile', 'multiSelections'] })
    for (const path of filePaths) openFile(path)
  }
  const item = (label, accelerator, click) => ({ label, accelerator, click })
  const line = { type: 'separator' }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Bloodline', submenu: [
      { role: 'about', label: 'About Bloodline' }, line,
      item('Preferences…', 'Cmd+,', act.preferences), line,
      { role: 'services' }, line,
      { role: 'hide', label: 'Hide Bloodline' }, { role: 'hideOthers' }, { role: 'unhide' }, line,
      { role: 'quit', label: 'Quit Bloodline' },
    ] },
    { label: 'File', submenu: [
      item('New project', 'Cmd+N', () => command('New project')),
      item('Open…', 'Cmd+O', choose),
      { role: 'recentDocuments', label: 'Open Recent', submenu: [{ role: 'clearRecentDocuments' }] }, line,
      item('Save a copy…', 'Cmd+S', () => command('Save a copy')), line,
      { role: 'close' },
    ] },
    { label: 'Edit', submenu: [
      item('Undo', 'Cmd+Z', () => edit('Undo', 'undo:')), item('Redo', 'Cmd+Shift+Z', () => edit('Redo', 'redo:')), line,
      item('Cut', 'Cmd+X', () => edit('Cut', 'cut:')), item('Copy', 'Cmd+C', () => edit('Copy', 'copy:')),
      item('Paste', 'Cmd+V', () => edit('Paste', 'paste:')), item('Select All', 'Cmd+A', () => edit('Select all clips', 'selectAll:')),
    ] },
    // macOS inserts its own full-screen command into the View menu.
    { label: 'View', submenu: [
      item('Find a command…', 'Cmd+K', () => command('Find a command, track, clip or audio file')),
    ] },
    { role: 'windowMenu' },
    { role: 'help', submenu: [item('Bloodline Guide', undefined, () => command('Guide'))] },
  ]))

  const show = () => front(app, window)
  // A click on the icon in the Dock, and a file that was opened or dropped there.
  app.on('activate', show)
  app.on('open-file', show)
  window.on('closed', () => { app.off('activate', show); app.off('open-file', show) })
}

let asking, telling = false
/** Share one system question even when two inputs are requested while it is open. */
function mayRecord(electron, window) {
  asking ??= askMicrophone(electron, window).finally(() => { asking = undefined })
  return asking
}

async function askMicrophone({ systemPreferences, dialog, shell }, window) {
  const status = systemPreferences.getMediaAccessStatus('microphone')
  if (status === 'granted') return true
  if (status === 'not-determined' && await systemPreferences.askForMediaAccess('microphone')) return true
  if (!telling) {
    telling = true
    // Not awaited: the page learns the no at once.
    dialog.showMessageBox(window, {
      type: 'info', message: 'macOS does not let Bloodline use the microphone.',
      detail: 'To record, open System Settings, choose Privacy & Security, then Microphone, and allow Bloodline.',
      buttons: ['Open System Settings', 'Not now'], defaultId: 0, cancelId: 1,
    }).then(({ response }) => response === 0 && shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'))
      .catch(error => console.warn('Microphone:', error.message)).finally(() => { telling = false })
  }
  return false
}

// The opened .dmg, Downloads, and the hidden copy that macOS starts a downloaded program from.
const passing = path => /^\/Volumes\/|\/AppTranslocation\/|^\/Users\/[^/]+\/Downloads\//.test(path)

/** Offers once to move the program. True if it did: this copy then ends, and the moved one starts. */
function moveIn({ app, dialog }, path = process.execPath) {
  if (!app.isPackaged || app.isInApplicationsFolder() || !passing(path)) return false
  const file = join(app.getPath('userData'), 'moving.json')
  try { if (JSON.parse(readFileSync(file, 'utf8')).asked) return false } catch { /* Never asked. */ }
  const yes = dialog.showMessageBoxSync({
    type: 'question', message: 'Move Bloodline into Applications?',
    detail: 'It runs from a place that does not stay. An older Bloodline in Applications goes to the Bin. Your songs stay where they are.',
    buttons: ['Move to Applications', 'Not now'], defaultId: 0, cancelId: 1,
  }) === 0
  try { writeFileSync(file, JSON.stringify({ asked: true })) } catch (error) { console.warn('Moving:', error.message) }
  try { return yes && app.moveToApplicationsFolder() } catch (error) {
    dialog.showErrorBox('Bloodline could not be moved', 'Drag it into Applications in the Finder. ' + error.message)
    return false
  }
}

module.exports = { macKey, front, pressZ, behave, mayRecord, moveIn }
