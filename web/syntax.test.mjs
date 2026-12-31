import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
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

// A function that a merge renamed parses all the same, and fails only once somebody presses its button.
test('main.js calls no function that is gone', () => {
  const text = readFileSync(new URL('./main.js', import.meta.url), 'utf8')
  const ofBrowser = ['matchMedia', 'confirm', 'addEventListener', 'removeEventListener', 'requestAnimationFrame', 'cancelAnimationFrame']
  const called = new Set(Array.from(text.matchAll(/(?<![.\w$])([a-z][\w$]*)\(/g), ([, name]) => name))
  const gone = [...called].filter((name) => !(name in globalThis) && !ofBrowser.includes(name) &&
    // Declared as a function or a method, or named without a call: imported, taken or assigned.
    !new RegExp(`function\\*? ${name}\\(|^\\s*(async )?${name}\\(.*\\{$|(?<![.\\w$])${name}\\b(?!\\()`, 'm').test(text))
  assert.deepEqual(gone, [])
})

// Two branches that each take the next free number merge without a conflict, and one of the two requests is then never heard.
test('every request of the app has a number of its own', () => {
  const text = readFileSync(new URL('./main.js', import.meta.url), 'utf8')
  const list = Array.from(text.match(/^const EFFECT = \{\n([\s\S]*?)^\}/m)[1].matchAll(/^\s+(\w+): (\d+),/gm))
  assert.ok(list.length > 300)
  assert.deepEqual(list.filter(([, , number], i) => list.findIndex((one) => one[2] === number) !== i).map(([, name, number]) => `${name}: ${number}`), [])
})
