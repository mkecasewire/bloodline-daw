// What check.mjs needs to know about Windows. `node --test` loads this file on every system, so loading it does nothing. Elsewhere, WINE names the program that runs the companion.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { homedir, tmpdir, userInfo } from 'node:os'
import { basename, dirname, join } from 'node:path'

const { WINE } = process.env
const drive = WINE ? join(process.env.WINEPREFIX ?? join(homedir(), '.wine'), 'drive_c') : 'C:/'
const home = WINE ? join(drive, 'users', userInfo().username) : homedir()
const run = (program, ...words) => (WINE ? [WINE, [program, ...words]] : [program, words])
const windows = (...words) => new Promise((resolve) => spawn(...run(...words), { stdio: 'ignore' }).on('exit', resolve))

/** Where the companion keeps its files. */
export const data = join(home, 'AppData/Local/Bloodline Companion')
export const music = join(home, 'Music')
/** Folders for the files of the check: where they are, and what the companion calls them. The search for sets leaves out the
 *  folder for passing files, so the sets lie at the root of a drive. */
export const files = WINE ? [join(drive, 'bloodline-check'), 'C:/bloodline-check'] : Array(2).fill(join(tmpdir(), 'bloodline-check'))
export const sets = [join(drive, 'bloodline-check-sets'), 'C:/bloodline-check-sets']
export const start = (exe) => spawn(...run(exe, '--log'), { stdio: ['ignore', 'pipe', 'ignore'] })
/** A path as this system writes it. */
export const native = (path) => path.replaceAll('/', '\\')
/** The same file on a drive that is not there. */
export const moved = (path) => path.replace(/^\w/, 'Q')
/** Forms of a path that must be refused. */
export const wrong = (path) => [`${path}:x.wav`, `${path}\n`, '//127.0.0.1/c$/x.wav', '\\\\?\\C:\\x.wav', 'C:x.wav', 'C:/CON.wav']
/** Answers a question of the companion, or presses a button in its window: see answer.cpp. */
export const press = (exe, what) =>
  new Promise((resolve) => spawn(...run(join(dirname(exe), 'Answer.exe'), what)).on('exit', (code) => resolve(assert.equal(code, 0, `nothing to press: ${what}`))))
/** Presses a key in the window of a plugin: space, letter or enter. */
export const key = press
export const quit = (exe) => windows('taskkill', '/f', '/im', basename(exe))
/** Opens an address as the page does. */
export async function visit(address) {
  // Wine does not look at addresses that are registered for one user.
  const key = `Software\\Classes\\${address.split(':')[0]}`
  if (WINE) await windows('reg', 'copy', `HKCU\\${key}`, `HKLM\\${key}`, '/s', '/f')
  await windows('cmd', '/c', 'start', address)
}
