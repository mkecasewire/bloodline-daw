import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { buildKey, keepBuild, takeBuild } from './saved_builds.mjs'

const pkg = (name, ...deps) => `Package {\n  name: "${name}"\n  deps: [${deps.map((dep) => `Dep { name: "${dep}" }`).join(', ')}]\n}\n`

function folder(t, files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'saved-builds-'))
  t.after(() => rmSync(root, { recursive: true }))
  const write = (file, text) => {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), text)
  }
  for (const [file, text] of Object.entries(files)) write(file, text)
  return { root, write }
}

test('a build is found again only for the same code, dependencies, settings and compilers', (t) => {
  const { root, write } = folder(t, {
    'workspace.blood': 'Workspace {}', 'package.lock': 'Lock {}', 'tools/build.mjs': '// build',
    'app/package.blood': pkg('app', 'session'), 'app/app.blood': '1',
    'session/package.blood': pkg('session', 'notes'), 'session/deep/list.blood': '1',
    'notes/package.blood': pkg('notes'), 'notes/notes.blood': '1',
    'other/package.blood': pkg('other'), 'other/other.blood': '1',
  })
  const key = () => buildKey(root, 'app', 'blood 1')
  let last = key()
  assert.equal(key(), last)
  write('other/other.blood', '2')
  write('app/README.md', 'words')
  assert.equal(key(), last, 'what app does not use changes nothing')
  assert.notEqual(buildKey(root, 'app', 'blood 2'), last)
  assert.notEqual(buildKey(root, 'session', 'blood 1'), last)
  for (const file of ['app/app.blood', 'app/new.blood', 'session/deep/list.blood', 'notes/notes.blood', 'workspace.blood', 'package.lock', 'tools/build.mjs']) {
    write(file, '2')
    assert.notEqual(key(), last, `${file} changes the build`)
    last = key()
  }
})

test('a damaged build is not used, and old ones go', (t) => {
  const { root } = folder(t)
  const [mine, other] = ['a'.repeat(64), 'b'.repeat(64)]
  assert.equal(takeBuild(root, 'app', mine), undefined)
  keepBuild(root, 'app', mine, Buffer.from('built'))
  assert.equal(takeBuild(root, 'app', mine)?.toString(), 'built')
  assert.equal(takeBuild(root, 'app', other), undefined)
  assert.equal(takeBuild(root, 'engine', mine), undefined)
  const [file] = readdirSync(root)
  writeFileSync(join(root, file), 'buil')
  assert.equal(takeBuild(root, 'app', mine), undefined)
  writeFileSync(join(root, 'notes.txt'), 'not ours')
  const long = new Date(Date.now() - 4 * 86_400_000)
  for (const each of [file, 'notes.txt']) utimesSync(join(root, each), long, long)
  keepBuild(root, 'app', other, Buffer.from('newer'))
  assert.deepEqual(readdirSync(root).map((name) => name.slice(0, 6)).sort(), ['app-bb', 'notes.'])
})
