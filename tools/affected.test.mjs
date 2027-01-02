import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { toCompare, toTest } from './affected.mjs'

const workspace = (members, toolchain = '0.0.30') =>
  `Workspace { members: [${members.map((name) => `"${name}"`).join(', ')}], toolchain: "${toolchain}" }\n`
const pkg = (name, deps = '') => `/// About it.\nPackage {\n    name: "${name}"\n    caps: []\n${deps}}\n`
const dep = (name) => `Dep { name: "${name}", caps: [.Fs] }`

const MAIN = {
  'workspace.blood': workspace(['catalog', 'fx']),
  'package.lock': 'Lock {}\n',
  'README.md': 'Read me\n',
  '.github/workflows/ci.yml': 'name: CI\n',
  'docs/plan.md': 'Plan\n',
  'tools/build.mjs': '// build\n',
  'tools/bench.mjs': "import { Engine } from '../web/engine.js'\n",
  'tools/sound_check.mjs': "load('wav.js')\n",
  'web/engine.js': "import { lend } from './wasm.js'\n",
  'web/wasm.js': '// wasm\n',
  'web/wav.js': '// wav\n',
  'web/main.js': '// main\n',
  'catalog/package.blood': pkg('catalog'),
  'fx/package.blood': pkg('fx', `    deps: [\n        ${dep('catalog')},\n        Dep { name: "audio", source: .Blood, caps: [.Fs] },\n    ]\n`),
  'multiband/package.blood': pkg('multiband', `    test_deps: [${dep('fx')}]\n`),
  'engine/package.blood': pkg('engine', `    deps: [${dep('fx')}]\n`),
  'app/package.blood': pkg('app', '    deps: [Dep { name: "poraui", source: .Git { url: "https://example.com/it.git", tag: "v1" } }]\n'),
  // Its name is not that of its folder, and Blood has a package with the folder's name.
  'flac/package.blood': pkg('flac_stream', '    deps: [Dep { name: "flac", source: .Blood, caps: [] }, Dep { name: "parts", source: .Git { url: "https://example.org/parts.git", tag: "v1" } }]\n'),
  'lab/package.blood': pkg('lab', `    deps: [${dep('catalog')}]\n`),
  'lab/lab.blood': '// no tests\n',
}
for (const name of ['catalog', 'fx', 'multiband', 'engine', 'app', 'flac']) {
  MAIN[`${name}/${name}.blood`] = `// ${name}\n`.repeat(20)
  MAIN[`${name}/${name}_tests.blood`] = '// tests\n'
}
const ALL = ['app', 'catalog', 'engine', 'flac', 'fx', 'multiband']

/** What a pull request with this change gets: the tested folders in order, and whether it is compared with main. */
function decide(t, change) {
  const root = mkdtempSync(join(tmpdir(), 'affected-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: root })
  const write = (files) => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, file)), { recursive: true })
      writeFileSync(join(root, file), text)
    }
  }
  git('init', '-q')
  write(MAIN)
  git('add', '-A')
  git('commit', '-qm', 'main')
  if (typeof change === 'function') change(root)
  else write(change)
  git('add', '-A')
  git('commit', '-qm', 'change')
  return { tests: [...toTest(root).keys()].sort(), compare: Boolean(toCompare(root)), root }
}

