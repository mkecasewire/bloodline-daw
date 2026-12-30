// Runs the unit tests and then the browser tests. Arguments go to Playwright: node run.mjs --project=firefox
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '../tools/serve.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const here = join(root, 'e2e')

/** Serves dist/, web/ and page/ as one site, so a change in web/ needs no build. Returns its address. */
async function site() {
  const folder = join(here, 'out/site')
  rmSync(folder, { recursive: true, force: true })
  // The build puts the guide into index.html, so only that file is not taken from web/.
  cpSync(join(root, 'dist'), folder, { recursive: true })
  // Without the unit tests, which `node --test` would find there.
  cpSync(join(root, 'web'), folder, { recursive: true, filter: (path) => !/\.test\.mjs$|[\\/]index\.html$/.test(path) })
  cpSync(join(here, 'page'), folder, { recursive: true })
  const server = serve(folder).listen(0, '127.0.0.1')
  await once(server, 'listening')
  return `http://localhost:${server.address().port}`
}

/**
 * Firefox plays nothing without a sound card, so on Linux it gets a silent one from a private PulseAudio.
 * Without the pulseaudio program the machine's own output is used.
 */
async function silentOutput() {
  if (process.platform !== 'linux') return null
  const folder = mkdtempSync(join(tmpdir(), 'bloodline-sound-'))
  const socket = join(folder, 'native')
  const daemon = spawn(
    'pulseaudio',
    [
      ...['-n', '--daemonize=no', '--exit-idle-time=-1', '--use-pid-file=no', '--disable-shm=yes', '-v'],
      '--load=module-null-sink rate=48000',
      `--load=module-native-protocol-unix auth-anonymous=1 socket=${socket}`,
    ],
    { env: { ...process.env, XDG_RUNTIME_DIR: folder }, stdio: ['ignore', 'ignore', 'pipe'] },
  )
  const stop = () => {
    daemon.kill()
    rmSync(folder, { recursive: true, force: true })
  }
  const ready = new Promise((resolve) => {
    daemon.once('error', () => resolve(false))
    daemon.once('exit', () => resolve(false))
    daemon.stderr.on('data', (text) => String(text).includes('Daemon startup complete') && resolve(true))
  })
  if (await ready) return { server: `unix:${socket}`, stop }
  stop()
  console.warn('PulseAudio could not be started. Firefox needs it unless this machine has a sound output.')
  return null
}

if (!existsSync(join(root, 'dist/engine.wasm'))) {
  console.error('dist/engine.wasm is missing. Run: node tools/build.mjs engine')
  process.exit(1)
}

// Named one by one, so that this works on every version of Node.
const files = ['web', 'tools'].flatMap((folder) =>
  readdirSync(join(root, folder)).filter((file) => file.endsWith('.test.mjs')).map((file) => join(folder, file)),
)
// CI has run them already.
const units = process.env.CI ? { status: 0 } : spawnSync(process.execPath, ['--test', ...files], { cwd: root, stdio: 'inherit' })

const sound = await silentOutput()
const env = { ...process.env, SITE: await site(), ...(sound && { PULSE_SERVER: sound.server }) }
const cli = createRequire(import.meta.url).resolve('@playwright/test/cli')
let browsers
let stopped = false
// A terminal sends Ctrl+C to Playwright as well, which then ends by itself.
process.on('SIGINT', () => (stopped = true))
process.on('SIGTERM', () => {
  stopped = true
  browsers?.kill('SIGINT')
})

const filters = process.argv.slice(2)
async function playwright(set) {
  if (stopped) return 1
  // A filter may leave one of the two sets empty.
  const args = [cli, 'test', ...(filters.length ? ['--pass-with-no-tests', ...filters] : [])]
  browsers = spawn(process.execPath, args, { cwd: here, env: { ...env, ...set }, stdio: 'inherit' })
  const [code] = await once(browsers, 'exit')
  return code ?? 1
}

const together = await playwright({})
const alone = await playwright({ ALONE: '1' })
sound?.stop()
process.exit(units.status || together || alone)
