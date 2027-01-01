import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compare, readSettings, writeSettings } from './settings-file.js'

test('a device default survives saving settings and cannot silently replace a local one', async () => {
  const entry = JSON.stringify({ version: 1, kind: 2, values: [3, 5] })
  const sounds = { stars: [], used: [], starts: [false, entry] }
  const file = await writeSettings({ values: { sounds }, templates: [] })
  const { parts } = await readSettings(file)
  const part = parts.find(({ id }) => id === 'favourites')
  assert.deepEqual(part.values.sounds.starts, [entry])
  const [row] = compare([part], { sounds: { ...sounds, starts: ['local'] } })
  assert.equal(row.ticked, false)
  assert.match(row.comes, /1 device default/)
})
