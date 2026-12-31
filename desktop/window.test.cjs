const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { place, install } = require('./window.cjs')

const workArea = { x: 0, y: 24, width: 1280, height: 696 }
test('a window on a disconnected display returns within the primary work area', () => {
  const bounds = place({ x: -1920, y: 0, width: 1920, height: 1080 }, [workArea], workArea)
  assert.deepEqual(bounds, { ...workArea, minWidth: 800, minHeight: 500 })
})

test('one close waits for a save, then closes without a second click', t => {
  const folder = mkdtempSync(join(tmpdir(), 'window-test-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const app = Object.assign(new EventEmitter(), { getPath: () => folder })
  const page = Object.assign(new EventEmitter(), { isCrashed: () => false, send: name => assert.equal(name, 'prepareClose') })
  let report, closed = false
  const display = { workArea }
  const window = Object.assign(new EventEmitter(), {
    webContents: page, getNormalBounds: () => workArea,
    isMinimized: () => false, isDestroyed: () => closed, isMaximized: () => false, isFullScreen: () => false,
    setTitle() {}, setProgressBar() {},
    close() {
      let stop = false
      this.emit('close', { preventDefault() { stop = true } })
      if (!stop) { closed = true; this.emit('closed') }
    },
  })
  install({ app, screen: { getAllDisplays: () => [display], getPrimaryDisplay: () => display },
    Menu: { buildFromTemplate() {}, setApplicationMenu() {} } },
  (name, work) => { report = work }, () => window)
  report({ saving: true })
  window.close()
  report({ saving: true }, true)
  assert.equal(closed, false)
  report({ saving: false }, true)
  assert.equal(closed, true)
})
