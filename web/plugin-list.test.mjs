import assert from 'node:assert/strict'
import test from 'node:test'
import { pluginRows, rememberFailures } from './plugin-list.js'
import { createPlugins } from './plugins.js'

test('the list keeps failure times separate for two formats, and dates only a fresh scan', async () => {
  const clap = '434C41500123456789ABCDEF01234567'
  const vst = '5A1D0C113B7E4F029C6A2D8471E05B94'
  const values = new Map([['pluginCrashes', [[vst, 1]]]])
  const settings = { get: key => values.get(key), set: (key, value) => values.set(key, value) }
  const list = { plugins: [clap, vst].map(id => ({ name: 'Keys', instrument: true, vendor: 'Studio', id })),
    failed: [{ file: 'Old.clap', why: 'Did not answer' }], scanning: false }
  const companion = { paired: true, list: async () => list, async scan() {} }
  const page = createPlugins({ settings, connect: async () => companion, onChange() {} })
  await page.find()
  rememberFailures(settings, [clap], 1000)
  rememberFailures(settings, [clap], 2000)
  assert.deepEqual(pluginRows(list, settings).map(({ format, when, failed }) => [format, when, failed]),
    [['CLAP', 2000, false], ['VST3', undefined, true], ['CLAP', undefined, true]])
  await page.scan()
  assert.ok(pluginRows(list, settings)[2].when > 2000)
})
