import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { personal } from './backup.js'
import { pluginNames } from './plugin-tags.js'
import { instantiate, lend, pull } from './wasm.js'

test('plugin families are adjacent, newest first, and a backup keeps only the tags and recent IDs', () => {
  const names = pluginNames([
    { id: 'a', name: 'A 2', vendor: 'J' }, { id: 'b', name: 'A 10', vendor: 'J' },
    { id: 'c', name: 'Echo', version: '1.2.0', vendor: 'J' }, { id: 'd', name: 'Echo', version: '1.10.0', vendor: 'J' },
    { id: 'e', name: 'A 3', vendor: 'K' }, { id: 'c', name: 'Copy', vendor: 'J' },
  ])
  assert.deepEqual(names.map(x => x.id), ['b', 'a', 'e', 'd', 'c'])
  const row = { id: 'a', tags: 'warm room', star: true, hidden: false }
  const pluginTags = { entries: [{ ...row, extra: 'unrelated' }], recent: ['a'] }
  assert.deepEqual(personal({ pluginTags, companionKey: 'private' }), { pluginTags: { entries: [row], recent: ['a'] } })
  assert.deepEqual(personal({ pluginTags: { entries: [null], recent: [] } }), {})
})

test('open the picker with Ctrl+K and find one of a thousand effects by typing', async t => {
  const x = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url))))
  const h = x.open_surface(1440, 900, 0)
  t.after(() => x.close_surface(h))
  const encode = text => new TextEncoder().encode(text)
  const give = (name, text) => assert.ok(lend(x, [encode(text)], (p, n) => x[name](h, p, n)))
  const header = new Uint32Array(32)
  const fields = new DataView(header.buffer)
  let now = 0n
  const step = (kind = 0, mods = 0, key = 0) => lend(x, [header], (p, n) => {
    assert.ok(x.step_surface(h, now += 16_666_667n, kind, mods, key, 0, p, n))
    header.set(new Uint32Array(x.memory.buffer, p, n))
  })
  const type = (text, offset) => {
    const id = fields.getBigUint64(56, true)
    const basis = fields.getBigUint64(88, true)
    assert.notEqual(id, 0n)
    assert.ok(lend(x, [encode(text)], (p, n) => x.edit_surface(h, id, now += 16_666_667n, basis, 1, offset, offset, p, n)))
    step()
  }
  step()
  give('app_run', 'Add audio track')
  const list = Array.from({ length: 1000 }, (_, i) => ({
    id: i.toString(16).padStart(32, '0'), name: 'Effect ' + i, vendor: 'Maker ' + i % 17, kind: i === 713 ? 'Delay' : 'EQ', instrument: false,
  }))
  give('app_plugin_names', JSON.stringify(pluginNames(list)))
  step(7, 1, 107)
  step()
  type('Add effect: VST3 plugin…', 0)
  const times = []
  let start = performance.now()
  step(7, 0, 13)
  step()
  times.push(performance.now() - start)
  for (const [i, letter] of [...'delay'].entries()) {
    start = performance.now()
    type(letter, i)
    times.push(performance.now() - start)
  }
  t.diagnostic('Open, then each letter in ms: ' + times.map(time => time.toFixed(2)).join(', '))
  step(7, 0, 13)
  const marks = pull(x, Uint8Array, (p, n) => x.app_plugin_tags(h, p, n))
  assert.deepEqual(JSON.parse(new TextDecoder().decode(marks)).recent, [list[713].id])
})
