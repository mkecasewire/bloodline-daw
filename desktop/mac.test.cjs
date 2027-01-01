const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { mkdtempSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { behave, macKey, mayRecord, moveIn } = require('./mac.cjs')
const { install, place } = require('./window.cjs')

const press = (key, more) => ({ type: 'keyDown', meta: true, key, code: 'Key' + key.toUpperCase(), ...more })

function folderOf(t) {
  const folder = mkdtempSync(join(tmpdir(), 'mac-test-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  return folder
}

/** A pretended Mac with a window and a page. `log` has what the system was told, `sent` what the page was. */
function mac(folder) {
  const log = [], sent = []
  let menu, closed = false, hidden = false, writing = false, ownSteps = true
  const app = Object.assign(new EventEmitter(), {
    getPath: () => folder, hide() { hidden = true }, show() { hidden = false }, focus() {},
    quit() { log.push('quit'); if (!closed) window.close() },
  })
  const page = Object.assign(new EventEmitter(), {
    isCrashed: () => false, send: (...words) => sent.push(words.join(' ')),
    setIgnoreMenuShortcuts: () => assert.fail('The menu must stay reachable'), executeJavaScript: async code => {
      if (!code.includes('KeyboardEvent')) return writing
      log.push(code.includes('shiftKey: true') ? 'key for redo' : 'key for undo')
      return ownSteps
    },
    undo: () => log.push('undo in the field'), redo: () => log.push('redo in the field'),
  })
  const workArea = { x: 0, y: 25, width: 1440, height: 875 }
  const window = Object.assign(new EventEmitter(), {
    webContents: page, getNormalBounds: () => workArea, isMinimized: () => false, isDestroyed: () => closed,
    isMaximized: () => false, isFullScreen: () => false, isFocused: () => true, show() {}, setTitle() {}, setProgressBar() {},
    minimize: () => log.push('minimize'), setFullScreen: on => log.push('full ' + on),
    close() {
      let stop = false
      this.emit('close', { preventDefault() { stop = true } })
      if (!stop) { closed = true; this.emit('closed') }
    },
  })
  const electron = {
    app, screen: { getAllDisplays: () => [{ workArea }], getPrimaryDisplay: () => ({ workArea }) },
    Menu: { buildFromTemplate: x => x, setApplicationMenu(x) { menu = x }, sendActionToFirstResponder: x => log.push(x) },
    powerSaveBlocker: { start: () => 1, stop() {} },
    dialog: { showMessageBoxSync: () => assert.fail('No question expected'), showOpenDialog: async () => ({ filePaths: ['/Songs/One.bloodline'] }) },
  }
  let report
  install(electron, (name, work) => { report = work }, () => window, 'darwin')
  const opened = []
  behave(electron, window, path => opened.push(path))
  const key = input => {
    let taken = false
    page.emit('before-input-event', { preventDefault() { taken = true } }, input)
    return taken
  }
  const choose = async (title, label) => menu.find(x => x.label === title).submenu.find(x => x.label === label).click()
  return { app, window, electron, log, sent, opened, key, choose, report: (...x) => report(...x), menu: () => menu,
    closed: () => closed, hidden: () => hidden, hide: () => { hidden = true }, write: on => { writing = on }, steps: on => { ownSteps = on } }
}

test('the keys of macOS never reach the page, and all others do', () => {
  const taken = { quit: press('q'), hide: press('h'), minimize: press('m'), close: press('w'), preferences: press(',', { code: 'Comma' }),
    hideOthers: press('˙', { alt: true, code: 'KeyH' }), fullScreen: press('f', { control: true }) }
  for (const [name, input] of Object.entries(taken)) assert.equal(macKey(input), name)
  assert.equal(macKey(press('й', { code: 'KeyQ' })), 'quit')
  for (const key of 'zscvxaodkf') assert.equal(macKey(press(key)), undefined, key)
  for (const input of [press('z', { shift: true }), press('m', { meta: false }), press('F11', { meta: false, code: 'F11' })]) assert.equal(macKey(input), undefined)
})

test('each key does what macOS means by it, once while it is held', t => {
  const m = mac(folderOf(t))
  assert.ok(m.key(press('h')) && m.hidden())
  m.key(press('m')); m.key(press('m', { isAutoRepeat: true })); m.key(press('m', { type: 'keyUp' }))
  m.key(press('f', { control: true })); m.key(press('h', { alt: true }))
  m.key(press(',', { code: 'Comma' }))
  assert.deepEqual(m.log, ['minimize', 'full true', 'hideOtherApplications:'])
  assert.deepEqual(m.sent, ['menu Preferences: Audio'])
  assert.equal(m.key(press('z')), false)
  assert.ok(m.key(press('w')) && m.closed())
})

test('the menu edits the song, or the text while somebody writes, and opens files as macOS does', async t => {
  const m = mac(folderOf(t))
  assert.deepEqual(m.menu().map(x => x.label ?? x.role), ['Bloodline', 'File', 'Edit', 'View', 'windowMenu', 'help'])
  await m.choose('Edit', 'Copy')
  assert.deepEqual([m.sent, m.log], [['menu Copy'], []])
  m.write(true)
  await m.choose('Edit', 'Copy')
  assert.deepEqual([m.sent, m.log], [['menu Copy'], ['copy:']])
  await m.choose('Edit', 'Undo')
  await m.choose('Edit', 'Redo')
  assert.deepEqual([m.sent, m.log], [['menu Copy'], ['copy:', 'key for undo', 'key for redo']])
  // A field without steps of its own, as in a dialog of the page.
  m.steps(false)
  await m.choose('Edit', 'Undo')
  assert.deepEqual(m.log.slice(-2), ['key for undo', 'undo in the field'])
  await m.choose('File', 'Open…')
  assert.deepEqual(m.opened, ['/Songs/One.bloodline'])
})

test('quitting during a recording asks in a visible window, Go back keeps it, and the next quit can end it', t => {
  const m = mac(folderOf(t))
  const questions = []
  m.report({ recording: true })
  m.hide()
  m.electron.dialog.showMessageBoxSync = (_, { message }) => { questions.push(message); assert.equal(m.hidden(), false); return 1 }
  m.app.quit()
  assert.equal(m.sent.pop(), 'prepareClose')
  assert.equal(m.closed(), false)
  m.report({ recording: true }, true)
  assert.match(questions[0], /still recording/)
  assert.equal(m.sent.pop(), 'stayOpen')
  assert.equal(m.closed(), false)
  // It stopped, and its save is still being written.
  m.app.quit()
  m.report({ saving: true }, true)
  assert.equal(m.closed(), false)
  m.report({}, true)
  assert.ok(m.closed())
  assert.equal(questions.length, 1)
})

test('a window over the left edge of the second screen stays there', () => {
  const left = { x: -1920, y: 25, width: 1920, height: 1055 }, main = { x: 0, y: 25, width: 1440, height: 875 }
  const saved = { x: 1400, y: 100, width: 1000, height: 700 }
  assert.deepEqual(place({ x: -1950, y: 100, width: 1000, height: 700 }, [main, left], main, true), { x: -1950, y: 100, width: 1000, height: 700, minWidth: 800, minHeight: 500 })
  // Hardly any of it can be reached: back to the middle.
  assert.equal(place(saved, [main], main, true).x, 220)
})

test('a no for the microphone names the place, and the button opens it', async () => {
  const opened = [], boxes = []
  const electron = answer => ({ systemPreferences: { getMediaAccessStatus: () => 'not-determined', askForMediaAccess: async () => answer }, shell: { openExternal: async x => opened.push(x) },
    dialog: { showMessageBox: async (_, box) => { boxes.push(box); return { response: 0 } } } })
  assert.equal(await mayRecord(electron(true)), true)
  assert.equal(boxes.length, 0)
  assert.equal(await mayRecord(electron(false)), false)
  await new Promise(setImmediate)
  assert.match(boxes[0].detail, /System Settings.*Privacy & Security.*Microphone/)
  assert.match(opened[0], /Privacy_Microphone$/)
})

test('moving into Applications is offered once, only from a place that does not stay', t => {
  const folder = folderOf(t)
  let asked = 0, moved = 0, answer = 1
  const electron = { app: { isPackaged: true, isInApplicationsFolder: () => false, getPath: () => folder, moveToApplicationsFolder: () => !!++moved },
    dialog: { showMessageBoxSync: () => { asked++; return answer } } }
  const inside = '/Bloodline.app/Contents/MacOS/Bloodline'
  assert.equal(moveIn(electron, '/Users/me/Music' + inside), false)
  assert.equal(asked, 0)
  assert.equal(moveIn(electron, '/Volumes/Bloodline' + inside), false)
  assert.equal(moveIn(electron, '/Users/me/Downloads' + inside), false)
  assert.deepEqual([asked, moved], [1, 0])
  rmSync(join(folder, 'moving.json'))
  answer = 0
  assert.equal(moveIn(electron, '/private/var/folders/x/AppTranslocation/y/d' + inside), true)
  assert.deepEqual([asked, moved], [2, 1])
})

test('Mac menu commands appear once and use the page keys, with New and Preferences supplied by the Mac', async t => {
  const m = mac(folderOf(t))
  const table = readFileSync(join(__dirname, '../app/commands.blood'), 'utf8')
  const entries = m.menu().flatMap(group => group.submenu ?? [])
  const keys = entries.map(item => item.accelerator).filter(Boolean)
  assert.equal(keys.length, new Set(keys).size)
  assert.ok(!entries.some(item => item.role === 'togglefullscreen'))
  for (const [label, name, macOnly] of [
    ['New project', 'New project', 'Cmd+N'], ['Open…', 'Open file'], ['Save a copy…', 'Save a copy'],
    ['Preferences…', 'Preferences: Audio', 'Cmd+,'], ['Find a command…', 'Find a command, track, clip or audio file'],
    ['Undo', 'Undo'], ['Redo', 'Redo'], ['Cut', 'Cut'], ['Copy', 'Copy'], ['Paste', 'Paste'],
    ['Select All', 'Select all clips'], ['Bloodline Guide', 'Guide'],
  ]) {
    const items = entries.filter(item => item.label === label)
    assert.equal(items.length, 1, label)
    const command = table.split('\n').find(line => line.includes(`Command { name: "${name}",`))
    assert.ok(command, name)
    const shortcut = /keys: "([^"]+)"/.exec(command)?.[1].replace('Ctrl+', 'Cmd+')
    assert.equal(items[0].accelerator, macOnly ?? shortcut, label)
    await items[0].click()
    if (name === 'Open file') assert.deepEqual(m.opened, ['/Songs/One.bloodline'])
    else assert.deepEqual(m.sent.splice(0), ['menu ' + name])
  }
})

test('simultaneous microphone requests wait on one macOS question and a grant needs no new question', async () => {
  let calls = 0, resolve, state = 'not-determined'
  const electron = { systemPreferences: {
    getMediaAccessStatus: () => state,
    askForMediaAccess: name => {
      assert.equal(name, 'microphone')
      calls++
      return new Promise(done => { resolve = done })
    },
  } }
  const answers = [mayRecord(electron), mayRecord(electron)]
  state = 'granted'
  resolve(true)
  assert.deepEqual(await Promise.all(answers), [true, true])
  assert.equal(await mayRecord(electron), true)
  assert.equal(calls, 1)
})
