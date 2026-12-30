// What check.mjs needs to know about Linux. `node --test` loads this file on every system, so loading it does nothing.
import { spawn } from 'node:child_process'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const xdg = process.env.XDG_DATA_HOME
const baseData = xdg && xdg.startsWith('/') ? xdg : join(homedir(), '.local/share')

/** Where the companion keeps its files. */
export const data = join(baseData, 'bloodline-companion')
export const music = join(homedir(), 'Music')
export const files = [join(tmpdir(), 'bloodline-check'), join(tmpdir(), 'bloodline-check')]
export const sets = [join(homedir(), 'bloodline-check-sets'), join(homedir(), 'bloodline-check-sets')]
export const start = (exe) => spawn(exe, ['--log'], { stdio: ['ignore', 'pipe', 'ignore'] })
/** A path as this system writes it. */
export const native = (path) => path
/** Linux paths have no drive letters to change. */
export const moved = (path) => path
/** Forms of a path that must be refused. */
export const wrong = (path) => [`${path}\n`, '/etc/passwd', 'relative/path.wav', '//127.0.0.1/c$/x.wav']
/** Answers a question of the companion, or presses a button in its window (PR #374). */
export const press = async () => {
  throw new Error('The Linux companion window is not implemented yet (PR #374)')
}
export const quit = (exe) =>
  new Promise((resolve) => spawn('pkill', ['-KILL', '-x', exe.split('/').pop().slice(0, 15)], { stdio: 'ignore' }).on('exit', resolve))
/** Opens an address as the page does (PR #374). */
export async function visit () {
  throw new Error('The Linux protocol handler is not implemented yet (PR #374)')
}
