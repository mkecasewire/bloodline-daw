import { test } from 'node:test'
import assert from 'node:assert/strict'
import { packDawprojectStream, streamDawprojectAudio } from './dawproject-import.js'
import { openRenoisePreview, renoiseRate, withWayBack } from './renoise.js'
import { kindOf } from './gather.js'

test('Renoise selects Song.xml and reads the requested FLAC and WAV by slot', async () => {
  const bytes = text => new TextEncoder().encode(text)
  const archive = await packDawprojectStream({ projectXml: '', audioEntries: [
    { path: 'Song.xml', bytes: bytes('<RenoiseSong/>') },
    { path: 'SampleData/Instrument00 (Kit)/Sample01 (Kick).flac', bytes: bytes('fLaC') },
    { path: 'SampleData/Instrument00 (Kit)/Sample00 (Tap).wav', bytes: bytes('RIFF') },
  ] })
  const file = new File([archive], 'beat.XRNS')
  assert.equal(await kindOf(file), 'renoise')
  const { projectBytes, entries } = await openRenoisePreview(file)
  assert.equal(new TextDecoder().decode(projectBytes), '<RenoiseSong/>')
  const found = []
  await streamDawprojectAudio(file, entries, ['Instrument 0 / Sample 0', 'Instrument 0 / Sample 1'], (i, chunk) => found.push(new TextDecoder().decode(chunk)))
  assert.deepEqual(found, ['RIFF', 'fLaC'])
})

test('broken or oversized Renoise archives are refused before decoding', async () => {
  await assert.rejects(openRenoisePreview(new File(['broken'], 'song.xrns')), /Renoise/)
  await assert.rejects(openRenoisePreview({ size: 2 ** 31 }), /larger than 1 GB/)
})

test('the rate of a recording is read from FLAC and WAV, and is 0 when it is cut off', () => {
  const flac = Uint8Array.from([0x66, 0x4c, 0x61, 0x43, 0x80, 0, 0, 34, 16, 0, 16, 0, 0, 0, 0, 0, 0, 0, 0x0a, 0xc4, 0x42, 0xf0])
  assert.equal(renoiseRate(flac), 44100)
  const wave = new Uint8Array(46)
  wave.set(new TextEncoder().encode('RIFF\0\0\0\0WAVEJUNK\x01\0\0\0\0\0fmt \x10\0\0\0\x01\0\x01\0\x22\x56'))
  assert.equal(renoiseRate(wave), 22050)
  for (const bytes of [flac.slice(0, 12), wave.slice(0, 34), new Uint8Array(0)]) assert.equal(renoiseRate(bytes), 0)
})

test('a loop back and forth is written out behind itself, at the rate of the file', () => {
  const sample = { rate: 100, channels: [Float32Array.of(1, 2, 3, 4, 5)] }
  const played = (...loop) => [...withWayBack(sample, ...loop).channels[0]]
  assert.deepEqual(played(0, 1, 4), [1, 2, 3, 4, 4, 3, 2, 5])
  assert.deepEqual(played(50, 1, 2), [1, 2, 3, 4, 4, 3, 5])
  assert.deepEqual(played(100, 3, 99), [1, 2, 3, 4, 5, 5, 4])
  for (const loop of [[100, 0, 0], [100, 9, 12]]) assert.deepEqual(played(...loop), [1, 2, 3, 4, 5])
})
