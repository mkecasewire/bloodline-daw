import assert from 'node:assert/strict'
import { test } from 'node:test'
import { existsSync, readFileSync } from 'node:fs'
import { GENERAL_DRUMS, listText, savedLists } from './key-names.js'
import { lend, pull } from './wasm.js'

test('a list kept in one song is there for the next and can be replaced by name', () => {
  const data = new Map()
  const storage = { getItem: key => data.get(key), setItem: (key, item) => data.set(key, item) }
  savedLists(storage).keep({ name: 'My kit', text: '36 Kick\n' })
  savedLists(storage).keep({ name: 'Strings', text: '24 Legato [key switch]\n' })
  savedLists(storage).keep({ name: 'My kit', text: '35 Kick\n' })
  assert.deepEqual(savedLists(storage).list(), [{ name: 'My kit', text: '35 Kick\n' }, { name: 'Strings', text: '24 Legato [key switch]\n' }])
})

test('the ready list has the names that a drum kit of a SoundFont gets', () => {
  const source = readFileSync(new URL('../catalog/drum_names.blood', import.meta.url), 'utf8')
  assert.deepEqual([...source.matchAll(/"([^"]+)"/g)].map((x) => x[1]), GENERAL_DRUMS.split('\n').map((x) => x.replace(/^\d+ /, '')))
})

const wasm = new URL('../dist/app.wasm', import.meta.url)
test('the app reads the ready list and every list that is written', { skip: !existsSync(wasm) && 'needs the app build' }, async () => {
  const module = await WebAssembly.compile(readFileSync(wasm))
  const imports = {}
  for (const { module: from, name } of WebAssembly.Module.imports(module)) (imports[from] ??= {})[name] = () => 0
  const x = (await WebAssembly.instantiate(module, imports)).exports
  const read = text => JSON.parse(new TextDecoder().decode(lend(x, [new TextEncoder().encode(text)], (from, size) =>
    pull(x, Uint8Array, (ptr, length) => x.app_key_list(from, size, ptr, length)))))
  const drums = read(GENERAL_DRUMS)
  assert.equal(drums.left_out, 0)
  assert.deepEqual([drums.names.length, drums.names[1].name, drums.names[7].name, drums.names[46]],
    [47, 'Bass drum', 'Closed hi-hat', { key: 81, name: 'Open triangle', is_switch: false }])
  const names = [{ key: 0, name: 'Légato', is_switch: true }, { key: 1, name: 'Key switch', is_switch: true }, { key: 127, name: '7: up', is_switch: false }]
  assert.deepEqual(read(listText(names)).names, names)
})
