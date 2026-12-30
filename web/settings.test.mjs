import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openSettings } from './settings.js'

function memory(text = null) {
  return { text, getItem() { return this.text }, setItem(_, value) { this.text = value } }
}

test('settings are there again after a reload', () => {
  const disk = memory()
  openSettings(() => disk).set('output', { id: 'a', name: 'Headphones' })
  const again = openSettings(() => disk)
  assert.deepEqual(again.get('output'), { id: 'a', name: 'Headphones' })
  again.set('output', undefined)
  assert.equal(openSettings(() => disk).get('output'), undefined)
})

test('damaged or forbidden storage never throws', () => {
  for (const text of ['{', '[1]', '7', 'null']) assert.equal(openSettings(() => memory(text)).get('output'), undefined)
  const settings = openSettings(() => { throw Error('SecurityError') })
  settings.set('output', 1)
  assert.equal(settings.get('output'), 1)
})
