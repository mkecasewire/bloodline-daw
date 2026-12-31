// Run with: node --test web/mpc.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { kindOf } from './gather.js'
import { holdsInstrument, loadSampled, readInstrument } from './sampled.js'

const program = readFileSync(new URL('../tools/fuzz/sample.xpm', import.meta.url), 'utf8')

test('a folder with an MPC program lists its recordings for the app, which asks for them in any case', async () => {
  const folder = [new File([program], 'Kit.XPM'), new File(['x'], 'KICK.WAV'), new File(['x'], 'notes.pdf')]
  assert(holdsInstrument(folder))
  assert.equal(await kindOf(folder[0]), 'program')
  const { kind, data, source } = await readInstrument(folder)
  assert.equal(kind, 1)
  assert.deepEqual(JSON.parse(new TextDecoder().decode(data)), [{ path: 'Kit.XPM', text: program }, { path: 'KICK.WAV', text: '' }])
  const opened = []
  await loadSampled(source, {
    needs: () => ({ name: 'Kit', recordings: [{ name: 'Kit: Kick', path: 'Kick.wav' }, { name: 'Kit: Gone', path: 'Gone' }] }),
    rate: 8000, decode: async (file) => { opened.push(file.name); return { rate: 8000, channels: [new Float32Array(64)] } },
    add: async () => 7, store() {}, twin: () => 0, cancel() {}, progress() {},
    finish: (ids) => { assert.deepEqual([...ids], [7, 0]); return true },
  })
  assert.deepEqual(opened, ['KICK.WAV'])
})

test('MPC programs that are too large together are refused', async () => {
  const large = { name: 'a.xpm', size: 65 * 2 ** 20 }
  await assert.rejects(readInstrument([large]), /fewer of them/)
})
