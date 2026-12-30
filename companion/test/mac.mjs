// What check.mjs needs to know about macOS: the names of windows.mjs that there is something for. The others follow with the parts they belong to.
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const mac = (...words) => new Promise((done) => spawn(words[0], words.slice(1), { stdio: 'ignore' }).on('exit', done))

export const data = join(homedir(), 'Library/Application Support/Bloodline Companion')
/** `exe` is the program inside `Bloodline Companion.app/Contents/MacOS`. */
export const start = (exe) => spawn(resolve(exe), ['--log'], { stdio: ['ignore', 'pipe', 'inherit'] })
/** Ends this copy of the companion and its helpers, and no other copy. */
export const quit = (exe) => mac('pkill', '-9', '-f', `^${resolve(exe).replace(/[^\w/ ]/g, '\\$&')}`)
/** Opens an address as the page does. */
export const visit = (address) => mac('open', address)
