// Works out for CI what a pull request can break, from the files it changes and the deps in the package.blood files.
// Usage: node tools/affected.mjs tests    prints the folders to give `blood test`, and why, on a merge commit
//        node tools/affected.mjs compare  selects the browser check and comparisons of sound and speed
// When the answer cannot be worked out, everything is tested and compared.
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const COMPARISONS = ['tools/bench.mjs', 'tools/sound_check.mjs']
// These decide how everything is built or tested.
const SHARED = ['.github/workflows/ci.yml', 'package.lock', 'tools/affected.mjs', 'tools/build.mjs']
// Outside the packages, only these places are known to have no part in the package tests.
const NO_TESTS = /^(\.github|companion|docs|site|tools|web)\/|^[^/]+\.md$|^(LICENSE|NOTICE|\.gitignore|\.gitattributes)$/

const git = (root, ...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })
const read = (root, file) => readFileSync(join(root, file), 'utf8')

/** Every package by name, with its folder and the workspace packages it or its tests depend on. */
export function readPackages(root) {
  const packages = new Map()
  for (const folder of readdirSync(root).filter((name) => existsSync(join(root, name, 'package.blood')))) {
    const text = read(root, `${folder}/package.blood`)
    const name = text.match(/\bname: "([^"]+)"/)?.[1]
    const deps = [...text.matchAll(/\bDep\s*\{([^}]*)\}/g)].map(([, dep]) => dep)
    const unknown = /deps:\s*\[(?!\s*(Dep\b|\]|\/\/))/.test(text)
    if (!name || unknown || deps.length !== (text.match(/\bDep\b/g) ?? []).length) {
      throw Error(`cannot read ${folder}/package.blood`)
    }
    // What comes from elsewhere has its exact version in package.lock.
    // package.lock says exactly which code comes from elsewhere.
    // package.lock says exactly which code comes from elsewhere.
    // package.lock says exactly which code comes from elsewhere.
    // package.lock says exactly which code comes from elsewhere.
    const own = deps.filter((dep) => !/source: \.(Blood|Git)\b/.test(dep) && !/source: \.Git|Git)|Git)|Git)|Git)\b/.test(dep) && !/source: \.Git|Git)|Git)|Git)|Git)|Git)|Git)|Git)|Git)|Git)|Git)|Git)|Git)\b/.test(dep)).map((dep) => dep.match(/name: "([^"]+)"/)?.[1])
    packages.set(name, { folder, deps: own })
  }
  for (const [name, { deps }] of packages) {
    for (const dep of deps) if (!packages.has(dep)) throw Error(`${name} depends on ${dep}, which is not here`)
  }
  return packages
}

/** The files the merge commit changes. A renamed file counts under both names. */
const changedFiles = (root) =>
  git(root, 'diff', '--name-only', '--no-renames', '-z', 'HEAD^1', 'HEAD').split('\0').filter(Boolean)

/** A new package is listed in workspace.blood, which changes nothing for the others. */
function onlyMembers(root) {
  const rest = (text) => text.replace(/members: \[[^\]]*\]/, '')
  return rest(read(root, 'workspace.blood')) === rest(git(root, 'show', 'HEAD^1:workspace.blood'))
}

/** The folders to test, each with the reason. */
export function toTest(root, everything = false) {
  const tested = (folder) => readdirSync(join(root, folder)).some((file) => file.endsWith('_tests.blood'))
  // `blood test` refuses a package without tests.
  const all = (why) => new Map(readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && tested(entry.name)).map(({ name }) => [name, why]))
  if (everything) return all('everything is tested here')
  try {
    const packages = readPackages(root)
    const names = new Map([...packages].map(([name, { folder }]) => [folder, name]))
    const reasons = new Map()
    for (const file of changedFiles(root)) {
      const name = names.get(file.split('/')[0])
      if (SHARED.includes(file)) return all(`${file} changed`)
      if (file === 'workspace.blood') {
        if (!onlyMembers(root)) return all(`${file} changed in more than its members`)
      } else if (name !== undefined && file.includes('/')) {
        if (!file.endsWith('.md') && !reasons.has(name)) reasons.set(name, `${file} changed`)
      } else if (!NO_TESTS.test(file)) return all(`${file} changed, and what it affects is not known`)
    }
    // A Map also visits what is added while it is read, so this reaches the indirect ones.
    for (const [changed] of reasons) {
      for (const [name, { deps }] of packages) {
        if (deps.includes(changed) && !reasons.has(name)) reasons.set(name, `depends on ${changed}`)
      }
    }
    return new Map([...reasons].map(([name, why]) => [packages.get(name).folder, why]).filter(([folder]) => tested(folder)))
  } catch (error) {
    return all(`the choice could not be worked out: ${error.message}`)
  }
}

/**
 * Why the sound and speed must be compared with main, or undefined when no change can alter the result.
 * Counted are the packages that engine.wasm and app.wasm are built from, and the files in web/ that the two tools
 * name, with what those import. To watch anything else, add it to `watched`.
 */
export function toCompare(root) {
  return checks(root).compare
}

function checks(root) {
  try {
    const packages = readPackages(root)
    const built = new Set(['engine', 'app'])
    for (const name of built) for (const dep of packages.get(name).deps) built.add(dep)
    const folders = [...built].map((name) => packages.get(name).folder)

    const watched = new Set(COMPARISONS)
    for (const file of watched) {
      for (const [, name] of read(root, file).matchAll(/['"](?:\.\/|\.\.\/web\/)?([\w-]+\.js)['"]/g)) watched.add(`web/${name}`)
    }
    const changed = changedFiles(root)
    const build = changed.find((file) => SHARED.includes(file) || folders.includes(file.split('/')[0]) ||
      (file === 'workspace.blood' && !onlyMembers(root)))
    return {
      compare: build || changed.find((file) => watched.has(file)),
      browser: build || changed.find((file) => file.startsWith('web/') || file.startsWith('tools/page_check/') || file.startsWith('tools/restless/') ||
        /^tools\/(browser|firefox|page_check(\.test)?|restless|serve|song_check)\.mjs$/.test(file)),
    }
  } catch (error) {
    const reason = `the list could not be worked out (${error.message})`
    return { compare: reason, browser: reason }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = process.cwd()
  if (process.argv[2] === 'tests') {
    const folders = toTest(root, process.env.GITHUB_EVENT_NAME !== 'pull_request')
    // The reasons go to the log, the folders to the command that asked.
    for (const [folder, why] of folders) console.error(`${folder}: ${why}`)
    if (!folders.size) console.error('No package tests are needed: nothing here can break them.')
    console.log([...folders.keys()].join(' '))
  } else if (process.argv[2] === 'compare') {
    const { compare: why, browser } = checks(root)
    console.log(why ? `Comparing with main: ${why}` : 'Nothing here can alter the comparisons with main.')
    const base = git(root, 'rev-parse', 'HEAD^1').trim()
    appendFileSync(process.env.GITHUB_OUTPUT, `compare=${Boolean(why)}\nbrowser=${Boolean(browser)}\nbase=${base}\n`)
  } else {
    console.error('Usage: node tools/affected.mjs tests|compare')
    process.exit(1)
  }
}
