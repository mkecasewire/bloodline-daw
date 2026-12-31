import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { pluginFolder } from './clap-folder.mjs'

test('only a hosted Windows runner tries the user folder, in a fresh directory', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'clap-path-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const data = join(home, 'Bloodline Companion')
  const temporary = join(home, 'temporary')
  const root = join(home, 'Programs/Common/CLAP')
  const choose = (env) => pluginFolder('windows', data, temporary, env)
  assert.equal(dirname(choose({ CI: 'false' })), temporary)
  assert.equal(dirname(choose({ CI: 'true', GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'self-hosted' })), temporary)
  assert.equal(existsSync(root), false)
  const existing = join(root, 'bloodline-check')
  mkdirSync(existing, { recursive: true })
  const hosted = { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' }
  const first = choose(hosted)
  assert.equal(dirname(first), root)
  assert.notEqual(first, existing)
  assert.notEqual(first, choose(hosted))
})
