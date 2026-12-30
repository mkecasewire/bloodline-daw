// What check.mjs needs to know about Linux: the same names as in windows.mjs. Not yet.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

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
