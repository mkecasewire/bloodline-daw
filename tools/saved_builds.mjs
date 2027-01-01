// Builds that several checkouts or machines share, so that the same code is compiled only once. tools/build.mjs uses it when
// BLOODLINE_BUILDS names a folder. A build is found by a hash of all that goes into it, so a changed file never gets an old one.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { readPackages } from './affected.mjs'

const KEEP_DAYS = 3
const SAVED = /^\w+-[0-9a-f]{64}-[0-9a-f]{64}\.wasm$/
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** The hash of the package, of all it depends on, of how it is built and of `tools`, the versions of the compilers. */
export function buildKey(root, name, tools) {
  const packages = readPackages(root)
  const needed = new Set([name])
  for (const each of needed) for (const dep of packages.get(each).deps) needed.add(dep)
  const files = ['workspace.blood', 'package.lock', 'tools/build.mjs', 'tools/wasm_link.mjs']
  for (const each of needed) {
    const { folder } = packages.get(each)
    for (const path of readdirSync(join(root, folder), { recursive: true })) {
      const file = `${folder}/${path.split(sep).join('/')}`
      if (!file.endsWith('.md') && statSync(join(root, file)).isFile()) files.push(file)
    }
  }
  return sha256(JSON.stringify([name, tools, files.sort().map((file) => [file, sha256(readFileSync(join(root, file)))])]))
}

/** The saved build, or undefined. A damaged file does not count. */
export function takeBuild(folder, name, key) {
  mkdirSync(folder, { recursive: true })
  for (const file of readdirSync(folder)) {
    if (!SAVED.test(file) || !file.startsWith(`${name}-${key}-`)) continue
    const bytes = readFileSync(join(folder, file))
    if (file.endsWith(`-${sha256(bytes)}.wasm`)) return bytes
  }
}

/** Saves a build for others, and removes saved builds that are some days old. */
export function keepBuild(folder, name, key, bytes) {
  const file = join(folder, `${name}-${key}-${sha256(bytes)}.wasm`)
  // Under its name only when it is whole.
  const part = `${file}.${process.pid}.part`
  writeFileSync(part, bytes)
  renameSync(part, file)
  for (const old of readdirSync(folder).filter((file) => SAVED.test(file)).map((file) => join(folder, file))) {
    if (statSync(old).mtimeMs < Date.now() - KEEP_DAYS * 86_400_000) unlinkSync(old)
  }
}
