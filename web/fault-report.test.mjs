// Run after `node tools/build.mjs app`: node --test web/fault-report.test.mjs
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { test } from 'node:test'
import { openWindow } from './blood-ui/window.js'
import { createFaults, faultText, guideWords, textsOf, withoutNames } from './fault-report.js'
import { lend, pull } from './wasm.js'

const pages = new URL('../docs/guide/', import.meta.url)
const words = guideWords((await Promise.all((await readdir(pages)).filter((name) => name.endsWith('.md')).map((name) => readFile(new URL(name, pages), 'utf8')))).join('\n'))
const FACTS = { build: 'a1b2c3d4e5f60718', agent: 'Mozilla/5.0 (Zebrafant) Chrome/140.0.1.2 Safari/537.36', system: 3, rate: 48000, output: 'the output of the computer', load: 0.25, gaps: 2 }

function memory() {
  const kept = new Map()
  return { getItem: (key) => kept.get(key) ?? null, setItem: (key, text) => kept.set(key, String(text)), removeItem: (key) => kept.delete(key) }
}

/** A page whose app is not there, or gives this. */
function page(t, storage = memory(), app = () => undefined) {
  const target = new EventTarget()
  const faults = createFaults({ app, storage: () => storage, target })
  t.after(() => faults.close())
  return { faults, storage, fail: (error) => target.dispatchEvent(Object.assign(new Event('error'), { error })) }
}

test('a song whose every name is a marked word gives a text without one of them', async () => {
  const ui = await openWindow(await readFile(new URL('../dist/app.wasm', import.meta.url)), 1280, 720, false)
  const { exports: x, handle } = ui
  const text = (call) => new TextDecoder().decode(pull(x, Uint8Array, (ptr, n) => x[call](handle, ptr, n)))
  // The band.
  x.app_template(handle, 11)
  const file = JSON.parse(text('app_save'))
  let marked = 0
  const mark = (value) => {
    if (!value || typeof value !== 'object') return
    for (const [key, inner] of Object.entries(value)) {
      if (/^(name|text|title|words?|artist|comment|note)$/.test(key) && typeof inner === 'string') value[key] = `Zebrafant ${++marked} Drums`
      else mark(inner)
    }
  }
  mark(file)
  assert.ok(marked > 3)
  assert.ok(lend(x, [new TextEncoder().encode(JSON.stringify(file))], (ptr, n) => x.app_load(handle, ptr, n)))
  for (const name of ['Add return', 'Add instrument track', 'Rename track', 'Duplicate track', 'Mute track', 'Delete track', 'Select all clips', 'Undo', 'Mixer or arrangement', 'Duplicate track']) {
    lend(x, [new TextEncoder().encode(name)], (ptr, n) => x.app_run(handle, ptr, n))
    ui.step(20)
  }
  const now = JSON.parse(text('app_fault'))
  assert.match(now.steps.join(), /Zebrafant/, 'the steps have no names to take out, so this test shows nothing')
  now.messages.push('Zebrafant 3 Drums is no longer armed. Ctrl+click arms several.', 'Zebrafant loops/Zebrafant take 7.wav could not be read.')
  const out = faultText(FACTS, { ...now, errors: [{ name: 'TypeError', text: 'cannot read Zebrafant', place: '' }] }, undefined, { names: textsOf(JSON.parse(text('app_save'))), words })
  ui.close()
  assert.doesNotMatch(out, /zebrafant/i)
  assert.match(out, /Song: \d+ tracks?/)
  assert.match(out, /Instruments: /)
  assert.match(out, /- … is no longer armed\. Ctrl\+click arms several\./)
  assert.match(out, /- … could not be read\./)
  assert.match(out, /Browser: Chrome\/140\nSystem: Linux\nSound: 48000 Hz, the output of the computer\nLoad: 25%, gaps: 2/)
  assert.ok(out.split('\n').slice(out.split('\n').indexOf('Last steps, oldest first:') + 1).length <= 30)
})

test('names go from a message, and what the app says stays', () => {
  const about = { names: ['Lead Vocal', 'love', 'Serum'], words, kinds: ['Compressor', 'Pitch and harmony'] }
  const clean = (text) => withoutNames(text, about)
  assert.equal(clean('Move clip “Anna. My song” to “b”'), 'Move clip …')
  assert.equal(clean('Lead Vocal is no longer armed.'), '… is no longer armed.')
  assert.equal(clean('Add Compressor to “Lead”'), 'Add Compressor to …')
  assert.equal(clean('Add Serum to “Lead”'), 'Add … to …')
  assert.equal(clean('Summer Love.wav could not be read: it is too large.'), '… could not be read: it is too large.')
  assert.equal(clean('/home/anna/Songs/a b.wav could not be read.'), '… could not be read.')
  assert.equal(clean('Scarlett 2i2 is not connected.'), '… is not connected.')
  assert.equal(clean('Write to anna@example.org'), '…')
  assert.equal(clean('The project is full.'), 'The project is full.')
})

test('an error in the page is in the text, with its place and without what it says about a file', (t) => {
  const { faults, fail } = page(t)
  const error = new TypeError("Cannot read properties of undefined (reading 'zebrafant')")
  error.stack = `TypeError: x\n    at open (https://example.org/Zebrafant/web/main.js:120:7)`
  fail(error)
  const out = faultText(FACTS, faults.now(), undefined, { words })
  assert.match(out, /Errors:\n- TypeError: Cannot read properties of undefined .*\(main\.js:120:7\)/)
  assert.doesNotMatch(out, /zebrafant|example\.org/i)
})

test('a crash leaves its steps for the next start, and a page that closed in the normal way leaves nothing', (t) => {
  const storage = memory()
  let steps = Array.from({ length: 50 }, (_, i) => `Move ${i + 1} clips`)
  const before = page(t, storage, () => { if (!steps) throw Error('stopped'); return { song: ['Song: 1 track'], steps, messages: [], kinds: [] } })
  before.faults.keep()
  steps = null
  before.faults.message('The audio engine stopped.')
  before.fail(new WebAssembly.RuntimeError('unreachable'))
  const after = page(t, storage).faults
  after.recall()
  const out = faultText(FACTS, after.now(), after.last, { words })
  assert.match(out, /Errors before Bloodline closed:\n- RuntimeError: unreachable/)
  assert.equal(out.match(/- Move \d+ clips/g).length, 30)
  assert.match(out, /Song: 1 track/)
  before.faults.clear()
  after.recall()
  assert.equal(after.last, undefined)
})
