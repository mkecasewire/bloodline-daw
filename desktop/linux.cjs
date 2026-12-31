// Linux desktop integration. Keep packaging details out of the renderer.
const { existsSync, mkdirSync, writeFileSync } = require('node:fs')
const { dirname, isAbsolute, join } = require('node:path')
const { pathToFileURL } = require('node:url')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')

function dataFolder(env, home) {
  const base = env.XDG_DATA_HOME
  return join(base && isAbsolute(base) ? base : join(home, '.local/share'), 'Bloodline')
}

function prepare(app, env) {
  // The plugin editors are X11 clients, even when the desktop runs Wayland.
  app.commandLine.appendSwitch('ozone-platform', 'x11')
  if (!env.BLOODLINE_DATA) {
    const folder = dataFolder(env, app.getPath('home'))
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    app.setPath('userData', folder)
  }
}

// AppRun prepends its own runtime. A plugin may load GTK, Qt or a different
// C++ runtime, so restore the caller's paths without changing Electron's.
function systemEnv(env) {
  const clean = { ...env }
  if (env.APPIMAGE || env.APPDIR) {
    for (const key of ['LD_LIBRARY_PATH', 'LD_PRELOAD', 'GTK_PATH', 'GTK_EXE_PREFIX', 'GTK_DATA_PREFIX',
      'GDK_PIXBUF_MODULE_FILE', 'GDK_PIXBUF_MODULEDIR', 'GIO_MODULE_DIR', 'QT_PLUGIN_PATH', 'QML2_IMPORT_PATH']) {
      const original = env['APPIMAGE_ORIGINAL_' + key]
      if (original) clean[key] = original
      else delete clean[key]
    }
    for (const key of ['PATH', 'XDG_DATA_DIRS', 'XDG_CONFIG_DIRS']) {
      if (!clean[key] || !env.APPDIR) continue
      const value = clean[key].split(':').filter(p => p && p !== env.APPDIR && !p.startsWith(env.APPDIR + '/')).join(':')
      if (value) clean[key] = value
      else delete clean[key]
    }
    delete clean.APPIMAGE
    delete clean.APPDIR
  }
  return clean
}

function companionEnv(page) {
  const env = systemEnv(process.env)
  delete env.BLOODLINE_X11_PARENT
  const handle = page?.getOwnerBrowserWindow?.()?.getNativeWindowHandle()
  if (handle) env.BLOODLINE_X11_PARENT = String(handle.readUInt32LE())
  return env
}

// The same close path as the title bar. It flushes a save, waits for it,
// and defaults to going back if the user is recording or exporting.
function watchShutdown(window, powerMonitor, signals = process) {
  const close = () => { if (!window.isDestroyed()) window.close() }
  const shutdown = event => {
    event.preventDefault()
    close()
  }
  signals.on('SIGTERM', close)
  signals.on('SIGHUP', close)
  powerMonitor.on('shutdown', shutdown)
  window.once('closed', () => {
    signals.off('SIGTERM', close)
    signals.off('SIGHUP', close)
    powerMonitor.off('shutdown', shutdown)
  })
}

// Electron's showItemInFolder has no success result. Try the desktop's
// selection service explicitly, then let the default manager open the folder.
async function reveal(file, shell, run = promisify(execFile)) {
  try {
    await run('gdbus', ['call', '--session', '--dest', 'org.freedesktop.FileManager1',
      '--object-path', '/org/freedesktop/FileManager1', '--method', 'org.freedesktop.FileManager1.ShowItems',
      JSON.stringify([pathToFileURL(file).href]), "''"], { env: systemEnv(process.env), timeout: 3000 })
  } catch {
    const error = await shell.openPath(dirname(file))
    if (error) throw Error(error)
  }
}

function missing(app, env, exists = existsSync) {
  const runtime = env.XDG_RUNTIME_DIR || '/run/user/' + process.getuid()
  const absent = []
  if (!env.PULSE_SERVER && !env.PIPEWIRE_REMOTE && !exists(join(runtime, 'pulse/native')) && !exists(join(runtime, 'pipewire-0'))) {
    absent.push('a PulseAudio or PipeWire sound server')
  }
  if (!exists('/dev/snd/seq')) absent.push('the ALSA MIDI sequencer')
  const gpu = app.getGPUFeatureStatus()
  if (gpu.gpu_compositing?.startsWith('disabled') || gpu.gpu_compositing?.includes('software')) absent.push('accelerated graphics')
  return absent.length ? 'Bloodline started without detecting ' + absent.join(', ') + '.' : ''
}

function startupNotice(app, window, dialog) {
  const marker = join(app.getPath('userData'), 'appimage-sandbox-notice')
  const warn = process.env.APPIMAGE && app.commandLine.hasSwitch('no-sandbox') && !existsSync(marker)
  const message = missing(app, process.env)
  if (!message && !warn) return
  const safer = 'This AppImage is running without a sandbox, so the .deb package is safer on this system.'
  dialog.showMessageBox(window, { type: warn ? 'warning' : 'info', message: warn ? safer : message, detail: warn ? message : '' })
    .then(() => { if (warn) writeFileSync(marker, 'shown') })
    .catch(error => console.warn(error.message))
}

module.exports = { startupNotice, dataFolder, prepare, systemEnv, companionEnv, watchShutdown, reveal, missing }
