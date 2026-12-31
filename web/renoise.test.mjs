import { test } from 'node:test'
import assert from 'node:assert/strict'
import { packDawprojectStream, streamDawprojectAudio } from './dawproject-import.js'
import { openRenoisePreview } from './renoise.js'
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
