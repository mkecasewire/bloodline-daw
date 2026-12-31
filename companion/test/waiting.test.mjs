import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { setImmediate as soon } from 'node:timers/promises'
import { codesOf } from './waiting.mjs'

test('a code for pairing is found when the output comes in pieces', async () => {
  const output = new PassThrough()
  const codes = codesOf(output)
  for (const part of ['The co', 'de 12', '34']) {
    output.write(part)
    await soon()
    assert.deepEqual(codes(), [])
  }
  output.write('56\ncode 654321\n')
  await soon()
  assert.deepEqual(codes(), ['123456', '654321'])
})
