// What check.mjs needs to know about Linux: the same names as in windows.mjs. `node --test` loads this file on every system, so loading it does nothing.
// The companion gets a made-up home folder with the plugins of the real one. The search for Live sets looks at the other drives too, but opens nothing.
// It needs a screen, such as that of xvfb-run, and the programs xdotool and xdg-open.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const home = join(tmpdir(), 'bloodline-check')
const surroundings = () => {
  const { XDG_DATA_HOME, XDG_CONFIG_HOME, ...env } = process.env
  return { ...env, HOME: home, XDG_DATA_DIRS: '/usr/local/share:/usr/share' }
}
const pause = (ms) => new Promise((done) => setTimeout(done, ms))

/** Where the companion keeps its files. */
export const data = join(home, '.local/share/bloodline-companion')
export const music = join(home, 'Music')
/** Folders for the files of the check: where they are, and what the companion calls them. */
export const files = Array(2).fill(join(home, 'bloodline-check'))
export const sets = Array(2).fill(join(home, 'bloodline-check-sets'))
export const start = (exe) => {
  // Else the check would talk to the companion that somebody is using.
  assert.doesNotMatch(readFileSync('/proc/net/tcp', 'utf8'), /:BAC5 \S+ 0A/, 'a companion is running already')
  rmSync(home, { recursive: true, force: true })
  mkdirSync(home)
  symlinkSync(join(homedir(), '.vst3'), join(home, '.vst3'))
  process.on('exit', () => rmSync(home, { recursive: true, force: true }))
  const { DISPLAY, WAYLAND_DISPLAY, XDG_RUNTIME_DIR, ...blind } = surroundings()
  const unseen = spawnSync(resolve(exe), { env: blind, encoding: 'utf8', timeout: 10_000 })
  assert.deepEqual([unseen.status, unseen.stderr.trim().split('\n').length], [1, 1], 'without a screen it says so in one line and ends')
  return spawn(resolve(exe), ['--log'], { stdio: ['ignore', 'pipe', 'ignore'], env: surroundings() })
}
export const native = (path) => path
/** Only an administrator can add a drive, so linux_files.cpp tries the path of a drive that is not there. */
export const moved = (path) => path
/** Forms of a path that must be refused. */
export const wrong = (path) => [`${path}\n`, `${path}/`, `/${path}`, path.slice(1), `file://${path}`, '/dev/zero', '/proc/self/environ', '//127.0.0.1/c$/x.wav', 'C:x.wav']

const xdotool = (...words) => spawnSync('xdotool', words, { encoding: 'utf8' }).stdout.trim()
/** The visible windows of the companion with this title. Some desktops add one of their own with the same. */
const visible = (title) => {
  const ours = xdotool('search', '--class', '^bloodline-companion$').split('\n')
  return xdotool('search', '--onlyvisible', '--name', `^${title}$`).split('\n').find((one) => one && ours.includes(one))
}
/** The window with this title. It gets the keyboard. */
async function find(title) {
  for (const end = Date.now() + 20_000; Date.now() < end; await pause(50)) {
    const found = visible(title)
    if (!found) continue
    xdotool('windowfocus', found)
    return found
  }
  assert.fail(`no window: ${title}`)
}
/** Presses `hasty` in a window that has just got the keyboard, which may do nothing, and the other keys after a second. */
async function answer(title, hasty, ...keys) {
  const window = await find(title)
  // The desktop may still be placing it.
  await pause(200)
  xdotool('key', hasty)
  await pause(400)
  assert.equal(xdotool('getwindowname', window), title, 'keys for another window answered a question')
  await pause(1000)
  for (const key of keys) {
    xdotool(...(key.startsWith('/') ? ['type', key] : ['key', key]))
    await pause(300)
  }
  for (const end = Date.now() + 10_000; visible(title); await pause(50)) assert.ok(Date.now() < end, `still open: ${title}`)
}
/** Answers a question of the companion, or presses a button in its window, with the keyboard. */
export async function press(exe, what) {
  const [name, asks, choose] = ['Bloodline Companion', 'Bloodline Companion asks', 'Choose a folder of sounds that Bloodline may list and play']
  // No is the default.
  if (what === 'no') return answer(asks, 'alt+y', 'Return')
  if (what === 'cancel') return answer(choose, 'Escape', 'Escape')
  if (!['tick', 'inputs', 'take'].includes(what)) return answer(choose, 'Escape', 'ctrl+l', 'ctrl+a', what, 'Return')
  // Started again, it shows the window of the first and ends.
  xdotool('windowminimize', await find(name))
  await pause(300)
  assert.equal(spawnSync(resolve(exe), { env: surroundings(), timeout: 10_000 }).status, 0)
  await find(name)
  await pause(1300)
  xdotool('key', { tick: 'alt+l', inputs: 'alt+h' }[what] ?? 'alt+f')
  if (what === 'take') await answer(asks, 'alt+t', 'alt+t')
}
/** Ends this copy of the companion and its helpers, and no other copy. */
export const quit = (exe) =>
  new Promise((done) => spawn('pkill', ['-KILL', '-f', `^${resolve(exe).replace(/[^\w/]/g, '\\$&')}`], { stdio: 'ignore' }).on('exit', done))
/** Opens an address as the page does. On some desktops xdg-open lasts as long as the program, and then would try browsers. */
export const visit = async (address) => {
  const entry = readFileSync(join(home, '.local/share/applications/bloodline-companion.desktop'), 'utf8')
  const picture = join(dirname(entry.match(/^Exec="?([^"\n]+?)"? %u$/m)[1]), 'bloodline-companion.png')
  assert.equal(entry.match(/^Icon=(.*)$/m)?.[1], existsSync(picture) ? picture : undefined, 'the picture beside the program is its icon')
  spawn('xdg-open', [address], { stdio: 'ignore', env: { ...surroundings(), BROWSER: 'true' } })
}

/** Compiles and runs companion/test/linux_files.cpp against companion/src/linux/files.cpp. */
export function runFilesTest() {
  const here = dirname(fileURLToPath(import.meta.url))
  const root = join(here, '..')
  const bin = '/tmp/bloodline-linux-files-test'
  const build = spawnSync('g++', [
    '-std=c++20', '-O2', '-Wall', '-Wextra', '-Werror', '-DBLOODLINE_FILES_TESTING',
    '-pthread',
    join(here, 'linux_files.cpp'),
    join(root, 'src/linux/files.cpp'),
    join(root, 'src/common.cpp'),
    '-o', bin,
  ], { stdio: 'inherit' })
  if (build.status !== 0) throw new Error(`linux_files build failed (${build.status})`)
  const run = spawnSync(bin, [], { stdio: 'inherit' })
  if (run.status !== 0) throw new Error(`linux_files test failed (${run.status})`)
}

/** Children scanning or running plugins at the moment the desktop companion loses its input. */
export function helpers(pid) {
  return spawnSync('ps', ['-o', 'pid=', '--ppid', String(pid)], { encoding: 'utf8' }).stdout.trim().split(/\s+/).filter(Boolean)
}
export function ended(pid) {
  try { return readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].startsWith('Z') }
  catch { return true }
}