const cases = [
  ['a package and all that depend on it', { 'catalog/catalog.blood': 'x' }, ['catalog', 'engine', 'fx', 'multiband'], true],
  ['a package that another needs for its tests', { 'fx/fx.blood': 'x' }, ['engine', 'fx', 'multiband'], true],
  ['a package nothing depends on', { 'multiband/multiband.blood': 'x' }, ['multiband'], false],
  ['the app', { 'app/app.blood': 'x' }, ['app'], true],
  ['a package named unlike its folder', { 'flac/flac.blood': 'x' }, ['flac'], false],
  ['a package without tests', { 'lab/lab.blood': 'x' }, [], false],
  ['documents', { 'README.md': 'x', 'docs/plan.md': 'x', 'multiband/README.md': 'x' }, [], false],
  ['the companion app, which has its own workflow', { 'companion/src/main.cpp': 'x' }, [], false],
  ['JavaScript the comparisons do not load', { 'web/main.js': 'x' }, [], false],
  ['JavaScript the comparisons load through an import', { 'web/wasm.js': 'x' }, [], true],
  ['a new package', {
    'workspace.blood': workspace(['catalog', 'fx', 'new']), 'new/package.blood': pkg('new'), 'new/new_tests.blood': 'x',
  }, ['new'], false],
  ['a new toolchain', { 'workspace.blood': workspace(['catalog', 'fx'], '0.0.25') }, ALL, true],
  ['the workflow', { '.github/workflows/ci.yml': 'x' }, ALL, true],
  ['the build', { 'tools/build.mjs': 'x' }, ALL, true],
  ['this tool', { 'tools/affected.mjs': 'x' }, ALL, true],
  ['the lock file', { 'package.lock': 'x' }, ALL, true],
  ['a file of an unknown kind', { 'settings.blood': 'x' }, ALL, false],
  ['a deleted file', (root) => rmSync(join(root, 'multiband/multiband.blood')), ['multiband'], false],
  ['a file moved to another package', (root) => renameSync(join(root, 'fx/fx.blood'), join(root, 'app/fx.blood')),
    ['app', 'engine', 'fx', 'multiband'], true],
  ['a package.blood without a name', { 'multiband/package.blood': 'Package {}\n' }, ALL, true],
  ['deps written another way', { 'multiband/package.blood': pkg('multiband', '    deps: [fx]\n') }, ALL, true],
  ['a dependency from another repository', {
    'multiband/package.blood': pkg('multiband', '    deps: [Dep { name: "far", source: .Git { url: "https://example.com/far.git", tag: "v1", path: "far" } }]\n'),
  }, ['multiband'], false],
  ['a dependency that is not here', { 'multiband/package.blood': pkg('multiband', `    deps: [${dep('gone')}]\n`) }, ALL, true],
]

for (const [name, change, tests, compare] of cases) {
  test(`a change to ${name}`, (t) => {
    const result = decide(t, change)
    assert.deepEqual(result.tests, tests)
    assert.equal(result.compare, compare)
  })
}

test('everything is tested on main, and where the change cannot be read', (t) => {
  const { root } = decide(t, { 'README.md': 'x' })
  assert.deepEqual([...toTest(root, true).keys()].sort(), ALL)
  rmSync(join(root, '.git'), { recursive: true })
  assert.deepEqual([...toTest(root).keys()].sort(), ALL)
  assert(toCompare(root))
})

test('browser checks follow the site and its tests independently of sound comparisons', (t) => {
  for (const [path, compare, browser] of [
    ['web/main.js', false, true],
    ['web/style.css', false, true],
    ['tools/page_check/known.json', false, true],
    ['tools/page_check.mjs', false, true],
    ['tools/song_check.mjs', false, true],
    ['tools/browser.mjs', false, true],
    ['tools/serve.mjs', false, true],
    ['tools/bench.mjs', true, false],
    ['app/app.blood', true, true],
    ['catalog/catalog.blood', true, true],
    ['multiband/multiband.blood', false, false],
    ['docs/plan.md', false, false],
  ]) {
    const { root } = decide(t, { [path]: '// changed' })
    const output = join(root, 'outputs')
    execFileSync(process.execPath, [fileURLToPath(new URL('./affected.mjs', import.meta.url)), 'compare'], {
      cwd: root, env: { ...process.env, GITHUB_OUTPUT: output },
    })
    const lines = readFileSync(output, 'utf8').split('\n')
    assert(lines.includes('compare=' + compare), path)
    assert(lines.includes('browser=' + browser), path)
  }
})
