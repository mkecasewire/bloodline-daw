import test from 'node:test'
import assert from 'node:assert/strict'
import {
  encodeSampleWavFloat32,
  findDawproject,
  isDawprojectFile,
  matchDawprojectPaths,
  openDawprojectPreview,
  packDawprojectStream,
  streamDawprojectAudio,
} from './dawproject-import.js'

const MINIMAL_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Project version="1.0">
  <Application name="Test" version="1.0"/>
  <Transport>
    <Tempo unit="bpm" value="120"/>
    <TimeSignature numerator="4" denominator="4"/>
  </Transport>
  <Structure/>
  <Arrangement><Lanes timeUnit="beats"/></Arrangement>
</Project>`

test('isDawprojectFile and findDawproject match .dawproject case-insensitively', () => {
  assert.equal(isDawprojectFile('song.dawproject'), true)
  assert.equal(isDawprojectFile('SONG.DAWPROJECT'), true)
  assert.equal(isDawprojectFile('song.rpp'), false)
  const file = new File([new Uint8Array()], 'demo.dawproject')
  assert.equal(findDawproject([new File([], 'a.wav'), file]), file)
  assert.equal(findDawproject([file, new File([], 'b.dawproject')]), null)
})

test('packDawprojectStream and openDawprojectPreview round trip without reading audio during preview', async () => {
  const wavA = new Uint8Array(128).fill(7)
  const wavB = new Uint8Array(256).fill(13)
  const progress = []
  const blob = await packDawprojectStream({
    title: 'My Song',
    projectXml: MINIMAL_XML,
    audioEntries: [
      { path: 'audio/a.wav', bytes: wavA },
      { path: 'audio/b.wav', bytes: wavB },
    ],
    progress: (p) => progress.push(p),
  })
  assert.ok(blob.size > 0)
  assert.ok(progress.length >= 2)

  const preview = await openDawprojectPreview(blob)
  assert.equal(new TextDecoder().decode(preview.projectBytes), MINIMAL_XML)
  assert.deepEqual(
    [...matchDawprojectPaths(preview.entries, ['audio/a.wav', 'audio/missing.wav', '../escape.wav'])],
    [1, 0, 0],
  )

  const seen = []
  await streamDawprojectAudio(preview.blob, preview.entries, ['audio/a.wav', 'audio/b.wav', 'audio/missing.wav'], async (index, bytes, path) => {
    seen.push({ index, path, len: bytes ? bytes.byteLength : null })
  })
  assert.deepEqual(seen, [
    { index: 0, path: 'audio/a.wav', len: 128 },
    { index: 1, path: 'audio/b.wav', len: 256 },
    { index: 2, path: 'audio/missing.wav', len: null },
  ])
})

test('streamDawprojectAudio honours AbortSignal cancellation', async () => {
  const blob = await packDawprojectStream({
    title: 'Cancel Test',
    projectXml: MINIMAL_XML,
    audioEntries: [
      { path: 'audio/1.wav', bytes: new Uint8Array(64) },
      { path: 'audio/2.wav', bytes: new Uint8Array(64) },
    ],
  })
  const preview = await openDawprojectPreview(blob)
  const controller = new AbortController()
  let count = 0
  await assert.rejects(
    streamDawprojectAudio(preview.blob, preview.entries, ['audio/1.wav', 'audio/2.wav'], async () => {
      count++
      controller.abort()
    }, { signal: controller.signal }),
    (err) => err?.name === 'AbortError',
  )
  assert.equal(count, 1)
})

test('openDawprojectPreview rejects damaged archives and unsafe paths', async () => {
  await assert.rejects(openDawprojectPreview(new Blob([new Uint8Array(10)])))
  await assert.rejects(openDawprojectPreview(new Blob([new TextEncoder().encode('not a zip file at all 123456')])))
  await assert.rejects(
    packDawprojectStream({
      title: 'Unsafe',
      projectXml: MINIMAL_XML,
      audioEntries: [{ path: '../evil.wav', bytes: new Uint8Array(4) }],
    }),
  )
})

test('encodeSampleWavFloat32 encodes stereo IEEE float WAV and packs lazily', async () => {
  const sample = {
    rate: 48000,
    channels: [Float32Array.of(0.0, 0.5, -0.5), Float32Array.of(0.25, -0.25, 0.75)],
  }
  const wav = encodeSampleWavFloat32(sample)
  assert.equal(String.fromCharCode(...wav.subarray(0, 4)), 'RIFF')
  assert.equal(String.fromCharCode(...wav.subarray(8, 12)), 'WAVE')
  assert.equal(wav.byteLength, 44 + 3 * 2 * 4)
  const blob = await packDawprojectStream({
    title: 'Lazy Export',
    projectXml: MINIMAL_XML,
    audioEntries: [{ path: 'audio/sample-1.wav', load: async () => wav }],
  })
  const preview = await openDawprojectPreview(blob)
  assert.equal(preview.entries.has('audio/sample-1.wav'), true)
  assert.equal(preview.entries.get('audio/sample-1.wav').size, wav.byteLength)
})
