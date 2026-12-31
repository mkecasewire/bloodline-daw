// A private companion for this instance. Its stdin is both the initial handshake and the lifetime of the child.
const { spawn } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const { mkdirSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

// On a Mac it stays a whole .app, because its helpers need the Info.plist to stay out of the Dock.
const PACKED = { win32: 'BloodlineCompanion.exe', darwin: 'Bloodline Companion.app/Contents/MacOS/Bloodline Companion' }

module.exports = function companion(app, answer, serve, page, launch = spawn) {
  const program = app.isPackaged ? join(process.resourcesPath, 'companion', PACKED[process.platform] ?? 'BloodlineCompanion') : process.env.BLOODLINE_COMPANION
  const folder = join(app.getPath('userData'), 'companion')
  let child, quitting = false
  app.once('will-quit', () => {
    quitting = true
    child?.stdin.end()
  })

  // Reuse the port once on restart so the loaded page's policy still applies. Always replace the key.
  function start(previous = 0) {
    if (!program) return null
    return new Promise(resolve => {
      mkdirSync(folder, { recursive: true, mode: 0o700 })
      // The installed app asks for a driver's inputs itself. Never touch the browser companion's consent.
      writeFileSync(join(folder, 'inputs.txt'), 'yes', { mode: 0o600 })
      const key = randomBytes(32).toString('hex')
      const env = process.platform === 'linux' ? require('./linux.cjs').companionEnv(page())
        // The windows of plugins follow this program on a Mac. See plugin_window.mm.
        : process.platform === 'darwin' ? { ...process.env, BLOODLINE_APP: String(process.pid) } : process.env
      const run = child = launch(program, ['--app', folder, String(previous)], { env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
      let line = '', port
      const timer = setTimeout(() => run.kill(), 10000)
      run.on('error', () => { clearTimeout(timer); resolve(null) })
      run.once('exit', () => {
        clearTimeout(timer)
        resolve(null)
        if (quitting) return
        address = port && !previous ? start(port) : null
        page()?.send('companion-changed')
      })
      run.stdin.on('error', () => run.kill())
      run.stdout.on('data', part => {
        if (port) return
        line += part
        if (line.length > 128) return run.kill()
        if (!line.includes('\n')) return
        let n
        try { n = JSON.parse(line).port } catch {}
        if (!Number.isInteger(n) || n <= 0 || n > 65535 || (previous && previous !== n)) return run.kill()
        clearTimeout(timer)
        port = n
        resolve({ url: 'ws://127.0.0.1:' + port + '/', key })
      })
      run.stdin.write(key + '\n')
    }).catch(() => null)
  }
  let address = start()
  answer('companion', () => address)
  return async request => {
    const response = await serve(request)
    const path = new URL(request.url).pathname
    if (!response.ok || (path !== '/' && path !== '/index.html')) return response
    const current = await address
    if (!current) return response
    const html = (await response.text()).replace('ws://127.0.0.1:47813', current.url.slice(0, -1))
    return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  }
}
