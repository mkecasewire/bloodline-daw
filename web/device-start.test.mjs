import assert from 'node:assert/strict'
import { test } from 'node:test'
import { collectSettings, compare, readSettings, writeSettings } from './settings-file.js'

test('a device default survives saving settings and cannot silently replace a local one', async () => {
  const entry = JSON.stringify({ version: 1, kind: 2, values: [3, 5] })
  const collect = starts => collectSettings({
    settings: new Map([['sounds', JSON.stringify({ stars: [], used: [], starts })]]),
    storage: { getItem: () => null },
    controls: { takeAlong: () => undefined },
  })
  const file = await writeSettings({ values: collect([false, entry]), templates: [] })
  const { parts } = await readSettings(file)
  const part = parts.find(({ id }) => id === 'favourites')
  assert.deepEqual(part.values.sounds.starts, [entry])
  const local = JSON.stringify({ version: 1, kind: 2, values: [7, 9] })
  const [row] = compare([part], collect([local]))
  assert.equal(row.ticked, false)
  assert.match(row.comes, /1 device default/)
})
