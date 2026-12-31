import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

// The page loads all of them together, so one that does not parse keeps the app from opening. Few tests import main.js or folders.js.
test('every script of the page parses', () => {
  const web = fileURLToPath(new URL('.', import.meta.url))
  const scripts = readdirSync(web, { recursive: true }).filter((name) => name.endsWith('.js'))
  assert.ok(scripts.includes('main.js'))
  for (const name of scripts) {
    const { status, stderr } = spawnSync(process.execPath, ['--check', name], { cwd: web, encoding: 'utf8' })
    assert.equal(status, 0, stderr)
  }
})
