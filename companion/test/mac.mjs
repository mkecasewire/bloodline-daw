// What check.mjs needs to know about macOS: the same names as in windows.mjs. The companion gets a made-up home folder and
// made-up drives, so the check looks at nobody's files. It must be built with -DTEST_PLUGIN=ON, or it would look at real drives.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const mac = (...words) => new Promise((done) => spawn(words[0], words.slice(1), { stdio: 'ignore' }).on('exit', done))
const made = join(realpathSync(tmpdir()), 'bloodline-check')
const [home, drives, answer] = ['home', 'drives', 'answer'].map((name) => join(made, name))
const library = (exe) => join(dirname(resolve(exe)), '../../../Answer.dylib')

/** Where the companion keeps its files. */
export const data = join(home, 'Library/Application Support/Bloodline Companion')
export const music = join(home, 'Music')
/** Folders for the files of the check: where they are, and what the companion calls them. */
export const files = Array(2).fill(join(home, 'bloodline-check'))
export const sets = Array(2).fill(join(home, 'bloodline-check-sets'))
/** `exe` is the program inside `Bloodline Companion.app/Contents/MacOS`. */
export const start = (exe) => {
  assert.ok(existsSync(library(exe)), 'build it with -DTEST_PLUGIN=ON')
  // Else the check would talk to the companion that somebody is using.
  assert.notEqual(spawnSync('nc', ['-z', '127.0.0.1', '47813']).status, 0, 'a companion is running already')
  rmSync(made, { recursive: true, force: true })
  for (const folder of [home, drives]) mkdirSync(folder, { recursive: true })
  process.on('exit', () => rmSync(made, { recursive: true, force: true }))
  const env = { ...process.env, HOME: home, CFFIXED_USER_HOME: home, BLOODLINE_DRIVES: drives, BLOODLINE_ANSWER: answer, DYLD_INSERT_LIBRARIES: library(exe) }
  return spawn(resolve(exe), ['--log'], { stdio: ['ignore', 'pipe', 'inherit'], env })
}
export const native = (path) => path
/** How often a slow meter must be shown in two seconds. GitHub's virtual Mac has no graphics card and gets to 40; with the old wait of 33 ms it would be about 29. */
export const meters = 35
/** The same file on a drive that is not there. */
export const moved = (path) => join(drives, 'Gone', path)
/** Forms of a path that must be refused. */
export const wrong = (path) => [`${path}\n`, `${path}/`, `/${path}`, path.slice(1), `file://${path}`, `${path}/..namedfork/rsrc`, '/dev/zero', '/net/127.0.0.1/x.wav', 'C:x.wav', ':x.wav']
/** Answers a question of the companion, or presses a button in its window: see answer_mac.mm. */
export async function press(exe, what) {
  // Only a whole one may be read.
  writeFileSync(`${answer}-new`, what)
  renameSync(`${answer}-new`, answer)
  for (const end = Date.now() + 20_000; existsSync(answer); await new Promise((done) => setTimeout(done, 20))) assert.ok(Date.now() < end, `nothing to press: ${what}`)
}
/** Ends this copy of the companion and its helpers, and no other copy. */
export const quit = (exe) => mac('pkill', '-9', '-f', `^${resolve(exe).replace(/[^\w/ ]/g, '\\$&')}`)
/** Opens an address as the page does. The companion that this starts knows nothing of the made-up folders, and nobody asks it for files. */
export const visit = (address) => mac('open', address)
