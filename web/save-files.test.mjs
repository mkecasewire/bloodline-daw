import assert from 'node:assert/strict'
import test from 'node:test'
import { zipSamples } from './save-files.js'

test('files with one name are all in the ZIP, and one without audio is named', async () => {
  const audio = { rate: 8000, channels: [new Float32Array(100)] }
  const files = [{ id: 1, name: 'Take' }, { id: 2, name: 'take' }, { id: 3, name: 'Gone' }]
  const { file, missing } = await zipSamples(files, async (id) => (id === 3 ? null : audio))
  const text = Buffer.from(await file.arrayBuffer()).toString('latin1')
  assert.ok(text.includes('Take.wav') && text.includes('take (2).wav') && !text.includes('Gone'))
  assert.deepEqual(missing, ['Gone'])
})
