// What check.mjs needs to know about macOS: the names of windows.mjs that there is something for. The others follow with the parts they belong to.
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const data = join(homedir(), 'Library/Application Support/Bloodline Companion')
/** `exe` is the program inside `Bloodline Companion.app/Contents/MacOS`. */
export const start = (exe) => spawn(exe, ['--log'], { stdio: ['ignore', 'pipe', 'inherit'] })
