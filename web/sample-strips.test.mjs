import assert from 'node:assert/strict'
import { test } from 'node:test'
import { samplePeaks, treeOf } from './sample-folders.js'

test('sample strips take peaks from both channels and clip safely', () => {
  const a = new Float32Array(220)
  const b = new Float32Array(220)
  a[0] = -1.8
  b[218] = 0.5
  assert.deepEqual([...samplePeaks([a, b])], [255, ...Array(20).fill(0), 128])
})

test('indexing 5,000 sample names takes under 200 ms without decoding them', () => {
  const paths = Array.from({ length: 5000 }, (_, i) => 'Packs/' + i + '.wav')
  const start = performance.now()
  const top = treeOf(paths)
  const elapsed = performance.now() - start
  assert.equal(top.inside.size, 5000)
  assert.ok(elapsed < 200, elapsed + ' ms')
})
