// What check.mjs needs to know about Linux. `node --test` loads this file on every system, so loading it does nothing. The parts of the check that need the window (#374) are left out until it is there.
import { spawn, spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const xdg = process.env.XDG_DATA_HOME
const baseData = xdg && xdg.startsWith('/') ? xdg : join(homedir(), '.local/share')

/** Where the companion keeps its files. */
export const data = join(baseData, 'bloodline-companion')
export const start = (exe) => spawn(exe, ['--log'], { stdio: ['ignore', 'pipe', 'ignore'] })
export const quit = (exe) =>
  new Promise((resolve) => spawn('pkill', ['-KILL', '-x', exe.split('/').pop().slice(0, 15)], { stdio: 'ignore' }).on('exit', resolve))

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
