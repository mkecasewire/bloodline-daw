const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { startOnX11, dataFolder, systemEnv, watchShutdown, reveal, missing } = require('./linux.cjs')

test('only an absolute XDG_DATA_HOME can move the song folder', () => {
  for (const base of [undefined, '', 'relative']) {
    assert.equal(dataFolder({ XDG_DATA_HOME: base }, '/home/test'), '/home/test/.local/share/Bloodline')
  }
  assert.equal(dataFolder({ XDG_DATA_HOME: '/disk/data' }, '/home/test'), '/disk/data/Bloodline')
})

test('the AppImage does not select libraries for the companion or its plugins', () => {
  const env = { APPIMAGE: '/apps/song', APPDIR: '/mount', PATH: '/mount/bin:/usr/bin',
    LD_LIBRARY_PATH: '/mount/lib', LD_PRELOAD: '/mount/shim', GTK_PATH: '/mount/gtk', VST_PATH: '/music', DISPLAY: ':4' }
  assert.deepEqual(systemEnv(env), { PATH: '/usr/bin', VST_PATH: '/music', DISPLAY: ':4' })
  assert.equal(env.LD_LIBRARY_PATH, '/mount/lib')
  assert.equal(systemEnv({ LD_LIBRARY_PATH: '/local' }).LD_LIBRARY_PATH, '/local')
})

test('session shutdown and signals use the ordinary close path until the window closes', () => {
  const signals = new EventEmitter(), power = new EventEmitter()
  let closes = 0, delayed = false
  const window = Object.assign(new EventEmitter(), { isDestroyed: () => false, close: () => closes++ })
  watchShutdown(window, power, signals)
  signals.emit('SIGTERM')
  signals.emit('SIGHUP')
  power.emit('shutdown', { preventDefault: () => { delayed = true } })
  assert.ok(delayed)
  assert.equal(closes, 3)
  window.emit('closed')
  assert.equal(signals.listenerCount('SIGTERM') + signals.listenerCount('SIGHUP') + power.listenerCount('shutdown'), 0)
})

test('a file manager without ShowItems opens the song folder', async () => {
  let opened
  await reveal('/songs/my song.bloodline', { openPath: folder => { opened = folder } }, async () => { throw Error('unsupported') })
  assert.equal(opened, '/songs')
})

test('a system without sound, MIDI or graphics gets one notice', () => {
  const app = { getGPUFeatureStatus: () => ({ gpu_compositing: 'disabled_software' }) }
  assert.match(missing(app, {}, () => false), /PulseAudio.*MIDI.*graphics\.$/)
})

test('the desktop knows the files of other programs by their ending, so a double click offers Bloodline', () => {
  // Ubuntu has a name for sound and MIDI. It takes these four for a plain archive or text.
  const { fileAssociations } = require('./builder.linux.json').linux
  const kinds = Object.fromEntries(fileAssociations.map(({ ext, mimeType }) => [ext, mimeType]))
  assert.equal(kinds.als, 'application/x-ableton-live-set')
  assert.equal(kinds.rpp, 'application/x-reaper-project')
  assert.equal(kinds.dawproject, 'application/x-dawproject')
  assert.equal(kinds.flp, 'application/x-fl-studio-project')
})

test('on Wayland the program starts itself once more, with X11 chosen before Electron begins', () => {
  const started = []
  const start = (env, ...words) => startOnX11(env, ['/opt/Bloodline/bloodline', ...words], (...how) => started.push(how))
  const wayland = { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0', DISPLAY: ':0' }
  assert.equal(start(wayland, '/songs/my song.bloodline'), true)
  assert.deepEqual(started[0].slice(0, 2), [process.execPath, ['--ozone-platform=x11', '/songs/my song.bloodline']])
  assert.equal(start(wayland, ...started[0][1]), false, 'only once')
  assert.equal(start({ XDG_SESSION_TYPE: 'x11', DISPLAY: ':0' }), false)
  assert.equal(start({ WAYLAND_DISPLAY: 'wayland-0' }), false, 'a desktop without X11')
  assert.equal(started.length, 1)
  start({ ...wayland, APPIMAGE: '/apps/Bloodline.AppImage', APPDIR: '/tmp/.mount', LD_LIBRARY_PATH: '/tmp/.mount/usr/lib' })
  assert.equal(started[1][0], '/apps/Bloodline.AppImage')
  assert.equal(started[1][2].env.LD_LIBRARY_PATH, undefined)
})
